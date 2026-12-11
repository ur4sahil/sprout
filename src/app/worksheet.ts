import type { Skill } from '../content/catalogue';
import { generateQuestion, generatorFor, subjectWindow } from '../content/registry';
import { describeAnswer, describeVisual, sayText } from '../engine/describe';
import { maxLevelFor } from '../engine/grades';
import { levelToAsk } from '../engine/skillscore';
import type { Level, Question, Visual } from '../engine/types';
import { reviewLevel } from '../engine/review';
import type { Grade, SheetKind, SkillState } from '../storage/schema';
import type { sheetRequestSchema } from '../storage/schema';
import type { z } from 'zod';
import { gateFor } from './hindiGate';
import { exampleFor } from './hints';

// Printable worksheets (plan section 21, which replaces 15.6 where they differ). The questions come from the
// same generators with fixed seeds, so a sheet and its answer key always match, and the same seed prints the
// same sheet again. A sheet is made of sections, one for each skill: Watch me (a worked example), Try with me
// (one question done together), then Your turn.

export type Shift = -1 | 0 | 1; // one level easier, the child's level, one harder
// skillIds and count: the Your turn questions on the whole sheet, shared out between the skills. seed: printed on the
// sheet. grade: the child's grade, which can cap a skill's levels (maxLevelFor) and picks the answer forms.
// sections (W2, Print today's plan): one entry for each skill in order, with its exact Your turn count, its kind
// (review, practice, new, mixed) and the plan part it belongs to; skillIds and count are then not read.
// levels: the level each skill is asked at, kept with a printed sheet so it is built the same again (sheetLevels).
export type SheetRequest = z.infer<typeof sheetRequestSchema>;

// How a question is answered on paper (plan section 21, "A mix of answer forms").
// circle: circle the right one. write: write the number in a box. tracePick: every option is dotted and the
// child traces the one they choose. circleTrace: circle the answer, then trace it in a dotted row.
// circleRow: numbers to put in order print as three rows of the same numbers, lettered A, B, C; the child circles the
// row in order (the owner's choice, Dec 1, 2026: writing 1, 2, 3 in boxes was not clear to a small child).
// own: the question type has a paper form of its own (number them, sort, draw a line, draw the hands...).
export type PaperForm = 'circle' | 'write' | 'tracePick' | 'circleTrace' | 'circleRow' | 'own';

export interface SheetItem {
  number: number;
  skill: Skill;
  question: Question;
  form: PaperForm;
  prompt: string; // the question's words, with the screen words made paper words
  answer: string; // for the answer key
  together: boolean; // Try with me: done with a grown-up, its answer shown faint
  readAloud: boolean; // a listen question: the grown-up reads the script, the child's page shows only what to circle
  script: string; // what the grown-up says, exactly what the app says (sayText of prompt.speak); empty when not read aloud
}
export interface SheetExample {
  question: Question;
  form: PaperForm;
  prompt: string;
  answer: string;
  steps: string[];
  readAloud: boolean; // Watch me for a listen skill: the grown-up does the example aloud, so its script is shown inline
  script: string;
}
export interface SheetSection {
  skill: Skill;
  kind: SheetKind; // custom for a made sheet; the plan part's kind on Today's plan
  part: string; // the plan part's heading ("Review", "Math practice"), empty on a made sheet
  example: SheetExample | null; // Watch me
  items: SheetItem[]; // Try with me first, then Your turn
  traceRow: string[]; // pre-K and K: the section's numbers or letters to trace at the end; empty otherwise
}
export interface Sheet {
  sections: SheetSection[];
  items: SheetItem[]; // every numbered question, in order, for the answer key
  left: { skill: Skill; why: string }[]; // skills that could not go on paper
  young: boolean; // below grade 1: a grown-up reads the questions aloud
  readAloud: boolean; // some questions are read aloud: the grown-up's words are printed with each one
}

export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const TRIES = 12; // seeds tried for a question that works on paper
const APART_TRIES = 8; // times as many for a section that keeps its words apart: most seeds ask a word asked just before
export const DIGIT_ROW = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
const TRACE_ROW_MAX = 10;

export function isYoung(grade: Grade): boolean {
  return grade === 'PK' || grade === 'K';
}

const isNumeral = (visual: Visual): boolean => visual.kind === 'text' && /^-?\d[\d,]*$/.test(visual.value);
const isLetter = (visual: Visual): boolean => visual.kind === 'text' && /^[A-Za-z]$/.test(visual.value);
const numberOf = (text: string): number => Number(text.replace(/,/g, ''));
// "Which number is greater?" asks about the options themselves: without them there is no one answer to write.
const COMPARES_OPTIONS = /\bWhich number is (more|less|greater|smaller|bigger|fewer|closer)\b/;

// The answer form for a question, by a fixed rule from the question, the grade and its place on the sheet,
// so a sheet mixes the forms and the same sheet prints the same way again.
export function paperForm(question: Question, grade: Grade, place: number): PaperForm {
  const form = formFor(question, grade, place);
  // A listen question is about finding what was heard among the options, so they stay on the page: never a
  // box to write in with the options gone.
  return question.mode === 'listen' && form === 'write' && (question.type === 'choice' || question.type === 'multiSelect') ? 'circle' : form;
}

function formFor(question: Question, grade: Grade, place: number): PaperForm {
  const young = isYoung(grade);
  switch (question.type) {
    case 'choice': {
      const numbers = question.options.every(isNumeral) && !COMPARES_OPTIONS.test(question.prompt.text);
      const letters = question.options.every(isLetter);
      const small = numbers && question.options.every((option) => option.kind === 'text' && option.value.length === 1);
      // Circle, then trace needs a row to trace in: 0 to 9 for one-digit numbers, the alphabet for a letter.
      const rowFits = small || letters;
      if (young && (numbers || letters)) {
        const turn = grade === 'K' && numbers ? (['tracePick', 'circleTrace', 'write'] as const)[place % 3] : (['tracePick', 'circleTrace'] as const)[place % 2];
        if (turn === 'circleTrace' && !rowFits) return grade === 'K' ? 'write' : 'tracePick';
        return turn ?? 'tracePick';
      }
      return numbers ? 'write' : 'circle';
    }
    case 'multiSelect':
      return 'circle';
    case 'numberPad':
      return young && question.answer >= 0 && question.answer <= 9 && place % 2 === 1 ? 'circleTrace' : 'write';
    case 'columnSum':
      return 'write';
    case 'order':
      return circlesRow(question) && question.mode !== 'listen' ? 'circleRow' : 'own';
    default:
      return 'own';
  }
}

// ---- Circle the right row (the owner's choices, Dec 1, 2026) ----
// A question that puts 3 or more numbers, or 3 or more pictures (shapes by size, bars, a picture story), in order
// prints as three rows of the same things: the right order and two wrong ones. Words and sentences to put in order
// keep the boxes to number.

type OrderQuestion = Extract<Question, { type: 'order' }>;
const MAX_ROW_ITEMS = 6; // every order of up to 6 things can be listed to find two wrong rows

const orderSized = (question: Question): question is OrderQuestion => question.type === 'order' && question.items.length >= 3 && question.items.length <= MAX_ROW_ITEMS;

export function ordersNumbers(question: Question): question is OrderQuestion {
  return orderSized(question) && question.items.every(isNumeral);
}

// Pictures to put in order: no words or numbers in them.
export function ordersPictures(question: Question): question is OrderQuestion {
  return orderSized(question) && question.items.every((item) => item.kind !== 'text');
}

// Whether an order question prints as rows to circle.
export function circlesRow(question: Question): question is OrderQuestion {
  return ordersNumbers(question) || ordersPictures(question);
}

export interface OrderRows {
  orders: number[][]; // each row as the places of the question's items, A first
  rows: string[][]; // what each row shows: the numbers, a bar's length, or each picture described
  right: number; // which row is in order
  descending: boolean; // numbers biggest first
  how: string; // what to do: "Circle the row that goes from smallest to biggest."
}

// Every order of 0..n-1, first to last in dictionary order.
function permutations(n: number): number[][] {
  if (n === 0) return [[]];
  const out: number[][] = [];
  for (let first = 0; first < n; first += 1) for (const rest of permutations(n - 1)) out.push([first, ...rest.map((each) => (each >= first ? each + 1 : each))]);
  return out;
}

// A fixed place for the right row from the question's key (32-bit FNV-1a), so it is not always A and a reprinted
// or re-marked sheet is the same. Not randomness: the same question always gives the same place.
function placeFrom(key: string, places: number): number {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(key)) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % places;
}

// The other end of an order the app names by its first word ("shortest first"): bars lying down are long or short.
const OTHER_END: Record<string, string> = { smallest: 'biggest', biggest: 'smallest', largest: 'smallest', tallest: 'shortest', longest: 'shortest', shortest: 'tallest' };

// What to do, in the app's own words for the order: "from smallest to biggest", "the story in order".
function rowsHow(question: OrderQuestion, descending: boolean): string {
  if (question.items.every(isNumeral)) return `Circle the row that goes from ${descending ? 'biggest to smallest' : 'smallest to biggest'}.`;
  const text = question.prompt.text;
  if (/first, next, last/.test(text)) return 'Circle the row that tells the story in order.';
  const span = /\bfrom (\w+) to (\w+)/.exec(text);
  if (span) return `Circle the row that goes from ${span[1]} to ${span[2]}.`;
  const first = /\b(\w+est) first\b/.exec(text)?.[1];
  const lying = question.items.every((item) => item.kind === 'bar' && item.orientation === 'horizontal');
  const other = first === 'shortest' && lying ? 'longest' : first ? OTHER_END[first] : undefined;
  return first && other ? `Circle the row that goes from ${first} to ${other}.` : 'Circle the row that is in order.';
}

// The three rows, built only from the question: the right order, then the first two different wrong ones of the
// order as given, the right order backwards, and every other order in turn.
export function orderRows(question: OrderQuestion): OrderRows {
  const label = (index: number): string => {
    const item = question.items[index];
    return item === undefined ? '' : item.kind === 'text' ? item.value : item.kind === 'bar' ? String(item.length) : describeVisual(item);
  };
  const sameness = (order: readonly number[]): string => JSON.stringify(order.map((index) => question.items[index] ?? null));
  const right = question.answerOrder;
  const shown = question.items.map((_, index) => index);
  const wrong: number[][] = [];
  for (const order of [shown, [...right].reverse(), ...permutations(question.items.length)]) {
    if (wrong.length === 2) break;
    if (sameness(order) !== sameness(right) && !wrong.some((each) => sameness(each) === sameness(order))) wrong.push(order);
  }
  const at = placeFrom(question.key, wrong.length + 1);
  const orders = [...wrong];
  orders.splice(at, 0, [...right]);
  const first = question.items[right[0] ?? 0];
  const last = question.items[right[right.length - 1] ?? 0];
  const descending = first?.kind === 'text' && last?.kind === 'text' && numberOf(first.value) > numberOf(last.value);
  return { orders, rows: orders.map((order) => order.map(label)), right: at, descending, how: rowsHow(question, descending) };
}

// The words of a circle-the-row question: the question, then what to do.
export const ORDER_ROWS_QUESTION = 'Which row is in order?';
export function orderRowsHow(rows: OrderRows): string {
  return rows.how;
}

// The question's words on paper: nothing to tap, drag or slide.
export function paperPrompt(question: Question): string {
  let text = question.prompt.text;
  const swaps: [RegExp, string][] = [
    [/Tap a number, then tap the group with that many\./, 'Draw a line from each number to the group with that many.'],
    [/Tap an? (shape|picture|word|number), then tap its group\./, 'Write each number in its group.'],
    [/Tap (them|the numbers|the words) from /, 'Number $1 from '],
    [/Tap the (.+?) first\./, 'Write 1 by the $1.'],
    [/Drag the (\w+) that goes in the box\./, 'Circle the $1 that goes in the box.'],
    [/Drag it into this space\./, 'Write it in the space.'],
    [/Move the right mark to the end of the sentence\./, 'Circle the right mark for the end of the sentence.'],
    [/Tap the line to put the dot on /, 'Draw a dot on the line at '],
    [/Tap the letters that come /, 'Write the letters that come '],
    [/\bTap\b/g, 'Circle'],
    [/\btap\b/g, 'circle'],
    [/\bDrag\b/g, 'Write'],
    [/\bdrag\b/g, 'write'],
  ];
  for (const [from, to] of swaps) text = text.replace(from, to);
  return text;
}

// An order question on paper with a box by each thing: the number to write in each box, in the order the boxes
// are printed, which is that thing's place in the order (1 for the first).
export function boxRanks(question: OrderQuestion): number[] {
  return question.items.map((_, index) => question.answerOrder.indexOf(index) + 1);
}

// What the answer key says: the real answer, never only a letter to look up.
export function paperAnswer(question: Question, form: PaperForm = 'circle'): string {
  switch (question.type) {
    case 'choice': {
      const value = describeVisual(question.options[question.answerIndex] ?? { kind: 'text', value: '', size: 'm' });
      return form === 'circle' ? `${LETTERS[question.answerIndex] ?? ''}: ${value}` : value;
    }
    case 'multiSelect':
      return question.answerIndexes.map((index) => `${LETTERS[index] ?? ''}: ${describeVisual(question.options[index] ?? { kind: 'text', value: '', size: 'm' })}`).join(', ');
    case 'numberPad':
      return String(question.answer);
    case 'tapCount':
      return `circle ${question.answer}`;
    case 'order': {
      // The boxes: what goes in each box, left to right, which is each thing's place in the order.
      if (form !== 'circleRow' || !circlesRow(question)) return boxRanks(question).join(', ');
      const { rows, right } = orderRows(question);
      const row = rows[right] ?? [];
      // Numbers as printed ("B: 2 3 5"); bars by their lengths ("B: bars 3, 5, 7 long"); other pictures named.
      const shown = question.items.every(isNumeral) ? row.join(' ') : question.items.every((item) => item.kind === 'bar') ? `bars ${row.join(', ')} long` : row.join(', ');
      return `${LETTERS[right] ?? ''}: ${shown}`;
    }
    case 'sort':
      return question.bins.map((bin, b) => `${bin.label}: ${question.answerBin.flatMap((at, item) => (at === b ? [item + 1] : [])).join(', ')}`).join('; ');
    case 'match':
      return question.answerPairs.map(([left, right]) => `${left + 1}–${LETTERS[right]}`).join(', ');
    case 'tiles':
      return question.answer;
    case 'numberLineTap':
    case 'setClock':
    case 'buildBar':
      return describeAnswer(question);
    case 'columnSum':
    case 'fillShape':
      return String(question.answer);
    case 'dragWord':
      return `${LETTERS[question.answerIndex] ?? ''}: ${describeVisual(question.options[question.answerIndex] ?? 'blank')}`;
    // Hindi (plan section 22): the word or the akshara to write; a tracing has nothing to look up.
    case 'aksharaTiles':
    case 'matraBuilder':
      return question.answer;
    case 'trace':
      return `${question.glyph}, traced`;
  }
}

// Read-aloud sheets (plan section 21, W4): a listen question goes on paper with its script for the grown-up,
// built from the very words the app says, and the child's page shows only this instruction, never the words
// heard (a listen question never shows its target).
export const LISTEN_PROMPT = 'Listen to your grown-up.';

export function isReadAloud(question: Question): boolean {
  return question.mode === 'listen';
}

// What the grown-up says for a listen question: exactly what the app says, written out (letter sounds as /b/).
export function readAloudScript(question: Question): string {
  return isReadAloud(question) ? sayText(question.prompt.speak) : '';
}

// A question can go on paper unless it is heard and has nothing for a grown-up to read aloud. Every skill in
// the catalogue goes on paper (tested), so the Left off notice stays only as a guard.
export function onPaper(question: Question): boolean {
  return !isReadAloud(question) || readAloudScript(question).length > 0;
}

// The target a listen question asks for, from its facts, as the app's validation reads it.
function listenTarget(question: Question): string | null {
  const target = isReadAloud(question) ? question.facts.target : undefined;
  return target === undefined ? null : String(target).toLowerCase();
}

// Whether words show a listen question's target as a whole word (the app's validation rule 14).
function showsTarget(text: string, target: string): boolean {
  const word = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${word}([^a-z0-9]|$)`).test(text.toLowerCase());
}

// Words printed by a question on the child's page. A listen question's sight word can be "the", "circle", "one"
// or "it", so any sentence of an instruction that holds its target is left off; its drawing still says what
// to do. Other questions keep every word.
export function pageWords(text: string, question: Question): string {
  const target = listenTarget(question);
  if (target === null) return text;
  return (text.match(/[^.?!:]+[.?!:]*/g) ?? [])
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0 && !showsTarget(sentence, target))
    .join(' ');
}

// The listen instruction, or just "Listen." when the target is "to" or "your".
function listenPrompt(question: Question): string {
  return pageWords(LISTEN_PROMPT, question) || 'Listen.';
}

// The numbers or letters a young child traces at the end of a section: every option the section offered,
// right and wrong together, so the row gives nothing away.
function traceRowFor(items: readonly SheetItem[], grade: Grade): string[] {
  if (!isYoung(grade)) return [];
  const values = new Set<string>();
  for (const { question } of items) {
    if (question.type !== 'choice') continue;
    for (const option of question.options) if (isNumeral(option) || isLetter(option)) values.add(option.kind === 'text' ? option.value : '');
  }
  const list = [...values].filter((value) => value.length > 0);
  const numeric = list.every((value) => /^\d+$/.test(value));
  return list.sort((a, b) => (numeric ? Number(a) - Number(b) : a.localeCompare(b))).slice(0, TRACE_ROW_MAX);
}

// The level a skill is asked at on a sheet: the child's level, one easier or one harder, never past what this child is
// asked (a young child's ceiling, when the skill has one). A review part asks at the review level, as the app's review does.
// A level kept on a printed sheet is used as it was: a sheet is built again from its record to mark it, and must hold
// the very questions on the paper even when a ceiling came in after it was printed (the Reasoning ceiling of Dec 10, 2026).
function levelFor(skill: Skill, states: readonly SkillState[], request: SheetRequest, kind: SheetKind): Level {
  const top = maxLevelFor(skill, request.grade);
  const kept = request.levels?.[skill.id];
  if (kept !== undefined) return Math.min(kept, skill.maxLevel) as Level;
  if (kind === 'review') return reviewLevel(top);
  const base = levelToAsk(states.find((state) => state.skillId === skill.id)?.score ?? 0, false, top);
  return Math.min(Math.max(base + request.shift, 1), top) as Level;
}

const kindOf = (request: SheetRequest, skillId: string): SheetKind => request.sections?.find((entry) => entry.skillId === skillId)?.kind ?? 'custom';

// What a question shows, whatever order its options, pictures or tiles are in: its skill and level, its words (what
// is said too, for a listen question hides its target), its picture, and the sorted list of things shown. Two
// questions with the same content are the same question shuffled (the same story pictures in another order, the same
// numbers to put in order). A type with nothing to shuffle is its key.
export function sameContent(question: Question): string {
  const things = (list: readonly unknown[]): string[] => list.map((each) => JSON.stringify(each)).sort();
  const shownThings = (): string[] | null => {
    switch (question.type) {
      case 'choice':
      case 'multiSelect':
      case 'dragWord':
        return things(question.options);
      case 'order':
        return things(question.items);
      case 'sort':
        return [...things(question.items), ...things(question.bins.map((bin) => bin.label))];
      case 'match':
        return [...things(question.left), '|', ...things(question.right)];
      case 'tiles':
      case 'aksharaTiles':
        return things(question.bank);
      case 'matraBuilder':
        return [...things(question.consonants), '|', ...things(question.matras)];
      default:
        return null;
    }
  };
  const list = shownThings();
  if (list === null) return question.key;
  const extra = question.type === 'dragWord' ? [question.before, question.after] : [];
  return JSON.stringify([question.skillId, question.level, question.prompt.text, question.prompt.speak, question.stimulus ?? null, extra, list]);
}

// The level of every skill on a sheet as it is printed now, kept with the printed sheet (W2).
export function sheetLevels(skills: readonly Skill[], states: readonly SkillState[], request: SheetRequest): Record<string, Level> {
  return Object.fromEntries(skills.map((skill) => [skill.id, levelFor(skill, states, request, kindOf(request, skill.id))]));
}

export function buildSheet(skills: readonly Skill[], states: readonly SkillState[], request: SheetRequest): Sheet {
  const usable: Skill[] = [];
  const left: Sheet['left'] = [];
  const levelOf = (skill: Skill): Level => levelFor(skill, states, request, kindOf(request, skill.id));
  // A skill whose every try at this level is a listen question cannot go on paper.
  for (const skill of skills) {
    if (usable.includes(skill) || left.some((each) => each.skill === skill)) continue;
    const level = levelOf(skill);
    const fits = Array.from({ length: TRIES }, (_, i) => generateQuestion(skill.id, level, request.seed + i)).some(onPaper);
    if (fits) usable.push(skill);
    else left.push({ skill, why: 'it is answered by listening, and it has nothing for a grown-up to read aloud' });
  }

  // A made sheet shares the Your turn questions out between the skills, the first skills taking any left over.
  // Today's plan names each skill's exact count, kind and part, in plan order.
  const share = (index: number): number => Math.floor(request.count / usable.length) + (index < request.count % usable.length ? 1 : 0);
  const entries: { skill: Skill; count: number; kind: SheetKind; part: string }[] = request.sections
    ? request.sections.flatMap((entry) => {
        const skill = usable.find((each) => each.id === entry.skillId);
        return skill && entry.count > 0 ? [{ skill, count: entry.count, kind: entry.kind, part: entry.part }] : [];
      })
    : usable.map((skill, index) => ({ skill, count: share(index), kind: 'custom' as const, part: '' }));
  const seen = new Set<string>();
  const shown = new Set<string>(); // what each question shows (sameContent), for a sheet made with `distinct`
  const sections: SheetSection[] = [];
  const items: SheetItem[] = [];
  entries.forEach(({ skill, count, kind, part }, index) => {
    const level = levelOf(skill);
    const wanted = 1 + count; // Try with me, then Your turn
    const questions: Question[] = [];
    const base = request.seed + index * 1009;
    // The listening gate: a Hindi letters question that names a word the child had not heard when the sheet was made
    // is passed over. Held back, they fill the section only when nothing else is left to ask.
    const accept = request.heard ? gateFor(skill, new Set(request.heard)) : undefined;
    const held: Question[] = [];
    // A sheet made with `distinct` also holds back a question that shows what one already on the sheet shows (the same
    // pictures in another order): it fills the section only when the level has nothing else to ask.
    const repeats: Question[] = [];
    // A sheet made with `apart` keeps a skill's subjects apart, as the app does (registry: subjectWindow): a question
    // on a word one of the section's last few questions asked is held back, and fills the section only when the
    // level has nothing else to ask.
    const subjectOf = generatorFor(skill.id).subject?.of;
    const window = request.apart ? subjectWindow(generatorFor(skill.id), level) : 0;
    const subject = (question: Question): string | null => subjectOf?.(question.facts) ?? null;
    const lately = (): (string | null)[] => (window === 0 ? [] : questions.map(subject).filter((each) => each !== null).slice(-window));
    const soon: Question[] = [];
    const span = wanted * TRIES * (window > 0 ? APART_TRIES : 1);
    for (let n = 0; questions.length < wanted && n < span; n += 1) {
      const question = generateQuestion(skill.id, level, base + n);
      if (!onPaper(question) || seen.has(question.key)) continue;
      if (window > 0 && lately().includes(subject(question))) {
        if (!soon.some((each) => each.key === question.key)) soon.push(question);
        continue;
      }
      // A repeat is not on the sheet until it is used, so it can still be another section's question or a Watch me.
      if (request.distinct && (!accept || accept(question)) && shown.has(sameContent(question))) {
        if (!repeats.some((each) => each.key === question.key)) repeats.push(question);
        continue;
      }
      seen.add(question.key);
      if (accept && !accept(question)) held.push(question);
      else {
        questions.push(question);
        if (request.distinct) shown.add(sameContent(question));
      }
    }
    while (questions.length < wanted && repeats.length > 0) {
      const repeat = repeats.shift() as Question;
      // The same key can come again later with other pictures and be taken then: a key is never on a sheet twice.
      if (seen.has(repeat.key)) continue;
      seen.add(repeat.key);
      questions.push(repeat);
    }
    // Short of questions (a word with one set of pictures cannot come round twice): the word asked longest ago.
    while (questions.length < wanted && soon.length > 0) {
      const asked = questions.map(subject);
      const left = soon.filter((each) => !seen.has(each.key));
      const early = left.reduce<Question | undefined>((best, each) => (best === undefined || asked.lastIndexOf(subject(each)) < asked.lastIndexOf(subject(best)) ? each : best), undefined);
      if (!early) break;
      seen.add(early.key);
      questions.push(early);
    }
    while (questions.length < wanted && held.length > 0) questions.push(held.shift() as Question);
    if (questions.length === 0) return;
    const sectionItems = questions.map((question, i): SheetItem => {
      const form = paperForm(question, request.grade, items.length + i);
      const readAloud = isReadAloud(question);
      return { number: items.length + i + 1, skill, question, form, prompt: readAloud ? listenPrompt(question) : form === 'circleRow' ? ORDER_ROWS_QUESTION : paperPrompt(question), answer: paperAnswer(question, form), together: i === 0, readAloud, script: readAloudScript(question) };
    });
    items.push(...sectionItems);
    // Watch me: another question of the same skill and level, never one the child answers on this sheet.
    // For a listen skill its script is on the child's page, so it never asks for a target the section asks for.
    const targets = new Set(questions.map(listenTarget).filter((target): target is string => target !== null));
    let example: SheetExample | null = null;
    // With `distinct`, a worked example that shows what a question on the sheet shows is taken only when no other is.
    function* workedOnes(): Generator<Question> {
      if (request.distinct) {
        for (const question of questions) {
          const worked = exampleFor(question);
          if (worked && !shown.has(sameContent(worked))) yield worked;
        }
        // None of the hints' examples is new: another question of the level, from seeds past the ones the section tried.
        for (let n = 0; n < TRIES * 4; n += 1) {
          const other = generateQuestion(skill.id, level, base + span + n);
          if (!shown.has(sameContent(other))) yield other;
        }
      }
      for (const question of questions) {
        const worked = exampleFor(question);
        if (worked) yield worked;
      }
    }
    for (const worked of workedOnes()) {
      if (!onPaper(worked) || seen.has(worked.key)) continue;
      const target = listenTarget(worked);
      if (target !== null && targets.has(target)) continue;
      seen.add(worked.key);
      if (request.distinct) shown.add(sameContent(worked));
      const form = paperForm(worked, request.grade, 0);
      const readAloud = isReadAloud(worked);
      example = { question: worked, form, prompt: readAloud ? listenPrompt(worked) : form === 'circleRow' ? ORDER_ROWS_QUESTION : paperPrompt(worked), answer: paperAnswer(worked, form), steps: worked.explanation.steps, readAloud, script: readAloudScript(worked) };
      break;
    }
    sections.push({ skill, kind, part, example, items: sectionItems, traceRow: traceRowFor(sectionItems, request.grade) });
  });
  return { sections, items, left, young: isYoung(request.grade), readAloud: items.some((item) => item.readAloud) };
}
