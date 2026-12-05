import { z } from 'zod';
import { describeAnswer, describeVisual } from '../engine/describe';
import type { Question, Visual } from '../engine/types';
import { sameWord } from '../hindi/text';
import type { Child, PrintedSheet, SkillState } from '../storage/schema';
import type { Marking } from './paperMarking';
import { countedItems, markSheet } from './paperMarking';
import type { PaperForm, Sheet, SheetItem } from './worksheet';
import { LETTERS, boxRanks, circlesRow, orderRows, ordersNumbers, paperAnswer } from './worksheet';

// Photo marking (plan section 21, W6, the owner's choices of Nov 29, 2026). A grown-up photographs a finished sheet;
// the marking computer at home reads what the child wrote or circled for each question and nothing else. It is
// never told the answers: the job lists each counted question's number, its answer form and the marks it can hold.
// The app then compares each reading with its own key and saves straight away through the usual marking (markSheet),
// with no review step. A question read as "unclear", or not read at all, counts as wrong (the owner's choice).

export const UNCLEAR = 'unclear';
// What is reported for a row of dotted letters the child traced over.
export const TRACED = 'traced';
// A grown-up's own verdict on a question, kept among the readings (the "Check these" cards, Dec 5, 2026): it says
// right or wrong outright, whatever the question is, and stands over any reading of that question.
export const SAID_RIGHT = '=right';
export const SAID_WRONG = '=wrong';
export const isVerdict = (reading: string | undefined): boolean => reading === SAID_RIGHT || reading === SAID_WRONG;

// What the marking computer can expect to find for one question.
// letter: one circled letter (A, B, C...). letters: every circled letter. option: one of the printed options,
// traced or circled. number: digits. word: a written word. time: clock hands. numbers: a list of numbers in order.
// groups: item numbers written into named groups. pairs: lines drawn from numbers to letters.
export type MarkKind = 'letter' | 'letters' | 'option' | 'number' | 'word' | 'time' | 'numbers' | 'groups' | 'pairs';

export interface JobQuestion {
  number: number;
  form: PaperForm;
  type: Question['type'];
  page: number | null; // the photo it is on, when known; printed pages break where the browser puts them, so null
  marks: MarkKind;
  how: string; // what is on the paper and how to report it, in plain words
  options?: { letter?: string; is: string }[]; // every option printed, in order; none of them is marked right
  groups?: string[]; // sort: the groups' names
}

// Since Dec 4, 2026 (the owner's choice: photos sent page by page) each photo is a job of its own, listing only the
// questions on its page when the page is known (`sheetPage` of `sheetPages`), or every counted question when it is
// not. The questions' own `page` stays null, so the marking computer asks about each listed question on its one
// photo, as it always has. The two new fields are extra: a marking computer that does not know them ignores them.
export interface PhotoJob {
  kind: 'sprout-sheet';
  version: 1;
  sheetId: string;
  grade: string;
  photos: number;
  sheetPage?: number | null;
  sheetPages?: number | null;
  // Answers read on the phone (the owner's design of Dec 4, 2026): each photo is not a page but a small piece cut
  // out of one, holding one question's handwriting; each question's `page` is then the photo it is in.
  crops?: boolean;
  questions: JobQuestion[];
}

// A written number answer has a box for each digit (the owner's choice of Dec 4, 2026).
const WRITTEN_NUMBER = 'A number written in a row of boxes, one digit in each box. Report the digits written, in order.';

const shown = (visual: Visual): string => describeVisual(visual);
const lettered = (options: readonly Visual[]): { letter: string; is: string }[] => options.map((option, i) => ({ letter: LETTERS[i] ?? '?', is: shown(option) }));

// The job entry for one question: the marks it can hold, never which one is right.
export function jobQuestion(item: SheetItem): JobQuestion {
  const { number, form, question } = item;
  const base = { number, form, type: question.type, page: null };
  switch (question.type) {
    case 'choice':
      if (form === 'circle') return { ...base, marks: 'letter', how: 'Options printed with letters A, B, C. The child circles one. Report the letter circled.', options: lettered(question.options) };
      if (form === 'write') return { ...base, marks: 'number', how: WRITTEN_NUMBER };
      if (form === 'tracePick') return { ...base, marks: 'option', how: 'Every option is printed in dotted lines. The child traces one. Report the option traced, as printed.', options: question.options.map((option) => ({ is: shown(option) })) };
      return { ...base, marks: 'option', how: 'The child circles one option, then traces it in a dotted row of digits or letters. Report what was circled or traced.', options: question.options.map((option) => ({ is: shown(option) })) };
    case 'multiSelect':
      return { ...base, marks: 'letters', how: 'Options printed with letters A, B, C. The child circles every one that fits. Report every letter circled, separated by commas.', options: lettered(question.options) };
    case 'numberPad':
      return form === 'circleTrace'
        ? { ...base, marks: 'number', how: 'A dotted row of digits 0 to 9. The child circles one digit and traces it. Report that digit.' }
        : { ...base, marks: 'number', how: WRITTEN_NUMBER };
    case 'columnSum':
      return { ...base, marks: 'number', how: 'A sum written in columns; the child writes the answer under the line. Report the digits of the answer.' };
    case 'fillShape':
      return { ...base, marks: 'number', how: 'A number written in a box. Report the digits written.' };
    case 'tapCount':
      return { ...base, marks: 'number', how: 'Pictures in a group. The child circles some of them. Report how many pictures are circled, as digits.' };
    case 'tiles':
      return { ...base, marks: 'word', how: 'A word written on a line. Report the letters as written.' };
    case 'dragWord':
      return { ...base, marks: 'letter', how: 'A sentence with a gap, and options printed with letters A, B, C. The child circles one. Report the letter circled.', options: lettered(question.options) };
    case 'order':
      // Circle the right row: the rows are not listed, since which numbers each row holds comes from the answer.
      if (form === 'circleRow') return { ...base, marks: 'letter', how: `Three rows of the same ${ordersNumbers(question) ? 'numbers' : 'pictures'}, lettered A, B, C. The child circles one whole row. Report the letter of the row circled.` };
      return { ...base, marks: 'numbers', how: `${question.items.length} words or sentences, each with a box. The child writes 1, 2, 3 in the boxes. Report the numbers in the boxes from left to right, separated by commas.` };
    case 'sort':
      return { ...base, marks: 'groups', how: 'Numbered things, and groups with names. The child writes each thing\'s number in a group. Report each group as "name: numbers", groups separated by semicolons.', groups: question.bins.map((bin) => bin.label) };
    case 'match':
      return { ...base, marks: 'pairs', how: 'Things numbered 1, 2, 3 on the left and lettered A, B, C on the right. The child draws lines. Report each line as number-letter, such as 1-B, separated by commas.' };
    case 'numberLineTap':
      return { ...base, marks: 'number', how: 'A number line. The child draws a dot on it. Report the number at the dot, a fraction as 3/4.' };
    case 'setClock':
      return { ...base, marks: 'time', how: 'A clock face. The child draws the hands. Report the time shown as H:MM.' };
    case 'buildBar':
      return { ...base, marks: 'numbers', how: `${question.categories.length} rows of boxes. The child colours boxes in each row. Report how many boxes are coloured in each row, top to bottom, separated by commas.` };
    // Hindi (plan section 22).
    case 'aksharaTiles':
      return { ...base, marks: 'word', how: 'A Hindi word written on a line, in Devanagari. Report the word as written, in Devanagari.' };
    case 'matraBuilder':
      return { ...base, marks: 'word', how: 'A Hindi letter with a vowel sign written on a line, in Devanagari. Report it as written, in Devanagari.' };
    case 'trace':
      return { ...base, marks: 'word', how: `A row of dotted letters to trace over. Report "${TRACED}" when the child drew over the dotted letters, and "${UNCLEAR}" when the row was left as printed.` };
  }
}

// The whole job: every counted question (not Try with me), never an answer.
export function photoJob(printed: PrintedSheet, built: Sheet, photos: number): PhotoJob {
  return { kind: 'sprout-sheet', version: 1, sheetId: printed.id, grade: printed.request.grade, photos, questions: countedItems(built).map(jobQuestion) };
}

// One page's job: one photo, and the questions on that page only. `page` null: the page is not known, so every
// counted question is listed and the marking computer says "unclear" for the ones not on the photo.
export function pageJob(printed: PrintedSheet, items: readonly SheetItem[], page: number | null, pages: number | null): PhotoJob {
  return { kind: 'sprout-sheet', version: 1, sheetId: printed.id, grade: printed.request.grade, photos: 1, sheetPage: page, sheetPages: pages, questions: items.map(jobQuestion) };
}

// Handwriting jobs: the phone reads the circled answers itself and sends only what was written by hand, each
// question's answer cut out of the photo as a small picture of its own. Up to CROPS_A_JOB of them go in one job (the
// server takes six photos a job), each question naming its picture, so a page of sums is two or three small jobs.
// As always, a job never holds an answer.
export const CROPS_A_JOB = 6;

export function cropJobs(printed: PrintedSheet, items: readonly SheetItem[], page: number | null, pages: number | null): PhotoJob[] {
  const jobs: PhotoJob[] = [];
  for (let from = 0; from < items.length; from += CROPS_A_JOB) {
    const group = items.slice(from, from + CROPS_A_JOB);
    jobs.push({
      kind: 'sprout-sheet',
      version: 1,
      sheetId: printed.id,
      grade: printed.request.grade,
      photos: group.length,
      sheetPage: page,
      sheetPages: pages,
      crops: true,
      questions: group.map((item, index) => ({ ...jobQuestion(item), page: index + 1 })),
    });
  }
  return jobs;
}

// ---- Comparing a reading with the key ----

const digits = (text: string): string => text.replace(/[^0-9]/g, '');
const words = (text: string): string =>
  text
    .trim()
    .toLowerCase()
    .replace(/[“”"'‘’]/g, '')
    .replace(/[.!?,;:]+$/g, '')
    .replace(/\s+/g, ' ');
const isNumberText = (text: string): boolean => /^-?\d[\d,]*$/.test(text.trim());
const numberList = (text: string): number[] => (text.match(/\d+/g) ?? []).map(Number);
const sameList = (one: readonly unknown[], two: readonly unknown[]): boolean => one.length === two.length && one.every((each, i) => each === two[i]);
const oneLetter = (text: string): string | null => {
  const found = text.trim().toUpperCase().match(/^\(?([A-Z])\)?[.:)]?$/);
  return found?.[1] ?? null;
};
const clock = (text: string): string | null => {
  const found = /(\d{1,2})\s*[:.]\s*(\d{2})/.exec(text) ?? /^\s*(\d{1,2})\s*o'?\s*clock/i.exec(text);
  if (!found) return null;
  return `${Number(found[1])}:${found[2] ?? '00'}`;
};

// Whether a value read off the paper is the key's value: digits only for numbers (commas in big numbers allowed),
// letters in any case, words trimmed and without end marks.
export function sameValue(reading: string, value: string): boolean {
  if (isNumberText(value)) return digits(reading).length > 0 && digits(reading) === digits(value);
  return words(reading) === words(value);
}

const optionValue = (question: Question & { options: Visual[] }, index: number): string => shown(question.options[index] ?? { kind: 'text', value: '', size: 'm' });

// Whether what was read for a question is its right answer. "unclear", an empty reading or none is wrong.
export function readingIsRight(item: SheetItem, reading: string | undefined): boolean {
  if (reading === undefined) return false;
  if (isVerdict(reading)) return reading === SAID_RIGHT;
  const text = reading.trim();
  if (text.length === 0 || text.toLowerCase() === UNCLEAR) return false;
  const { question, form } = item;
  switch (question.type) {
    case 'choice': {
      const value = optionValue(question, question.answerIndex);
      if (form === 'circle') return oneLetter(text) === LETTERS[question.answerIndex] || (oneLetter(text) === null && sameValue(text, value));
      return sameValue(text, value);
    }
    case 'dragWord': {
      const value = optionValue(question, question.answerIndex);
      return oneLetter(text) === LETTERS[question.answerIndex] || (oneLetter(text) === null && sameValue(text, value));
    }
    case 'multiSelect': {
      const read = [...new Set((text.toUpperCase().match(/\b[A-Z]\b/g) ?? []).sort())];
      const want = question.answerIndexes.map((index) => LETTERS[index] ?? '?').sort();
      return sameList(read, want);
    }
    case 'numberPad':
    case 'columnSum':
    case 'fillShape':
    case 'tapCount':
      return sameValue(text, String(question.answer));
    case 'tiles':
      return sameValue(text, question.answer);
    // Hindi is compared in one spelling, as the app compares it.
    case 'aksharaTiles':
    case 'matraBuilder':
      return sameWord(text.replace(/\s+/g, ''), question.answer);
    case 'trace':
      return words(text) === TRACED;
    case 'numberLineTap':
      return words(text).replace(/\s/g, '') === words(describeAnswer(question)).replace(/\s/g, '');
    case 'setClock':
      return clock(text) !== null && clock(text) === clock(describeAnswer(question));
    case 'order':
      // Circle the right row: its letter, or the row's numbers read out in order.
      if (form === 'circleRow' && circlesRow(question)) {
        const { rows, right } = orderRows(question);
        const letter = oneLetter(text);
        if (letter !== null) return letter === LETTERS[right];
        const row = rows[right] ?? [];
        return ordersNumbers(question) ? sameList(numberList(text), numberList(row.join(' '))) : words(text) === words(row.join(', '));
      }
      // The box by each thing holds its place in the order.
      return sameList(numberList(text), boxRanks(question));
    case 'buildBar': {
      const scale = question.scale ?? 1;
      return sameList(
        numberList(text),
        question.answer.map((value) => value / scale),
      );
    }
    case 'sort': {
      const read = new Map<string, string>();
      for (const part of text.split(/[;\n]/)) {
        // A group's name can hold a colon itself ("Soft c: /s/"), so the numbers are after the last one.
        const at = part.lastIndexOf(':');
        const name = at < 0 ? '' : part.slice(0, at);
        if (name.trim().length > 0) read.set(words(name), numberList(part.slice(at + 1)).sort((a, b) => a - b).join(','));
      }
      return question.bins.every((bin, b) =>
        (read.get(words(bin.label)) ?? '') ===
        question.answerBin
          .flatMap((at, item) => (at === b ? [item + 1] : []))
          .sort((x, y) => x - y)
          .join(','),
      );
    }
    case 'match': {
      const read = [...text.toUpperCase().matchAll(/(\d+)\s*[-–—>:=]+\s*([A-Z])/g)].map((pair) => `${pair[1]}-${pair[2]}`).sort();
      const want = question.answerPairs.map(([left, right]) => `${left + 1}-${LETTERS[right] ?? '?'}`).sort();
      return sameList(read, want);
    }
  }
}

// Whether a question was read at all: it has a reading, and the reading is not "unclear".
export function isRead(reading: string | undefined): reading is string {
  return reading !== undefined && reading.trim() !== '' && reading.trim().toLowerCase() !== UNCLEAR;
}

// The questions the readings mark: every counted one that was read. One with no reading, or an unclear one, is left
// not marked, never marked wrong (the owner's choice, Dec 5, 2026: a page not photographed is not a wrong answer).
export function readFromReadings(built: Sheet, readings: Readonly<Record<string, string>>): Set<number> {
  return new Set(countedItems(built).flatMap((item) => (isRead(readings[String(item.number)]) ? [item.number] : [])));
}

// The question numbers marked wrong from the readings: every one read, and not read as its right answer.
export function wrongFromReadings(built: Sheet, readings: Readonly<Record<string, string>>): Set<number> {
  return new Set(countedItems(built).flatMap((item) => (isRead(readings[String(item.number)]) && !readingIsRight(item, readings[String(item.number)]) ? [item.number] : [])));
}

// What the marking computer sends back, as the app reads it.
export const photoResultSchema = z.object({ readings: z.record(z.string(), z.string()) });
export type PhotoResult = z.infer<typeof photoResultSchema>;

// Marks a sheet from a photo's readings, through the usual marking: answers count for the day it was printed for.
// A question that was not read is left not marked.
export function markFromPhoto(input: { child: Child; printed: PrintedSheet; built: Sheet; states: readonly SkillState[]; readings: Readonly<Record<string, string>>; at: Date }): Marking {
  const { readings, ...rest } = input;
  return markSheet({ ...rest, wrong: wrongFromReadings(input.built, readings), marked: readFromReadings(input.built, readings) });
}

// The key's answer, for the list of wrong ones shown after marking.
export const keyAnswer = (item: SheetItem): string => paperAnswer(item.question, item.form);
