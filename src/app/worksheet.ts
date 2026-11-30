import type { Skill } from '../content/catalogue';
import { generateQuestion } from '../content/registry';
import { describeAnswer, describeVisual } from '../engine/describe';
import { maxLevelFor } from '../engine/grades';
import { levelToAsk } from '../engine/skillscore';
import type { Level, Question, Visual } from '../engine/types';
import type { Grade, SkillState } from '../storage/schema';
import { exampleFor } from './hints';

// Printable worksheets (plan section 21, which replaces 15.6 where they differ). The questions come from the
// same generators with fixed seeds, so a sheet and its answer key always match, and the same seed prints the
// same sheet again. A sheet is made of sections, one for each skill: Watch me (a worked example), Try with me
// (one question done together), then Your turn.

export type Shift = -1 | 0 | 1; // one level easier, the child's level, one harder
export interface SheetRequest {
  skillIds: string[];
  count: number; // the Your turn questions on the whole sheet
  shift: Shift;
  seed: number; // printed on the sheet
  grade: Grade; // the child's grade, which can cap a skill's levels (maxLevelFor) and picks the answer forms
}

// How a question is answered on paper (plan section 21, "A mix of answer forms").
// circle: circle the right one. write: write the number in a box. tracePick: every option is dotted and the
// child traces the one they choose. circleTrace: circle the answer, then trace it in a dotted row.
// own: the question type has a paper form of its own (number them, sort, draw a line, draw the hands...).
export type PaperForm = 'circle' | 'write' | 'tracePick' | 'circleTrace' | 'own';

export interface SheetItem {
  number: number;
  skill: Skill;
  question: Question;
  form: PaperForm;
  prompt: string; // the question's words, with the screen words made paper words
  answer: string; // for the answer key
  together: boolean; // Try with me: done with a grown-up, its answer shown faint
}
export interface SheetExample {
  question: Question;
  form: PaperForm;
  prompt: string;
  answer: string;
  steps: string[];
}
export interface SheetSection {
  skill: Skill;
  example: SheetExample | null; // Watch me
  items: SheetItem[]; // Try with me first, then Your turn
  traceRow: string[]; // pre-K and K: the section's numbers or letters to trace at the end; empty otherwise
}
export interface Sheet {
  sections: SheetSection[];
  items: SheetItem[]; // every numbered question, in order, for the answer key
  left: { skill: Skill; why: string }[]; // skills that could not go on paper
  young: boolean; // below grade 1: a grown-up reads the questions aloud
}

export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const TRIES = 12; // seeds tried for a question that works on paper
export const DIGIT_ROW = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
const TRACE_ROW_MAX = 10;

export function isYoung(grade: Grade): boolean {
  return grade === 'PK' || grade === 'K';
}

const isNumeral = (visual: Visual): boolean => visual.kind === 'text' && /^-?\d[\d,]*$/.test(visual.value);
const isLetter = (visual: Visual): boolean => visual.kind === 'text' && /^[A-Za-z]$/.test(visual.value);
// "Which number is greater?" asks about the options themselves: without them there is no one answer to write.
const COMPARES_OPTIONS = /\bWhich number is (more|less|greater|smaller|bigger|fewer|closer)\b/;

// The answer form for a question, by a fixed rule from the question, the grade and its place on the sheet,
// so a sheet mixes the forms and the same sheet prints the same way again.
export function paperForm(question: Question, grade: Grade, place: number): PaperForm {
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
    default:
      return 'own';
  }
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
    case 'order':
      return question.answerOrder.map((index) => index + 1).join(', ');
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
  }
}

// A question can go on paper unless it is heard: a listen question needs the voice (read-aloud sheets, W4).
export function onPaper(question: Question): boolean {
  return question.mode !== 'listen';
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

export function buildSheet(skills: readonly Skill[], states: readonly SkillState[], request: SheetRequest): Sheet {
  const byId = new Map(states.map((state) => [state.skillId, state]));
  const usable: Skill[] = [];
  const left: Sheet['left'] = [];
  const levelOf = (skill: Skill): Level => {
    // One harder never goes past what this child is asked (a young child's ceiling, when the skill has one).
    const top = maxLevelFor(skill, request.grade);
    const base = levelToAsk(byId.get(skill.id)?.score ?? 0, false, top);
    return Math.min(Math.max(base + request.shift, 1), top) as Level;
  };
  // A skill whose every try at this level is a listen question cannot go on paper.
  for (const skill of skills) {
    const level = levelOf(skill);
    const fits = Array.from({ length: TRIES }, (_, i) => generateQuestion(skill.id, level, request.seed + i)).some(onPaper);
    if (fits) usable.push(skill);
    else left.push({ skill, why: 'it is answered by listening, and a sheet of paper cannot speak' });
  }

  // The Your turn questions are shared out between the skills, the first skills taking any left over.
  const share = (index: number): number => Math.floor(request.count / usable.length) + (index < request.count % usable.length ? 1 : 0);
  const seen = new Set<string>();
  const sections: SheetSection[] = [];
  const items: SheetItem[] = [];
  usable.forEach((skill, index) => {
    const level = levelOf(skill);
    const wanted = 1 + share(index); // Try with me, then Your turn
    const questions: Question[] = [];
    const base = request.seed + index * 1009;
    for (let n = 0; questions.length < wanted && n < wanted * TRIES; n += 1) {
      const question = generateQuestion(skill.id, level, base + n);
      if (!onPaper(question) || seen.has(question.key)) continue;
      seen.add(question.key);
      questions.push(question);
    }
    if (questions.length === 0) return;
    const sectionItems = questions.map((question, i): SheetItem => {
      const form = paperForm(question, request.grade, items.length + i);
      return { number: items.length + i + 1, skill, question, form, prompt: paperPrompt(question), answer: paperAnswer(question, form), together: i === 0 };
    });
    items.push(...sectionItems);
    // Watch me: another question of the same skill and level, never one the child answers on this sheet.
    let example: SheetExample | null = null;
    for (const question of questions) {
      const worked = exampleFor(question);
      if (!worked || !onPaper(worked) || seen.has(worked.key)) continue;
      seen.add(worked.key);
      const form = paperForm(worked, request.grade, 0);
      example = { question: worked, form, prompt: paperPrompt(worked), answer: paperAnswer(worked, form), steps: worked.explanation.steps };
      break;
    }
    sections.push({ skill, example, items: sectionItems, traceRow: traceRowFor(sectionItems, request.grade) });
  });
  return { sections, items, left, young: isYoung(request.grade) };
}
