import { describe, expect, it } from 'vitest';
import { KNOWN_FROM_THE_START, gateFor, heardBy, heardFor, isGated, notHeard, passesGate, wordsNamed } from '../../src/app/hindiGate';
import { recordAnswer } from '../../src/app/practiceRecord';
import { pickQuestion } from '../../src/app/usePractice';
import { reviewTurn } from '../../src/app/useReview';
import { buildSheet } from '../../src/app/worksheet';
import { skillById } from '../../src/content/catalogue';
import type { Skill } from '../../src/content/catalogue';
import { HINDI_WORDS } from '../../src/content/data/hindi/words';
import { heardWords, wordIdOf } from '../../src/content/generators/hindi/heard';
import { generateQuestion, generatorFor, nextQuestion, nextQuestionFrom } from '../../src/content/registry';
import type { Question } from '../../src/engine/types';
import { openRepo } from '../../src/storage/index';
import type { Attempt, Child, Session, SkillState } from '../../src/storage/schema';
import { defaultSettings, newSkillState, sheetRequestSchema, withHindi } from '../../src/storage/schema';

// The listening gate (plan section 22): a word is offered for reading only after the child has passed it by ear.

const NOW = '2026-03-09T16:30:00.000Z';
const child: Child = { id: 'kid-1', name: 'Robin', avatar: '🐢', grade: 'K', settings: withHindi(defaultSettings('K'), true), resetAt: null, levelWeeks: [], storiesRead: [], stickersPlaced: [], hindiDefaulted: true, createdAt: NOW, updatedAt: NOW, deletedAt: null } as Child;
const skill = (id: string): Skill => {
  const found = skillById(id);
  if (!found) throw new Error(`${id} is missing`);
  return found;
};
const state = (skillId: string, score: number, attempts = 12): SkillState => ({ ...newSkillState('kid-1', skillId, NOW), attempts, correct: attempts, score, bestScore: score, recent: [true, true, true], lastPracticedAt: NOW });
const NONE: ReadonlySet<string> = new Set();
const EVERY: ReadonlySet<string> = new Set(HINDI_WORDS.map((word) => word.id));
const question = (facts: Question['facts']): Pick<Question, 'facts'> => ({ facts });

// One answer on an ear skill, right or wrong, to the question of a given seed.
function earAnswer(skillId: string, seed: number, right: boolean, n: number): Attempt {
  const asked = generateQuestion(skillId, 1, seed);
  if (asked.type !== 'choice') throw new Error(asked.type);
  const session: Session = { id: 's-1', childId: 'kid-1', kind: 'practice', skillId, startedAt: NOW, endedAt: null, questions: 0, correct: 0, day: '2026-03-09', mixed: false };
  const at = new Date(Date.parse(NOW) + n * 1000);
  const index = right ? asked.answerIndex : (asked.answerIndex + 1) % asked.options.length;
  return recordAnswer({ child, skill: skill(skillId), state: newSkillState('kid-1', skillId, NOW), session, question: asked, response: { index }, shownAt: at, answeredAt: at }).attempt;
}

// The seeds of an ear skill's level 1 that ask for one word.
function seedsFor(skillId: string, word: string, count: number): number[] {
  const seeds: number[] = [];
  for (let seed = 1; seeds.length < count && seed < 2000; seed += 1) if (generateQuestion(skillId, 1, seed).facts.word === word) seeds.push(seed);
  return seeds;
}

describe('which questions the gate holds back', () => {
  it('a question names its words in facts.word and facts.words, by their words.ts ids', () => {
    expect(wordsNamed(question({ word: 'ghar' }))).toEqual(['ghar']);
    expect(wordsNamed(question({ words: ['ghar', 'raat'], word: 'tara' }))).toEqual(['tara', 'ghar', 'raat']);
    // Something that is not a words.ts id is not a word to gate: a first-words question names its word as written.
    expect(wordsNamed(question({ word: 'बिल्ली' }))).toEqual([]);
    expect(wordsNamed(question({ target: 'क' }))).toEqual([]);
  });

  it('holds back a word the child has not heard, and lets it through once it is heard', () => {
    expect(passesGate(question({ word: 'ghar' }), NONE)).toBe(false);
    expect(notHeard(question({ word: 'ghar' }), NONE)).toEqual(['ghar']);
    expect(passesGate(question({ word: 'ghar' }), new Set(['ghar']))).toBe(true);
    // Every word of a line must be heard.
    expect(passesGate(question({ words: ['ghar', 'tara'] }), new Set(['ghar']))).toBe(false);
    expect(passesGate(question({ words: ['ghar', 'tara'] }), new Set(['ghar', 'tara']))).toBe(true);
  });

  it('never holds back letters, aksharas, words with no words.ts id, or the first set\'s words', () => {
    expect(passesGate(question({ target: 'क' }), NONE)).toBe(true);
    expect(passesGate(question({ target: 'नाम' }), NONE)).toBe(true); // a simple known word: it has no id
    for (const id of ['bas', 'cup', 'kaan', 'naak', 'namak', 'mama', 'nana', 'papa', 'laal', 'kala']) {
      expect(KNOWN_FROM_THE_START.has(id), id).toBe(true);
      expect(passesGate(question({ word: id }), NONE), id).toBe(true);
    }
    expect(KNOWN_FROM_THE_START.has('ghar')).toBe(false);
  });

  it('gates only the letters track', () => {
    expect(isGated(skill('H-2L8'))).toBe(true);
    expect(isGated(skill('H-1E1'))).toBe(false);
    expect(isGated(skill('M-K-C1'))).toBe(false);
    expect(gateFor(skill('H-1E1'), NONE)).toBeUndefined();
    expect(gateFor(skill('H-2L8'), null)).toBeUndefined();
    expect(gateFor(skill('H-2L8'), NONE)).toBeTypeOf('function');
  });
});

describe('what a child has heard', () => {
  it('a word is heard after two right answers on it in an ear skill: one is not enough, and a wrong answer counts for nothing', () => {
    const [one, two, three] = seedsFor('H-1E1', 'बिल्ली', 3);
    const cat = wordIdOf('बिल्ली');
    expect(cat).toBe('billi');
    if (one === undefined || two === undefined || three === undefined || cat === null) throw new Error('no seeds');
    expect(heardWords([], [])).toEqual(new Set());
    expect(heardWords([], [earAnswer('H-1E1', one, true, 0)]).has(cat)).toBe(false);
    expect(heardWords([], [earAnswer('H-1E1', one, true, 0), earAnswer('H-1E1', two, false, 1)]).has(cat)).toBe(false);
    const heard = heardWords([], [earAnswer('H-1E1', one, true, 0), earAnswer('H-1E1', two, false, 1), earAnswer('H-1E1', three, true, 2)]);
    expect([...heard]).toEqual([cat]);
  });

  it('a child placed past an ear skill, or with its score at 80, has heard every word it asks', () => {
    const placed: SkillState = { ...newSkillState('kid-1', 'H-1E1', NOW), score: 80, bestScore: 80, placedOut: true };
    const heard = heardWords([placed], []);
    for (const word of ['billi', 'kutta', 'gaay', 'haathi']) expect(heard.has(word), word).toBe(true);
    expect(heard.has('doodh')).toBe(false); // a food: another skill
    expect(heardWords([state('H-1E3', 85)], []).has('doodh')).toBe(true);
    expect(heardWords([state('H-1E3', 60)], [])).toEqual(new Set());
    // A letters skill's score says nothing about what was heard.
    expect(heardWords([state('H-2L8', 100)], [])).toEqual(new Set());
  });

  it('is read from the saved records, and only when a letters skill is being picked', async () => {
    const { repo } = await openRepo();
    const [one, two] = seedsFor('H-1E3', 'दूध', 2);
    if (one === undefined || two === undefined) throw new Error('no seeds');
    for (const [n, seed] of [one, two].entries()) await repo.saveAnswer({ attempt: earAnswer('H-1E3', seed, true, n) });
    await repo.saveSkillState({ ...newSkillState('kid-1', 'H-1E1', NOW), score: 80, bestScore: 80, placedOut: true });
    const heard = await heardBy(repo, 'kid-1');
    expect(heard.has('doodh')).toBe(true);
    expect(heard.has('billi')).toBe(true);
    expect(heard.has('kela')).toBe(false);
    expect(await heardFor(repo, 'kid-1', [skill('M-K-C1'), skill('H-1E1')])).toBeNull();
    expect((await heardFor(repo, 'kid-1', [skill('M-K-C1'), skill('H-2L2')]))?.has('doodh')).toBe(true);
  });
});

describe('picking a question through the gate', () => {
  const never = (): boolean => false;

  it('with no filter a pick is exactly what it always was', () => {
    for (const id of ['H-2L2', 'H-2L6', 'M-K-C1']) {
      for (let seed = 1; seed <= 40; seed += 1) {
        const level = generatorFor(id).maxLevel;
        expect(nextQuestion(id, level, seed, [], () => true)).toEqual(nextQuestion(id, level, seed, []));
        const recent = [nextQuestion(id, level, seed, []).key];
        expect(nextQuestion(id, level, seed, recent, () => true).key).toBe(nextQuestion(id, level, seed, recent).key);
      }
    }
  });

  it('passes over a refused question for another seed of the same level', () => {
    const generator = generatorFor('H-2L2');
    for (let seed = 1; seed <= 60; seed += 1) {
      const first = nextQuestionFrom(generator, 2, seed, []);
      const refuse = (q: Question): boolean => q.facts.word !== first.facts.word;
      const picked = nextQuestionFrom(generator, 2, seed, [], refuse);
      expect(picked.level).toBe(2);
      expect(picked.facts.word).not.toBe(first.facts.word);
      // The question carries the seed that made it, so the log can draw it again.
      expect(generateQuestion('H-2L2', 2, picked.seed)).toEqual(picked);
    }
  });

  it('when a level has nothing it may ask, falls back to the word-free form of an easier level', () => {
    const generator = generatorFor('H-2L6');
    for (let seed = 1; seed <= 60; seed += 1) {
      // Level 2 of "Read the sound" shows a picture word; level 1 is aksharas only.
      const picked = nextQuestionFrom(generator, 2, seed, [], (q) => wordsNamed(q).length === 0);
      expect(picked.level).toBe(1);
      expect(wordsNamed(picked)).toEqual([]);
      expect(generateQuestion('H-2L6', 1, picked.seed)).toEqual(picked);
      // A child who has heard nothing still has the first set's own words at level 2, and only those.
      const known = nextQuestionFrom(generator, 2, seed, [], (q) => passesGate(q, NONE));
      expect(known.level).toBe(2);
      expect(KNOWN_FROM_THE_START.has(String(known.facts.word)), String(known.facts.word)).toBe(true);
    }
  });

  it('and when nothing at all passes, asks the first question rather than nothing', () => {
    const generator = generatorFor('H-2L2');
    for (let seed = 1; seed <= 20; seed += 1) expect(nextQuestionFrom(generator, 1, seed, [], never)).toEqual(nextQuestionFrom(generator, 1, seed, []));
  });

  it('practice: a child who has heard nothing is shown no word not yet heard; one who has heard them all gets the usual pick', () => {
    const sound = skill('H-2L6');
    for (let attempts = 0; attempts < 40; attempts += 1) {
      const at = state('H-2L6', 55, attempts); // level 2
      const held = pickQuestion(child, sound, at, [], false, NONE);
      expect(notHeard(held, NONE), `attempt ${attempts}`).toEqual([]);
      const open = pickQuestion(child, sound, at, [], false, EVERY);
      expect(open.level).toBe(2);
      expect(open).toEqual(pickQuestion(child, sound, at, []));
    }
  });

  it('practice: only the words heard are offered, when there are any at the level', () => {
    const letter = skill('H-2L2');
    const heard = new Set(['kela', 'billi', 'seb', 'machhli', 'pani', 'naak', 'ladka']);
    for (let attempts = 0; attempts < 60; attempts += 1) {
      const picked = pickQuestion(child, letter, state('H-2L2', 20, attempts), [], false, heard);
      expect(heard.has(String(picked.facts.word)) || KNOWN_FROM_THE_START.has(String(picked.facts.word)), `attempt ${attempts}: ${String(picked.facts.word)}`).toBe(true);
    }
  });

  it('the first set\'s reading skills are open from day one: their words are known from the start', () => {
    for (const id of ['H-2L7', 'H-2L8', 'H-2L9', 'H-2L10']) {
      for (let attempts = 0; attempts < 30; attempts += 1) {
        const at = state(id, 55, attempts);
        expect(pickQuestion(child, skill(id), at, [], false, NONE)).toEqual(pickQuestion(child, skill(id), at, []));
      }
    }
  });

  it('reviews go through the same gate', () => {
    const sound = skill('H-2L6');
    for (let n = 0; n < 30; n += 1) {
      expect(notHeard(reviewTurn(child, sound, n, [], NONE), NONE)).toEqual([]);
      expect(reviewTurn(child, sound, n, [], EVERY)).toEqual(reviewTurn(child, sound, n, []));
    }
  });

  it('a worksheet keeps the words heard when it was made, and holds the others back', () => {
    const request = sheetRequestSchema.parse({ skillIds: ['H-2L2'], count: 8, shift: 0, seed: 5, grade: 'K', heard: ['kela', 'billi', 'seb', 'machhli', 'pani', 'naak', 'ladka'] });
    const heard = new Set(request.heard);
    const sheet = buildSheet([skill('H-2L2')], [], request);
    expect(sheet.items.length).toBe(9);
    for (const item of sheet.items) expect(heard.has(String(item.question.facts.word)) || KNOWN_FROM_THE_START.has(String(item.question.facts.word)), String(item.question.facts.word)).toBe(true);
    // The same request builds the same sheet again.
    expect(buildSheet([skill('H-2L2')], [], request).items.map((item) => item.question.key)).toEqual(sheet.items.map((item) => item.question.key));
    // Without the list nothing is held back, as before; with nothing heard the sheet is still full.
    const open = buildSheet([skill('H-2L2')], [], { ...request, heard: undefined });
    expect(open.items.some((item) => !heard.has(String(item.question.facts.word)) && !KNOWN_FROM_THE_START.has(String(item.question.facts.word)))).toBe(true);
    expect(buildSheet([skill('H-2L2')], [], { ...request, heard: [] }).items.length).toBe(9);
    // A skill of another subject is never touched by the list.
    const math = { ...request, skillIds: ['M-K-C1'] };
    expect(buildSheet([skill('M-K-C1')], [], math).items.map((item) => item.question.key)).toEqual(buildSheet([skill('M-K-C1')], [], { ...math, heard: undefined }).items.map((item) => item.question.key));
  });
});
