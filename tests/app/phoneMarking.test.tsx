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
const PAPER_LAYOUT = { tag: 7, pages: [1, 2].map((page) => ({ page, other: [], questions: [] })) };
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
