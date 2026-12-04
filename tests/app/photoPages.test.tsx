import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { JobState, MarkPhotoApi } from '../../src/app/markPhotoApi';
import { setMarkPhotoApiForTests } from '../../src/app/markPhotoApi';
import { countedItems } from '../../src/app/paperMarking';
import type { PhotoJob } from '../../src/app/photoMarking';
import { UNCLEAR } from '../../src/app/photoMarking';
import { MAX_SHEET_PHOTOS, jobForSlot, mergedReadings, nextSlot, pageLayoutFor, pagesToRead, readEnough, unmarkedSheets } from '../../src/app/photoPages';
import { printedSheetFor, requestSkills } from '../../src/app/planSheet';
import type { SheetItem, SheetRequest } from '../../src/app/worksheet';
import { LETTERS, buildSheet } from '../../src/app/worksheet';
import { describeVisual } from '../../src/engine/describe';
import { recentErrors } from '../../src/lib/errorLog';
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

describe('the marking page: photos page by page', () => {
  it('camera one at a time or the library several at once; each page is sent at once with only its questions, marks saved once all are read', async () => {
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
    await waitFor(() => expect(within(marking).getByRole('switch', { name: `${COUNTED[3]?.number} was wrong` }).matches(':checked')).toBe(true));
    expect(within(marking).getByRole('switch', { name: `${COUNTED[2]?.number} was wrong` }).matches(':checked')).toBe(false);
    expect(tile(3).getAttribute('data-photo-state')).toBe('done');

    api.answers.set('job-0000000000000001', done(readingsOf(one?.job)));
    expect(await within(marking).findByText(/Marked from the photos: 3 of 4 right/)).toBeTruthy();
    const marked = await saved(kid);
    expect(marked).toMatchObject({ right: 3, counted: 4, wrong: [COUNTED[3]?.number] });
    const attempts = (await (await repo()).listAttempts(kid.id, {})).filter((attempt) => attempt.source === 'paper');
    expect(attempts.map((attempt) => attempt.day)).toEqual(Array(4).fill(record.day));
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
    expect(await within(marking).findByText(/Marked from the photos: 4 of 4 right/)).toBeTruthy();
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

  it('without page numbers, the grown-up marks from the photos once they are read; unread questions count as wrong', async () => {
    const kid = await setUp('1');
    const record = await printed(kid);
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10);
    const { user, marking, input } = await openMarking(kid, record);
    await user.upload(input('camera'), photoFile('page one'));
    await waitFor(() => expect(api.sent).toHaveLength(1));
    expect(within(marking).queryByRole('button', { name: /Mark from these photos/ })).toBeNull();
    // The photo showed the first two questions; the others were on a page not photographed.
    api.answers.set('job-0000000000000001', done({ [String(COUNTED[0]?.number)]: keyReading(COUNTED[0] as SheetItem), [String(COUNTED[1]?.number)]: keyReading(COUNTED[1] as SheetItem), [String(COUNTED[2]?.number)]: UNCLEAR }));
    await user.click(await within(marking).findByRole('button', { name: /Mark from these photos/ }));
    expect(await within(marking).findByText(/Marked from the photos: 2 of 4 right/)).toBeTruthy();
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
    expect(await within(marking).findByText(/Marked from the photos: 4 of 4 right/)).toBeTruthy();
  });

  it('a whole-sheet job sent before page by page is still followed, and marks the sheet when read', async () => {
    const kid = await setUp('1');
    const record = await printed(kid, { photoJob: 'job-from-before-0123' });
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10);
    const { marking } = await openMarking(kid, record);
    expect(await within(marking).findByText('Reading the photos…')).toBeTruthy();
    await waitFor(async () => expect((await saved(kid))?.photoPages).toMatchObject([{ job: 'job-from-before-0123', whole: true }]));
    expect((await saved(kid))?.photoJob).toBeNull();
    api.answers.set('job-from-before-0123', done(Object.fromEntries(COUNTED.map((item) => [String(item.number), keyReading(item)]))));
    expect(await within(marking).findByText(/Marked from the photos: 4 of 4 right/)).toBeTruthy();
    expect(within(marking).queryByRole('list', { name: 'Wrong on the photos' })).toBeNull();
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
