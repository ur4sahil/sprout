import type { z } from 'zod';
import { canonicalJson } from '../engine/canonical';
import { fastScore } from '../engine/fastTrack';
import { isDead, laterWins, mergeChild, mergeDayPlan, mergeFlag, mergePrintedSheet, mergeSession, mergeSkillState, recount } from '../engine/merge';
import { attemptUndone, awardUndone, restoredState, sessionUndone } from '../engine/undo';
import { nowIso } from '../lib/clock';
import { logError } from '../lib/errorLog';
import type { Backend, Row, StoreName } from './backend';
import { CHILD_STORES } from './backend';
import { EXPORT_FORMAT, EXPORT_VERSION, parseExportFile } from './exportFile';
import type { ExportFile, ImportReport, Repo } from './repo';
import type { Attempt, AwardEarned, Child, DayPlan, DeviceState, DiagnosticProgress, DiagnosticResult, FactState, Family, Flag, Plan, PrintedSheet, Session, SkillState } from './schema';
import {
  attemptSchema,
  audioClipSchema,
  awardEarnedSchema,
  childSchema,
  deviceStateSchema,
  diagnosticProgressSchema,
  factStateSchema,
  diagnosticResultSchema,
  familySchema,
  flagSchema,
  planSchema,
  printedSheetSchema,
  dayPlanSchema,
  sessionSchema,
  skillStateSchema,
} from './schema';

// Every rule a Repo follows, written once over a plain Backend:
// each record read passes its schema, a record that fails is quarantined and left out,
// and rows made before a child's reset are dead.

const EPOCH = '1970-01-01T00:00:00.000Z';

type Put = { store: StoreName; key: string; value: unknown };
type Remove = { store: StoreName; key: string };

const keys = {
  skillState: (s: Pick<SkillState, 'childId' | 'skillId'>) => `${s.childId}|${s.skillId}`,
  award: (a: Pick<AwardEarned, 'childId' | 'awardId'>) => `${a.childId}|${a.awardId}`,
  progress: (p: Pick<DiagnosticProgress, 'childId' | 'subject'>) => `${p.childId}|${p.subject}`,
  fact: (f: Pick<FactState, 'childId' | 'factId'>) => `${f.childId}|${f.factId}`,
};

// When each child-owned row was made, for the reset rule.
const madeAt: Record<string, (row: never) => string> = {
  skillStates: (row: SkillState) => row.updatedAt,
  attempts: (row: Attempt) => row.createdAt,
  sessions: (row: Session) => row.startedAt,
  awards: (row: AwardEarned) => row.earnedAt,
  diagnostics: (row: DiagnosticResult) => row.takenAt,
  flags: (row: Flag) => row.createdAt,
  diagnosticProgress: (row: DiagnosticProgress) => row.updatedAt,
  factStates: (row: FactState) => row.updatedAt,
  printedSheets: (row: PrintedSheet) => row.createdAt,
  dayPlans: (row: DayPlan) => row.updatedAt,
};

function timeOf(store: StoreName, row: unknown): string {
  const read = madeAt[store] as ((row: unknown) => string) | undefined;
  return read ? read(row) : EPOCH;
}

export function makeRepo(backend: Backend): Repo {
  async function parse<S extends z.ZodType>(store: StoreName, key: string, raw: unknown, schema: S): Promise<z.infer<S> | null> {
    const result = schema.safeParse(raw);
    if (result.success) return result.data;
    // Keep an untouched copy, say so, and leave it out. Never crash a screen.
    const error = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    await backend.quarantine({ store, key, raw, error, at: nowIso() });
    logError(new Error(`A saved ${store} record could not be read (${key})`));
    return null;
  }

  async function readAll<S extends z.ZodType>(store: StoreName, schema: S, childId?: string, found?: Row[]): Promise<z.infer<S>[]> {
    const rows = found ?? (childId === undefined ? await backend.all(store) : await backend.byChild(store, childId));
    const out: z.infer<S>[] = [];
    for (const row of rows) {
      const value = await parse(store, row.key, row.value, schema);
      if (value !== null) out.push(value);
    }
    return out;
  }

  async function allChildren(): Promise<Child[]> {
    return readAll('children', childSchema);
  }

  async function resetTimes(): Promise<Map<string, string | null>> {
    return new Map((await allChildren()).map((child) => [child.id, child.resetAt]));
  }

  // Rows of one child that are still alive after any reset.
  async function alive<S extends z.ZodType<{ childId: string }>>(store: StoreName, schema: S, childId?: string, found?: Row[]): Promise<z.infer<S>[]> {
    const resets = await resetTimes();
    const rows = await readAll(store, schema, childId, found);
    return rows.filter((row) => !isDead(timeOf(store, row), resets.get(row.childId) ?? null));
  }

  async function readDevice(): Promise<DeviceState> {
    const raw = await backend.get('device', 'device');
    const parsed = raw === undefined ? null : await parse('device', 'device', raw, deviceStateSchema);
    return parsed ?? deviceStateSchema.parse({ id: 'device' });
  }

  // The device record is changed by several background jobs: the session check, the voice pack and
  // the error log. Each reads it, then writes it back. They take turns,
  // so one can never write over another's change with an old copy.
  let turn: Promise<unknown> = Promise.resolve();
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = turn.then(work, work);
    turn = next.catch(() => undefined);
    return next;
  }

  function save(puts: Put[], removes: Remove[] = []): Promise<void> {
    return inTurn(async () => {
      await backend.write({ puts, removes });
    });
  }

  const repo: Repo = {
    async listChildren() {
      return (await allChildren()).filter((child) => child.deletedAt === null).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    },
    async saveChild(c) {
      await save([{ store: 'children', key: c.id, value: childSchema.parse(c) }]);
    },
    async updateChild(childId, change) {
      return inTurn(async () => {
        const raw = await backend.get('children', childId);
        const current = raw === undefined ? null : await parse('children', childId, raw, childSchema);
        if (!current) return null;
        const changed = change(current);
        if (!changed) return current;
        const value = childSchema.parse(changed);
        await backend.write({ puts: [{ store: 'children', key: childId, value }], removes: [] });
        return value;
      });
    },
    async resetChild(childId) {
      const raw = await backend.get('children', childId);
      const child = raw === undefined ? null : await parse('children', childId, raw, childSchema);
      if (!child) return;
      const at = nowIso();
      const removes: Remove[] = [];
      for (const store of CHILD_STORES) {
        for (const row of await backend.byChild(store, childId)) removes.push({ store, key: row.key });
      }
      await save([{ store: 'children', key: childId, value: { ...child, resetAt: at, updatedAt: at } }], removes);
    },
    async getSkillStates(childId) {
      return alive('skillStates', skillStateSchema, childId);
    },
    async saveSkillState(s) {
      await save([{ store: 'skillStates', key: keys.skillState(s), value: skillStateSchema.parse(s) }]);
    },
    async addAttempt(a) {
      if ((await backend.get('attempts', a.id)) !== undefined) return; // only ever added
      await save([{ store: 'attempts', key: a.id, value: attemptSchema.parse(a) }]);
    },
    async listAttempts(childId, opts) {
      const skillIds = opts.skillId !== undefined ? [opts.skillId] : opts.skillIds;
      const found = await backend.attempts(childId, { ...(skillIds ? { skillIds: [...new Set(skillIds)] } : {}), ...(opts.since === undefined ? {} : { since: opts.since }) });
      const rows = (await alive('attempts', attemptSchema, childId, found))
        .filter((a) => (skillIds === undefined || skillIds.includes(a.skillId)) && (opts.since === undefined || a.createdAt >= opts.since) && (opts.until === undefined || a.createdAt <= opts.until))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
      return opts.limit === undefined ? rows : rows.slice(Math.max(0, rows.length - Math.max(0, opts.limit)));
    },
    async saveAnswer({ attempt, states = [], session, diagnostics = [], progress }) {
      const puts: Put[] = [];
      // An attempt is only ever added: one that is already there is left as it is.
      if ((await backend.get('attempts', attempt.id)) === undefined) puts.push({ store: 'attempts', key: attempt.id, value: attemptSchema.parse(attempt) });
      for (const result of diagnostics) puts.push({ store: 'diagnostics', key: result.id, value: diagnosticResultSchema.parse(result) });
      for (const state of states) puts.push({ store: 'skillStates', key: keys.skillState(state), value: skillStateSchema.parse(state) });
      if (session) puts.push({ store: 'sessions', key: session.id, value: sessionSchema.parse(session) });
      if (progress) puts.push({ store: 'diagnosticProgress', key: keys.progress(progress), value: diagnosticProgressSchema.parse(progress) });
      if (puts.length > 0) await save(puts);
    },
    async saveSession(s) {
      await save([{ store: 'sessions', key: s.id, value: sessionSchema.parse(s) }]);
    },
    async listSessions(childId, since) {
      return (await alive('sessions', sessionSchema, childId))
        .filter((s) => since === undefined || s.startedAt >= since)
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id));
    },
    async listAwards(childId) {
      return (await alive('awards', awardEarnedSchema, childId)).sort((a, b) => a.earnedAt.localeCompare(b.earnedAt) || a.awardId.localeCompare(b.awardId));
    },
    async addAward(a) {
      // An award, once earned, is never taken back or re-dated.
      const existing = await backend.get('awards', keys.award(a));
      if (existing !== undefined) {
        const resets = await resetTimes();
        const old = awardEarnedSchema.safeParse(existing);
        if (old.success && !isDead(old.data.earnedAt, resets.get(a.childId) ?? null)) return;
      }
      await save([{ store: 'awards', key: keys.award(a), value: awardEarnedSchema.parse(a) }]);
    },
    async listPlans() {
      return (await readAll('plans', planSchema)).filter((plan) => plan.deletedAt === null).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    },
    async savePlan(p) {
      await save([{ store: 'plans', key: p.id, value: planSchema.parse(p) }]);
    },
    async listDiagnostics(childId) {
      return (await alive('diagnostics', diagnosticResultSchema, childId)).sort((a, b) => a.takenAt.localeCompare(b.takenAt) || a.id.localeCompare(b.id));
    },
    async saveDiagnostic(d) {
      await save([{ store: 'diagnostics', key: d.id, value: diagnosticResultSchema.parse(d) }]);
    },
    async listFlags() {
      return (await alive('flags', flagSchema)).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    },
    async saveFlag(f) {
      await save([{ store: 'flags', key: f.id, value: flagSchema.parse(f) }]);
    },
    async getDiagnosticProgress(childId, subject) {
      const found = (await alive('diagnosticProgress', diagnosticProgressSchema, childId)).find((p) => p.subject === subject);
      return found ?? null;
    },
    async saveDiagnosticProgress(p) {
      await save([{ store: 'diagnosticProgress', key: keys.progress(p), value: diagnosticProgressSchema.parse(p) }]);
    },
    async listFactStates(childId) {
      return (await alive('factStates', factStateSchema, childId)).sort((a, b) => a.factId.localeCompare(b.factId));
    },
    async saveFactStates(states) {
      if (states.length === 0) return;
      await save(states.map((state) => ({ store: 'factStates' as const, key: keys.fact(state), value: factStateSchema.parse(state) })));
    },
    async listPrintedSheets(childId) {
      return (await alive('printedSheets', printedSheetSchema, childId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    },
    async savePrintedSheet(sheet) {
      await save([{ store: 'printedSheets', key: sheet.id, value: printedSheetSchema.parse(sheet) }]);
    },
    async saveMarking({ sheet, attempts, states, sessions, adding = false }) {
      // A sheet is marked once: its answers must never be counted twice. Marks added to a marked sheet (its questions
      // left not marked) are for that marking only: the same round, and no question that already has an answer.
      const raw = await backend.get('printedSheets', sheet.id);
      const saved = raw === undefined ? null : printedSheetSchema.safeParse(raw);
      if (!adding && saved?.success && saved.data.markedAt !== null) throw new Error('This sheet is already marked');
      if (adding && !(saved?.success && saved.data.markedAt !== null && saved.data.round === sheet.round)) throw new Error('This sheet has no marking to add to');
      const puts: Put[] = [];
      for (const attempt of attempts) {
        const there = (await backend.get('attempts', attempt.id)) !== undefined;
        if (there && adding) throw new Error('This question is already marked');
        if (!there) puts.push({ store: 'attempts', key: attempt.id, value: attemptSchema.parse(attempt) });
      }
      for (const state of states) puts.push({ store: 'skillStates', key: keys.skillState(state), value: skillStateSchema.parse(state) });
      for (const session of sessions) puts.push({ store: 'sessions', key: session.id, value: sessionSchema.parse(session) });
      puts.push({ store: 'printedSheets', key: sheet.id, value: printedSheetSchema.parse(sheet) });
      await save(puts);
    },
    async undoMarking({ sheet, states, attemptIds, sessionIds, awardIds }) {
      const raw = await backend.get('printedSheets', sheet.id);
      const saved = raw === undefined ? null : printedSheetSchema.safeParse(raw);
      if (!saved?.success || saved.data.markedAt === null || saved.data.round !== sheet.round - 1 || sheet.markedAt !== null) throw new Error('This sheet has no marking to undo');
      const puts: Put[] = states.map((state) => ({ store: 'skillStates' as const, key: keys.skillState(state), value: skillStateSchema.parse(state) }));
      puts.push({ store: 'printedSheets', key: sheet.id, value: printedSheetSchema.parse(sheet) });
      const removes: Remove[] = [
        ...attemptIds.map((key) => ({ store: 'attempts' as const, key })),
        ...sessionIds.map((key) => ({ store: 'sessions' as const, key })),
        ...awardIds.map((awardId) => ({ store: 'awards' as const, key: keys.award({ childId: sheet.childId, awardId }) })),
      ];
      await save(puts, removes);
    },
    async getDayPlan(childId) {
      return (await alive('dayPlans', dayPlanSchema, childId))[0] ?? null;
    },
    saveDayPlan(plan) {
      return inTurn(async () => {
        const next = dayPlanSchema.parse(plan);
        const raw = await backend.get('dayPlans', next.childId);
        const kept = raw === undefined ? null : dayPlanSchema.safeParse(raw);
        const resetAt = (await resetTimes()).get(next.childId) ?? null;
        const merged = kept?.success && !isDead(kept.data.updatedAt, resetAt) ? mergeDayPlan(kept.data, next) : next;
        if (kept?.success && canonicalJson(kept.data) === canonicalJson(merged)) return merged;
        await backend.write({ puts: [{ store: 'dayPlans', key: merged.childId, value: merged }] });
        return merged;
      });
    },
    // Voice clips and the device record stay on the device.
    async getClip(key) {
      const raw = await backend.get('clips', key);
      return raw === undefined ? null : await parse('clips', key, raw, audioClipSchema);
    },
    async saveClip(c) {
      await backend.write({ puts: [{ store: 'clips', key: c.key, value: audioClipSchema.parse(c) }] });
    },
    async deleteClip(key) {
      await backend.write({ removes: [{ store: 'clips', key }] });
    },
    async listClipKeys() {
      return (await backend.keys('clips')).sort();
    },
    async getFamily() {
      const raw = await backend.get('family', 'family');
      const parsed = raw === undefined ? null : await parse('family', 'family', raw, familySchema);
      return parsed ?? { id: 'family', pinSalt: null, pinHash: null, removedVideos: [], updatedAt: EPOCH };
    },
    async saveFamily(f) {
      await save([{ store: 'family', key: 'family', value: familySchema.parse(f) }]);
    },
    getDeviceState: readDevice,
    saveDeviceState(d) {
      return inTurn(async () => {
        await backend.write({ puts: [{ store: 'device', key: 'device', value: deviceStateSchema.parse(d) }] });
      });
    },
    updateDeviceState(change) {
      return inTurn(async () => {
        const next = deviceStateSchema.parse({ ...(await readDevice()), ...change, id: 'device' });
        await backend.write({ puts: [{ store: 'device', key: 'device', value: next }] });
        return next;
      });
    },
    async countQuarantined() {
      return (await backend.quarantined()).length;
    },
    async listQuarantined() {
      return (await backend.quarantined()).map(({ store, key, error, at }) => ({ store, key, error, at })).sort((a, b) => b.at.localeCompare(a.at) || a.key.localeCompare(b.key));
    },
    async exportAll() {
      const file: ExportFile = {
        format: EXPORT_FORMAT,
        version: EXPORT_VERSION,
        exportedAt: nowIso(),
        children: await allChildren(), // soft-deleted ones too, so a delete travels
        skillStates: await alive('skillStates', skillStateSchema),
        attempts: await alive('attempts', attemptSchema),
        sessions: await alive('sessions', sessionSchema),
        awards: await alive('awards', awardEarnedSchema),
        plans: await readAll('plans', planSchema),
        diagnostics: await alive('diagnostics', diagnosticResultSchema),
        flags: await alive('flags', flagSchema),
        diagnosticProgress: await alive('diagnosticProgress', diagnosticProgressSchema),
        factStates: await alive('factStates', factStateSchema),
        printedSheets: await alive('printedSheets', printedSheetSchema),
        dayPlans: await alive('dayPlans', dayPlanSchema),
        family: await repo.getFamily(),
        quarantined: await backend.quarantined(),
      };
      return file;
    },
    async importAll(input) {
      // Checked in full before anything is changed. A bad file throws and leaves the device as it was.
      const file = parseExportFile(input);
      // The whole merge is one turn: an answer saved while it is being worked out would be written over by a copy
      // read before that answer. Inside it, write with `backend.write`, never `save`, which waits for its own turn.
      return inTurn(async () => {
        const report: ImportReport = { added: 0, updated: 0, skipped: 0 };
        const puts: Put[] = [];
        const removes: Remove[] = [];
        const same = (a: unknown, b: unknown): boolean => canonicalJson(a) === canonicalJson(b);

        // Children first: their reset times decide which other rows are dead.
        const localChildren = new Map((await allChildren()).map((child) => [child.id, child]));
        const resets = new Map<string, string | null>([...localChildren].map(([id, child]) => [id, child.resetAt]));
        const gentle = new Map<string, boolean>([...localChildren].map(([id, child]) => [id, child.settings.gentleScoring]));
        const fastTo = new Map<string, number>([...localChildren].map(([id, child]) => [id, fastScore(child.grade)]));
        for (const incoming of file.children) {
          const local = localChildren.get(incoming.id);
          const merged = local ? mergeChild(local, incoming) : incoming;
          if (!local) report.added += 1;
          else if (same(local, merged)) report.skipped += 1;
          else report.updated += 1;
          if (!local || !same(local, merged)) puts.push({ store: 'children', key: merged.id, value: merged });
          resets.set(merged.id, merged.resetAt);
          gentle.set(merged.id, merged.settings.gentleScoring);
          fastTo.set(merged.id, fastScore(merged.grade));
        }
        const dead = (store: StoreName, row: { childId: string }): boolean => isDead(timeOf(store, row), resets.get(row.childId) ?? null);

        // A later reset from another device removes this device's older rows for that child.
        const removed = new Set<string>();
        for (const [childId, resetAt] of resets) {
          if (resetAt === null || resetAt === (localChildren.get(childId)?.resetAt ?? null)) continue;
          for (const store of CHILD_STORES) {
            for (const row of await backend.byChild(store, childId)) {
              const time = timeOf(store, row.value);
              if (typeof time === 'string' && time < resetAt) {
                removes.push({ store, key: row.key });
                removed.add(`${store}|${row.key}`);
              }
            }
          }
        }

        // Printed sheets whose marking was undone (engine/undo.ts), as they will be once merged: what an undo took away
        // is removed from this device and never taken in again.
        const sheetsAfter = new Map((await readAll('printedSheets', printedSheetSchema)).filter((p) => !dead('printedSheets', p)).map((p) => [p.id, p]));
        for (const incoming of file.printedSheets) {
          if (dead('printedSheets', incoming)) continue;
          const local = sheetsAfter.get(incoming.id);
          sheetsAfter.set(incoming.id, local ? mergePrintedSheet(local, incoming) : incoming);
        }
        const undoneSheets = [...sheetsAfter.values()].filter((sheet) => sheet.round > 0);
        const undone = (store: StoreName, row: unknown): boolean => {
          if (undoneSheets.length === 0) return false;
          if (store === 'attempts') return undoneSheets.some((sheet) => attemptUndone(sheet, (row as Attempt).id));
          if (store === 'sessions') return undoneSheets.some((sheet) => sessionUndone(sheet, (row as Session).id));
          if (store === 'awards') return undoneSheets.some((sheet) => awardUndone(sheet, row as AwardEarned));
          return false;
        };
        const touched = new Set<string>(); // child|skill pairs whose attempts changed
        const schemas = { attempts: attemptSchema, sessions: sessionSchema, awards: awardEarnedSchema } as const;
        for (const childId of new Set(undoneSheets.map((sheet) => sheet.childId))) {
          for (const store of ['attempts', 'sessions', 'awards'] as const) {
            for (const row of await backend.byChild(store, childId)) {
              const parsed = schemas[store].safeParse(row.value);
              if (!parsed.success || removed.has(`${store}|${row.key}`) || !undone(store, parsed.data)) continue;
              removes.push({ store, key: row.key });
              removed.add(`${store}|${row.key}`);
              if (store === 'attempts') touched.add(keys.skillState(parsed.data as Attempt));
            }
          }
        }
        // Each skill an undo put back: the state from before the marking, and when the undo was.
        const putBack = new Map<string, { at: string; markedAt: string; before: SkillState }>();
        for (const sheet of undoneSheets) {
          for (const before of sheet.undo?.states ?? []) {
            const known = putBack.get(keys.skillState(before));
            if (sheet.undo && (!known || sheet.undo.at > known.at)) putBack.set(keys.skillState(before), { at: sheet.undo.at, markedAt: sheet.undo.since[before.skillId] ?? sheet.undo.markedAt, before });
          }
        }

        // Plans: the later copy wins.
        const localPlans = new Map((await readAll('plans', planSchema)).map((plan) => [plan.id, plan]));
        for (const incoming of file.plans) {
          const local = localPlans.get(incoming.id);
          if (!local) {
            puts.push({ store: 'plans', key: incoming.id, value: incoming });
            report.added += 1;
          } else if (laterWins<Plan>(local, incoming) === incoming) {
            puts.push({ store: 'plans', key: incoming.id, value: incoming });
            report.updated += 1;
          } else report.skipped += 1;
        }

        // Rows that are only ever added. A session or a flag already here takes the other copy when `join` picks it.
        const setAside = new Set((await backend.quarantined()).map((item) => `${item.store}|${item.key}`));
        const addOnly = async <T extends { childId: string }>(store: StoreName, rows: T[], keyOf: (row: T) => string, schema: z.ZodType<T>, more: { onAdd?: (row: T) => void; join?: (local: T, incoming: T) => T } = {}): Promise<void> => {
          const have = new Set(await backend.keys(store));
          // One on this device that cannot be read gives way to the good copy.
          for (const row of rows) {
            const key = keyOf(row);
            if (have.has(key) && setAside.has(`${store}|${key}`) && !schema.safeParse(await backend.get(store, key)).success) have.delete(key);
          }
          const held = more.join && rows.length > 0 ? new Map((await backend.all(store)).map((row) => [row.key, row.value as T])) : null;
          for (const row of rows) {
            const key = keyOf(row);
            const present = have.has(key) && !removed.has(`${store}|${key}`);
            if (dead(store, row) || undone(store, row)) {
              report.skipped += 1;
              continue;
            }
            if (present) {
              const local = held?.get(key);
              const joined = local && more.join ? more.join(local, row) : null;
              if (joined === row && !same(local, row)) {
                puts.push({ store, key, value: row });
                report.updated += 1;
              } else report.skipped += 1;
              continue;
            }
            have.add(key);
            puts.push({ store, key, value: row });
            report.added += 1;
            more.onAdd?.(row);
          }
        };
        await addOnly('attempts', file.attempts, (a) => a.id, attemptSchema, { onAdd: (a) => touched.add(keys.skillState(a)) });
        await addOnly('sessions', file.sessions, (s) => s.id, sessionSchema, { join: mergeSession });
        await addOnly('awards', file.awards, keys.award, awardEarnedSchema);
        await addOnly('diagnostics', file.diagnostics, (d) => d.id, diagnosticResultSchema);
        await addOnly('flags', file.flags, (f) => f.id, flagSchema, { join: mergeFlag });

        // Skill states: merged, then answer counts recounted from the joined attempt log.
        const localStates = new Map((await readAll('skillStates', skillStateSchema)).filter((s) => !dead('skillStates', s)).map((s) => [keys.skillState(s), s]));
        const incomingStates = new Map(file.skillStates.filter((s) => !dead('skillStates', s)).map((s) => [keys.skillState(s), s]));
        report.skipped += file.skillStates.length - incomingStates.size;
        const joinedLog = async (): Promise<Attempt[]> => {
          const localLog = (await readAll('attempts', attemptSchema)).filter((a) => !dead('attempts', a) && !removed.has(`attempts|${a.id}`));
          const added = puts.filter((put) => put.store === 'attempts').map((put) => put.value as Attempt);
          return [...localLog, ...added];
        };
        const log = touched.size > 0 || putBack.size > 0 ? await joinedLog() : [];
        for (const key of new Set([...incomingStates.keys(), ...touched, ...putBack.keys()])) {
          const local = localStates.get(key);
          const incoming = incomingStates.get(key);
          let merged = local && incoming ? mergeSkillState(local, incoming) : (incoming ?? local);
          // A marking of this skill was undone: a copy last changed before the undo still holds the marking, and gives
          // way to one changed since. With none changed since, the state is built again here from the one kept on the
          // sheet and the answers that stand.
          const back = putBack.get(key);
          if (back && !dead('skillStates', back.before)) {
            const since = [local, incoming].filter((state): state is SkillState => state !== undefined && state.updatedAt >= back.at);
            if (since.length === 2) merged = mergeSkillState(since[0] as SkillState, since[1] as SkillState);
            else if (since.length === 1) merged = since[0];
            else merged = restoredState(back.before, back.markedAt, back.at, log, gentle.get(back.before.childId) ?? false, merged, fastTo.get(back.before.childId));
          }
          if (!merged) continue;
          if (touched.has(key)) merged = recount(merged, log);
          if (!local) report.added += 1;
          else if (same(local, merged)) {
            if (incoming) report.skipped += 1;
            continue;
          } else report.updated += 1;
          puts.push({ store: 'skillStates', key, value: merged });
        }

        // Diagnostic progress and the family record: the later copy wins.
        const localProgress = new Map((await readAll('diagnosticProgress', diagnosticProgressSchema)).filter((p) => !dead('diagnosticProgress', p)).map((p) => [keys.progress(p), p]));
        for (const incoming of file.diagnosticProgress) {
          const key = keys.progress(incoming);
          const local = localProgress.get(key);
          if (dead('diagnosticProgress', incoming)) report.skipped += 1;
          else if (!local) {
            puts.push({ store: 'diagnosticProgress', key, value: incoming });
            report.added += 1;
          } else if (laterWins(local, incoming) === incoming) {
            puts.push({ store: 'diagnosticProgress', key, value: incoming });
            report.updated += 1;
          } else report.skipped += 1;
        }
        // Fact states: the later copy wins, fact by fact.
        const localFacts = new Map((await readAll('factStates', factStateSchema)).filter((f) => !dead('factStates', f)).map((f) => [keys.fact(f), f]));
        for (const incoming of file.factStates) {
          const key = keys.fact(incoming);
          const local = localFacts.get(key);
          if (dead('factStates', incoming)) report.skipped += 1;
          else if (!local) {
            puts.push({ store: 'factStates', key, value: incoming });
            report.added += 1;
          } else if (laterWins(local, incoming) === incoming && !same(local, incoming)) {
            puts.push({ store: 'factStates', key, value: incoming });
            report.updated += 1;
          } else report.skipped += 1;
        }

        // Printed sheets: a marked copy beats an unmarked one, else the later copy wins.
        const localSheets = new Map((await readAll('printedSheets', printedSheetSchema)).filter((p) => !dead('printedSheets', p)).map((p) => [p.id, p]));
        for (const incoming of file.printedSheets) {
          const local = localSheets.get(incoming.id);
          if (dead('printedSheets', incoming)) report.skipped += 1;
          else if (!local) {
            puts.push({ store: 'printedSheets', key: incoming.id, value: incoming });
            report.added += 1;
          } else if (mergePrintedSheet(local, incoming) === incoming && !same(local, incoming)) {
            puts.push({ store: 'printedSheets', key: incoming.id, value: incoming });
            report.updated += 1;
          } else report.skipped += 1;
        }

        // A day's remembered plan: one a child, a later day replacing an earlier one, each choice of the same day
        // settled on its own (mergeDayPlan).
        const localDayPlans = new Map((await readAll('dayPlans', dayPlanSchema)).filter((p) => !dead('dayPlans', p)).map((p) => [p.childId, p]));
        for (const incoming of file.dayPlans) {
          const local = localDayPlans.get(incoming.childId);
          if (dead('dayPlans', incoming)) {
            report.skipped += 1;
            continue;
          }
          const merged = local ? mergeDayPlan(local, incoming) : incoming;
          if (local && same(local, merged)) {
            report.skipped += 1;
            continue;
          }
          localDayPlans.set(incoming.childId, merged);
          puts.push({ store: 'dayPlans', key: merged.childId, value: merged });
          if (local) report.updated += 1;
          else report.added += 1;
        }

        const family: Family = await repo.getFamily();
        if (laterWins(family, file.family) === file.family) {
          puts.push({ store: 'family', key: 'family', value: file.family });
          report.updated += 1;
        } else report.skipped += 1;

        if (puts.length > 0 || removes.length > 0) await backend.write({ puts, removes });
        return report;
      });
    },
  };
  return repo;
}
