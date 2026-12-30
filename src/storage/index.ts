import type { LoggedError } from '../lib/errorLog';
import { now, nowIso } from '../lib/clock';
import { connectErrorLog, logError, recentErrors } from '../lib/errorLog';
import type { Backend } from './backend';
import { memoryBackend } from './backend';
import { idbBackend, openSproutDb } from './idbRepo';
import { reportsOf } from './errorReport';
import type { DataApi } from './online';
import { ServerError, httpDataApi, trackedBackend } from './online';
import type { Repo } from './repo';
import { makeRepo } from './repoCore';
import { explainFailures } from './saveFailure';
import type { RefusedRecord, SyncOutcome, SyncResult, Syncer } from './sync';
import { makeSyncer } from './sync';

// The one Repo the app uses. The device keeps a copy of the family's records, so the app opens
// and works with no internet. The server holds the main copy: every change is noted in the
// device's outbox and sent at once, or when the internet is back. See online.ts and sync.ts.

export interface OpenRepo {
  repo: Repo;
  saved: boolean; // false means nothing can be kept on this device between visits
}

interface Opened extends OpenRepo {
  syncer: Syncer | null; // null in unit tests that run with no server
  api: DataApi | null;
}

let opened: Promise<Opened> | null = null;
// Unit tests have no server. A test that wants one passes a stand-in here, with the device database to use.
let testApi: DataApi | null = null;
let testDevice: Backend | null = null;
// Told after every run: the app shows whether the device is in step with the server.
let onResult: ((result: SyncResult) => void) | null = null;
export function watchSync(listener: ((result: SyncResult) => void) | null): void {
  onResult = listener;
}
let lastOutcome: SyncOutcome | null = null;
function tell(result: SyncResult): void {
  lastOutcome = result.outcome;
  if (result.outcome === 'done') void sendErrors();
  onResult?.(result);
}

// Two copies of the app open at once, when one of them brings a newer database: `blocked` on the one that waits,
// `wanted` on the one that must let go. App.tsx says so on screen, or loads the page again.
export type DbNews = 'blocked' | 'open' | 'wanted';
let dbNews: DbNews | null = null;
let onDbNews: ((news: DbNews) => void) | null = null;
function newsOfDb(news: DbNews): void {
  dbNews = news;
  onDbNews?.(news);
}
export function watchDb(listener: ((news: DbNews) => void) | null): void {
  onDbNews = listener;
  if (listener && dbNews) listener(dbNews);
}

// A change is sent a moment after it is made, so several changes made together go in one request.
export const SEND_AFTER_MS = 300;
let sendTimer: ReturnType<typeof setTimeout> | null = null;

function serverApi(): DataApi | null {
  if (import.meta.env.MODE === 'test') return testApi;
  return httpDataApi();
}

function open(): Promise<Opened> {
  opened ??= (async () => {
    let device: Backend;
    let saved = true;
    try {
      if (testDevice) device = testDevice;
      else {
        if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is not available');
        const openDb = (): ReturnType<typeof openSproutDb> => openSproutDb(undefined, { blocked: () => newsOfDb('blocked'), wanted: () => newsOfDb('wanted') });
        const db = await openDb();
        if (dbNews === 'blocked') newsOfDb('open');
        device = explainFailures(idbBackend(db, openDb));
      }
    } catch (error) {
      logError(error);
      device = memoryBackend();
      saved = false;
    }
    const tracked = trackedBackend(device);
    const repo = makeRepo(tracked);
    const api = serverApi();
    const syncer = api ? makeSyncer(repo, tracked, api) : null;
    if (syncer) {
      tracked.onChange(() => {
        if (sendTimer) clearTimeout(sendTimer);
        sendTimer = setTimeout(() => {
          sendTimer = null;
          void syncer.send().then(tell);
        }, SEND_AFTER_MS);
      });
    }
    return { repo, saved, syncer, api };
  })();
  return opened;
}

export function openRepo(): Promise<OpenRepo> {
  return open();
}

// For tests: use this repo, or pass null to open afresh.
export function setRepoForTests(repo: Repo | null, saved = true): void {
  opened = repo ? Promise.resolve({ repo, saved, syncer: null, api: null }) : null;
}

// For tests: the app talks to this stand-in for the server. Pass null for none. Opens afresh.
export function setDataApiForTests(api: DataApi | null, device: Backend | null = null): void {
  testApi = api;
  testDevice = device;
  opened = null;
  if (sendTimer) clearTimeout(sendTimer);
  sendTimer = null;
  lastOutcome = null;
  behindSince = null;
  if (reportTimer) clearTimeout(reportTimer);
  reportTimer = null;
  reportedAt = Number.NEGATIVE_INFINITY;
  reportsOff = false;
  sentUpTo = null;
}

const NOTHING: SyncResult = { outcome: 'done', changed: false, sent: 0 };

// Fetches what other devices have saved, then sends what this device has waiting.
export async function syncFamily(): Promise<SyncResult> {
  const { syncer } = await open();
  if (!syncer) return NOTHING;
  const result = await syncer.run();
  tell(result);
  return result;
}

// Whether this device may keep choices it makes from its own copy, such as today's plan (childDay.ts): only once
// the server's records have been merged in since the app opened. A device that was put away for days holds an old
// copy until then: the plan it chose from it at launch (skills mastered since taken for new ones, Dec 5, 2026) was
// kept all day on every device. Before that, and with no internet, its plan is shown but not kept. A device with no
// server (unit tests) is always in step.
export async function inStepWithServer(): Promise<boolean> {
  const { syncer } = await open();
  return !syncer || syncer.fetched();
}

// How many records on this device are still waiting to be sent.
export async function waitingToSend(): Promise<number> {
  const { syncer } = await open();
  return syncer ? syncer.waiting() : 0;
}

// What this device has not been able to save online: records the server would not take, and since when anything has been
// waiting (or the fetching failing) with the server there to answer. Having no internet is not trouble: it says so itself.
export interface Unsent {
  refused: RefusedRecord[];
  since: string | null;
}
let behindSince: string | null = null;
export async function unsent(): Promise<Unsent> {
  const { syncer } = await open();
  if (!syncer) return { refused: [], since: null };
  const refused = syncer.refused();
  const waiting = (await syncer.waiting()) - refused.length;
  if (lastOutcome === 'offline' || (waiting <= 0 && lastOutcome !== 'failed')) behindSince = null;
  else behindSince ??= nowIso();
  return { refused, since: behindSince };
}

// The latest errors go up to the server a moment after they happen, and after a run that went well, so they are not
// lost with a device that cannot save (errorReport.ts). It never makes an error of its own: that would never end.
const REPORT_AFTER_MS = 5_000;
export const REPORT_GAP_MS = 5 * 60_000;
let reportTimer: ReturnType<typeof setTimeout> | null = null;
let reportedAt = Number.NEGATIVE_INFINITY; // when, on this page
let reportsOff = false; // the server would not take them: an older one, until the app opens again
let reporting = false;
let sentUpTo: string | null = null; // the latest error sent from this page, when the device could not keep it
export async function sendErrors(): Promise<void> {
  if (reporting || reportsOff || recentErrors().length === 0 || now().getTime() - reportedAt < REPORT_GAP_MS) return;
  reporting = true;
  try {
    const { repo, api } = await open();
    if (!api) return;
    const kept = await repo.getDeviceState().then((device) => device.errorsSentAt, () => null);
    const after = [kept, sentUpTo].filter((each): each is string => each !== null).sort().at(-1) ?? null;
    const errors = recentErrors();
    const names = await repo.listChildren().then((children) => children.map((child) => child.name), () => null);
    const reports = reportsOf(errors, after, names);
    const latest = reports.at(-1)?.at;
    if (latest === undefined) return;
    reportedAt = now().getTime();
    await api.report(__BUILD_ID__, reports);
    if (names === null) return; // the others wait until the names can be read
    sentUpTo = latest;
    await repo.updateDeviceState({ errorsSentAt: latest });
  } catch (error) {
    if (error instanceof ServerError && error.status !== 401) reportsOff = true;
  } finally {
    reporting = false;
  }
}
function reportSoon(): void {
  if (!serverApi()) return;
  reportTimer ??= setTimeout(() => {
    reportTimer = null;
    void sendErrors();
  }, REPORT_AFTER_MS);
}

// Asks the browser not to clear saved data, once, and remembers the answer.
export async function requestPersistence(repo: Repo): Promise<void> {
  const device = await repo.getDeviceState();
  if (device.persistGranted !== null) return;
  let granted: boolean | null = null;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
      granted = await navigator.storage.persist();
    }
  } catch (error) {
    logError(error);
  }
  if (granted === null) return; // not supported here: ask again another time
  await repo.updateDeviceState({ persistGranted: granted });
}

// Keeps the last 20 errors in the device record, for the parent data screen.
export async function keepErrorsInDeviceRecord(repo: Repo): Promise<void> {
  let saving = false;
  let waiting: LoggedError[] | null = null;
  const save = (list: LoggedError[]): void => {
    if (saving) {
      waiting = list; // an error raised while saving: save it straight after
      return;
    }
    saving = true;
    void (async () => {
      try {
        await repo.updateDeviceState({ errors: list });
      } catch {
        // Storage itself is failing. The list stays in memory.
      } finally {
        saving = false;
        if (waiting) {
          const next = waiting;
          waiting = null;
          save(next);
        }
      }
    })();
  };
  let saved: LoggedError[] = [];
  try {
    saved = (await repo.getDeviceState()).errors;
  } catch {
    // Start with an empty list.
  }
  connectErrorLog(saved, (list) => {
    save(list);
    reportSoon();
  });
}
