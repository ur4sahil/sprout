import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { JobState, MarkPhotoApi } from '../../src/app/markPhotoApi';
import { setMarkPhotoApiForTests } from '../../src/app/markPhotoApi';
import { paperCodeOf } from '../../src/app/paperLayout';
import { countedItems } from '../../src/app/paperMarking';
import type { PhotoResult } from '../../src/app/paperPhoto';
import { setPaperPhotoApiForTests } from '../../src/app/paperPhoto';
import type { PhotoJob } from '../../src/app/photoMarking';
import { keyAnswer } from '../../src/app/photoMarking';
import { needsLine, noteRefused, pagesMissing, sheetNeeds, toCheck } from '../../src/app/sheetNeeds';
import { entriesForPage, withCropJob, withTap } from '../../src/app/paperSession';
import { printedSheetFor, requestSkills } from '../../src/app/planSheet';
import { sheetAnswers } from '../../src/app/sheetMarks';
import type { SheetRequest } from '../../src/app/worksheet';
import { LETTERS, buildSheet } from '../../src/app/worksheet';
import type { QuestionReading } from '../../src/lib/paper/readPage';
import { openRepo } from '../../src/storage/index';
import type { Child, PrintedSheet } from '../../src/storage/schema';
import { NOW, openApp, setUp } from './practiceHelpers';

// The marking page for a sheet printed with page marks (the owner's design of Dec 4, 2026): the phone reads each
// photo itself. The reader is stood in for here (its own tests are tests/lib/paper and tests/app/paperPhoto.test.ts):
// a photo's text says what it "shows".

const REQUEST: SheetRequest = { skillIds: ['M-2-A5', 'M-2-B1'], count: 6, shift: 0, seed: 4242, grade: '2' };
const SHEET = buildSheet(requestSkills(REQUEST), [], REQUEST);
const COUNTED = countedItems(SHEET);
const CIRCLED = COUNTED.filter((item) => item.form === 'circle');
const WRITTEN = COUNTED.filter((item) => item.form === 'write');
// Page 1 holds the circled questions, page 2 the written ones.
const pageOf = (number: number): number => (CIRCLED.some((item) => item.number === number) ? 1 : 2);
const PAGE_LAYOUT = { sheetPages: 2, questionPage: Object.fromEntries(COUNTED.map((item) => [String(item.number), pageOf(item.number)])) };
const PAPER_LAYOUT = { tag: 7, pages: [1, 2].map((page) => ({ page, other: [], questions: COUNTED.filter((item) => pageOf(item.number) === page).map((item) => ({ number: item.number, kind: item.form === 'circle' ? ('pickOne' as const) : ('written' as const), box: [0, 0, 1, 1] as [number, number, number, number], badge: null, choices: [], writes: [], ink: [] })) })) };
const rightLetter = (n: number): string => {
  const question = CIRCLED[n]?.question;
  return LETTERS[question?.type === 'choice' ? question.answerIndex : 0] ?? 'A';
};
const rightPlace = (n: number): number => LETTERS.indexOf(rightLetter(n) as (typeof LETTERS)[number]);
const reading = (number: number, change: Partial<QuestionReading>): QuestionReading => ({ number, status: 'read', picked: [], crossed: [], why: '', area: [0, 0, 1, 1], ...change });
const jpeg = (name: string): Blob => new Blob([name], { type: 'image/jpeg' });

interface FakeApi extends MarkPhotoApi {
  sent: { job: PhotoJob; photos: string[] }[];
  answers: Map<string, JobState>;
}
function fakeApi(): FakeApi {
  const api: FakeApi = {
    sent: [],
    answers: new Map(),
    shrink: async (file) => btoa(await file.text()),
    async send(job, photos) {
      api.sent.push({ job, photos });
      return `job-${String(api.sent.length).padStart(16, '0')}`;
    },
    check: async (id) => api.answers.get(id) ?? { status: 'waiting', created: NOW.toISOString(), result: null },
  };
  return api;
}

// What each made-up photo shows. page1: the first circle right, the second wrong, the third unclear, the rest right.
function standInReader(record: PrintedSheet, read: string[]): void {
  setPaperPhotoApiForTests({
    async read(file, sheets): Promise<PhotoResult> {
      const what = await file.text();
      read.push(what);
      expect(sheets.map((sheet) => sheet.sheetId)).toContain(record.id);
      expect(sheets.find((sheet) => sheet.sheetId === record.id)?.code).toBe(paperCodeOf(record.id));
      if (what === 'blurred') return { read: { kind: 'retake', why: 'blurred' }, cuts: {} };
      const page = what === 'page1' ? 1 : 2;
      const questions =
        page === 1
          ? CIRCLED.map((item, n) => (n === 2 ? reading(item.number, { status: 'unclear', why: 'more than one circled' }) : reading(item.number, { picked: [n === 1 ? (rightPlace(1) + 1) % 3 : rightPlace(n)] })))
          : WRITTEN.map((item) => reading(item.number, { status: 'written' }));
      const cuts = Object.fromEntries(questions.filter((question) => question.status !== 'read').map((question) => [String(question.number), jpeg(`cut-${question.number}`)]));
      return { read: { kind: 'page', sheetId: record.id, page, reading: { code: { sheet: paperCodeOf(record.id), page, tag: 7 }, scale: 3, crisp: 1, missingCorner: null, questions } }, cuts };
    },
  });
}

async function open(kid: Child): Promise<{ record: PrintedSheet; marking: HTMLElement; camera: HTMLInputElement }> {
  const record: PrintedSheet = { ...printedSheetFor(kid, REQUEST, [], 'Worksheet'), pageLayout: PAGE_LAYOUT, paperLayout: PAPER_LAYOUT };
  const { repo } = await openRepo();
  await repo.savePrintedSheet(record);
  openApp(`/parent/worksheets/${kid.id}/mark/${record.id}`);
  const marking = await screen.findByRole('region', { name: 'Marking' });
  const camera = marking.querySelector<HTMLInputElement>('[data-photo-input="camera"]');
  if (!camera) throw new Error('no camera input');
  return { record, marking, camera };
}
const saved = async (kid: Child): Promise<PrintedSheet | undefined> => (await (await openRepo()).repo.listPrintedSheets(kid.id))[0];
const photo = (text: string): File => new File([text], 'page.jpg', { type: 'image/jpeg' });

afterEach(() => setPaperPhotoApiForTests(null));

describe('marking a sheet printed with page marks', () => {
  it('has what the test needs', () => {
    expect(CIRCLED.length).toBeGreaterThanOrEqual(3);
    expect(WRITTEN.length).toBeGreaterThanOrEqual(2);
  });

  it('pages in any order: circles are read here at once, writing goes as cut-outs, an unclear one is settled by a tap, and the sheet marks itself', async () => {
    const kid = await setUp('2');
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10);
    const { marking, camera } = await open(kid);
    const read: string[] = [];
    const record = (await saved(kid)) as PrintedSheet;
    standInReader(record, read);
    expect(marking.textContent).toContain('in any order');

    // The second page first: it lands on tile 2 by itself, and only its handwriting is sent, as cut-outs.
    fireEvent.change(camera, { target: { files: [photo('page2')] } });
    await waitFor(() => expect(api.sent).toHaveLength(1));
    expect(marking.querySelector('[data-photo-slot="2"]')?.getAttribute('aria-label')).toMatch(/^Page 2: Read/);
    expect(api.sent[0]?.job).toMatchObject({ crops: true, sheetPage: 2, sheetPages: 2, photos: WRITTEN.length });
    expect(api.sent[0]?.job.questions.map((question) => question.number)).toEqual(WRITTEN.map((item) => item.number));
    expect(api.sent[0]?.photos.map((picture) => atob(picture))).toEqual(WRITTEN.map((item) => `cut-${item.number}`));
    for (const item of WRITTEN) expect(JSON.stringify(api.sent[0]?.job)).not.toContain(`"${keyAnswer(item)}"`);

    // The first page: nothing more is sent (it has no handwriting); one card to check.
    fireEvent.change(camera, { target: { files: [photo('page1')] } });
    const cards = await screen.findByRole('region', { name: 'Check these' });
    expect(api.sent).toHaveLength(1);
    const unclear = CIRCLED[2];
    if (!unclear) throw new Error('no question');
    const card = cards.querySelector(`[data-check-card="${unclear.number}"]`) as HTMLElement;
    expect(card.getAttribute('data-check-why')).toBe('unclear');
    expect(card.textContent).toContain(`Right answer: ${keyAnswer(unclear)}`);

    // The handwriting comes back: one read, one the model was not sure of (a card, never a wrong answer).
    const [w1, w2] = WRITTEN;
    if (!w1 || !w2) throw new Error('no written');
    api.answers.set('job-0000000000000001', { status: 'done', created: NOW.toISOString(), result: { readings: { [String(w1.number)]: keyAnswer(w1), [String(w2.number)]: 'unclear', ...Object.fromEntries(WRITTEN.slice(2).map((item) => [String(item.number), keyAnswer(item)])) } } });
    await waitFor(() => expect(cards.querySelector(`[data-check-card="${w2.number}"]`)).not.toBeNull());
    // Nothing is marked while cards are open.
    expect((await saved(kid))?.markedAt).toBeNull();

    // One tap each: the unclear circle was right, the unclear writing is left alone by taking it off... tapped wrong.
    fireEvent.click(within(card).getByRole('button', { name: `Question ${unclear.number}: right` }));
    fireEvent.click(within(cards.querySelector(`[data-check-card="${w2.number}"]`) as HTMLElement).getByRole('button', { name: `Question ${w2.number}: wrong` }));
    await waitFor(async () => expect((await saved(kid))?.markedAt).not.toBeNull());
    const after = (await saved(kid)) as PrintedSheet;
    // Every counted question is settled: one circle read wrong, one written tapped wrong.
    expect(after.counted).toBe(COUNTED.length);
    expect(after.wrong).toEqual([CIRCLED[1]?.number, w2.number].sort((a, b) => (a ?? 0) - (b ?? 0)));
    expect(after.right).toBe(COUNTED.length - 2);
    expect(read).toEqual(['page2', 'page1']);
  });

  it('a card left alone leaves its question not marked: never wrong', async () => {
    const kid = await setUp('2');
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10);
    const { camera } = await open(kid);
    const record = (await saved(kid)) as PrintedSheet;
    standInReader(record, []);
    fireEvent.change(camera, { target: { files: [photo('page1')] } });
    await screen.findByRole('region', { name: 'Check these' });
    fireEvent.change(camera, { target: { files: [photo('page2')] } });
    await waitFor(() => expect(api.sent).toHaveLength(1));
    api.answers.set('job-0000000000000001', { status: 'done', created: NOW.toISOString(), result: { readings: Object.fromEntries(WRITTEN.map((item) => [String(item.number), keyAnswer(item)])) } });
    await waitFor(async () => expect((await saved(kid))?.photoPages.some((entry) => entry.slot >= 1000 && entry.readings !== null)).toBe(true));
    expect((await saved(kid))?.markedAt).toBeNull();
    // The grown-up leaves the page with the card open: the sheet marks itself without that question.
    fireEvent.click(screen.getByRole('button', { name: /Back|Done/ }));
    await waitFor(async () => expect((await saved(kid))?.markedAt).not.toBeNull());
    const after = (await saved(kid)) as PrintedSheet;
    expect(after.counted).toBe(COUNTED.length - 1);
    expect(after.wrong).toEqual([CIRCLED[1]?.number]);
    const { repo } = await openRepo();
    const answered = sheetAnswers(after, await repo.listAttempts(kid.id, {})).map((attempt) => attempt.id);
    expect(answered.some((id) => id.includes(`-${CIRCLED[2]?.number}`) && id.endsWith(String(CIRCLED[2]?.number)))).toBe(false);
  });

  it('a photo that cannot be read says why, and nothing of it is kept or sent', async () => {
    const kid = await setUp('2');
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10);
    const { marking, camera } = await open(kid);
    standInReader((await saved(kid)) as PrintedSheet, []);
    fireEvent.change(camera, { target: { files: [photo('blurred')] } });
    expect((await within(marking).findByRole('alert')).textContent).toBe('The photo is blurred. Hold still and take it again.');
    expect(api.sent).toEqual([]);
    expect((await saved(kid))?.photoPages).toEqual([]);
  });
});

// What a sheet still needs from a grown-up (the owner's ask of Dec 5, 2026: the progress row "should show the errors
// to be fixed as well"), and the cards being there again after the page was left.
describe('what a sheet with photos still needs', () => {
  const layoutWith = (kid: Child): PrintedSheet => ({ ...printedSheetFor(kid, REQUEST, [], 'Worksheet'), pageLayout: PAGE_LAYOUT, paperLayout: PAPER_LAYOUT });
  const at = NOW.toISOString();

  it('answers to check, pages not photographed, photos to retake and photos not read, each with its count', async () => {
    const kid = await setUp('2');
    const base = layoutWith(kid);
    expect(sheetNeeds(base)).toEqual([]);
    // Page 1 read on the phone: two circles read, the rest not.
    const some = Object.fromEntries(CIRCLED.slice(0, 2).map((item, n) => [String(item.number), rightLetter(n)]));
    let sheet: PrintedSheet = { ...base, photoPages: entriesForPage([], 1, some, at) };
    expect(toCheck(sheet)).toEqual(CIRCLED.slice(2).map((item) => item.number));
    expect(pagesMissing(sheet)).toEqual([2]);
    expect(sheetNeeds(sheet).map((need) => need.words)).toEqual([`${CIRCLED.length - 2} ${CIRCLED.length - 2 === 1 ? 'answer' : 'answers'} to check`, '1 page not photographed yet']);
    // A tap settles one; page 2 read with its handwriting out: nothing of it to check yet.
    const first = CIRCLED[2];
    if (!first) throw new Error('no question');
    sheet = { ...sheet, photoPages: withCropJob(entriesForPage(withTap(sheet.photoPages, first.number, 'right', at), 2, {}, at), 2, 0, 'job-x', at) };
    expect(toCheck(sheet)).toEqual(CIRCLED.slice(3).map((item) => item.number));
    expect(pagesMissing(sheet)).toEqual([]);
    // The handwriting comes back unread: those are answers to check too.
    sheet = { ...sheet, photoPages: sheet.photoPages.map((entry) => (entry.job === 'job-x' ? { ...entry, readings: {} } : entry)) };
    expect(toCheck(sheet)).toEqual([...CIRCLED.slice(3), ...WRITTEN].map((item) => item.number).sort((a, b) => a - b));
    // A photo refused on this device, and one the marking computer could not read.
    noteRefused(sheet.id, 'blurred');
    sheet = { ...sheet, photoPages: [...sheet.photoPages, { slot: 3, page: 3, job: 'job-y', sentAt: at, readings: null, failed: true, whole: false }] };
    const words = sheetNeeds(sheet).map((need) => need.words);
    expect(words).toContain('1 photo to retake: blurred');
    expect(words).toContain('1 could not be read');
    expect(needsLine([sheet, sheet])).toMatch(/answers to check · 2 photos to retake · 2 photos could not be read/);
    expect(sheetNeeds({ ...sheet, markedAt: at })).toEqual([]);
    expect(needsLine([{ ...base, id: 'another-sheet' }])).toBeNull();
  });

  it('the worksheets row lists them and its button goes straight to the cards, which are there again', async () => {
    const kid = await setUp('2');
    const api = fakeApi();
    setMarkPhotoApiForTests(api, 10);
    const { camera } = await open(kid);
    const record = (await saved(kid)) as PrintedSheet;
    standInReader(record, []);
    fireEvent.change(camera, { target: { files: [photo('page1')] } });
    await screen.findByRole('region', { name: 'Check these' });
    fireEvent.change(camera, { target: { files: [photo('blurred')] } });
    await waitFor(() => expect(screen.getByRole('region', { name: 'Marking' }).textContent).toContain('The photo is blurred'));

    // On the worksheets page: what needs fixing, with counts, and one button.
    openApp(`/parent/worksheets/${kid.id}`);
    const row = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(`[data-sheet-progress="${record.id}"]`);
      if (!found) throw new Error('no row');
      return found;
    });
    expect(row.textContent).toContain('1 of 1 photo read · 1 answer to check · 1 photo to retake: blurred · 1 page not photographed yet');
    expect(row.getAttribute('data-sheet-needs')).toBe('check:1 retake:1 missing:1');
    // Nothing was marked by leaving: a page is still to be photographed.
    expect((await saved(kid))?.markedAt).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: 'Fix' }));
    // The card is there again, with its cut-out, and one tap settles it.
    const cards = await screen.findByRole('region', { name: 'Check these' });
    const unclear = CIRCLED[2];
    if (!unclear) throw new Error('no question');
    const card = cards.querySelector(`[data-check-card="${unclear.number}"]`) as HTMLElement;
    expect(card.textContent).toContain(`Right answer: ${keyAnswer(unclear)}`);
    fireEvent.click(within(card).getByRole('button', { name: `Question ${unclear.number}: wrong` }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Check these' })).toBeNull());
    await waitFor(async () => expect(sheetNeeds((await saved(kid)) as PrintedSheet).map((need) => need.kind)).toEqual(['retake', 'missing']));
  });
});
