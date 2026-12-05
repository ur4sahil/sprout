import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { JobState, MarkPhotoApi } from '../../src/app/markPhotoApi';
import { setMarkPhotoApiForTests } from '../../src/app/markPhotoApi';
import { countedItems } from '../../src/app/paperMarking';
import type { PhotoJob } from '../../src/app/photoMarking';
import { UNCLEAR, markFromPhoto } from '../../src/app/photoMarking';
import { MAX_SHEET_PHOTOS, autoMark, checkAndSave, implausible, jobForSlot, mergedReadings, nextSlot, pageLayoutFor, pagesToRead, readEnough, unmarkedSheets } from '../../src/app/photoPages';
import { printedSheetFor, requestSkills } from '../../src/app/planSheet';
import type { SheetItem, SheetRequest } from '../../src/app/worksheet';
import { LETTERS, buildSheet } from '../../src/app/worksheet';
import { describeVisual } from '../../src/engine/describe';
import { recentErrors } from '../../src/lib/errorLog';
import { readingOf } from '../../src/app/sheetReading';
import { openRepo } from '../../src/storage/index';
import { OfflineError, ServerError } from '../../src/storage/online';
import type { Child, PageLayout, PhotoPage, PrintedSheet } from '../../src/storage/schema';
import { NOW, openApp, setUp } from './practiceHelpers';

// Photo marking page by page (the owner's choices of Dec 4, 2026): up to 30 photos, each sent on its own as soon as
// it is taken (camera one at a time, or several from the library), its job listing only its page's questions; a
// failed upload or reading loses only that page and is tried again from its tile; readings are kept as they arrive
// and the sheet is marked once every page is read.

const repo = async () => (await openRepo()).repo;
const built = (request: SheetRequest) => buildSheet(requestSkills(request), [], request);

// What a perfect reader reports for the questions of these small sheets.
function keyReading(item: SheetItem): string {
  const q = item.question;
  if (q.type === 'numberPad') return String(q.answer);
  if (q.type === 'choice') return item.form === 'circle' ? (LETTERS[q.answerIndex] ?? '') : describeVisual(q.options[q.answerIndex] ?? 'blank');
  throw new Error(`no reading written for ${q.type}`);
}

// ---- The rules, pure ----

const REQUEST: SheetRequest = { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 31, grade: '1' };
const SHEET = built(REQUEST);
const COUNTED = countedItems(SHEET);
// The four counted questions: two on page 1, none on page 2, two on page 3.
const PAGES = [1, 1, 3, 3];
const placesFor = (pages: readonly number[]): Record<string, number> => Object.fromEntries(COUNTED.map((item, i) => [`q${item.number}`, pages[i] ?? 1]));
const LAYOUT: PageLayout = { sheetPages: 3, questionPage: Object.fromEntries(COUNTED.map((item, i) => [String(item.number), PAGES[i] ?? 1])) };
const entry = (slot: number, change: Partial<PhotoPage> = {}): PhotoPage => ({ slot, page: slot, job: `job-${slot}`, sentAt: NOW.toISOString(), readings: null, failed: false, whole: false, ...change });

describe('where each question is printed', () => {
  it('the layout the server read back becomes the page of each counted question', () => {
    expect(COUNTED).toHaveLength(4);
    expect(pageLayoutFor(SHEET, { pages: 4, sheetPages: 3, places: { ...placesFor(PAGES), key: 4 } })).toEqual(LAYOUT);
    expect(pagesToRead(SHEET, LAYOUT)).toEqual([1, 3]);
  });

  it('is not used at all when a question is missing, or found on the key’s pages', () => {
    expect(pageLayoutFor(SHEET, null)).toBeNull();
    const missing = placesFor(PAGES);
    delete missing[`q${COUNTED[2]?.number}`];
    expect(pageLayoutFor(SHEET, { pages: 4, sheetPages: 3, places: missing })).toBeNull();
    expect(pageLayoutFor(SHEET, { pages: 4, sheetPages: 3, places: placesFor([1, 1, 3, 4]) })).toBeNull();
  });
});

describe('one job a page', () => {
  const record = printedSheetFor({ id: 'kid', grade: '1' } as Child, REQUEST, [], 'Worksheet');

  it('lists only the questions on its page, says which page, holds one photo and never an answer', () => {
    const job = jobForSlot(record, SHEET, LAYOUT, 3);
    expect(job).toMatchObject({ kind: 'sprout-sheet', version: 1, photos: 1, sheetPage: 3, sheetPages: 3 });
    expect(job?.questions.map((q) => q.number)).toEqual([COUNTED[2]?.number, COUNTED[3]?.number]);
    // The marking computer asks about every listed question on its one photo.
    expect(job?.questions.every((q) => q.page === null)).toBe(true);
    expect(JSON.stringify(job)).not.toMatch(/"answer/);
  });

  it('a page with nothing to mark has no job; without the pages known, every counted question is listed', () => {
    expect(jobForSlot(record, SHEET, LAYOUT, 2)).toBeNull();
    const all = jobForSlot(record, SHEET, null, 5);
    expect(all).toMatchObject({ photos: 1, sheetPage: null, sheetPages: null });
    expect(all?.questions.map((q) => q.number)).toEqual(COUNTED.map((item) => item.number));
  });
});

describe('which page a photo is', () => {
  it('follows the order taken: the first page without a photo after the last one added, then from the start', () => {
    expect(nextSlot(new Set(), null, 16)).toBe(1);
    expect(nextSlot(new Set([1, 2, 3]), 3, 16)).toBe(4);
    // Page 5 taken again after page 9: the next one is page 10, not page 6.
    expect(nextSlot(new Set([1, 2, 3, 4, 5, 6, 7, 8, 9]), 5, 16)).toBe(10);
    expect(nextSlot(new Set([2, 3, 16]), 16, 16)).toBe(1);
    expect(nextSlot(new Set(Array.from({ length: 16 }, (_, i) => i + 1)), 16, 16)).toBeNull();
  });

  it('without the pages known, at most 30 photos', () => {
    expect(MAX_SHEET_PHOTOS).toBe(30);
    const thirty = new Set(Array.from({ length: 30 }, (_, i) => i + 1));
    expect(nextSlot(thirty, 30, null)).toBeNull();
    expect(nextSlot(new Set([1, 2]), 2, null)).toBe(3);
  });
});

describe('putting the pages’ readings together', () => {
  it('a clear reading wins; two different ones or only "unclear" are unclear; unread is left out', () => {
    const merged = mergedReadings([entry(1, { readings: { '1': '7', '2': UNCLEAR, '3': '4' } }), entry(2, { readings: { '2': '9', '3': '5' } }), entry(3)]);
    expect(merged).toEqual({ '1': '7', '2': '9', '3': UNCLEAR });
    expect(mergedReadings([entry(1, { readings: { '4': UNCLEAR } })])).toEqual({ '4': UNCLEAR });
  });

  it('the sheet is read when every page with questions is; a whole-sheet job from before counts for all', () => {
    expect(readEnough([entry(1, { readings: {} })], SHEET, LAYOUT)).toBe(false);
    expect(readEnough([entry(1, { readings: {} }), entry(3, { failed: true })], SHEET, LAYOUT)).toBe(false);
    expect(readEnough([entry(1, { readings: {} }), entry(3, { readings: {} })], SHEET, LAYOUT)).toBe(true);
    expect(readEnough([entry(1, { page: null, readings: {} })], SHEET, null)).toBe(false);
    expect(readEnough([entry(1, { page: null, whole: true, readings: {} })], SHEET, null)).toBe(true);
  });
});

describe('a sheet with no page layout marks itself', () => {
  const loose = (slot: number, change: Partial<PhotoPage> = {}): PhotoPage => entry(slot, { page: null, ...change });
  const all = Object.fromEntries(COUNTED.map((item) => [String(item.number), '1']));
  const some = { [String(COUNTED[0]?.number)]: '1', [String(COUNTED[1]?.number)]: UNCLEAR };

  it('at once when every counted question has a clear reading, after a wait when some have none', () => {
    expect(autoMark([loose(1, { readings: all })], SHEET, null, false)).toBe('now');
    expect(autoMark([loose(1, { readings: some })], SHEET, null, false)).toBe('wait');
    // "unclear" is what a question that is not on the photo comes back as: it is not a reading.
    expect(autoMark([loose(1, { readings: { ...all, [String(COUNTED[3]?.number)]: UNCLEAR } })], SHEET, null, false)).toBe('wait');
    // Two photos that disagree leave the question unclear.
    expect(autoMark([loose(1, { readings: all }), loose(2, { readings: { [String(COUNTED[0]?.number)]: '2' } })], SHEET, null, false)).toBe('wait');
    expect(autoMark([loose(1, { readings: some }), loose(2, { readings: all })], SHEET, null, false)).toBe('now');
  });

  it('never while a photo is going up, being read or failed, with no photo read, or when the pages are known', () => {
    expect(autoMark([], SHEET, null, false)).toBe('no');
    expect(autoMark([loose(1, { readings: all })], SHEET, null, true)).toBe('no');
    expect(autoMark([loose(1, { readings: all }), loose(2)], SHEET, null, false)).toBe('no');
    expect(autoMark([loose(1, { readings: all }), loose(2, { failed: true })], SHEET, null, false)).toBe('no');
    expect(autoMark([loose(1, { readings: some }), loose(2, { failed: true })], SHEET, null, false)).toBe('no');
    expect(autoMark([entry(1, { readings: all }), entry(3, { readings: all })], SHEET, LAYOUT, false)).toBe('no');
    // A whole-sheet job from before is marked by the old rule.
    expect(autoMark([loose(1, { whole: true, readings: all })], SHEET, null, false)).toBe('no');
  });
});

describe('the sheets still to mark', () => {
  it('are the unmarked ones, newest first', () => {
    const kid = { id: 'kid', grade: '1' } as Child;
    const at = (iso: string, change: Partial<PrintedSheet> = {}): PrintedSheet => ({ ...printedSheetFor(kid, REQUEST, [], 'Worksheet'), createdAt: iso, ...change });
    const old = at('2026-03-01T10:00:00.000Z');
    const newer = at('2026-03-05T10:00:00.000Z');
    const marked = at('2026-03-08T10:00:00.000Z', { markedAt: '2026-03-08T12:00:00.000Z' });
    expect(unmarkedSheets([old, marked, newer]).map((sheet) => sheet.id)).toEqual([newer.id, old.id]);
    expect(unmarkedSheets([marked])).toEqual([]);
  });
});

// ---- The marking page, with a stand-in for the server ----

interface FakeApi extends MarkPhotoApi {
  sent: { job: PhotoJob; photos: string[] }[];
  answers: Map<string, JobState>; // by job id; a job not here is waiting
  failSends: number; // the next sends that fail as offline
  checks: number;
}

function fakeApi(): FakeApi {
  const api: FakeApi = {
    sent: [],
    answers: new Map(),
    failSends: 0,
    checks: 0,
    async shrink(file) {
      return btoa(await file.text());
    },
    async send(job, photos) {
      if (api.failSends > 0) {
        api.failSends -= 1;
        throw new OfflineError();
      }
      api.sent.push({ job, photos });
      return `job-${String(api.sent.length).padStart(16, '0')}`;
    },
    async check(id) {
      api.checks += 1;
      const answer = api.answers.get(id);
      if (answer?.status === 'failed' && (answer.result as { gone?: boolean } | null)?.gone) throw new ServerError(404);
      return answer ?? { status: 'waiting', created: NOW.toISOString(), result: null };
    },
  };
  return api;
}

const photoFile = (text: string): File => new File([text], 'page.jpg', { type: 'image/jpeg' });
const done = (readings: Record<string, string>): JobState => ({ status: 'done', created: NOW.toISOString(), result: { readings } });
const readingsOf = (job: PhotoJob | undefined, change: Record<number, string> = {}): Record<string, string> =>
  Object.fromEntries((job?.questions ?? []).map((q) => [String(q.number), change[q.number] ?? keyReading(COUNTED.find((item) => item.number === q.number) as SheetItem)]));

async function printed(kid: Child, change: Partial<PrintedSheet> = {}): Promise<PrintedSheet> {
  const record = { ...printedSheetFor(kid, REQUEST, [], 'Worksheet'), ...change };
  await (await repo()).savePrintedSheet(record);
  return record;
}

async function openMarking(kid: Child, record: PrintedSheet) {
  const user = openApp(`/parent/worksheets/${kid.id}/mark/${record.id}`);
  const marking = await screen.findByRole('region', { name: 'Marking' });
  const input = (source: 'camera' | 'library'): HTMLInputElement => {
    const found = marking.querySelector<HTMLInputElement>(`[data-photo-input="${source}"]`);
    if (!found) throw new Error(`no ${source} input`);
    return found;
  };
  const tile = (slot: number): HTMLElement => {
    const found = marking.querySelector<HTMLElement>(`[data-photo-slot="${slot}"]`);
    if (!found) throw new Error(`no tile ${slot}`);
    return found;
  };
  return { user, marking, input, tile };
}

const saved = async (kid: Child): Promise<PrintedSheet | undefined> => (await (await repo()).listPrintedSheets(kid.id))[0];

// A sheet printed without page marks is never marked by its photos (the owner's choice of Dec 5, 2026): the page says
// the photos are read, nothing is marked meanwhile, and the grown-up's Save marks keeps what the switches show.
async function checkThenSave(kid: Child, marking: HTMLElement): Promise<PrintedSheet> {
  await waitFor(() => expect(marking.querySelector('[data-photo-check]')?.textContent).toBe('The photos are read. Check the marks below, then tap Save marks.'));
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect((await saved(kid))?.markedAt).toBeNull();
  expect(marking.querySelector('[data-photo-countdown]')).toBeNull();
  fireEvent.click(within(marking).getByRole('button', { name: /Save marks/ }));
  await waitFor(async () => expect((await saved(kid))?.markedAt).not.toBeNull());
  return (await saved(kid)) as PrintedSheet;
}

describe('the marking page: photos page by page', () => {
  it('camera one at a time or the library several at once; each page is sent at once with only its questions, the grown-up saves the marks once all are read', async () => {
    const kid = await setUp('1');
    const record = await printed(kid, { pageLayout: LAYOUT });
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10);
    const { user, marking, input, tile } = await openMarking(kid, record);

    expect(input('camera').getAttribute('capture')).toBe('environment');
    expect(input('camera').multiple).toBe(false);
    expect(input('library').hasAttribute('capture')).toBe(false);
    expect(input('library').multiple).toBe(true);
    expect(input('library').accept).toBe('image/*');
    expect(within(marking).getByText('0 of 3 pages')).toBeTruthy();
    expect(tile(2).getAttribute('data-photo-state')).toBe('none');

    // Page 1 with the camera: sent straight away, as a job of its own page.
    await user.upload(input('camera'), photoFile('page one'));
    await waitFor(() => expect(api.sent).toHaveLength(1));
    expect(api.sent[0]?.photos).toEqual([btoa('page one')]);
    expect(api.sent[0]?.job).toMatchObject({ sheetPage: 1, sheetPages: 3, photos: 1 });
    expect(api.sent[0]?.job.questions.map((q) => q.number)).toEqual([COUNTED[0]?.number, COUNTED[1]?.number]);
    expect(within(marking).getByRole('button', { name: /Photo of the next page/ })).toBeTruthy();

    // Pages 2 and 3 from the library at once: page 2 holds no question, so nothing is sent for it.
    await user.upload(input('library'), [photoFile('page two'), photoFile('page three')]);
    await waitFor(() => expect(api.sent).toHaveLength(2));
    expect(api.sent[1]?.job).toMatchObject({ sheetPage: 3 });
    expect(api.sent[1]?.job.questions.map((q) => q.number)).toEqual([COUNTED[2]?.number, COUNTED[3]?.number]);
    expect(within(marking).getByText('3 of 3 pages')).toBeTruthy();
    expect(tile(2).getAttribute('data-photo-state')).toBe('none');
    await waitFor(async () => expect((await saved(kid))?.photoPages.map((each) => each.slot)).toEqual([1, 3]));

    // Page 3 is read first: kept at once, and its switches follow it. The sheet waits for page 1.
    const [one, three] = api.sent;
    api.answers.set('job-0000000000000002', done(readingsOf(three?.job, { [COUNTED[3]?.number ?? 0]: UNCLEAR })));
    await waitFor(async () => expect((await saved(kid))?.photoPages.find((each) => each.slot === 3)?.readings).not.toBeNull());
    expect((await saved(kid))?.markedAt).toBeNull();
    // The one it could not make out is left not marked, never wrong.
    await waitFor(() => expect(within(marking).getByRole('switch', { name: `${COUNTED[3]?.number} not marked` }).matches(':checked')).toBe(true));
    expect(within(marking).getByRole('switch', { name: `${COUNTED[3]?.number} was wrong` }).matches(':checked')).toBe(false);
    expect(within(marking).getByRole('switch', { name: `${COUNTED[2]?.number} was wrong` }).matches(':checked')).toBe(false);
    expect(within(marking).getByRole('switch', { name: `${COUNTED[2]?.number} not marked` }).matches(':checked')).toBe(false);
    expect(tile(3).getAttribute('data-photo-state')).toBe('done');

    api.answers.set('job-0000000000000001', done(readingsOf(one?.job)));
    const marked = await checkThenSave(kid, marking);
    expect(marked).toMatchObject({ right: 3, counted: 3, wrong: [] });
    const attempts = (await (await repo()).listAttempts(kid.id, {})).filter((attempt) => attempt.source === 'paper');
    expect(attempts.map((attempt) => attempt.day)).toEqual(Array(3).fill(record.day));
    // On the page it shows as not marked, and can still be marked by tapping.
    expect(marking.querySelector(`[data-mark-question="${COUNTED[3]?.number}"] [data-mark-state]`)?.getAttribute('data-mark-state')).toBe('none');
    expect(within(marking).getByRole('switch', { name: `${COUNTED[3]?.number} not marked` }).matches(':checked')).toBe(true);
    // Marked: the page stops asking.
    const checks = api.checks;
    await new Promise((wait) => setTimeout(wait, 50));
    expect(api.checks).toBe(checks);
    expect(recentErrors()).toEqual([]);
  });

  it('an upload that fails loses only its page, says so on its tile and goes up again from there', async () => {
    const kid = await setUp('1');
    const record = await printed(kid, { pageLayout: LAYOUT });
    const api = fakeApi();
    api.failSends = 1;
    setMarkPhotoApiForTests(api, 10);
    const { user, marking, input, tile } = await openMarking(kid, record);
    await user.upload(input('library'), [photoFile('page one'), photoFile('page two'), photoFile('page three')]);
    await waitFor(() => expect(api.sent).toHaveLength(1));
    expect(api.sent[0]?.job.sheetPage).toBe(3);
    expect(tile(1).getAttribute('data-photo-state')).toBe('problem');
    expect((await saved(kid))?.markedAt).toBeNull();

    await user.click(tile(1));
    const chosen = within(marking).getByRole('region', { name: 'Page 1' });
    expect(within(chosen).getByRole('alert').textContent).toMatch(/No internet, so this page was not sent/);
    await user.click(within(chosen).getByRole('button', { name: /Try again/ }));
    await waitFor(() => expect(api.sent).toHaveLength(2));
    expect(api.sent[1]?.job.sheetPage).toBe(1);
    expect(api.sent[1]?.photos).toEqual([btoa('page one')]);
    // Tap-to-mark is there all along.
    expect(within(marking).getByRole('button', { name: /Save marks/ })).toBeTruthy();
  });

  it('a page the computer could not read is tried again from its tile; the others keep their readings', async () => {
    const kid = await setUp('1');
    const record = await printed(kid, { pageLayout: LAYOUT });
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10);
    const { user, marking, input, tile } = await openMarking(kid, record);
    await user.upload(input('library'), [photoFile('page one'), photoFile('page two'), photoFile('page three')]);
    await waitFor(() => expect(api.sent).toHaveLength(2));
    api.answers.set('job-0000000000000001', { status: 'failed', created: NOW.toISOString(), result: { error: 'could_not_read' } });
    api.answers.set('job-0000000000000002', done(readingsOf(api.sent[1]?.job)));
    await waitFor(() => expect(tile(1).getAttribute('data-photo-state')).toBe('problem'));
    expect((await saved(kid))?.markedAt).toBeNull();
    await user.click(tile(1));
    await user.click(within(within(marking).getByRole('region', { name: 'Page 1' })).getByRole('button', { name: /Try again/ }));
    await waitFor(() => expect(api.sent).toHaveLength(3));
    expect(api.sent[2]?.job.sheetPage).toBe(1);
    api.answers.set('job-0000000000000003', done(readingsOf(api.sent[2]?.job)));
    expect(await checkThenSave(kid, marking)).toMatchObject({ right: 4, counted: 4, wrong: [] });
  });

  it('a photo taken as the wrong page is moved to its page and sent again as that page', async () => {
    const kid = await setUp('1');
    const record = await printed(kid, { pageLayout: LAYOUT });
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10);
    const { user, marking, input, tile } = await openMarking(kid, record);
    // The grown-up shot page 3 first.
    await user.upload(input('camera'), photoFile('page three'));
    await waitFor(() => expect(api.sent).toHaveLength(1));
    expect(api.sent[0]?.job.sheetPage).toBe(1);
    await user.click(tile(1));
    fireEvent.change(within(marking).getByRole('combobox', { name: 'This photo is page' }), { target: { value: '3' } });
    await waitFor(() => expect(api.sent).toHaveLength(2));
    expect(api.sent[1]?.job.sheetPage).toBe(3);
    expect(api.sent[1]?.photos).toEqual([btoa('page three')]);
    await waitFor(async () => expect((await saved(kid))?.photoPages.map((each) => [each.slot, each.job])).toEqual([[3, 'job-0000000000000002']]));
    expect(tile(1).getAttribute('data-photo-state')).toBe('empty');
  });

  it('30 photos at most: the 31st is refused with a message; without page numbers each photo lists every question', async () => {
    const kid = await setUp('1');
    const record = await printed(kid);
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10_000);
    const { user, marking, input } = await openMarking(kid, record);
    expect(marking.querySelector('[data-photo-marking]')?.getAttribute('data-photo-pages')).toBe('unknown');
    await user.upload(
      input('library'),
      Array.from({ length: 31 }, (_, i) => photoFile(`photo ${i + 1}`)),
    );
    expect(await within(marking).findByText(`A sheet takes ${MAX_SHEET_PHOTOS} photos at most.`)).toBeTruthy();
    await waitFor(() => expect(api.sent).toHaveLength(30), { timeout: 5000 });
    expect(api.sent.every((each) => each.photos.length === 1 && each.job.sheetPage === null && each.job.questions.length === COUNTED.length)).toBe(true);
    expect(within(marking).getByText('30 photos')).toBeTruthy();
    expect(within(marking).getByRole('button', { name: /Photo of the next page/ }).hasAttribute('disabled')).toBe(true);
  });

  // ---- A sheet with no page layout marks itself (the owner's choice of Dec 4, 2026) ----
  const ALL = (): Record<string, string> => Object.fromEntries(COUNTED.map((item) => [String(item.number), keyReading(item)]));
  // What a photo of the first page gives: its two questions read, the others "not on this photo".
  const FIRST_HALF = (): Record<string, string> => ({ [String(COUNTED[0]?.number)]: keyReading(COUNTED[0] as SheetItem), [String(COUNTED[1]?.number)]: keyReading(COUNTED[1] as SheetItem), [String(COUNTED[2]?.number)]: UNCLEAR });
  const SECOND_HALF = (): Record<string, string> => ({ [String(COUNTED[2]?.number)]: keyReading(COUNTED[2] as SheetItem), [String(COUNTED[3]?.number)]: keyReading(COUNTED[3] as SheetItem), [String(COUNTED[0]?.number)]: UNCLEAR });
  const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

  it('without page numbers: the photos read set the switches, nothing marks by itself, and Save marks keeps them', async () => {
    const kid = await setUp('1');
    const record = await printed(kid);
    const api = fakeApi();
    // A wait far longer than the test: only the "every question read" path can mark it.
    setMarkPhotoApiForTests(api, 10, 600_000);
    const { user, marking, input, tile } = await openMarking(kid, record);
    await user.upload(input('camera'), photoFile('page one'));
    await waitFor(() => expect(api.sent).toHaveLength(1));
    await waitFor(() => expect(tile(1).textContent).toContain('Reading… (about 2 min)'));
    expect(within(marking).queryByRole('button', { name: /Mark from these photos/ })).toBeNull();
    expect(marking.querySelector('[data-photo-countdown]')).toBeNull();
    expect((await saved(kid))?.markedAt).toBeNull();
    api.answers.set('job-0000000000000001', done(ALL()));
    expect(await checkThenSave(kid, marking)).toMatchObject({ right: 4, counted: 4, wrong: [] });
    // A reading can be wrong: Undo marking is right beside the score, and takes the photos' readings with it.
    const result = marking.querySelector<HTMLElement>('[data-sheet-marked]') as HTMLElement;
    await user.click(within(result).getByRole('button', { name: 'Undo marking' }));
    await user.click(within(result).getByRole('button', { name: /Yes, undo marking/ }));
    expect(await within(marking).findByRole('button', { name: /Mark from a photo/ })).toBeTruthy();
    expect(await saved(kid)).toMatchObject({ markedAt: null, round: 1, photoPages: [] });
    expect(await (await repo()).listAttempts(kid.id, {})).toEqual([]);
    // Nothing marks it again by itself.
    await pause(200);
    expect((await saved(kid))?.markedAt).toBeNull();
  });

  it('some questions still unread: no countdown and nothing marks; Save marks keeps the ones read and leaves the rest not marked', async () => {
    const kid = await setUp('1');
    const record = await printed(kid);
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10, 1200);
    const { user, marking, input } = await openMarking(kid, record);
    await user.upload(input('camera'), photoFile('page one'));
    await waitFor(() => expect(api.sent).toHaveLength(1));
    api.answers.set('job-0000000000000001', done(FIRST_HALF()));
    // Well past the old wait: still not marked.
    await pause(1500);
    expect(within(marking).queryByText(/Marking in/)).toBeNull();
    expect(await checkThenSave(kid, marking)).toMatchObject({ right: 2, counted: 2, wrong: [] });
    expect(await within(marking).findByText(/Marked: 2 of 2 right · 2 not marked\./)).toBeTruthy();
    expect(await (await repo()).listAttempts(kid.id, {})).toHaveLength(2);
  }, 15_000);

  it('a photo added after the first is read: the page stops saying "read" while it is being read, then both photos set the switches', async () => {
    const kid = await setUp('1');
    const record = await printed(kid);
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10, 3000);
    const { user, marking, input } = await openMarking(kid, record);
    await user.upload(input('camera'), photoFile('page one'));
    await waitFor(() => expect(api.sent).toHaveLength(1));
    api.answers.set('job-0000000000000001', done(FIRST_HALF()));
    await waitFor(() => expect(marking.querySelector('[data-photo-check]')).not.toBeNull());
    await user.upload(input('camera'), photoFile('page two'));
    await waitFor(() => expect(marking.querySelector('[data-photo-check]')).toBeNull());
    await waitFor(() => expect(api.sent).toHaveLength(2));
    // Well past the wait, with the second photo still being read: not marked, and tapping and Save still work.
    await pause(3600);
    expect((await saved(kid))?.markedAt).toBeNull();
    expect(marking.querySelector('[data-photo-countdown]')).toBeNull();
    expect(within(marking).getByRole('button', { name: /Save marks/ }).hasAttribute('disabled')).toBe(false);
    api.answers.set('job-0000000000000002', done(SECOND_HALF()));
    expect(await checkThenSave(kid, marking)).toMatchObject({ right: 4, counted: 4, wrong: [] });
  }, 20_000);

  it('a photo that could not be read shows on its tile; removed, the other photo’s readings are saved by the grown-up', async () => {
    const kid = await setUp('1');
    const record = await printed(kid);
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10, 50);
    api.answers.set('job-0000000000000001', done(ALL()));
    api.answers.set('job-0000000000000002', { status: 'failed', created: NOW.toISOString(), result: null });
    const { user, marking, input, tile } = await openMarking(kid, record);
    await user.upload(input('library'), [photoFile('page one'), photoFile('page two')]);
    await waitFor(() => expect(tile(2).textContent).toContain('Could not read: tap to try again'));
    expect(tile(1).textContent).toContain('Read');
    await pause(400);
    expect((await saved(kid))?.markedAt).toBeNull();
    expect(marking.querySelector('[data-photo-countdown]')).toBeNull();
    await user.click(tile(2));
    await user.click(within(marking).getByRole('button', { name: /Remove/ }));
    expect(await checkThenSave(kid, marking)).toMatchObject({ right: 4, counted: 4, wrong: [] });
  });

  it('nothing marks while a photo could not be sent or is still going up; sent again and read, the grown-up saves', async () => {
    const kid = await setUp('1');
    const record = await printed(kid);
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10, 50);
    api.failSends = 1;
    // The second photo goes up first (the first failed) and answers every question.
    api.answers.set('job-0000000000000001', done(ALL()));
    const { user, marking, input, tile } = await openMarking(kid, record);
    await user.upload(input('library'), [photoFile('page one'), photoFile('page two')]);
    await waitFor(() => expect(tile(1).textContent).toContain('Could not send: tap to try again'));
    await waitFor(() => expect(tile(2).getAttribute('data-photo-state')).toBe('done'));
    await pause(400);
    expect((await saved(kid))?.markedAt).toBeNull();
    expect(marking.querySelector('[data-photo-countdown]')).toBeNull();
    await user.click(tile(1));
    await user.click(within(marking).getByRole('button', { name: /Try again/ }));
    await waitFor(() => expect(api.sent).toHaveLength(2));
    // Being read now: still nothing.
    await pause(400);
    expect((await saved(kid))?.markedAt).toBeNull();
    api.answers.set('job-0000000000000002', done(FIRST_HALF()));
    expect(await checkThenSave(kid, marking)).toMatchObject({ right: 4, counted: 4, wrong: [] });
  });

  it('readings that arrive while the page is closed are picked up when it opens again; it says when the computer is asleep', async () => {
    const kid = await setUp('1');
    const waiting = [entry(1, { job: 'job-a', sentAt: new Date(NOW.getTime() - 120_000).toISOString() }), entry(3, { job: 'job-b' })];
    const record = await printed(kid, { pageLayout: LAYOUT, photoPages: waiting });
    const api = fakeApi();
    api.answers.set('job-a', { status: 'waiting', created: new Date(NOW.getTime() - 120_000).toISOString(), result: null });
    setMarkPhotoApiForTests(api, 10);
    const { marking, tile } = await openMarking(kid, record);
    expect(await within(marking).findByText(/Waiting for the marking computer to wake up/)).toBeTruthy();
    expect(within(marking).getByText('2 of 3 pages')).toBeTruthy();
    expect(tile(1).getAttribute('data-photo-state')).toBe('busy');
    api.answers.set('job-a', done({ [String(COUNTED[0]?.number)]: keyReading(COUNTED[0] as SheetItem), [String(COUNTED[1]?.number)]: keyReading(COUNTED[1] as SheetItem) }));
    api.answers.set('job-b', done({ [String(COUNTED[2]?.number)]: keyReading(COUNTED[2] as SheetItem), [String(COUNTED[3]?.number)]: keyReading(COUNTED[3] as SheetItem) }));
    expect(await checkThenSave(kid, marking)).toMatchObject({ right: 4, counted: 4, wrong: [] });
  });

  it('a whole-sheet job sent before page by page is still followed, and sets the switches when read', async () => {
    const kid = await setUp('1');
    const record = await printed(kid, { photoJob: 'job-from-before-0123' });
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10);
    const { marking } = await openMarking(kid, record);
    expect(await within(marking).findByText('Reading the photos…')).toBeTruthy();
    await waitFor(async () => expect((await saved(kid))?.photoPages).toMatchObject([{ job: 'job-from-before-0123', whole: true }]));
    expect((await saved(kid))?.photoJob).toBeNull();
    api.answers.set('job-from-before-0123', done(Object.fromEntries(COUNTED.map((item) => [String(item.number), keyReading(item)]))));
    expect(await checkThenSave(kid, marking)).toMatchObject({ right: 4, counted: 4, wrong: [] });
  });

  it('a job gone from the server shows on its tile; offline only says so and keeps asking', async () => {
    const kid = await setUp('1');
    const record = await printed(kid, { pageLayout: LAYOUT, photoPages: [entry(1, { job: 'job-gone' })] });
    const api = fakeApi();
    api.answers.set('job-gone', { status: 'failed', created: NOW.toISOString(), result: { gone: true } });
    setMarkPhotoApiForTests(api, 10);
    const { marking, tile } = await openMarking(kid, record);
    await waitFor(() => expect(tile(1).getAttribute('data-photo-state')).toBe('problem'));
    expect((await saved(kid))?.photoPages[0]?.failed).toBe(true);
    expect(within(marking).getByRole('button', { name: /Save marks/ })).toBeTruthy();
  });
});

// ---- The worksheets page shows the photos being read and the marks (the owner's ask of Dec 4, 2026) ----

describe('the Mark a finished sheet card: photos being read and marking results', () => {
  const all = (): Record<string, string> => Object.fromEntries(COUNTED.map((item) => [String(item.number), keyReading(item)]));
  const loose = (slot: number, change: Partial<PhotoPage> = {}): PhotoPage => entry(slot, { page: null, ...change });
  const top = async (): Promise<HTMLElement> => screen.findByRole('region', { name: 'Mark a sheet' });
  const row = (kind: 'progress' | 'result', id: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-sheet-${kind}="${id}"]`);
  const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

  it('a sheet with photos sent shows how many are read, with a bar, and says when one could not be read; Open goes to its page', async () => {
    const kid = await setUp('1');
    const record = await printed(kid, { pageLayout: LAYOUT, photoPages: [entry(1, { readings: { [String(COUNTED[0]?.number)]: '1' } }), entry(3, { job: 'job-failed', failed: true })] });
    setMarkPhotoApiForTests(fakeApi(), 10);
    const user = openApp(`/parent/worksheets/${kid.id}`);
    const card = await top();
    const line = await waitFor(() => {
      const found = row('progress', record.id);
      if (!found) throw new Error('no progress row');
      return found;
    });
    expect(line.textContent).toContain(`Worksheet · sheet ${record.request.seed} — 1 of 2 photos read · 1 could not be read`);
    const bar = line.querySelector('progress') as HTMLProgressElement;
    expect([bar.value, bar.max]).toEqual([1, 2]);
    // The "ready for photos" note gives way to the progress.
    expect(card.textContent).not.toContain('ready for photos');
    await user.click(within(line).getByRole('button', { name: 'Open' }));
    expect((await screen.findByRole('region', { name: 'Marking' })).getAttribute('data-marking')).toBe(record.id);
  });

  it('readings arrive while the worksheets page is open: the count goes up, and when all are read the row says to check and save', async () => {
    const kid = await setUp('1');
    const record = await printed(kid, { pageLayout: LAYOUT, photoPages: [entry(1, { job: 'job-a' }), entry(3, { job: 'job-b' })] });
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10);
    openApp(`/parent/worksheets/${kid.id}`);
    await top();
    await waitFor(() => expect(row('progress', record.id)?.textContent).toContain('0 of 2 photos read'));
    api.answers.set('job-a', done({ [String(COUNTED[0]?.number)]: keyReading(COUNTED[0] as SheetItem), [String(COUNTED[1]?.number)]: keyReading(COUNTED[1] as SheetItem) }));
    await waitFor(() => expect(row('progress', record.id)?.textContent).toContain('1 of 2 photos read'));
    expect((await saved(kid))?.photoPages.find((each) => each.job === 'job-a')?.readings).not.toBeNull();
    expect(row('result', record.id)).toBeNull();
    api.answers.set('job-b', done({ [String(COUNTED[2]?.number)]: keyReading(COUNTED[2] as SheetItem), [String(COUNTED[3]?.number)]: '0' }));
    await waitFor(() => expect(row('progress', record.id)?.textContent).toContain(`Worksheet · sheet ${record.request.seed} — 2 of 2 photos read · Read: check and save`));
    // Nothing is marked by the photos of a sheet printed without page marks.
    await pause(200);
    expect(row('result', record.id)).toBeNull();
    expect(await saved(kid)).toMatchObject({ markedAt: null });
    expect(await (await repo()).listAttempts(kid.id, {})).toHaveLength(0);
    expect(recentErrors()).toEqual([]);
  });

  it('a sheet with no page layout says to check and save too, with no countdown', async () => {
    const kid = await setUp('1');
    const record = await printed(kid, { photoPages: [loose(1, { job: 'job-a' })] });
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10, 1200);
    openApp(`/parent/worksheets/${kid.id}`);
    await top();
    api.answers.set('job-a', done({ [String(COUNTED[0]?.number)]: keyReading(COUNTED[0] as SheetItem) }));
    await waitFor(() => expect(row('progress', record.id)?.textContent).toMatch(/1 of 1 photo read · Read: check and save$|1 of 1 photo read · Read: check and saveOpen/));
    await pause(1500);
    expect(row('progress', record.id)?.textContent).not.toContain('marking in');
    expect(row('result', record.id)).toBeNull();
    expect((await saved(kid))?.markedAt).toBeNull();
  }, 15_000);

  it('with the worksheets page and the marking page both open, the sheet is marked once', async () => {
    const kid = await setUp('1');
    const record = await printed(kid, { photoPages: [loose(1, { job: 'job-a' })] });
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10);
    openApp(`/parent/worksheets/${kid.id}`);
    await top();
    openApp(`/parent/worksheets/${kid.id}/mark/${record.id}`);
    const marking = await screen.findByRole('region', { name: 'Marking' });
    await waitFor(() => expect(row('progress', record.id)).not.toBeNull());
    const store = await repo();
    let markings = 0;
    const real = store.saveMarking.bind(store);
    store.saveMarking = async (parts) => {
      markings += 1;
      await real(parts);
    };
    try {
      api.answers.set('job-a', done(all()));
      // The grown-up saves on the marking page; the worksheets page shows the result row.
      expect(await checkThenSave(kid, marking)).toMatchObject({ right: 4, counted: 4, wrong: [] });
      await waitFor(() => expect(row('result', record.id)?.textContent).toContain('Marked: 4 of 4 from photos'));
      await pause(200);
      expect(markings).toBe(1);
      expect(await store.listAttempts(kid.id, {})).toHaveLength(4);
      expect(readingOf(record.id)?.record.markedAt).not.toBeNull();
      expect(recentErrors()).toEqual([]);
    } finally {
      store.saveMarking = real;
    }
  });

  it('Undo on a result row asks, then takes the marks away; the sheet is not marked again from the old readings', async () => {
    const kid = await setUp('1');
    const unmarked = await printed(kid, { photoPages: [loose(1, { job: 'job-a', readings: all() })] });
    // Marked from what the photo read (as the grown-up's Save marks does).
    const store = await repo();
    await store.saveMarking(markFromPhoto({ child: kid, printed: unmarked, built: SHEET, states: [], readings: all(), at: NOW }));
    const record = unmarked;
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10, 50);
    const user = openApp(`/parent/worksheets/${kid.id}`);
    await top();
    const result = await waitFor(() => {
      const found = row('result', record.id);
      if (!found) throw new Error('not marked yet');
      return found;
    });
    await user.click(within(result).getByRole('button', { name: `Undo marking of sheet ${record.request.seed}` }));
    expect(within(result).getByRole('group', { name: 'Undo marking' }).textContent).toContain(`from ${kid.name}’s record?`);
    await user.click(within(result).getByRole('button', { name: /Yes, undo marking/ }));
    await waitFor(() => expect(row('result', record.id)).toBeNull());
    await pause(300);
    expect(await saved(kid)).toMatchObject({ markedAt: null, round: 1, photoPages: [] });
    expect(await (await repo()).listAttempts(kid.id, {})).toEqual([]);
    expect(row('progress', record.id)).toBeNull();
    expect((await top()).textContent).toContain('ready for photos');
  });

  it('only the three sheets marked last, within a day, are shown as results', async () => {
    const kid = await setUp('1');
    const store = await repo();
    const at = (hoursAgo: number): string => new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString();
    const base = await printed(kid);
    await store.savePrintedSheet({ ...base, markedAt: at(1), right: 4, counted: 4 });
    for (const [id, hours] of [['two', 2], ['three', 3], ['four', 4], ['old', 30]] as const) await store.savePrintedSheet({ ...base, id, markedAt: at(hours), right: 2, counted: 4 });
    openApp(`/parent/worksheets/${kid.id}`);
    const card = await top();
    await waitFor(() => expect(card.querySelectorAll('[data-sheet-result]')).toHaveLength(3));
    expect([...card.querySelectorAll('[data-sheet-result]')].map((each) => each.getAttribute('data-sheet-result'))).toEqual([base.id, 'two', 'three']);
    // Marked by tapping: it does not say "from photos".
    expect(row('result', base.id)?.textContent).toMatch(/Marked: 4 of 4$|Marked: 4 of 4Open/);
  });

  it("the grown-ups' Home says the photos are being read, in place of \"to mark\"", async () => {
    const kid = await setUp('1');
    await printed(kid, { pageLayout: LAYOUT, photoPages: [entry(1, { job: 'job-a' }), entry(3, { readings: {} })] });
    setMarkPhotoApiForTests(fakeApi(), 10);
    openApp('/parent/home');
    expect(await screen.findByText('Reading 1 of 2…')).toBeTruthy();
  });
});

// Readings that cannot be believed (the owner's choice of Dec 5, 2026, after the marking computer answered all 68
// questions of a sheet on every photo), and nothing auto-marking a sheet printed without page marks.
describe('photos of a sheet printed without page marks', () => {
  const LONG: SheetRequest = { skillIds: ['M-1-B1', 'M-2-B1'], count: 16, shift: 0, seed: 31, grade: '2' };
  const LONG_SHEET = built(LONG);
  const ITEMS = countedItems(LONG_SHEET);
  const answers = (from: number, to: number, value = (n: number): string => String(n)): Record<string, string> => Object.fromEntries(ITEMS.slice(from, to).map((item) => [String(item.number), value(item.number)]));
  const loose = (slot: number, readings: Record<string, string> | null): PhotoPage => entry(slot, { page: null, readings });

  it('a photo with clear answers for most of a long sheet is not believed; a page’s worth is', () => {
    expect(ITEMS.length).toBeGreaterThan(12);
    expect([...implausible([loose(1, answers(0, ITEMS.length))], LONG_SHEET)]).toEqual([1]);
    expect([...implausible([loose(1, answers(0, 5)), loose(2, answers(5, 10))], LONG_SHEET)]).toEqual([]);
    // "unclear" for the questions not on the photo is what an honest reading looks like.
    expect([...implausible([loose(1, { ...answers(0, ITEMS.length, () => UNCLEAR), ...answers(0, 6) })], LONG_SHEET)]).toEqual([]);
    // A short sheet may well be all on one photo.
    expect([...implausible([loose(1, Object.fromEntries(COUNTED.map((item) => [String(item.number), '3'])))], SHEET)]).toEqual([]);
  });

  it('two photos that answer the same questions differently are both not believed', () => {
    const one = loose(1, answers(0, 7));
    const two = loose(2, answers(0, 7, (n) => String(n + 1)));
    expect([...implausible([one, two], LONG_SHEET)].sort()).toEqual([1, 2]);
    // The same answers twice (the same page photographed twice) are fine, and so is one slip.
    expect([...implausible([one, loose(2, answers(0, 7))], LONG_SHEET)]).toEqual([]);
    expect([...implausible([one, loose(2, { ...answers(0, 7), [String(ITEMS[0]?.number)]: '99' })], LONG_SHEET)]).toEqual([]);
    // A page known by its number lists only its own questions: it is not judged this way.
    expect([...implausible([entry(1, { readings: answers(0, ITEMS.length) })], LONG_SHEET)]).toEqual([]);
  });

  it('an unbelievable photo shows as could not be read, and sets no switch', async () => {
    const kid = await setUp('2');
    const record = { ...printedSheetFor(kid, LONG, [], 'Worksheet') };
    await (await repo()).savePrintedSheet(record);
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10);
    api.answers.set('job-0000000000000001', done(answers(0, ITEMS.length)));
    const { user, marking, input, tile } = await openMarking(kid, record);
    await user.upload(input('camera'), photoFile('page one'));
    await waitFor(() => expect(tile(1).textContent).toContain('Could not read: tap to try again'));
    expect((await saved(kid))?.photoPages[0]).toMatchObject({ readings: null, failed: true });
    expect(marking.querySelector('[data-photo-check]')).toBeNull();
    expect((await saved(kid))?.markedAt).toBeNull();
    expect(within(marking).queryAllByRole('switch', { name: /was wrong/ }).filter((each) => each.matches(':checked'))).toEqual([]);
  });

  it('"check and save" is said once every photo is read, never for a sheet with page marks or one already marked', () => {
    const base = printedSheetFor({ id: 'kid-1' } as Child, REQUEST, [], 'Worksheet');
    expect(checkAndSave({ ...base, photoPages: [loose(1, { '1': '2' })] })).toBe(true);
    expect(checkAndSave({ ...base, photoPages: [loose(1, { '1': '2' }), loose(2, null)] })).toBe(false);
    expect(checkAndSave({ ...base, photoPages: [] })).toBe(false);
    expect(checkAndSave({ ...base, photoPages: [loose(1, { '1': '2' })], markedAt: NOW.toISOString() })).toBe(false);
    expect(checkAndSave({ ...base, photoPages: [loose(1, { '1': '2' })], paperLayout: { tag: 1, pages: [] } })).toBe(false);
  });
});
