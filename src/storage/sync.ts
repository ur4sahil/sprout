import { logError } from '../lib/errorLog';
import { nowIso } from '../lib/clock';
import { EXPORT_FORMAT, EXPORT_VERSION } from './exportFile';
import type { DataApi, OutboxEntry, ServerRow, TrackedBackend } from './online';
import { MAX_CHANGES, OfflineError, outboxKey, SEND_BYTES, ServerError } from './online';
import type { ExportFile, Repo } from './repo';
import {
  attemptSchema,
  awardEarnedSchema,
  childSchema,
  dayPlanSchema,
  diagnosticProgressSchema,
  factStateSchema,
  diagnosticResultSchema,
  familySchema,
  flagSchema,
  planSchema,
  printedSheetSchema,
  sessionSchema,
  skillStateSchema,
} from './schema';

// Keeping this device and the server the same, record by record.
//
//   fetch  every record on the server is merged into the device with the rules a backup import
//          uses: the later copy of a record wins, answers are only ever added, and a score is
//          recounted from the joined answers. A record that fails its check is left out.
//   send   every record in the device's outbox goes to the server, as it is on the device now.
//
// One run fetches, then sends. It runs when the app opens, when it comes back to the front, on
// the picker and home, and straight after any change. With no internet nothing is lost: the
// outbox keeps what is waiting, and the next run sends it.

export type SyncOutcome = 'done' | 'offline' | 'signedOut' | 'failed';

export interface SyncResult {
  outcome: SyncOutcome;
  changed: boolean; // records from the server changed what is on this device
  sent: number; // records sent to the server
}

const SCHEMAS = {
  children: childSchema,
  skillStates: skillStateSchema,
  attempts: attemptSchema,
  sessions: sessionSchema,
  awards: awardEarnedSchema,
  plans: planSchema,
  diagnostics: diagnosticResultSchema,
  flags: flagSchema,
  diagnosticProgress: diagnosticProgressSchema,
  factStates: factStateSchema,
  printedSheets: printedSheetSchema,
  dayPlans: dayPlanSchema,
} as const;

// The server's rows, each as this build reads it, by outbox key. A row that does not pass its schema is left out and
// logged; a kind of record this build does not know is left out quietly.
export function readRows(rows: readonly ServerRow[]): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const row of rows) {
    if (row.store === 'family') {
      const family = familySchema.safeParse(row.value);
      if (family.success) out.set(outboxKey(row.store, row.key), family.data);
      continue;
    }
    if (!(row.store in SCHEMAS)) continue;
    const parsed = SCHEMAS[row.store as keyof typeof SCHEMAS].safeParse(row.value);
    if (parsed.success) out.set(outboxKey(row.store, row.key), parsed.data);
    else logError(new Error(`A ${row.store} record from the server could not be read (${row.key})`));
  }
  return out;
}

// The server's rows as an import file.
export async function fileFrom(rows: readonly ServerRow[], repo: Repo, copies: ReadonlyMap<string, unknown> = readRows(rows)): Promise<ExportFile> {
  const read = <K extends keyof typeof SCHEMAS>(store: K): ExportFile[K] => rows.filter((row) => row.store === store).flatMap((row) => copies.get(outboxKey(row.store, row.key)) ?? []) as ExportFile[K];
  const family = copies.get(outboxKey('family', 'family')) as ExportFile['family'] | undefined;
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: nowIso(),
    children: read('children'),
    skillStates: read('skillStates'),
    attempts: read('attempts'),
    sessions: read('sessions'),
    awards: read('awards'),
    plans: read('plans'),
    diagnostics: read('diagnostics'),
    flags: read('flags'),
    diagnosticProgress: read('diagnosticProgress'),
    factStates: read('factStates'),
    printedSheets: read('printedSheets'),
    dayPlans: read('dayPlans'),
    // With no family record on the server yet, the device's own stands.
    family: family ?? (await repo.getFamily()),
    quarantined: [],
  };
}

// A record the server would not take (too big, or a kind an older server does not know). It stays on the device with
// its note, and the rest is sent without it.
export interface RefusedRecord {
  store: string;
  key: string;
  name: string | null; // a printed sheet's title and day, for the grown-up
  chars: number;
  status: number;
}

export interface Syncer {
  run(): Promise<SyncResult>; // fetch, then send. A second call while one is running joins it
  send(): Promise<SyncResult>; // send only: used straight after a change
  waiting(): Promise<number>; // records not yet sent
  refused(): RefusedRecord[]; // records the server would not take, still on this device
  fetched(): boolean; // the server's records have been merged into this device at least once since this page opened
}

const encoder = new TextEncoder();

export function makeSyncer(repo: Repo, backend: TrackedBackend, api: DataApi): Syncer {
  let running: Promise<SyncResult> | null = null;
  let merged = false;

  // Merges the server's records in, and gives them back as this build read them.
  async function fetchAndMerge(): Promise<{ changed: boolean; copies: ReadonlyMap<string, unknown> }> {
    const rows = await api.load();
    const copies = readRows(rows);
    const file = await fileFrom(rows, repo, copies);
    backend.mergingFrom(copies);
    try {
      const report = await repo.importAll(file);
      return { changed: report.added + report.updated > 0, copies };
    } finally {
      backend.mergingFrom(null);
    }
  }

  // Records the server refused, by outbox key, with the mark they had: one that changes since is tried again, and all
  // of them are tried again the next time the app opens. Their notes are never cleared.
  const refused = new Map<string, RefusedRecord & { mark: number }>();
  const isRefused = (entry: OutboxEntry): boolean => refused.get(outboxKey(entry.store, entry.key))?.mark === entry.mark;

  // A request refused for each of many records is not about the records: stop, and try again at a later run.
  const MAX_REFUSALS = 20;
  let refusals = 0; // in this send

  interface Waiting {
    entry: OutboxEntry;
    value: unknown; // undefined: gone from the device, so removed on the server too
  }

  // Sends these together. When the server will not take the request (one record too big, or of a kind it does not
  // know, refuses everything beside it), sends each half alone, until the record at fault stands by itself.
  async function sendThese(batch: readonly Waiting[]): Promise<number> {
    if (batch.length === 0) return 0;
    const puts: ServerRow[] = batch.filter((each) => each.value !== undefined).map((each) => ({ store: each.entry.store, key: each.entry.key, value: each.value }));
    const removes = batch.filter((each) => each.value === undefined).map((each) => ({ store: each.entry.store, key: each.entry.key }));
    try {
      await api.save({ puts, removes });
    } catch (error) {
      if (!(error instanceof ServerError) || (error.status !== 413 && error.status !== 400)) throw error;
      const [first] = batch;
      if (batch.length > 1) {
        const half = Math.ceil(batch.length / 2);
        return (await sendThese(batch.slice(0, half))) + (await sendThese(batch.slice(half)));
      }
      if (!first) return 0;
      refusals += 1;
      if (refusals > MAX_REFUSALS) throw error;
      const { store, key, mark } = first.entry;
      const { title, day } = (store === 'printedSheets' ? (first.value ?? {}) : {}) as { title?: unknown; day?: unknown };
      const chars = first.value === undefined ? 0 : JSON.stringify(first.value).length;
      refused.set(outboxKey(store, key), { store, key, name: typeof title === 'string' && typeof day === 'string' ? `${title}, ${day}` : null, chars, status: error.status, mark });
      logError(new Error(`The server would not take a ${store} record (${key}, ${chars} characters, answer ${error.status}). It stays on this device.`));
      return 0;
    }
    await backend.sent(batch.map((each) => each.entry));
    for (const each of batch) refused.delete(outboxKey(each.entry.store, each.entry.key));
    return batch.length;
  }

  async function send(): Promise<number> {
    let sent = 0;
    refusals = 0;
    for (;;) {
      const entries = (await backend.waiting()).filter((entry) => !isRefused(entry));
      if (entries.length === 0) return sent;
      // As many as the server takes in one request, by count and by size.
      const batch: Waiting[] = [];
      let bytes = 0;
      for (const entry of entries.slice(0, MAX_CHANGES)) {
        // The record as it is on the device now. One that is gone is removed on the server too.
        const value = entry.removed ? undefined : await backend.get(entry.store, entry.key);
        const size = encoder.encode(JSON.stringify({ store: entry.store, key: entry.key, value })).length;
        if (batch.length > 0 && bytes + size > SEND_BYTES) break;
        batch.push({ entry, value });
        bytes += size;
      }
      sent += await sendThese(batch);
    }
  }

  async function once(): Promise<SyncResult> {
    let changed = false;
    let sent = 0;
    try {
      const fetched = await fetchAndMerge();
      changed = fetched.changed;
      merged = true;
      // A device joining online storage sends up what it holds that the server does not, once.
      if (!(await repo.getDeviceState()).movedOnline) {
        await backend.noteEverything(fetched.copies);
        await repo.updateDeviceState({ movedOnline: true });
      }
      sent = await send();
      await repo.updateDeviceState({ lastSyncAt: nowIso() });
      return { outcome: 'done', changed, sent };
    } catch (error) {
      if (error instanceof OfflineError) return { outcome: 'offline', changed, sent };
      if (error instanceof ServerError && error.status === 401) return { outcome: 'signedOut', changed, sent };
      logError(error);
      return { outcome: 'failed', changed, sent };
    }
  }

  async function sendOnly(): Promise<SyncResult> {
    try {
      return { outcome: 'done', changed: false, sent: await send() };
    } catch (error) {
      if (error instanceof OfflineError) return { outcome: 'offline', changed: false, sent: 0 };
      if (error instanceof ServerError && error.status === 401) return { outcome: 'signedOut', changed: false, sent: 0 };
      logError(error);
      return { outcome: 'failed', changed: false, sent: 0 };
    }
  }

  // One job at a time: a send never runs in the middle of a fetch and merge.
  let last: Promise<unknown> = Promise.resolve();
  const queued = <T>(work: () => Promise<T>): Promise<T> => {
    const next = last.then(work, work);
    last = next.catch(() => undefined);
    return next;
  };

  return {
    run() {
      running ??= queued(once).finally(() => {
        running = null;
      });
      return running;
    },
    send: () => queued(sendOnly),
    async waiting() {
      return (await backend.waiting()).length;
    },
    refused: () => [...refused.values()].map(({ store, key, name, chars, status }) => ({ store, key, name, chars, status })),
    fetched: () => merged,
  };
}
