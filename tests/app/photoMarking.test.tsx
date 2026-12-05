import { describe, expect, it } from 'vitest';
import { shrunkSize } from '../../src/app/markPhotoApi';
import { countedItems } from '../../src/app/paperMarking';
import { UNCLEAR, jobQuestion, markFromPhoto, photoJob, readingIsRight, sameValue, readFromReadings, wrongFromReadings } from '../../src/app/photoMarking';
import { printedSheetFor, requestSkills } from '../../src/app/planSheet';
import type { SheetItem, SheetRequest } from '../../src/app/worksheet';
import { LETTERS, buildSheet, orderRows } from '../../src/app/worksheet';
import { CATALOGUE } from '../../src/content/catalogue';
import { describeVisual } from '../../src/engine/describe';
import type { Question } from '../../src/engine/types';
import { openRepo } from '../../src/storage/index';
import type { Grade, PrintedSheet } from '../../src/storage/schema';
import { NOW, setUp } from './practiceHelpers';

// Photo marking (plan section 21, W6): the job never holds the answers; readings are compared with the key, "unclear"
// and missing count as wrong, and the marks are saved straight away through the usual marking, for the printed day.
// The marking page itself, photos page by page (Dec 4, 2026), is tested in photoPages.test.tsx.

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
      const inOrder = q.answerOrder.join(' ');
      return LETTERS[orderRows(q).orders.findIndex((order) => order.join(' ') === inOrder)] ?? '';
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

  it('wrongFromReadings: every question read and not read right; unclear and missing ones are not marked, never wrong', () => {
    const sheet = SHEETS[2] ?? built({ skillIds: [], count: 0, shift: 0, seed: 1, grade: '1' });
    const counted = countedItems(sheet);
    const readings = Object.fromEntries(counted.map((item) => [String(item.number), rightReading(item)]));
    expect([...wrongFromReadings(sheet, readings)]).toEqual([]);
    const [first, second, third] = counted;
    if (!first || !second || !third) throw new Error('too few questions');
    readings[String(first.number)] = UNCLEAR;
    delete readings[String(second.number)];
    readings[String(third.number)] = 'not the answer';
    expect([...wrongFromReadings(sheet, readings)]).toEqual([third.number]);
    expect([...readFromReadings(sheet, readings)].sort((a, b) => a - b)).toEqual(counted.map((item) => item.number).filter((n) => n !== first.number && n !== second.number));
  });
});

describe('marking from the readings', () => {
  it('saves through the usual marking, for the printed day, with unclear and missing left not marked', async () => {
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
    expect(saved).toMatchObject({ right: 3, counted: 3, wrong: [] });
    const attempts = (await store.listAttempts(kid.id, {})).filter((attempt) => attempt.source === 'paper');
    expect(attempts).toHaveLength(3);
    expect(attempts.every((attempt) => attempt.day === printedDay)).toBe(true);
    expect(attempts.every((attempt) => attempt.correct)).toBe(true);
  });
});

describe('photos', () => {
  it('are made about 1600 pixels on the long side, never bigger', () => {
    expect(shrunkSize(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(shrunkSize(3024, 4032)).toEqual({ width: 1200, height: 1600 });
    expect(shrunkSize(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

