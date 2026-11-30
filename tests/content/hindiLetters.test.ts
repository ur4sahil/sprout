// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { CATALOGUE, CATALOGUE_VERSION, skillById } from '../../src/content/catalogue';
import { LOOK_ALIKES, SETS, taughtBy } from '../../src/content/data/hindi/decodable';
import { HINDI_STROKES } from '../../src/content/data/hindi/strokes';
import { HINDI_WORDS } from '../../src/content/data/hindi/words';
import type { LetterFamily } from '../../src/content/generators/hindi/letters';
import { LETTER_FAMILIES, LETTERS_2, lettersGenerator, lookAlikeSpellings } from '../../src/content/generators/hindi/letters';
import { letterWork, lookAlike, pictureWords, soundsNear, startOf } from '../../src/content/generators/hindi/lettersParts';
import { LADDERS } from '../../src/content/ladders';
import { generateFrom, generateQuestion, generatorFor } from '../../src/content/registry';
import { check } from '../../src/engine/check';
import { sayText } from '../../src/engine/describe';
import { sayLang } from '../../src/engine/lang';
import type { Level, OracleId, Question, Visual } from '../../src/engine/types';
import { validateQuestion } from '../../src/engine/validate';
import { CONSONANTS, FIRST_SET, MATRAS, aksharas, decodable, hasHindi, parts, sameWord } from '../../src/hindi/text';
import { ORACLES } from '../oracles/index';
import { judge } from '../oracles/judge';

// The letters track, level 2 (plan section 22): the first letters क ब स म प न ल and the long aa sign.
// The golden files catch any change; these are the rules the questions must keep.

const IDS = Array.from({ length: 10 }, (_, i) => `H-2L${i + 1}`);
const SEEDS = 300;
const TAUGHT = taughtBy('L1');
const AA = MATRAS.find((each) => each.vowel === 'आ')?.matra ?? '';
const LETTERS = ['क', 'ब', 'स', 'म', 'प', 'न', 'ल'];
const WORD_IDS = new Set(HINDI_WORDS.map((word) => word.id));

const levels = (id: string): Level[] => Array.from({ length: generatorFor(id).maxLevel }, (_, i) => (i + 1) as Level);
const all = (id: string, level: Level): Question[] => Array.from({ length: SEEDS }, (_, i) => generateQuestion(id, level, i + 1));
const EVERY: Question[] = IDS.flatMap((id) => levels(id).flatMap((level) => all(id, level)));

function inside(visual: Visual | 'blank', out: Visual[]): void {
  if (visual === 'blank') return;
  out.push(visual);
  if (visual.kind === 'row') visual.children.forEach((child) => inside(child, out));
}

// Everything the child can see while answering, apart from the instruction line.
function visuals(q: Question): Visual[] {
  const tops: Visual[] = [];
  if (q.stimulus) tops.push(q.stimulus);
  if (q.type === 'choice') tops.push(...q.options);
  if (q.type === 'match') tops.push(...q.left, ...q.right);
  const out: Visual[] = [];
  tops.forEach((visual) => inside(visual, out));
  return out;
}

// Every piece of Hindi the child must read to answer: text pictures, tiles and the letter to trace.
function shownHindi(q: Question): string[] {
  const texts = visuals(q).flatMap((visual) => (visual.kind === 'text' ? [visual.value] : []));
  if (q.type === 'aksharaTiles') texts.push(...q.bank, q.answer);
  if (q.type === 'matraBuilder') texts.push(...q.consonants, ...q.matras, q.answer);
  if (q.type === 'trace') texts.push(q.glyph);
  return texts;
}

const words = (text: string): string[] => text.normalize('NFC').split(/[^\u0900-\u0963\u0966-\u097F]+/).filter((word) => word.length > 0);

describe('the letters track in the catalogue', () => {
  it('has ten skills at level 2, in ladder order, each with a generator made from the first letter set', () => {
    const rows = CATALOGUE.filter((skill) => skill.hindi?.track === 'letters');
    expect(rows.map((skill) => skill.id)).toEqual(IDS);
    expect(LADDERS.find((ladder) => ladder.id === 'hindi-letters')?.skillIds).toEqual(IDS);
    expect(LETTERS_2.map((generator) => generator.skillId)).toEqual(IDS);
    for (const skill of rows) {
      expect(skill.hindi).toEqual({ level: 2, track: 'letters' });
      expect(skill.category).toBe('2L. First letters: Letters');
      expect(skill.grade).toBe('all');
      expect(skill.name).not.toMatch(/[\u0900-\u097F]/); // names are for grown-up pages
    }
    expect(rows.map((skill) => skill.itemTypes)).toEqual([['choice'], ['choice'], ['match'], ['trace'], ['choice', 'matraBuilder'], ['choice'], ['aksharaTiles'], ['choice'], ['choice'], ['choice']]);
    expect(CATALOGUE_VERSION).toBeGreaterThanOrEqual(27);
  });

  it('the first set is क ब स म प न ल and the long aa sign, as the text layer names it', () => {
    expect(SETS[0]?.id).toBe('L1');
    expect([...TAUGHT]).toEqual([...LETTERS, AA]);
    expect([...FIRST_SET]).toEqual([...LETTERS, AA]);
    const work = letterWork('L1');
    expect(work.letters).toEqual(LETTERS);
    expect(work.signs).toEqual([AA]);
    // Every word a child is given to read is decodable, and none is a word not said as it is spelled.
    for (const word of work.words) expect(decodable(word.hi, TAUGHT).ok, word.hi).toBe(true);
    expect(work.words.length).toBe(SETS[0]?.words.length);
  });
});

describe('what every letters question shows and says', () => {
  it('every letter, akshara, word and line shown is decodable from the taught set', () => {
    for (const q of EVERY) {
      for (const text of shownHindi(q)) {
        expect(hasHindi(text), `${q.skillId} ${text}`).toBe(true);
        const result = decodable(text, TAUGHT);
        expect(result.ok, `${q.skillId} level ${q.level} seed ${q.seed}: "${text}" needs ${result.missing.join(' ')}`).toBe(true);
      }
    }
  });

  it('shows no English letters and no numerals: Devanagari and pictures only', () => {
    for (const q of EVERY) {
      const texts = [q.prompt.text, ...q.explanation.steps, q.explanation.hint?.text ?? '', ...shownHindi(q)];
      for (const text of texts) expect(text, `${q.skillId} seed ${q.seed}`).not.toMatch(/[A-Za-z0-9]/);
      // The one English line has no Hindi in it and is never part of the speech.
      expect(q.explanation.english ?? '').toMatch(/^[^\u0900-\u097F]+$/);
      for (const say of [q.prompt.speak, q.explanation.speak, ...(q.explanation.stepsSay ?? []), q.explanation.hint?.say ?? []]) if (say && say.length > 0) expect(sayLang(say)).toBe('hi');
    }
  });

  it('a read question never speaks what the child must read: not in its speech, and its pictures and words are silent', () => {
    const read = EVERY.filter((q) => q.mode === 'read');
    expect(new Set(read.map((q) => q.skillId))).toEqual(new Set(['H-2L6', 'H-2L8', 'H-2L9', 'H-2L10']));
    for (const q of read) {
      const toRead = (q.facts.read as string[]) ?? [];
      expect(toRead.length, q.skillId).toBeGreaterThan(0);
      const spoken = new Set(words(sayText(q.prompt.speak)));
      const hint = new Set(words(sayText(q.explanation.hint?.say ?? [])));
      for (const text of toRead) {
        // A word or an akshara is never said; a line is never said in full.
        expect(words(text).every((word) => spoken.has(word)), `${q.skillId}: the prompt says "${text}"`).toBe(false);
        expect(words(text).every((word) => hint.has(word)), `${q.skillId}: the hint says "${text}"`).toBe(false);
      }
      for (const visual of visuals(q)) expect(visual.speak, `${q.skillId} seed ${q.seed}`).toBeUndefined();
      // What is read is on the screen.
      const onScreen = shownHindi(q);
      expect(toRead.some((text) => onScreen.some((shown) => sameWord(shown, text))), q.skillId).toBe(true);
    }
  });

  it('a listen question never shows what is heard in its words, and nothing on it speaks', () => {
    const listen = EVERY.filter((q) => q.mode === 'listen');
    expect(new Set(listen.map((q) => q.skillId))).toEqual(new Set(['H-2L1', 'H-2L5', 'H-2L6', 'H-2L7', 'H-2L10']));
    for (const q of listen) {
      const target = String(q.facts.target);
      expect(words(q.prompt.text)).not.toContain(target);
      expect(q.prompt.text.includes(target) && aksharas(target).length > 1).toBe(false);
      expect(sayText(q.prompt.speak)).toContain(target);
      for (const visual of visuals(q)) expect(visual.speak).toBeUndefined();
    }
  });

  it('a picture that may be tapped for its word says exactly that Hindi word', () => {
    for (const q of EVERY.filter((each) => each.mode === 'look')) {
      for (const visual of visuals(q)) {
        if (visual.kind !== 'emojiGroup' || !visual.speak) continue;
        const word = HINDI_WORDS.find((each) => each.emoji === visual.emoji);
        expect(word, visual.emoji).toBeDefined();
        expect(sameWord(sayText(visual.speak), word?.hi ?? '')).toBe(true);
      }
    }
  });

  it('a question that shows a word names it for the listening gate, by its words.ts id', () => {
    for (const q of EVERY) {
      const { word, words: several } = q.facts;
      if (word !== undefined) expect(WORD_IDS.has(String(word)), `${q.skillId}: ${String(word)}`).toBe(true);
      if (several !== undefined) for (const id of several as string[]) expect(WORD_IDS.has(id), `${q.skillId}: ${id}`).toBe(true);
    }
    // The skills whose questions are about a word a child must know by ear all name one.
    for (const id of ['H-2L2', 'H-2L8']) for (const level of levels(id)) for (const q of all(id, level)) expect(q.facts.word, id).toBeDefined();
    for (const q of all('H-2L3', 1)) expect((q.facts.words as string[]).length).toBe(3);
    for (const q of all('H-2L6', 2)) expect(q.facts.word).toBeDefined();
    // Letters and aksharas need no gate: these forms name no word.
    for (const id of ['H-2L1', 'H-2L4', 'H-2L5']) for (const level of levels(id)) for (const q of all(id, level)) expect(q.facts.word ?? q.facts.words, id).toBeUndefined();
    for (const q of all('H-2L6', 1)) expect(q.facts.word).toBeUndefined();
  });
});

describe('the rules of each skill', () => {
  it('H-2L1: hear a letter, tap it among three taught letters; level 1 keeps near sounds apart', () => {
    for (const level of [1, 2] as const) {
      const seen = new Set<string>();
      for (const q of all('H-2L1', level)) {
        if (q.type !== 'choice') throw new Error(q.type);
        const options = q.facts.options as string[];
        expect(options).toHaveLength(3);
        for (const option of options) expect(LETTERS).toContain(option);
        seen.add(String(q.facts.target));
        if (level === 1) for (const option of options) if (option !== q.facts.target) expect(soundsNear(option, String(q.facts.target)), `${String(q.facts.target)} beside ${option}`).toBe(false);
      }
      expect(seen).toEqual(new Set(LETTERS));
    }
  });

  it('H-2L2 and H-2L3: the picture word starts with the letter, and no other picture starts with a sound near it', () => {
    for (const level of [1, 2] as const) {
      for (const q of all('H-2L2', level)) {
        if (q.type !== 'choice') throw new Error(q.type);
        const letter = String(q.facts.start);
        const ids = q.facts.options as string[];
        const starts = ids.map((id) => startOf(HINDI_WORDS.find((word) => word.id === id)?.hi ?? ''));
        expect(starts[q.answerIndex]?.letter).toBe(letter);
        starts.forEach((start, i) => {
          if (i !== q.answerIndex && start) expect(soundsNear(start.letter, letter), `${ids[i]} beside ${letter}`).toBe(false);
        });
        // Level 1 keeps to the words of Hindi level 1, the first a child hears.
        if (level === 1) for (const id of ids) expect(HINDI_WORDS.find((word) => word.id === id)?.level).toBe(1);
      }
      for (const q of all('H-2L3', level)) {
        if (q.type !== 'match') throw new Error(q.type);
        const letters = q.facts.letters as string[];
        expect(new Set(letters).size).toBe(3);
        for (const one of letters) for (const two of letters) if (one !== two) expect(soundsNear(one, two)).toBe(false);
      }
    }
    // Every first letter has a picture word a child knows by ear at level 1.
    for (const letter of LETTERS) expect(pictureWords(1).some((word) => startOf(word.hi)?.letter === letter), letter).toBe(true);
  });

  it('H-2L4: one skill traces the whole set, letter by letter, and then the sign; every one has its strokes', () => {
    const glyphs = (level: Level): Set<string> => new Set(all('H-2L4', level).map((q) => (q.type === 'trace' ? q.glyph : '')));
    expect(glyphs(1)).toEqual(new Set(LETTERS));
    expect(glyphs(2)).toEqual(new Set([...LETTERS, AA]));
    for (const glyph of glyphs(2)) expect(HINDI_STROKES[glyph]?.strokes.length ?? 0, glyph).toBeGreaterThan(0);
    expect(generatorFor('H-2L4').pool).toEqual({ 1: 7 });
    for (const q of all('H-2L4', 2)) expect(check(q, { traced: true })).toBe(true);
  });

  it('H-2L5: hear a letter with or without the sign beside its other form; then build it from the letter and the sign', () => {
    let long = 0;
    for (const q of all('H-2L5', 1)) {
      if (q.type !== 'choice') throw new Error(q.type);
      const target = String(q.facts.target);
      const letter = parts(target).consonants[0] ?? '';
      const options = q.facts.options as string[];
      expect(options).toContain(letter);
      expect(options).toContain(`${letter}${AA}`);
      if (parts(target).matra === AA) long += 1;
    }
    expect(long).toBeGreaterThan(SEEDS * 0.3);
    expect(long).toBeLessThan(SEEDS * 0.7);
    for (const q of all('H-2L5', 2)) {
      if (q.type !== 'matraBuilder') throw new Error(q.type);
      expect(q.matras).toEqual([AA]);
      expect(q.consonants).toHaveLength(3);
      expect(parts(q.answer).matra).toBe(AA);
      expect(check(q, { tiles: [parts(q.answer).consonants[0] ?? '', AA] })).toBe(true);
      for (const other of q.consonants) if (other !== parts(q.answer).consonants[0]) expect(check(q, { tiles: [other, AA] })).toBe(false);
    }
  });

  it('H-2L6: hear an akshara among three; then read one and find the picture that starts with it', () => {
    for (const q of all('H-2L6', 1)) {
      const options = q.facts.options as string[];
      // Three letters, all in the same form: bare, or all with the sign.
      expect(new Set(options.map((option) => parts(option).consonants[0])).size).toBe(3);
      expect(new Set(options.map((option) => parts(option).matra)).size).toBe(1);
    }
    for (const q of all('H-2L6', 2)) {
      if (q.type !== 'choice') throw new Error(q.type);
      const start = String(q.facts.start);
      expect(decodable(start, TAUGHT).ok).toBe(true);
      const firsts = (q.facts.options as string[]).map((id) => aksharas(HINDI_WORDS.find((word) => word.id === id)?.hi ?? '')[0]);
      expect(firsts.filter((first) => first === start)).toHaveLength(1);
      expect(firsts[q.answerIndex]).toBe(start);
    }
  });

  it('H-2L7: the word heard is built from its aksharas, with two spare tiles; only words of the set', () => {
    const setWords = new Set((SETS[0]?.words ?? []).map((word) => word.hi));
    for (const level of [1, 2, 3] as const) {
      for (const q of all('H-2L7', level)) {
        if (q.type !== 'aksharaTiles') throw new Error(q.type);
        expect(setWords.has(q.answer), q.answer).toBe(true);
        expect(q.bank).toHaveLength(q.slots + 2);
        expect(check(q, { tiles: aksharas(q.answer) })).toBe(true);
        if (level === 1) expect(q.slots).toBe(2);
        if (level <= 2) expect(q.stimulus, `${q.answer} has a picture`).toBeDefined();
      }
    }
    // Level 3 reaches the words with no picture, heard only.
    expect(all('H-2L7', 3).some((q) => q.stimulus === undefined)).toBe(true);
  });

  it('H-2L8 and H-2L9: the word or the line is shown, and the picture of what it names is the answer', () => {
    for (const level of [1, 2] as const) {
      for (const q of all('H-2L8', level)) {
        if (q.type !== 'choice' || q.stimulus?.kind !== 'text') throw new Error(q.type);
        const ids = q.facts.options as string[];
        expect(sameWord(HINDI_WORDS.find((word) => word.id === ids[q.answerIndex])?.hi ?? '', q.stimulus.value)).toBe(true);
        expect(q.facts.word).toBe(ids[q.answerIndex]);
      }
    }
    const lines = new Set((SETS[0]?.lines ?? []).map((line) => line.hi));
    for (const q of all('H-2L9', 1)) {
      expect(lines.has(String(q.facts.line))).toBe(true);
      expect(q.mode).toBe('read');
    }
    let same = 0;
    for (const q of all('H-2L9', 2)) {
      if (q.type !== 'choice') throw new Error(q.type);
      const line = String(q.facts.line);
      const heard = String(q.facts.heard);
      expect(lines.has(line)).toBe(true);
      expect(decodable(heard, TAUGHT).ok).toBe(true);
      expect(q.answerIndex).toBe(heard === line ? 0 : 1);
      if (heard === line) same += 1;
      // What is heard differs from the line in its last word only.
      else expect(heard.split(' ').slice(0, -1)).toEqual(line.split(' ').slice(0, -1));
    }
    expect(same).toBeGreaterThan(SEEDS * 0.3);
    expect(same).toBeLessThan(SEEDS * 0.7);
    // Every line of the set is asked.
    expect(new Set(all('H-2L9', 2).map((q) => q.facts.line))).toEqual(lines);
  });

  it('H-2L10: the right spelling sits among look-alikes that differ only in where the sign is', () => {
    const strip = (text: string): string => [...text].filter((char) => char !== AA).join('');
    for (const level of [1, 2] as const) {
      for (const q of all('H-2L10', level)) {
        if (q.type !== 'choice') throw new Error(q.type);
        const options = q.facts.options as string[];
        const answer = options[q.answerIndex] ?? '';
        expect(new Set(options).size).toBe(3);
        for (const option of options) expect(strip(option)).toBe(strip(answer));
      }
    }
    const kaam = letterWork('L1').words.find((word) => word.hi === 'काम');
    if (!kaam) throw new Error('no काम');
    expect(lookAlikeSpellings(kaam, AA).sort()).toEqual(['कम', 'कमा', 'कामा'].sort());
  });
});

describe('look-alike letters', () => {
  it('are never in one set, so a level that asks a set\'s own letters never puts two together', () => {
    for (const set of SETS) for (const [one, two] of LOOK_ALIKES) expect(set.teaches.includes(one) && set.teaches.includes(two), `${one} ${two} in ${set.id}`).toBe(false);
    expect(lookAlike('ब', 'व') && lookAlike('व', 'ब')).toBe(true);
    expect(lookAlike('क', 'ब')).toBe(false);
  });

  it('are not offered together until both are taught, and then are offered together on purpose', () => {
    const pairs = (options: string[]): boolean => options.some((one) => options.some((two) => lookAlike(one, two)));
    for (const set of SETS.filter((each) => each.kind === 'consonants')) {
      const generator = lettersGenerator('hearLetter', 'H-2L1', set.id, 1);
      const taught = [...taughtBy(set.id)].filter((unit) => CONSONANTS.includes(unit));
      for (let seed = 1; seed <= 200; seed += 1) {
        // Level 1: a letter is met without its look-alike beside it.
        const first = generateFrom(generator, 1, seed);
        const firstOptions = first.facts.options as string[];
        expect(pairs(firstOptions), `${set.id}: ${firstOptions.join(' ')}`).toBe(false);
        // Every option is a letter taught so far, so a look-alike not yet taught can never be beside its partner.
        const second = generateFrom(generator, 2, seed);
        const options = second.facts.options as string[];
        for (const option of [...firstOptions, ...options]) expect(taught).toContain(option);
        // Level 2: when the letter heard has a look-alike that is taught, it is one of the options.
        const target = String(second.facts.target);
        if (taught.some((other) => lookAlike(target, other))) expect(options.some((option) => lookAlike(option, target)), `${set.id}: ${target} without its look-alike`).toBe(true);
      }
    }
  });
});

// The generators are made from a letter set, so the sets of level 3 need only catalogue rows. Each family is run
// on every consonant set here, and held to the same rules, so those rows can be added without new code.
describe.each(SETS.filter((set) => set.kind === 'consonants').map((set) => set.id))('the ten families on letter set %s', (setId) => {
  const taught = taughtBy(setId);
  it.each(Object.keys(LETTER_FAMILIES) as LetterFamily[])('%s gives valid questions the oracle agrees with, decodable from the set', (family) => {
    const generator = lettersGenerator(family, 'H-2L1', setId, 7);
    for (let level = 1 as Level; level <= generator.maxLevel; level = (level + 1) as Level) {
      for (let seed = 1; seed <= 80; seed += 1) {
        const q = generateFrom(generator, level, seed);
        expect(validateQuestion(q, { grade: 'all', oracle: generator.oracle }), `${family} ${setId} level ${level} seed ${seed}: ${JSON.stringify(q.facts)}`).toEqual([]);
        const named = typeof q.facts.oracle === 'string' ? (q.facts.oracle as OracleId) : generator.oracle;
        const oracle = ORACLES[named];
        if (!oracle) throw new Error(named);
        expect(judge(q, oracle(q.facts)), `${family} ${setId} seed ${seed}`).toEqual([]);
        for (const text of shownHindi(q)) expect(decodable(text, taught).ok, `${family} ${setId}: ${text}`).toBe(true);
      }
    }
  });
});

describe('each letters skill has what a skill needs', () => {
  it('a row, a generator, an example, the old four beats, and a lesson that teaches', async () => {
    const { LESSONS } = await import('../../src/lessons');
    for (const id of IDS) {
      expect(skillById(id)?.maxLevel).toBe(generatorFor(id).maxLevel);
      expect(generatorFor(id).lesson()).toHaveLength(4);
      expect(LESSONS[id], id).toBeDefined();
    }
  });
});
