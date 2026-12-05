import { hi } from '../../../engine/lang';
import { makeRng } from '../../../engine/rng';
import type { Rng } from '../../../engine/rng';
import type { Explanation, Facts, ItemType, LessonStep, Level, QuestionDraft, Say, Visual } from '../../../engine/types';
import { hindiWord } from '../../data/hindi/words';
import type { SkillGenerator, Subject } from '../../generator';
import { emojiPicture, line, row } from './parts';

// Pieces the ear-track skills share (plan section 22, "Ear and talk", levels 1 and 2). Every question here is
// heard: the prompt is Hindi speech, the screen shows pictures only, the pictures are silent, and a child who
// cannot read can answer every one. Answers are checked by the hindiEar oracle, which reads `facts.ask`.
//
// Every question that asks about one word of the word list carries that word's id in `facts.wordId`, so the
// listening gate (heard.ts) can tell which words a child has answered by ear.

// A word of the word list with its picture.
export interface EarWord {
  id: string;
  hi: string;
  gloss: string; // a short English meaning, for the one English line
  emoji: string;
  picture: Visual; // silent
}

// The first meaning of a word-list entry: "cap" from "cap, hat", "roti" from "roti (flat bread)".
export function glossOf(en: string): string {
  return (en.split(/[,(;]/)[0] ?? en).trim();
}

export function earWord(id: string): EarWord {
  const word = hindiWord(id);
  if (word.emoji === null) throw new Error(`"${id}" has no picture, so it cannot be in a picture question`);
  return { id, hi: word.hi, gloss: glossOf(word.en), emoji: word.emoji, picture: emojiPicture(word.emoji) };
}

export function earWords(ids: readonly string[]): EarWord[] {
  return ids.map(earWord);
}

// The picture with its Hindi word as its spoken label, for an explanation or a lesson: a tap says the word.
export function spoken(picture: Visual, word: string): Visual {
  return { ...picture, speak: [hi(word)] };
}

// What a listen question shows. Neither line holds a word any skill asks for.
export const LISTEN = 'सुनो और चुनो।'; // "Listen and choose."
export const CHOOSE = 'सही चित्र चुनो।'; // "Choose the right picture." For skills where "सुनो" itself is asked.
export const HINT_LOOK = line('फिर से सुनो। हर चित्र को ध्यान से देखो।'); // "Listen again. Look closely at each picture."
export const HINT_HAPPENING = line('हर चित्र में क्या हो रहा है?'); // "What is happening in each picture?"
export const HINT_SENTENCE = line('पूरी बात ध्यान से सुनो।'); // "Listen closely to the whole thing."

// An explanation whose lines are written and said the same way, in Hindi, with one English line.
export function explained(lines: readonly string[], visual: Visual, english: string, hint: { text: string; say: Say } = HINT_LOOK): Explanation {
  const said = lines.map((text) => line(text));
  return { speak: said.slice(0, 2).flatMap((each) => each.say), steps: said.map((each) => each.text), stepsSay: said.map((each) => each.say), visual, hint: { text: hint.text, say: hint.say }, english };
}

// Pairs of words whose pictures could be taken for one another, so the two are never offered together.
export type Clashes = readonly (readonly [string, string])[];

export function clashes(list: Clashes, a: string, b: string): boolean {
  return list.some(([one, two]) => (one === a && two === b) || (one === b && two === a));
}

// Two wrong words for a target: from the same list, never the target, never one whose picture could be read as
// the target's.
export function othersFor(target: EarWord, pool: readonly EarWord[], rng: Rng, avoid: Clashes = [], count = 2): EarWord[] {
  const fair = pool.filter((each) => each.id !== target.id && each.emoji !== target.emoji && !clashes(avoid, each.id, target.id));
  if (fair.length < count) throw new Error(`Too few fair wrong pictures for "${target.id}"`);
  return rng.shuffle(fair).slice(0, count);
}

// "Hear something about one word, tap its picture": the shape most ear questions take.
export interface WordAsk {
  target: EarWord;
  others: readonly EarWord[];
  say: readonly string[]; // the spoken prompt, one Hindi sentence each
  shows: readonly string[]; // the explanation's lines
  english: string;
  facts: Facts; // what the oracle reads, beyond the word itself
  text?: string; // the line on screen (LISTEN when left out)
  hint?: { text: string; say: Say };
  idFact?: 'wordId' | 'commandId'; // what the target's id is called in the facts ('wordId' when left out)
}

export function wordQuestion(ask: WordAsk, rng: Rng): QuestionDraft {
  const offered = rng.shuffle([ask.target, ...ask.others]);
  return {
    type: 'choice',
    mode: 'listen',
    // `beside` names the wrong pictures, so two questions on one word with different pictures are different questions.
    facts: { ...ask.facts, target: ask.target.hi, [ask.idFact ?? 'wordId']: ask.target.id, beside: ask.others.map((each) => each.id).sort(), options: offered.map((each) => each.id) },
    prompt: { text: ask.text ?? LISTEN, speak: ask.say.map((sentence) => hi(sentence)) },
    options: offered.map((each) => each.picture),
    answerIndex: offered.indexOf(ask.target),
    explanation: explained(ask.shows, spoken(ask.target.picture, ask.target.hi), ask.english, ask.hint),
  };
}

// How a word is asked for and shown, by the kind of word it is.
export interface Wording {
  ask: (word: EarWord) => string;
  shows: (word: EarWord) => string;
}

// Nouns that are already "more than one" take the plural verb (कपड़े कहाँ हैं?).
const PLURAL_ONLY: ReadonlySet<string> = new Set(['kapde']);
// "X कहाँ है?" is "Where is X?"; "यह X है।" is "This is X."
export const WHERE: Wording = {
  ask: (word) => (PLURAL_ONLY.has(word.id) ? `${word.hi} कहाँ हैं?` : `${word.hi} कहाँ है?`),
  shows: (word) => (PLURAL_ONLY.has(word.id) ? `ये ${word.hi} हैं।` : `यह ${word.hi} है।`),
};
// "X दिखाओ।" is "Show me X."
export const SHOW_ME: Wording = { ask: (word) => `${word.hi} दिखाओ।`, shows: WHERE.shows };
// A command or a describing word is said by itself.
export const ALONE: Wording = { ask: (word) => `${word.hi}।`, shows: (word) => `${word.hi}।` };

// One "find the word" question: the word asked for by `wording`, among others of its own list.
export function findWord(pool: readonly EarWord[], wording: Wording, rng: Rng, options: { avoid?: Clashes; text?: string; hint?: { text: string; say: Say }; count?: number } = {}): QuestionDraft {
  const target = rng.pick(pool);
  const others = othersFor(target, pool, rng, options.avoid, options.count ?? 2);
  return wordQuestion({ target, others, say: [wording.ask(target)], shows: [wording.shows(target)], english: `It means ${target.gloss}.`, facts: { ask: 'word', word: target.hi }, text: options.text, hint: options.hint }, rng);
}

// One thing a four-beat lesson shows: what is asked, what is answered, and the picture (with its spoken word).
export interface Beat {
  ask: string;
  shows: string;
  picture: Visual;
}

export function wordBeat(word: EarWord, wording: Wording): Beat {
  return { ask: wording.ask(word), shows: wording.shows(word), picture: spoken(word.picture, word.hi) };
}

// The four beats of an ear lesson, all in Hindi: meet one, see a question answered, try one, hear the three again.
export function beats(first: Beat, second: Beat, third: Beat): LessonStep[] {
  const see = line(first.shows);
  const asked = line(second.ask);
  const answered = line(second.shows);
  const tryIt = line(third.ask);
  const reveal = line(third.shows);
  const again = [first, second, third].map((each) => each.shows);
  return [
    { beat: 'see', text: see.text, speak: see.say, visual: first.picture },
    { beat: 'watch', text: `${asked.text} ${answered.text}`, speak: [...asked.say, ...answered.say], visual: row(second.picture, first.picture) },
    { beat: 'try', text: tryIt.text, speak: tryIt.say, visual: row(first.picture, third.picture), reveal: { text: reveal.text, speak: reveal.say, visual: third.picture } },
    { beat: 'remember', text: again.join(' '), speak: again.map((each) => hi(each)), visual: row(first.picture, second.picture, third.picture) },
  ];
}

// The subject of a skill that asks for one word (or command) at a time: the id its questions carry in `facts.wordId`
// (`commandId` for a command). `pool` is how many different ones each level asks. With it, a word comes round only
// after the others (registry: subjectWindow; the owner's choice, Dec 4, 2026: never one of the last 3 words).
export function asksWord(pool: Partial<Record<Level, number>>, idFact: 'wordId' | 'commandId' = 'wordId'): Subject {
  return { of: (facts) => (typeof facts[idFact] === 'string' ? facts[idFact] : null), pool };
}

// How many different things a list names.
export const countOf = (ids: readonly string[]): number => new Set(ids).size;

// An ear skill's generator. Every one is checked by the hindiEar oracle.
export function earGenerator(spec: { skillId: string; maxLevel: Level; itemTypes?: ItemType[]; pool?: Partial<Record<Level, number>>; subject?: Subject; lists: string[]; exampleSeed: number; generate: (level: Level, rng: Rng) => QuestionDraft; lesson: () => LessonStep[] }): SkillGenerator {
  return {
    skillId: spec.skillId,
    maxLevel: spec.maxLevel,
    itemTypes: spec.itemTypes ?? ['choice'],
    lists: spec.lists,
    ...(spec.pool ? { pool: spec.pool } : {}),
    ...(spec.subject ? { subject: spec.subject } : {}),
    generate: spec.generate,
    exampleSeed: spec.exampleSeed,
    example: () => spec.generate(1, makeRng(spec.exampleSeed)),
    lesson: spec.lesson,
    oracle: 'hindiEar',
  };
}

// A skill that asks the words of one list: level 1 the first `first` of them, the top level all of them, and a
// level between (when there are three) the first `second`.
export function wordSkill(spec: { skillId: string; ids: readonly string[]; first: number; second?: number; wording: Wording; exampleSeed: number; avoid?: Clashes; text?: string; hint?: { text: string; say: Say }; pool?: Partial<Record<Level, number>> }): SkillGenerator {
  const words = earWords(spec.ids);
  const maxLevel: Level = spec.second === undefined ? 2 : 3;
  const pool = (level: Level): readonly EarWord[] => (level === 1 ? words.slice(0, spec.first) : level === 2 && spec.second !== undefined ? words.slice(0, spec.second) : words);
  const [a, b, c] = words as [EarWord, EarWord, EarWord, ...EarWord[]];
  return earGenerator({
    skillId: spec.skillId,
    maxLevel,
    lists: ['hindi/words'],
    exampleSeed: spec.exampleSeed,
    pool: spec.pool,
    subject: asksWord(maxLevel === 2 ? { 1: pool(1).length, 2: pool(2).length } : { 1: pool(1).length, 2: pool(2).length, 3: pool(3).length }),
    generate: (level, rng) => findWord(pool(level), spec.wording, rng, { avoid: spec.avoid, text: spec.text, hint: spec.hint }),
    lesson: () => beats(wordBeat(a, spec.wording), wordBeat(b, spec.wording), wordBeat(c, spec.wording)),
  });
}
