import { useSyncExternalStore } from 'react';
import { now } from '../lib/clock';
import { logError } from '../lib/errorLog';
import { openRepo } from '../storage/index';
import { OfflineError, ServerError } from '../storage/online';
import type { Child, PhotoPage, PrintedSheet } from '../storage/schema';
import { markPhotoApi, nextPollMs, photoTiming } from './markPhotoApi';
import type { Marking } from './paperMarking';
import { markFromPhoto, photoResultSchema } from './photoMarking';
import { autoMark, implausible, isPhoto, legacyEntry, mergedReadings, pendingEntries, readEnough } from './photoPages';
import { requestSkills } from './planSheet';
import type { Sheet } from './worksheet';
import { buildSheet } from './worksheet';

// The one reader of a printed sheet's photos (the owner's ask of Dec 4, 2026: "Show progress of the sheets being
// read here and marking results", on the worksheets page). Each unmarked sheet with photos is followed here, once,
// whatever page is open: this asks the server about the photos being read, keeps each reading on the printed sheet,
// and marks the sheet when it is time (`readEnough` with the pages known, `autoMark` without). The marking page, the
// worksheets page and the grown-ups' frame all `follow` the same sheets and read the same state, so two pages can
// never save over each other or mark a sheet twice: there is one copy of the sheet in memory, its changes take turns,
// and one marking at a time (the Repo refuses a sheet already marked, and a sheet found marked is taken as it is).
// The photos themselves, and their going up, stay with the marking page; it tells this of photos not settled (`hold`).

export interface Reading {
  record: PrintedSheet; // the printed sheet as kept, with its photos' jobs and readings
  asleep: boolean; // the oldest photo has waited a minute: the marking computer is asleep
  offline: boolean;
  countdown: number | null; // seconds until a sheet with no page layout marks itself
  marking: boolean;
  error: string | null;
  marked: Marking | null; // set when this marked the sheet from its photos
}

interface Followed {
  child: Child;
  sheet: Sheet;
  state: Reading;
  hold: boolean; // the marking page has a photo being got ready or sent, or one that could not be sent
  turn: Promise<unknown>; // changes to the kept sheet take turns
  timer: ReturnType<typeof setTimeout> | null;
  running: boolean;
  again: boolean; // something changed while a look was running: look again straight after
  waitKey: string | null; // the photos the countdown is for
  left: number; // milliseconds of it left
  statuses: string; // what the server last said of the photos asked about
  quietSince: number; // when that last changed, or a grown-up last came to look
}

const followed = new Map<string, Followed>();
const listeners = new Set<() => void>();
let version = 0;

function tell(): void {
  version += 1;
  for (const listener of [...listeners]) listener();
}
const set = (entry: Followed, change: Partial<Reading>): void => {
  entry.state = { ...entry.state, ...change };
  tell();
};

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
// The grown-ups' pages open now. A child on their own screens is asked about far less often.
let watchers = 0;
function lookAgain(): void {
  for (const entry of followed.values()) {
    if (entry.state.record.markedAt !== null) continue;
    entry.quietSince = now().getTime();
    kick(entry);
  }
}

// A grown-ups page is open until the function given back is called.
export function watchReading(): () => void {
  watchers += 1;
  if (watchers === 1) lookAgain();
  return () => {
    watchers = Math.max(0, watchers - 1);
  };
}

// Nothing is asked while the app is off the screen; back on it, everything is looked at again at once.
const offScreen = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';
if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    if (!offScreen()) lookAgain();
  });

export const readingOf = (sheetId: string): Reading | null => followed.get(sheetId)?.state ?? null;

// Re-draws when any followed sheet changes. Read each sheet's state with `readingOf`.
export function useSheetReading(): number {
  return useSyncExternalStore(
    subscribe,
    () => version,
    () => version,
  );
}

// The sheet as this knows it when that is newer than the copy a page read from the Repo.
export function liveSheet(sheet: PrintedSheet): PrintedSheet {
  const mine = readingOf(sheet.id)?.record;
  if (!mine || mine.round < sheet.round || (mine.round === sheet.round && mine.updatedAt < sheet.updatedAt)) return sheet;
  return mine;
}

const fresh = (record: PrintedSheet): Reading => ({ record, asleep: false, offline: false, countdown: null, marking: false, error: null, marked: null });

// Starts following a sheet (or carries on). A copy from the Repo replaces the one held when it is of a later round
// (its marking was undone, here or on another device), or is marked while the one held is not.
export function follow(child: Child, record: PrintedSheet): void {
  const known = followed.get(record.id);
  if (known) {
    known.child = child;
    const mine = known.state.record;
    if (record.round > mine.round || (record.round === mine.round && record.markedAt !== null && mine.markedAt === null)) adopt(record);
    else {
      known.quietSince = now().getTime();
      kick(known);
    }
    return;
  }
  const entry: Followed = { child, sheet: buildSheet(requestSkills(record.request), [], record.request), state: fresh(record), hold: false, turn: Promise.resolve(), timer: null, running: false, again: false, waitKey: null, left: 0, statuses: '', quietSince: now().getTime() };
  followed.set(record.id, entry);
  // A job of the whole sheet sent before Dec 4, 2026 is followed like any photo.
  const old = legacyEntry(record);
  if (old && record.photoPages.length === 0 && record.markedAt === null) void changeEntries(record.id, () => [old]);
  else kick(entry);
}

// Every unmarked sheet of the child that has photos: followed.
export function followAll(child: Child, sheets: readonly PrintedSheet[]): void {
  for (const sheet of sheets) {
    if (followed.has(sheet.id) || (sheet.markedAt === null && (sheet.photoPages.length > 0 || sheet.photoJob !== null))) follow(child, sheet);
  }
}

// The sheet was changed elsewhere (marked by tapping, its marking undone): this copy is the one to go on from.
export function adopt(record: PrintedSheet): void {
  const entry = followed.get(record.id);
  if (!entry) return;
  entry.waitKey = null;
  entry.state = fresh(record);
  tell();
  kick(entry);
}

// The marking page says whether it has photos not settled yet. While it has, nothing marks.
export function setHold(sheetId: string, hold: boolean): void {
  const entry = followed.get(sheetId);
  if (!entry || entry.hold === hold) return;
  entry.hold = hold;
  kick(entry);
}

// Changes the photos' jobs on the printed sheet, worked out from the newest copy, and keeps it. One at a time.
export function changeEntries(sheetId: string, change: (entries: PhotoPage[]) => PhotoPage[]): Promise<PrintedSheet | null> {
  const entry = followed.get(sheetId);
  if (!entry) return Promise.resolve(null);
  const work = async (): Promise<PrintedSheet | null> => {
    if (followed.get(sheetId) !== entry || entry.state.record.markedAt !== null) return entry.state.record;
    const next: PrintedSheet = { ...entry.state.record, photoPages: change(entry.state.record.photoPages), photoJob: null, updatedAt: now().toISOString() };
    set(entry, { record: next });
    try {
      const { repo } = await openRepo();
      await repo.savePrintedSheet(next);
    } catch (problem) {
      logError(problem);
      if (followed.get(sheetId) === entry) set(entry, { error: 'This iPad could not note the photos sent. Stay on this page until the marks arrive.' });
    }
    kick(entry);
    return next;
  };
  const next = entry.turn.then(work, work);
  entry.turn = next.catch(() => undefined);
  return next;
}

// Marks the sheet from every photo read so far. False when it could not be saved.
async function markNow(entry: Followed): Promise<boolean> {
  const id = entry.state.record.id;
  set(entry, { marking: true });
  try {
    const { repo } = await openRepo();
    const saved = (await repo.listPrintedSheets(entry.child.id)).find((each) => each.id === id);
    if (followed.get(id) !== entry) return true;
    if (saved && (saved.markedAt !== null || saved.round > entry.state.record.round)) {
      // Marked already (by tapping, or on another device), or its marking undone since: taken as it is.
      set(entry, { ...fresh(saved) });
      return true;
    }
    const printed = { ...(saved ?? entry.state.record), photoPages: entry.state.record.photoPages, photoJob: null };
    const result = markFromPhoto({ child: entry.child, printed, built: entry.sheet, states: await repo.getSkillStates(entry.child.id), readings: mergedReadings(printed.photoPages), at: now() });
    if (result.attempts.length === 0) {
      // Not one answer could be read: the sheet stays not marked, and this does not try again by itself.
      if (followed.get(id) === entry) set(entry, { marking: false, countdown: null, error: 'No answer could be read from the photos. Take them again, or mark the sheet by tapping.' });
      return true;
    }
    await repo.saveMarking(result);
    if (followed.get(id) === entry) set(entry, { ...fresh(result.sheet), marked: result });
    return true;
  } catch (problem) {
    logError(problem);
    if (followed.get(id) === entry) set(entry, { marking: false, error: 'The marks from the photos could not be saved. Trying again.' });
    return false;
  }
}

function kick(entry: Followed): void {
  if (entry.running) {
    entry.again = true;
    return;
  }
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = null;
  // Not in the middle of whatever asked (a page being drawn): straight after it.
  entry.running = true;
  queueMicrotask(() => void look(entry, 0));
}

// One look: asks about the photos being read, a few at a time (the oldest first: they are read in that order), keeps
// each reading as it arrives, marks the sheet when it is time, and says when to look next. `waited` is how long the
// timer that started this look ran, taken off the countdown.
async function look(entry: Followed, waited: number): Promise<void> {
  const id = entry.state.record.id;
  const mine = (): boolean => followed.get(id) === entry;
  entry.running = true;
  entry.again = false;
  let wait: number | null = null;
  try {
    if (entry.state.record.markedAt !== null) return;
    let offline = false;
    const said: string[] = [];
    for (const [place, photo] of pendingEntries(entry.state.record.photoPages).slice(0, 3).entries()) {
      let readings: Record<string, string> | null = null;
      let failed = false;
      try {
        const state = await markPhotoApi().check(photo.job);
        if (!mine()) return;
        said.push(`${photo.job}:${state.status}`);
        if (state.status === 'done') {
          const read = photoResultSchema.safeParse(state.result);
          if (read.success) readings = read.data.readings;
          else failed = true;
        } else if (state.status === 'failed') failed = true;
        else if (place === 0) {
          // The oldest photo still waiting a minute: the marking computer is asleep.
          const since = Date.parse(state.created);
          const asleep = state.status === 'waiting' && !Number.isNaN(since) && now().getTime() - since >= photoTiming().asleepMs;
          if (asleep !== entry.state.asleep) set(entry, { asleep });
        }
      } catch (problem) {
        if (!mine()) return;
        if (problem instanceof ServerError && problem.status === 404) failed = true;
        else {
          if (!(problem instanceof OfflineError)) logError(problem);
          offline = true;
          break;
        }
      }
      if (readings !== null || failed) {
        const found = { ...photo, readings, failed };
        // Readings that cannot be believed (answers for nearly every question of a long sheet on one photo, or two
        // photos at odds) are never kept: each such photo shows as could not be read.
        await changeEntriesNow(entry, (all) => {
          const next = all.map((each) => (each.job === photo.job ? found : each));
          const doubted = implausible(next, entry.sheet);
          return doubted.size === 0 ? next : next.map((each) => (doubted.has(each.slot) ? { ...each, readings: null, failed: true } : each));
        });
        if (!mine()) return;
      }
    }
    if (offline !== entry.state.offline) set(entry, { offline });
    if (!offline && said.join() !== entry.statuses) {
      entry.statuses = said.join();
      entry.quietSince = now().getTime();
    }
    const nextLook = (): number => nextPollMs(now().getTime() - entry.quietSince, watchers > 0);
    const record = entry.state.record;
    if (record.markedAt !== null) return;
    const pending = pendingEntries(record.photoPages).length > 0;
    // A sheet printed without page marks is never marked from its photos: its readings set the switches on the
    // marking page, and the grown-up checks them and saves.
    if (record.paperLayout === null) {
      if (entry.state.countdown !== null) set(entry, { countdown: null });
      if (pending) wait = nextLook();
      return;
    }
    // Never while the marking page holds: a photo is on its way, or a grown-up is settling a "Check these" card.
    if (!entry.hold && readEnough(record.photoPages, entry.sheet, record.pageLayout)) {
      if (!(await markNow(entry))) wait = photoTiming().pollMs;
      return;
    }
    const auto = autoMark(record.photoPages, entry.sheet, record.pageLayout, entry.hold);
    // The wait is for these photos: one added, taken again or removed starts it afresh.
    const key = auto === 'wait' ? record.photoPages.map((photo) => photo.job).join(',') : null;
    if (key !== entry.waitKey) {
      entry.waitKey = key;
      entry.left = photoTiming().autoMarkMs;
    } else if (key !== null) entry.left -= waited;
    if (auto === 'now' || (auto === 'wait' && entry.left <= 0)) {
      if (entry.state.countdown !== null) set(entry, { countdown: null });
      if (!(await markNow(entry))) wait = photoTiming().pollMs;
      return;
    }
    const countdown = auto === 'wait' ? Math.ceil(entry.left / 1000) : null;
    if (countdown !== entry.state.countdown) set(entry, { countdown });
    if (auto === 'wait') wait = Math.min(1000, entry.left);
    else if (pending) wait = nextLook();
  } finally {
    entry.running = false;
    if (mine()) {
      if (entry.again) kick(entry);
      else if (wait !== null && !offScreen()) {
        const ms = wait;
        entry.timer = setTimeout(() => {
          entry.timer = null;
          if (!entry.running) void look(entry, ms);
        }, ms);
      }
    }
  }
}

// A change made from inside a look: in its turn like any other, without starting another look.
async function changeEntriesNow(entry: Followed, change: (entries: PhotoPage[]) => PhotoPage[]): Promise<void> {
  await changeEntries(entry.state.record.id, change);
  // The look goes on from the sheet as it is now: it needs no second look for its own change.
  entry.again = false;
}

// "Reading 7 of 13…" for the sheets among these whose photos are still being read, or null when none is.
export function readingLine(sheets: readonly PrintedSheet[]): string | null {
  let read = 0;
  let total = 0;
  for (const each of sheets) {
    const sheet = liveSheet(each);
    if (sheet.markedAt !== null || pendingEntries(sheet.photoPages).length === 0) continue;
    total += sheet.photoPages.filter(isPhoto).length;
    read += sheet.photoPages.filter((photo) => isPhoto(photo) && photo.readings !== null).length;
  }
  return total === 0 ? null : `Reading ${read} of ${total}…`;
}

// For tests: nothing is followed any more.
export function resetSheetReading(): void {
  for (const entry of followed.values()) if (entry.timer) clearTimeout(entry.timer);
  followed.clear();
  watchers = 0;
  version += 1;
}
