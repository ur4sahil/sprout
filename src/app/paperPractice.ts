import { skillById } from '../content/catalogue';
import type { WordGroup, GroupWord } from '../content/data/categories';
import { GROUP_WORDS, groupsClash, wordClashesWithGroup } from '../content/data/categories';
import type { ColorName } from '../content/data/colors';
import type { ColourPicture, ColourRegion } from '../content/data/colourPictures';
import { COLOUR_PICTURE_NAMES, COLOUR_PICTURES } from '../content/data/colourPictures';
import { COUNTABLES } from '../content/data/countables';
import { HINDI_CONJUNCTS, HINDI_CONSONANTS, HINDI_DIGITS, HINDI_GLYPH_GAP, HINDI_LETTERS, HINDI_MATRAS, HINDI_NUKTA, HINDI_VOWELS, hindiGlyph } from '../content/data/hindi/strokes';
import { ALPHABET } from '../content/data/letters';
import { ASKING, SHOUTING, TELLING } from '../content/data/sentences';
import type { SightSet } from '../content/data/sightWords';
import { ALL_SIGHT_WORDS, SIGHT_WORDS } from '../content/data/sightWords';
import type { Rng } from '../engine/rng';
import { makeRng } from '../engine/rng';
import type { Attempt, Grade, SkillState } from '../storage/schema';

// Paper-only practice (plan section 21, phase W5): sheet kinds the app does not have on screen. Each sheet is
// made from its kind, the items a grown-up chose (letters, numbers, words, a picture or two groups) and a seed,
// so the same address prints the same sheet. Nothing here is saved or counted: a printed practice sheet has
// no questions to mark.

export type PracticeKind = 'traceLetters' | 'traceNumbers' | 'writeNumbers' | 'sightWords' | 'copySentence' | 'colourByNumber' | 'cutAndGlue' | 'traceHindiLetters' | 'traceHindiNumbers';

export const PRACTICE_KINDS: readonly { kind: PracticeKind; name: string }[] = [
  { kind: 'traceLetters', name: 'Trace letters' },
  { kind: 'traceNumbers', name: 'Trace numbers' },
  { kind: 'writeNumbers', name: 'Write numbers' },
  { kind: 'sightWords', name: 'Sight words' },
  { kind: 'copySentence', name: 'Copy a sentence' },
  { kind: 'colourByNumber', name: 'Colour by number' },
  { kind: 'cutAndGlue', name: 'Cut and glue' },
  { kind: 'traceHindiLetters', name: 'Trace Hindi letters' },
  { kind: 'traceHindiNumbers', name: 'Trace Hindi numbers' },
];

// Hindi tracing (plan section 22) is offered for every grade: Hindi has its own levels, not school grades.
export const HINDI_KINDS: readonly PracticeKind[] = ['traceHindiLetters', 'traceHindiNumbers'];

export function isPracticeKind(value: string): value is PracticeKind {
  return PRACTICE_KINDS.some((each) => each.kind === value);
}

export function kindName(kind: PracticeKind): string {
  return PRACTICE_KINDS.find((each) => each.kind === kind)?.name ?? kind;
}

// The kinds offered for a grade (the owner's plan): pre-K traces letters and numbers and cuts and glues;
// kindergarten has all but copying a sentence, the hardest; from grade 1, sight words, sentences and colour by
// number with harder sums. The two Hindi tracing sheets come last, for every grade.
export function kindsFor(grade: Grade): PracticeKind[] {
  const own = ((): PracticeKind[] => {
    if (grade === 'PK') return ['traceLetters', 'traceNumbers', 'cutAndGlue'];
    if (grade === 'K') return ['traceLetters', 'traceNumbers', 'writeNumbers', 'sightWords', 'colourByNumber', 'cutAndGlue'];
    return ['sightWords', 'copySentence', 'colourByNumber'];
  })();
  return [...own, ...HINDI_KINDS];
}

export interface PracticeRequest {
  kind: PracticeKind;
  items: string[];
  seed: number;
  grade: Grade;
}

export interface ColourSum {
  region: ColourRegion;
  sum: string; // "2+1", written in the region
  answer: number;
}

interface Common {
  seed: number;
  answers: string[]; // the answer key; empty when the sheet has nothing to check
}
export type PracticeSheet = Common &
  (
    | { kind: 'traceLetters'; letters: string[] } // small letters: each prints with its capital
    | { kind: 'traceNumbers'; numbers: string[] }
    | { kind: 'writeNumbers'; counts: { emoji: string; count: number }[]; upTo: number; given: boolean[] }
    | { kind: 'sightWords'; words: string[] }
    | { kind: 'copySentence'; sentences: string[] }
    | { kind: 'colourByNumber'; picture: ColourPicture; key: { number: number; colour: ColorName }[]; sums: ColourSum[] }
    | { kind: 'cutAndGlue'; groups: [WordGroup, WordGroup]; pictures: GroupWord[] }
    | { kind: 'traceHindiLetters'; letters: string[] } // Devanagari letters and vowel signs, each one whole glyph
    | { kind: 'traceHindiNumbers'; numbers: string[] } // the digits ० to ९
  );

const MAX_LETTERS = 6;
const MAX_NUMBERS = 6;
const MAX_WORDS = 6;
const LETTER_CHUNK = 4;
const WORD_CHUNK = 6;
export const NUMBER_CHUNKS: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4],
  [5, 6, 7, 8, 9],
  [10, 11, 12, 13, 14],
  [15, 16, 17, 18, 19, 20],
];
export const CUT_PAIRS: readonly [WordGroup, WordGroup][] = [
  ['animals', 'food'],
  ['vehicles', 'clothes'],
  ['animals', 'vehicles'],
  ['food', 'clothes'],
  ['people', 'animals'],
  ['things', 'plants'],
];
// Hindi letters in the sets they are taught in (plan section 22): the first seven letters with ा, then the
// vowels, the consonants row by row, the joined letters, and the vowel signs.
const MAX_HINDI = 8;
const hindiRows = (from: number, sizes: readonly number[]): string[][] => {
  let at = from;
  return sizes.map((size) => HINDI_CONSONANTS.slice(at, (at += size)));
};
export const HINDI_LETTER_SETS: readonly { label: string; letters: readonly string[] }[] = [
  { label: 'First letters', letters: ['क', 'ब', 'स', 'म', 'प', 'न', 'ल', 'ा'] },
  { label: 'Vowels', letters: HINDI_VOWELS.slice(0, 7) },
  { label: 'Vowels', letters: HINDI_VOWELS.slice(7) },
  ...hindiRows(0, [5, 5, 5, 5, 5, 4, 4]).map((letters) => ({ label: 'Consonants', letters })),
  { label: 'Joined letters', letters: [...HINDI_CONJUNCTS, ...HINDI_NUKTA] },
  { label: 'Vowel signs', letters: HINDI_MATRAS.slice(0, 7) },
  { label: 'Vowel signs', letters: HINDI_MATRAS.slice(7) },
];
export const HINDI_NUMBER_SETS: readonly (readonly string[])[] = [HINDI_DIGITS.slice(0, 5), HINDI_DIGITS.slice(5)];
const HINDI_TRACEABLE: readonly string[] = [...HINDI_LETTERS, ...HINDI_MATRAS];

// A Hindi letter's last stroke is its top line; a vowel sign and a digit have none.
export function hasTopLine(glyph: string): boolean {
  return HINDI_LETTERS.includes(glyph.normalize('NFC'));
}

// How many times a Hindi glyph fits on a trace row: wide letters (आ, औ) get fewer.
export function hindiRepeats(glyph: string): number {
  const width = hindiGlyph(glyph)?.width ?? 100;
  return Math.max(2, Math.min(5, Math.floor(940 / (width + HINDI_GLYPH_GAP))));
}

const SIGHT_SKILL: Record<SightSet, string> = { 1: 'E-K-C1', 2: 'E-K-C2', 3: 'E-K-C3', 4: 'E-1-B1' };

export const groupName = (group: WordGroup): string => group.charAt(0).toUpperCase() + group.slice(1);

function chunks<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const unique = <T>(list: readonly T[]): T[] => [...new Set(list)];

// ---- the generators ----

function writeNumbers(rng: Rng, items: string[]): PracticeSheet {
  const upTo = items[0] === '20' ? 20 : 10;
  const pictures = rng.sample(COUNTABLES, 6);
  const counts = rng.sample(Array.from({ length: 10 }, (_, i) => i + (upTo === 20 ? 6 : 1)), 6).map((count, i) => ({ emoji: pictures[i]?.emoji ?? '⭐', count }));
  // 1 is always given, so the child sees where to start; at least half the rest are left to write.
  const given = Array.from({ length: upTo }, (_, i) => i === 0 || rng.bool(0.35));
  for (let i = upTo - 1, blanks = given.filter((each) => !each).length; i > 0 && blanks < Math.ceil(upTo / 2); i -= 1) {
    if (given[i]) {
      given[i] = false;
      blanks += 1;
    }
  }
  const missing = given.flatMap((shown, i) => (shown ? [] : [i + 1]));
  return { kind: 'writeNumbers', seed: 0, counts, upTo, given, answers: [...counts.map((each, i) => `Box ${i + 1}: ${each.count}`), `Missing numbers: ${missing.join(', ')}`] };
}

// The numbers a grade's colour-by-number answers are drawn from, and a sum that makes one.
function targetsFor(grade: Grade): number[] {
  if (grade === 'K') return Array.from({ length: 9 }, (_, i) => i + 2); // 2 to 10
  if (grade === '1') return Array.from({ length: 15 }, (_, i) => i + 4); // 4 to 18
  if (grade === '2') return Array.from({ length: 30 }, (_, i) => i + 11); // 11 to 40
  return unique(Array.from({ length: 81 }, (_, i) => (Math.floor(i / 9) + 2) * ((i % 9) + 2))).sort((a, b) => a - b); // times tables 2 to 10
}

function sumFor(rng: Rng, grade: Grade, target: number): string {
  if (grade === 'K') {
    const a = rng.int(1, target - 1);
    return `${a}+${target - a}`;
  }
  if (grade === '1' || grade === '2') {
    const most = grade === '1' ? 10 : 30;
    if (rng.bool()) {
      const b = rng.int(1, grade === '1' ? Math.min(9, 20 - target) : 20);
      return `${target + b}−${b}`;
    }
    const a = rng.int(Math.max(1, target - most), Math.min(most, target - 1));
    return `${a}+${target - a}`;
  }
  const pairs = Array.from({ length: 81 }, (_, i): [number, number] => [Math.floor(i / 9) + 2, (i % 9) + 2]).filter(([a, b]) => a * b === target);
  const [a, b] = rng.pick(pairs);
  return `${a}×${b}`;
}

// What a written sum comes to: the check the key is built on (and the tests).
export function sumValue(sum: string): number {
  const match = /^(\d+)([+−×])(\d+)$/.exec(sum);
  if (!match) return Number.NaN;
  const a = Number(match[1]);
  const b = Number(match[3]);
  return match[2] === '+' ? a + b : match[2] === '−' ? a - b : a * b;
}

function colourByNumber(rng: Rng, items: string[], grade: Grade): PracticeSheet {
  const name = COLOUR_PICTURE_NAMES.find((each) => each === items[0]) ?? rng.pick(COLOUR_PICTURE_NAMES);
  const picture = COLOUR_PICTURES[name];
  const colours = unique(picture.regions.map((region) => region.colour));
  const numbers = rng.sample(targetsFor(grade), colours.length);
  const numberOf = new Map(colours.map((colour, i) => [colour, numbers[i] ?? 0]));
  const used = new Set<string>();
  const sums = picture.regions.map((region): ColourSum => {
    const answer = numberOf.get(region.colour) ?? 0;
    let sum = sumFor(rng, grade, answer);
    for (let tries = 0; used.has(sum) && tries < 6; tries += 1) sum = sumFor(rng, grade, answer);
    used.add(sum);
    return { region, sum, answer };
  });
  const key = colours.map((colour) => ({ number: numberOf.get(colour) ?? 0, colour })).sort((a, b) => a.number - b.number);
  return { kind: 'colourByNumber', seed: 0, picture, key, sums, answers: sums.map(({ region, sum, answer }) => `${region.name}: ${sum} = ${answer}, ${region.colour}`) };
}

function cutAndGlue(rng: Rng, items: string[], grade: Grade): PracticeSheet {
  const chosen = CUT_PAIRS.find(([a, b]) => items[0] === a && items[1] === b);
  const groups: [WordGroup, WordGroup] = chosen ?? rng.pick(CUT_PAIRS);
  const each = grade === 'PK' ? 3 : 4;
  const pick = (group: WordGroup, other: WordGroup): GroupWord[] =>
    rng.sample(
      GROUP_WORDS.filter((word) => word.group === group && !wordClashesWithGroup(word.word, other)),
      each,
    );
  const [one, two] = groups;
  const pictures = rng.shuffle([...pick(one, two), ...pick(two, one)]);
  const answers = groups.map((group) => `${groupName(group)}: ${pictures.filter((word) => word.group === group).map((word) => word.word).join(', ')}`);
  return { kind: 'cutAndGlue', seed: 0, groups, pictures, answers };
}

function sentencesFor(rng: Rng, grade: Grade): string[] {
  if (grade === '1') return rng.sample(TELLING, 3);
  return rng.shuffle([...rng.sample(TELLING, 2), ...rng.sample(ASKING, 1), ...rng.sample(SHOUTING, 1)]);
}

// The items a grown-up chose, kept only when they fit the kind; none left means the first ones in order.
export function cleanItems(kind: PracticeKind, items: readonly string[]): string[] {
  switch (kind) {
    case 'traceLetters': {
      const letters = unique(items.map((item) => item.toLowerCase()).filter((item) => ALPHABET.includes(item))).slice(0, MAX_LETTERS);
      return letters.length > 0 ? letters : ALPHABET.slice(0, LETTER_CHUNK);
    }
    case 'traceNumbers': {
      const numbers = unique(items.filter((item) => /^\d{1,2}$/.test(item) && Number(item) <= 20).map((item) => String(Number(item)))).slice(0, MAX_NUMBERS);
      return numbers.length > 0 ? numbers : (NUMBER_CHUNKS[0] ?? []).map(String);
    }
    case 'sightWords': {
      const words = unique(items.filter((item) => ALL_SIGHT_WORDS.includes(item))).slice(0, MAX_WORDS);
      return words.length > 0 ? words : SIGHT_WORDS[1].slice(0, WORD_CHUNK);
    }
    case 'traceHindiLetters': {
      const letters = unique(items.map((item) => item.normalize('NFC')).filter((item) => HINDI_TRACEABLE.includes(item))).slice(0, MAX_HINDI);
      return letters.length > 0 ? letters : [...(HINDI_LETTER_SETS[0]?.letters ?? [])];
    }
    case 'traceHindiNumbers': {
      // A digit typed the English way is taken as its Hindi one.
      const numbers = unique(items.map((item) => (/^\d$/.test(item) ? (HINDI_DIGITS[Number(item)] ?? item) : item)).filter((item) => HINDI_DIGITS.includes(item))).slice(0, MAX_NUMBERS);
      return numbers.length > 0 ? numbers : [...(HINDI_NUMBER_SETS[0] ?? [])];
    }
    default:
      return [...items];
  }
}

export function buildPractice(request: PracticeRequest): PracticeSheet {
  const rng = makeRng(request.seed);
  const items = cleanItems(request.kind, request.items);
  const sheet = ((): PracticeSheet => {
    switch (request.kind) {
      case 'traceLetters':
        return { kind: 'traceLetters', seed: 0, letters: items, answers: [] };
      case 'traceNumbers':
        return { kind: 'traceNumbers', seed: 0, numbers: items, answers: [] };
      case 'writeNumbers':
        return writeNumbers(rng, items);
      case 'sightWords':
        return { kind: 'sightWords', seed: 0, words: items, answers: [] };
      case 'copySentence':
        return { kind: 'copySentence', seed: 0, sentences: sentencesFor(rng, request.grade), answers: [] };
      case 'colourByNumber':
        return colourByNumber(rng, items, request.grade);
      case 'cutAndGlue':
        return cutAndGlue(rng, items, request.grade);
      case 'traceHindiLetters':
        return { kind: 'traceHindiLetters', seed: 0, letters: items, answers: [] };
      case 'traceHindiNumbers':
        return { kind: 'traceHindiNumbers', seed: 0, numbers: items, answers: [] };
    }
  })();
  return { ...sheet, seed: request.seed };
}

// ---- what the chooser offers ----

// The letters, numbers or sight words a child has been getting wrong lately: what they are working on.
export function workingOn(kind: PracticeKind, attempts: readonly Attempt[]): string[] {
  const ladders: Partial<Record<PracticeKind, string[]>> = { traceLetters: ['letters'], traceNumbers: ['counting', 'words-numbers'], sightWords: ['sight-words'] };
  const wanted = ladders[kind];
  if (!wanted) return [];
  const fits = (answer: string): boolean =>
    kind === 'traceLetters' ? /^[A-Za-z]$/.test(answer) : kind === 'traceNumbers' ? /^\d{1,2}$/.test(answer) && Number(answer) <= 20 : ALL_SIGHT_WORDS.includes(answer);
  const newestFirst = [...attempts].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const found = newestFirst.filter((attempt) => !attempt.correct && wanted.includes(skillById(attempt.skillId)?.ladder ?? '') && fits(attempt.snapshot.correct)).map((attempt) => attempt.snapshot.correct);
  const limit = kind === 'traceLetters' ? LETTER_CHUNK : kind === 'traceNumbers' ? MAX_NUMBERS : WORD_CHUNK;
  if (found.length === 0) return [];
  return cleanItems(kind, unique(found.map((each) => (kind === 'traceLetters' ? each.toLowerCase() : each)))).slice(0, limit);
}

// The sight word set a child is on: the first of their grade's sets they have started and not yet learned,
// else their grade's own set.
export function sightSetFor(grade: Grade, states: readonly SkillState[]): SightSet {
  const offered: SightSet[] = grade === 'K' ? [1, 2, 3] : [1, 2, 3, 4];
  const byId = new Map(states.map((state) => [state.skillId, state]));
  const started = offered.find((set) => {
    const state = byId.get(SIGHT_SKILL[set]);
    return state !== undefined && state.attempts > 0 && state.score < 80;
  });
  return started ?? (grade === 'K' ? 1 : 4);
}

export interface ItemChoice {
  value: string; // the items, joined with commas
  label: string;
}

// The choices of what goes on the sheet, the sensible one first: what the child is working on when there is
// something, otherwise the first ones in order (for sight words, the child's set).
export function itemChoices(kind: PracticeKind, grade: Grade, working: readonly string[], states: readonly SkillState[], name: string): ItemChoice[] {
  const workingChoice: ItemChoice[] = working.length > 0 ? [{ value: working.join(','), label: `What ${name} is working on: ${working.map((each) => (kind === 'traceLetters' ? `${each.toUpperCase()} ${each}` : each)).join(', ')}` }] : [];
  switch (kind) {
    case 'traceLetters':
      return [...workingChoice, ...chunks(ALPHABET, LETTER_CHUNK).map((letters) => ({ value: letters.join(','), label: `${(letters[0] ?? '').toUpperCase()} to ${(letters[letters.length - 1] ?? '').toUpperCase()}` }))];
    case 'traceNumbers':
      return [...workingChoice, ...NUMBER_CHUNKS.map((numbers) => ({ value: numbers.join(','), label: `${numbers[0] ?? 0} to ${numbers[numbers.length - 1] ?? 0}` }))];
    case 'writeNumbers':
      return [
        { value: '10', label: 'Numbers to 10' },
        { value: '20', label: 'Numbers to 20' },
      ];
    case 'sightWords': {
      const sets: SightSet[] = grade === 'K' ? [1, 2, 3] : [1, 2, 3, 4];
      const first = sightSetFor(grade, states);
      const ordered = [first, ...sets.filter((set) => set !== first)];
      return [...workingChoice, ...ordered.flatMap((set) => chunks(SIGHT_WORDS[set], WORD_CHUNK).map((words) => ({ value: words.join(','), label: `Set ${set}: ${words.join(', ')}` })))];
    }
    case 'colourByNumber':
      return COLOUR_PICTURE_NAMES.map((each) => ({ value: each, label: COLOUR_PICTURES[each].title }));
    case 'cutAndGlue':
      return CUT_PAIRS.map(([a, b]) => ({ value: `${a},${b}`, label: `${groupName(a)} and ${groupName(b)}` }));
    case 'copySentence':
      return [];
    case 'traceHindiLetters':
      return HINDI_LETTER_SETS.map(({ label, letters }) => ({ value: letters.join(','), label: `${label}: ${letters.join(' ')}` }));
    case 'traceHindiNumbers':
      return HINDI_NUMBER_SETS.map((numbers) => ({ value: numbers.join(','), label: `${numbers[0] ?? ''} to ${numbers[numbers.length - 1] ?? ''} (${HINDI_DIGITS.indexOf(numbers[0] ?? '')} to ${HINDI_DIGITS.indexOf(numbers[numbers.length - 1] ?? '')})` }));
  }
}

export function practiceHref(childId: string, kind: PracticeKind, items: string, seed: number): string {
  const list = items.split(',').filter((each) => each.length > 0).map(encodeURIComponent).join(',');
  return `/parent/practice-sheet?child=${encodeURIComponent(childId)}&kind=${kind}&items=${list}&seed=${seed}`;
}

// Two groups never meet on one sheet when they clash (plants and food).
export function pairAllowed(a: WordGroup, b: WordGroup): boolean {
  return a !== b && !groupsClash(a, b);
}
