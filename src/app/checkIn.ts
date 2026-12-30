import { CATALOGUE } from '../content/catalogue';
import type { Ladder } from '../content/ladders';
import { LADDERS } from '../content/ladders';
import { allGenerators } from '../content/registry';
import type { DiagnosticLadder } from '../engine/diagnostic';
import { applyPlacement, newProgress, placementsOf, shouldWalk } from '../engine/diagnostic';
import { maxLevelFor, withinGrade } from '../engine/grades';
import { newId } from '../lib/ids';
import type { Repo } from '../storage/repo';
import type { Child, DiagnosticProgress, DiagnosticResult, DiagnosticSubject, Grade, SkillState } from '../storage/schema';

// The placement check-in (plan section 7), between the pure walk in engine/diagnostic.ts and the screens.

// The school check-in's subjects, which take turns one sitting a day. Hindi's check-in is its own (below).
export type SchoolSubject = Exclude<DiagnosticSubject, 'hindi'>;
export const CHECK_IN_SUBJECTS: readonly SchoolSubject[] = ['math', 'ela'];
export const SUBJECT_NAME: Record<DiagnosticSubject, string> = { math: 'Math', ela: 'Language Arts', hindi: 'Hindi' };

// Hindi's check-in (plan section 22). Hindi has its own levels, the same for every child whatever the school grade,
// so its ladders are walked as if every Hindi skill, and the child, were at the lowest grade: a walk starts at the
// first skill and climbs. Each track is a ladder of its own (ear, letters), placed separately. A track is walked
// once it has two skills built.
const HINDI_WALK_GRADE = 'PK' satisfies Grade;
const HINDI_WALK_FROM = 2;

// The grade a subject's ladders are walked at: the child's own, except Hindi (above).
export function walkGrade(subject: DiagnosticSubject, grade: Grade): Grade {
  return subject === 'hindi' ? HINDI_WALK_GRADE : grade;
}

// A subject's ladders, holding only the skills that are built. Reasoning is never checked. With the child's grade,
// each skill's top level is the one that child is asked (maxLevelFor), so a check-in never asks above it,
// and the walk stops at that grade (`askTo`; Hindi has no grades, so all of it is walked).
export function diagnosticLadders(subject: DiagnosticSubject, grade?: Grade, ladders: readonly Ladder[] = LADDERS): DiagnosticLadder[] {
  const ready = new Set(allGenerators().map((generator) => generator.skillId));
  // A skill that is only traced is never asked: a finished tracing is always right, so it tells nothing about what a
  // child knows. It is left off the walk, and so it is never placed past either: writing practice is always there.
  const rows = new Map(CATALOGUE.filter((skill) => !skill.retired && ready.has(skill.id) && !skill.itemTypes.every((type) => type === 'trace')).map((skill) => [skill.id, skill]));
  // A ladder with no skill built yet is left out. Saving a placement on it would say the child had
  // passed a ladder that does not exist yet, and its skills would be skipped when they arrive.
  return ladders
    .filter((ladder) => ladder.subject === subject)
    .map(
      (ladder): DiagnosticLadder => {
        const skills = ladder.skillIds.flatMap((id) => {
          const skill = rows.get(id);
          return skill ? [{ id, grade: subject === 'hindi' ? HINDI_WALK_GRADE : skill.grade, maxLevel: grade ? maxLevelFor(skill, grade) : skill.maxLevel }] : [];
        });
        const above = grade && subject !== 'hindi' ? skills.findIndex((skill) => !withinGrade(skill, grade)) : -1;
        return { id: ladder.id, skills, ...(subject === 'hindi' ? { walkFrom: HINDI_WALK_FROM } : {}), ...(above >= 0 ? { askTo: above } : {}) };
      },
    )
    .filter((ladder) => ladder.skills.length > 0);
}

// Whether the subject has any ladder to ask this child questions on.
export function hasWalk(subject: DiagnosticSubject, grade: Grade, ladders: readonly Ladder[] = LADDERS): boolean {
  return diagnosticLadders(subject, undefined, ladders).some((ladder) => shouldWalk(ladder, walkGrade(subject, grade)));
}

// What the Hindi page offers a child about the Hindi check-in today (plan section 22):
// 'new': Hindi is on, there is something to walk and the child has no Hindi check-in record: offer the check-in, and
// "Start from the beginning", which saves a record without walking (startFromBeginning).
// 'unfinished': a check-in was begun and not finished, and no sitting was held today: offer to carry on.
// 'none': nothing to offer. Hindi off, nothing built to walk, a finished record, or a sitting already held today.
export type HindiCheckIn = 'none' | 'new' | 'unfinished';
export function hindiCheckIn(child: Pick<Child, 'grade' | 'settings'>, progress: DiagnosticProgress | null, today: string, ladders: readonly Ladder[] = LADDERS): HindiCheckIn {
  if (!child.settings.hindi || !hasWalk('hindi', child.grade, ladders)) return 'none';
  if (progress === null) return 'new';
  if (progress.done || progress.lastSittingDay === today) return 'none';
  return 'unfinished';
}

// "Start from the beginning": the Hindi check-in record of a child who skips the walk. It is finished, places the
// child nowhere, and so Hindi starts at the first skill of each track. A check-in already begun keeps what it settled.
export function startFromBeginning(childId: string, progress: DiagnosticProgress | null, nowIso: string): DiagnosticProgress {
  return { ...(progress ?? newProgress(childId, 'hindi', nowIso)), done: true, updatedAt: nowIso };
}

// The latest placement on each ladder. null means the child passed the whole ladder.
export function latestPlacements(results: readonly DiagnosticResult[]): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const result of results.slice().sort((a, b) => a.takenAt.localeCompare(b.takenAt))) out[result.ladderId] = result.placementSkillId;
  return out;
}

export type BothProgress = Readonly<Record<SchoolSubject, DiagnosticProgress | null>>;

// A child who has never opened the math check-in starts with it (plan section 7, Short sittings).
export function isFirstVisit(grade: Grade, progress: BothProgress): boolean {
  return progress.math === null && hasWalk('math', grade);
}

// The check-in home offers today, if any: at most one sitting per local day, swapping between
// math and Language Arts, until every walked ladder is placed.
export function checkInToday(grade: Grade, progress: BothProgress, today: string): SchoolSubject | null {
  const open = CHECK_IN_SUBJECTS.filter((subject) => hasWalk(subject, grade) && progress[subject]?.done !== true);
  if (open.length === 0) return null;
  if (CHECK_IN_SUBJECTS.some((subject) => progress[subject]?.lastSittingDay === today)) return null;
  // The subject with fewer sittings so far goes next. Math goes first.
  return open.slice().sort((a, b) => (progress[a]?.sittings ?? 0) - (progress[b]?.sittings ?? 0))[0] ?? null;
}

export interface Settled {
  results: DiagnosticResult[];
  states: SkillState[]; // skills placed out
}

// What to save when an answer finishes a ladder: its placement, and the skills below it placed out at 80.
// When the answer finishes the whole subject, the ladders that are never walked get their placement too.
export function settle(input: {
  child: Child;
  subject: DiagnosticSubject;
  before: DiagnosticProgress;
  after: DiagnosticProgress;
  ladders: readonly DiagnosticLadder[];
  states: readonly SkillState[];
  nowIso: string;
}): Settled {
  const { child, subject, before, after, ladders, nowIso } = input;
  const out: Settled = { results: [], states: [] };
  let states = input.states.slice();
  for (const placement of placementsOf(after, ladders, walkGrade(subject, child.grade))) {
    const ladder = ladders.find((candidate) => candidate.id === placement.ladderId);
    if (!ladder) continue;
    const newlyDone = placement.walked ? before.ladders[ladder.id]?.done !== true : after.done && !before.done;
    if (!newlyDone) continue;
    // Hindi's ladders are still being built. "Passed it all" is not saved as a placement there: it would say the
    // child had passed levels that do not exist yet. The skills passed are still placed out below, and with no
    // placement saved the next skill built on the track is the one offered.
    const keep = subject !== 'hindi' || placement.placementSkillId !== null;
    if (keep) out.results.push({
      id: newId(),
      childId: child.id,
      subject,
      ladderId: ladder.id,
      placementSkillId: placement.placementSkillId,
      estimateGrade: placement.estimateGrade,
      estimateFraction: placement.estimateFraction,
      takenAt: nowIso,
    });
    const placed = applyPlacement(states, ladder, placement.placementSkillId, child.id, nowIso);
    out.states.push(...placed);
    states = [...states.filter((state) => !placed.some((changed) => changed.skillId === state.skillId)), ...placed];
  }
  return out;
}

// Catalogue growth (plan section 7): a skill that now sits below a saved placement on its ladder,
// and has no saved state, is placed out at 80. A skill the child has already touched is left alone.
export function growthStates(child: Child, results: readonly DiagnosticResult[], states: readonly SkillState[], nowIso: string): SkillState[] {
  const have = new Set(states.map((state) => state.skillId));
  const placements = latestPlacements(results);
  const out: SkillState[] = [];
  for (const subject of CHECK_IN_SUBJECTS) {
    for (const ladder of diagnosticLadders(subject)) {
      if (!(ladder.id in placements)) continue;
      const placement = placements[ladder.id] ?? null;
      const at = placement === null ? ladder.skills.length : ladder.skills.findIndex((skill) => skill.id === placement);
      // A placement that is no longer on the ladder places nothing out.
      if (at === -1) continue;
      const missing = ladder.skills.slice(0, at).filter((skill) => !have.has(skill.id));
      out.push(...applyPlacement([], { id: ladder.id, skills: missing }, null, child.id, nowIso));
    }
  }
  return out;
}

// Runs the growth step once after the catalogue has grown, then notes the new version on the device.
export async function runCatalogueGrowth(repo: Repo, catalogueVersion: number, nowIso: string): Promise<number> {
  const device = await repo.getDeviceState();
  if (device.catalogueVersion >= catalogueVersion) return 0;
  let placedOut = 0;
  for (const child of await repo.listChildren()) {
    const grown = growthStates(child, await repo.listDiagnostics(child.id), await repo.getSkillStates(child.id), nowIso);
    for (const state of grown) await repo.saveSkillState(state);
    placedOut += grown.length;
  }
  await repo.updateDeviceState({ catalogueVersion });
  return placedOut;
}
