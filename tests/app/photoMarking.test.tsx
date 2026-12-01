import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { JobState, MarkPhotoApi } from '../../src/app/markPhotoApi';
import { setMarkPhotoApiForTests, shrunkSize } from '../../src/app/markPhotoApi';
import { countedItems } from '../../src/app/paperMarking';
import type { PhotoJob } from '../../src/app/photoMarking';
import { UNCLEAR, jobQuestion, markFromPhoto, photoJob, readingIsRight, sameValue, wrongFromReadings } from '../../src/app/photoMarking';
import { printedSheetFor, requestSkills } from '../../src/app/planSheet';
import type { SheetItem, SheetRequest } from '../../src/app/worksheet';
import { LETTERS, buildSheet, orderRows } from '../../src/app/worksheet';
import { CATALOGUE } from '../../src/content/catalogue';
import { describeVisual } from '../../src/engine/describe';
import type { Question } from '../../src/engine/types';
import { recentErrors } from '../../src/lib/errorLog';
import { openRepo } from '../../src/storage/index';
import { OfflineError } from '../../src/storage/online';
import type { Child, Grade, PrintedSheet } from '../../src/storage/schema';
import { NOW, openApp, setUp } from './practiceHelpers';

// Photo marking (plan section 21, W6): the job never holds the answers; readings are compared with the key, "unclear"
// and missing count as wrong, and the marks are saved straight away through the usual marking, for the printed day.

const repo = async () => (await openRepo()).repo;
const built = (request: SheetRequest) => buildSheet(requestSkills(request), [], request);

// What a perfect reader would report for a question, written out here from the paper forms.
function rightReading(item: SheetItem): string {
  const q = item.question;
  switch (q.type) {
    case 'choice':
      return item.form === 'circle' ? (LETTERS[q.answerIndex] ?? '') : describeVisual(q.options[q.answerIndex] ?? 'blank');
    case 'dragWord':
      return LETTERS[q.answerIndex] ?? '';
    case 'multiSelect':
      return q.answerIndexes.map((i) => LETTERS[i]).join(', ');
    case 'numberPad':
    case 'columnSum':
    case 'fillShape':
    case 'tapCount':
      return String(q.answer);
    case 'tiles':
    case 'aksharaTiles':
    case 'matraBuilder':
      return q.answer;
    case 'trace':
      return 'traced';
    case 'order': {
      if (item.form !== 'circleRow') return q.items.map((_, i) => q.answerOrder.indexOf(i) + 1).join(', ');
      // Circle the right row: the letter of the row that holds the numbers in the right order.
      const inOrder = q.answerOrder.map((i) => describeVisual(q.items[i] ?? 'blank')).join(' ');
      return LETTERS[orderRows(q as Parameters<typeof orderRows>[0]).rows.findIndex((row) => row.join(' ') === inOrder)] ?? '';
    }
    case 'sort':
      return q.bins.map((bin, b) => `${bin.label}: ${q.answerBin.flatMap((at, i) => (at === b ? [i + 1] : [])).join(', ')}`).join('; ');
    case 'match':
      return q.answerPairs.map(([l, r]) => `${l + 1}-${LETTERS[r]}`).join(', ');
    case 'numberLineTap':
      return q.line.denominator ? `${q.answer * q.line.denominator}/${q.line.denominator}` : String(q.answer);
    case 'setClock':
      return `${q.answer.hour}:${String(q.answer.minute).padStart(2, '0')}`;
    case 'buildBar':
      return q.answer.map((value) => value / (q.scale ?? 1)).join(', ');
  }
}

// The same question with a different right answer and nothing else changed.
function otherAnswer(q: Question): Question {
  switch (q.type) {
    case 'choice':
    case 'dragWord':
      return { ...q, answerIndex: (q.answerIndex + 1) % q.options.length };
    case 'multiSelect':
      return { ...q, answerIndexes: q.options.map((_, i) => i).filter((i) => !q.answerIndexes.includes(i)) };
    case 'numberPad':
    case 'columnSum':
    case 'fillShape':
    case 'tapCount':
      return { ...q, answer: q.answer + 7 };
    case 'tiles':
    case 'aksharaTiles':
    case 'matraBuilder':
      return { ...q, answer: `${q.answer}zz` };
    // A tracing has no answer to change: the job says only that there is a row to trace.
    case 'trace':
      return q;
    case 'order':
      return { ...q, answerOrder: [...q.answerOrder].reverse() };
    case 'sort':
      return { ...q, answerBin: q.answerBin.map((bin) => (bin + 1) % q.bins.length) };
    case 'match':
      return { ...q, answerPairs: q.answerPairs.map(([l, r]) => [l, (r + 1) % q.right.length] as [number, number]) };
    case 'numberLineTap':
      return { ...q, answer: q.answer + 1 };
    case 'setClock':
      return { ...q, answer: { hour: (q.answer.hour % 12) + 1, minute: q.answer.minute } };
    case 'buildBar':
      return { ...q, answer: q.answer.map((value) => value + (q.scale ?? 1)) };
  }
}

// A sheet of every skill of a grade, so every question type and paper form turns up.
function gradeSheet(grade: Grade, subject: string): ReturnType<typeof built> {
  const skills = CATALOGUE.filter((skill) => skill.grade === grade && skill.subject === subject && !skill.retired).map((skill) => skill.id);
  return built({ skillIds: skills, count: skills.length * 2, shift: 0, seed: 41, grade });
}
const SHEETS = [gradeSheet('PK', 'math'), gradeSheet('K', 'math'), gradeSheet('1', 'math'), gradeSheet('2', 'math'), gradeSheet('3', 'math'), gradeSheet('K', 'ela'), gradeSheet('1', 'ela'), gradeSheet('2', 'ela'), gradeSheet('1', 'reasoning')];
const ALL_ITEMS = SHEETS.flatMap((sheet) => countedItems(sheet));

describe('the job description', () => {
  it('lists every counted question, with its number, form, type and marks, and never Try with me', () => {
    const sheet = SHEETS[2] ?? built({ skillIds: [], count: 0, shift: 0, seed: 1, grade: '1' });
    const record = { id: 'sheet-1', request: { grade: '1' } } as unknown as PrintedSheet;
    const job = photoJob(record, sheet, 2);
    expect(job.photos).toBe(2);
    expect(job.questions.map((q) => q.number)).toEqual(countedItems(sheet).map((item) => item.number));
    const together = sheet.items.filter((item) => item.together).map((item) => item.number);
    expect(together.length).toBeGreaterThan(0);
    expect(job.questions.some((q) => together.includes(q.number))).toBe(false);
    for (const q of job.questions) expect(q.how.length).toBeGreaterThan(10);
  });

  it('never holds the answers: the same with any other right answer, and no answer field anywhere', () => {
    const types = new Set(ALL_ITEMS.map((item) => item.question.type));
    expect(types.size).toBeGreaterThanOrEqual(8);
    for (const item of ALL_ITEMS) {
      const entry = jobQuestion(item);
      expect(jobQuestion({ ...item, question: otherAnswer(item.question) }), `${item.skill.id} ${item.question.type}`).toEqual(entry);
      expect(JSON.stringify(entry)).not.toMatch(/"(answer|answers|correct|right|key)"/i);
    }
  });

  it('a write question holds no option at all, so nothing in it can be the number', () => {
    for (const item of ALL_ITEMS.filter((each) => each.form === 'write')) expect(jobQuestion(item).options).toBeUndefined();
  });
});

describe('comparing a reading with the key', () => {
  it('every question type reads right when the reading is what the child should have marked', () => {
    for (const item of ALL_ITEMS) expect(readingIsRight(item, rightReading(item)), `${item.skill.id} ${item.question.type} ${item.form}: ${rightReading(item)}`).toBe(true);
  });

  it('a wrong reading, "unclear", an empty one and a missing one are all wrong', () => {
    for (const item of ALL_ITEMS) {
      const other = { ...item, question: otherAnswer(item.question) };
      // A circled row's place comes from the question, not its answer, so a wrong row is any other letter.
      if (item.form === 'circleRow') for (const letter of LETTERS.slice(0, 3).filter((each) => each !== rightReading(item))) expect(readingIsRight(item, letter), `${item.skill.id} ${letter}`).toBe(false);
      else expect(readingIsRight(other, rightReading(item)), `${item.skill.id} ${item.question.type}`).toBe(false);
      expect(readingIsRight(item, UNCLEAR)).toBe(false);
      expect(readingIsRight(item, ' Unclear ')).toBe(false);
      expect(readingIsRight(item, '')).toBe(false);
      expect(readingIsRight(item, undefined)).toBe(false);
    }
  });

  it('normalises: trims, digits only for numbers, commas in big numbers, letters in any case, end marks', () => {
    expect(sameValue(' 1,234 ', '1234')).toBe(true);
    expect(sameValue('1234', '1,234')).toBe(true);
    expect(sameValue('12 apples', '12')).toBe(true);
    expect(sameValue('13', '12')).toBe(false);
    expect(sameValue('seven', '7')).toBe(false);
    expect(sameValue(' Cat. ', 'cat')).toBe(true);
    expect(sameValue('b', 'B')).toBe(true);
    const circle = ALL_ITEMS.find((item) => item.question.type === 'choice' && item.form === 'circle');
    if (!circle || circle.question.type !== 'choice') throw new Error('no circled choice');
    const letter = LETTERS[circle.question.answerIndex] ?? '';
    expect(readingIsRight(circle, letter.toLowerCase())).toBe(true);
    expect(readingIsRight(circle, `(${letter})`)).toBe(true);
    // The option itself, written out, is right too.
    expect(readingIsRight(circle, describeVisual(circle.question.options[circle.question.answerIndex] ?? 'blank'))).toBe(true);
  });

  it('wrongFromReadings: every counted question not read right, missing ones included', () => {
    const sheet = SHEETS[2] ?? built({ skillIds: [], count: 0, shift: 0, seed: 1, grade: '1' });
    const counted = countedItems(sheet);
    const readings = Object.fromEntries(counted.map((item) => [String(item.number), rightReading(item)]));
    expect([...wrongFromReadings(sheet, readings)]).toEqual([]);
    const [first, second, third] = counted;
    if (!first || !second || !third) throw new Error('too few questions');
    readings[String(first.number)] = UNCLEAR;
    delete readings[String(second.number)];
    expect([...wrongFromReadings(sheet, readings)].sort((a, b) => a - b)).toEqual([first.number, second.number]);
  });
});

describe('marking from the readings', () => {
  it('saves through the usual marking, for the printed day, with unclear and missing as wrong', async () => {
    const kid = await setUp('1');
    const store = await repo();
    const request: SheetRequest = { skillIds: ['M-1-B1'], count: 5, shift: 0, seed: 12, grade: '1' };
    const record = printedSheetFor(kid, request, [], 'Worksheet');
    const printedDay = '2026-03-07'; // two days before NOW
    const older: PrintedSheet = { ...record, day: printedDay };
    await store.savePrintedSheet(older);
    const sheet = built(older.request);
    const counted = countedItems(sheet);
    const readings = Object.fromEntries(counted.map((item) => [String(item.number), rightReading(item)]));
    readings[String(counted[0]?.number)] = UNCLEAR;
    delete readings[String(counted[3]?.number)];
    const marking = markFromPhoto({ child: kid, printed: older, built: sheet, states: [], readings, at: NOW });
    await store.saveMarking(marking);
    const saved = (await store.listPrintedSheets(kid.id))[0];
    expect(saved).toMatchObject({ right: 3, counted: 5, wrong: [counted[0]?.number, counted[3]?.number].sort((a, b) => (a ?? 0) - (b ?? 0)) });
    const attempts = (await store.listAttempts(kid.id, {})).filter((attempt) => attempt.source === 'paper');
    expect(attempts).toHaveLength(5);
    expect(attempts.every((attempt) => attempt.day === printedDay)).toBe(true);
    expect(attempts.filter((attempt) => !attempt.correct)).toHaveLength(2);
  });
});

describe('photos', () => {
  it('are made about 1600 pixels on the long side, never bigger', () => {
    expect(shrunkSize(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(shrunkSize(3024, 4032)).toEqual({ width: 1200, height: 1600 });
    expect(shrunkSize(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

// ---- The marking page, with a stand-in for the server ----

interface FakeApi extends MarkPhotoApi {
  sent: { job: PhotoJob; photos: string[] }[];
  states: JobState[]; // answered in turn; the last one repeats
  checks: number;
  offline: boolean;
}

function fakeApi(): FakeApi {
  const api: FakeApi = {
    sent: [],
    states: [],
    checks: 0,
    offline: false,
    async shrink(file) {
      return btoa(await file.text());
    },
    async send(job, photos) {
      if (api.offline) throw new OfflineError();
      api.sent.push({ job, photos });
      return 'job-0123456789abcdef';
    },
    async check() {
      api.checks += 1;
      const state = api.states.length > 1 ? api.states.shift() : api.states[0];
      if (!state) throw new OfflineError();
      return state;
    },
  };
  return api;
}

const photoFile = (text: string): File => new File([text], 'page.jpg', { type: 'image/jpeg' });

async function openMarking(kid: Child, record: PrintedSheet) {
  const user = openApp(`/parent/worksheets/${kid.id}/mark/${record.id}`);
  const marking = await screen.findByRole('region', { name: 'Marking' });
  return { user, marking };
}

async function printed(kid: Child): Promise<PrintedSheet> {
  const record = printedSheetFor(kid, { skillIds: ['M-1-B1'], count: 4, shift: 0, seed: 31, grade: '1' }, [], 'Worksheet');
  await (await repo()).savePrintedSheet(record);
  return record;
}

describe('the marking page: Mark from a photo', () => {
  it('takes a photo per page, sends them with the job, reads, compares with the key and saves straight away', async () => {
    const kid = await setUp('1');
    const record = await printed(kid);
    const sheet = built(record.request);
    const counted = countedItems(sheet);
    const api = fakeApi();
    const readings = Object.fromEntries(counted.map((item) => [String(item.number), rightReading(item)]));
    readings[String(counted[1]?.number)] = UNCLEAR;
    api.states = [
      { status: 'waiting', created: NOW.toISOString(), result: null },
      { status: 'reading', created: NOW.toISOString(), result: null },
      { status: 'done', created: NOW.toISOString(), result: { readings } },
    ];
    setMarkPhotoApiForTests(api, 10);
    const { user, marking } = await openMarking(kid, record);

    const input = marking.querySelector<HTMLInputElement>('[data-photo-input]');
    if (!input) throw new Error('no photo input');
    expect(input.getAttribute('capture')).toBe('environment');
    expect(input.multiple).toBe(true);
    expect(input.accept).toBe('image/*');
    expect(within(marking).getByRole('button', { name: /Mark from a photo/ })).toBeTruthy();
    await user.upload(input, photoFile('page one'));
    expect(within(marking).getByText('1 photo ready.')).toBeTruthy();
    await user.upload(input, photoFile('page two'));
    expect(within(marking).getByText('2 photos ready.')).toBeTruthy();
    await user.click(within(marking).getByRole('button', { name: /Send for marking/ }));

    const status = await within(marking).findByText(/Marked from the photo: 3 of 4 right/);
    expect(status).toBeTruthy();
    expect(api.sent).toHaveLength(1);
    expect(api.sent[0]?.photos).toEqual([btoa('page one'), btoa('page two')]);
    expect(api.sent[0]?.job.questions.map((q) => q.number)).toEqual(counted.map((item) => item.number));
    expect(api.checks).toBeGreaterThanOrEqual(3);
    const wrongList = within(marking).getByRole('list', { name: 'Wrong on the photo' });
    expect([...wrongList.querySelectorAll('[data-photo-wrong]')].map((li) => li.getAttribute('data-photo-wrong'))).toEqual([String(counted[1]?.number)]);
    expect(within(marking).queryByRole('button', { name: /Save marks/ })).toBeNull();

    const saved = (await (await repo()).listPrintedSheets(kid.id))[0];
    expect(saved).toMatchObject({ right: 3, counted: 4, wrong: [counted[1]?.number], photoJob: 'job-0123456789abcdef' });
    expect(saved?.markedAt).not.toBeNull();
    const attempts = (await (await repo()).listAttempts(kid.id, {})).filter((attempt) => attempt.source === 'paper');
    expect(attempts.map((attempt) => attempt.day)).toEqual(Array(4).fill(record.day));
    // Marked: the page stops asking.
    const checks = api.checks;
    await new Promise((done) => setTimeout(done, 50));
    expect(api.checks).toBe(checks);
    expect(recentErrors()).toEqual([]);
  });

  it('keeps the job on the sheet: opened again later, it picks up the reading, and says when the computer is asleep', async () => {
    const kid = await setUp('1');
    const record = { ...(await printed(kid)), photoJob: 'job-from-before-0123' };
    await (await repo()).savePrintedSheet(record);
    const api = fakeApi();
    // Sent two minutes ago and still waiting.
    api.states = [{ status: 'waiting', created: new Date(NOW.getTime() - 120_000).toISOString(), result: null }];
    setMarkPhotoApiForTests(api, 10);
    const { marking } = await openMarking(kid, record);
    expect(await within(marking).findByText(/Waiting for the marking computer to wake up/)).toBeTruthy();
    // Tap-to-mark stays while it waits.
    expect(within(marking).getAllByRole('switch')).toHaveLength(4);
    expect(within(marking).queryByRole('button', { name: /Mark from a photo/ })).toBeNull();
    const counted = countedItems(built(record.request));
    api.states = [{ status: 'done', created: NOW.toISOString(), result: { readings: Object.fromEntries(counted.map((item) => [String(item.number), rightReading(item)])) } }];
    expect(await within(marking).findByText(/Marked from the photo: 4 of 4 right/)).toBeTruthy();
    expect(within(marking).queryByRole('list', { name: 'Wrong on the photo' })).toBeNull();
  });

  it('just sent, it says Reading the photo', async () => {
    const kid = await setUp('1');
    const record = { ...(await printed(kid)), photoJob: 'job-from-before-0123' };
    await (await repo()).savePrintedSheet(record);
    const api = fakeApi();
    api.states = [{ status: 'waiting', created: NOW.toISOString(), result: null }];
    setMarkPhotoApiForTests(api, 10);
    const { marking } = await openMarking(kid, record);
    expect(await within(marking).findByText('Reading the photo…')).toBeTruthy();
  });

  it('offline: a visible error, nothing sent, the sheet stays unmarked and tap-to-mark still works', async () => {
    const kid = await setUp('1');
    const record = await printed(kid);
    const api = fakeApi();
    api.offline = true;
    setMarkPhotoApiForTests(api, 10);
    const { user, marking } = await openMarking(kid, record);
    const input = marking.querySelector<HTMLInputElement>('[data-photo-input]');
    if (!input) throw new Error('no photo input');
    await user.upload(input, photoFile('page one'));
    await user.click(within(marking).getByRole('button', { name: /Send for marking/ }));
    expect((await within(marking).findByRole('alert')).textContent).toMatch(/No internet, so the photos were not sent. The sheet is not marked/);
    const saved = (await (await repo()).listPrintedSheets(kid.id))[0];
    expect(saved).toMatchObject({ markedAt: null, photoJob: null });
    expect(within(marking).getByRole('button', { name: /Save marks/ })).toBeTruthy();
  });

  it('a reading that failed: a visible error, the job is forgotten and the sheet stays unmarked', async () => {
    const kid = await setUp('1');
    const record = { ...(await printed(kid)), photoJob: 'job-from-before-0123' };
    await (await repo()).savePrintedSheet(record);
    const api = fakeApi();
    api.states = [{ status: 'failed', created: NOW.toISOString(), result: { error: 'could_not_read' } }];
    setMarkPhotoApiForTests(api, 10);
    const { marking } = await openMarking(kid, record);
    expect((await within(marking).findByRole('alert')).textContent).toMatch(/could not read the photos/);
    await waitFor(async () => expect((await (await repo()).listPrintedSheets(kid.id))[0]).toMatchObject({ markedAt: null, photoJob: null }));
    expect(within(marking).getByRole('button', { name: /Mark from a photo/ })).toBeTruthy();
  });
});
