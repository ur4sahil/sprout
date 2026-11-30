// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { CATALOGUE, skillById } from '../../src/content/catalogue';
import { EAR_SKILL_WORDS, HEARD_SCORE, HEARD_TIMES, heardWords, wordAsked } from '../../src/content/generators/hindi/heard';
import { HINDI_WORDS } from '../../src/content/data/hindi/words';
import { generateQuestion } from '../../src/content/registry';
import type { Attempt, SkillState } from '../../src/storage/schema';
import { newSkillState } from '../../src/storage/schema';

// The listening gate's rule (plan section 22: a word is offered for reading only after the child has passed it by
// ear). heardWords says which words of the word list a child has passed by ear, from the skill states and attempts
// the app already stores.

const NOW = '2026-11-30T10:00:00.000Z';
const state = (skillId: string, score: number): SkillState => ({ ...newSkillState('kid-1', skillId, NOW), score, bestScore: score });

let next = 0;
function attempt(skillId: string, level: number, seed: number, change: Partial<Attempt> = {}): Attempt {
  next += 1;
  return {
    id: `a${next}`,
    childId: 'kid-1',
    skillId,
    sessionId: 's1',
    level: level as Attempt['level'],
    seed,
    itemType: 'choice',
    response: { index: 0 },
    contentVersion: skillById(skillId)?.version ?? 1,
    snapshot: { prompt: '', correct: '', given: '' },
    correct: true,
    hinted: false,
    ms: 3000,
    scoreBefore: 0,
    scoreAfter: 10,
    kind: 'practice',
    day: '2026-11-30',
    createdAt: NOW,
    source: 'app',
    ...change,
  };
}

// The first `count` seeds of a skill and level that ask for the word.
function seedsFor(skillId: string, level: number, wordId: string, count: number): number[] {
  const seeds: number[] = [];
  for (let seed = 1; seeds.length < count && seed < 5000; seed += 1) if (wordAsked(skillId, level, seed) === wordId) seeds.push(seed);
  if (seeds.length < count) throw new Error(`${skillId} never asks ${wordId} ${count} times`);
  return seeds;
}

const WORD_IDS = new Set(HINDI_WORDS.map((word) => word.id));
const EAR_SKILLS = CATALOGUE.filter((skill) => skill.hindi?.track === 'ear');

describe('the words each ear skill teaches', () => {
  it('are all in the word list, and every skill that teaches words is an ear skill', () => {
    for (const [skillId, ids] of Object.entries(EAR_SKILL_WORDS)) {
      expect(skillById(skillId)?.hindi?.track, skillId).toBe('ear');
      expect(ids.length, skillId).toBeGreaterThan(0);
      for (const id of ids) expect(WORD_IDS.has(id), `${skillId}: ${id}`).toBe(true);
    }
    expect(Object.keys(EAR_SKILL_WORDS)).toHaveLength(18);
  });

  it('a skill asks for every word it teaches, and (but for the sentences) for no other', () => {
    for (const [skillId, ids] of Object.entries(EAR_SKILL_WORDS)) {
      const asked = new Set<string>();
      const top = skillById(skillId)?.maxLevel ?? 1;
      for (let level = 1; level <= top; level += 1) {
        for (let seed = 1; seed <= 1500; seed += 1) {
          const id = wordAsked(skillId, level, seed);
          if (id !== null) asked.add(id);
        }
      }
      expect([...asked].sort(), skillId).toEqual([...ids].sort());
    }
  });

  it('the word of an ear question is the one its facts name; a command and "same or different" name none', () => {
    expect(wordAsked('H-1E1', 1, 1)).toBe('haathi');
    const body = generateQuestion('H-1E6', 1, 4);
    expect(wordAsked('H-1E6', 1, 4)).toBe(body.facts.wordId);
    for (let seed = 1; seed <= 50; seed += 1) {
      expect(wordAsked('H-1E10', 1, seed)).toBeNull();
      expect(wordAsked('H-2E10', 1, seed)).toBeNull();
      // Every other ear skill names a word of the word list.
      for (const skill of EAR_SKILLS) if (skill.id !== 'H-1E10' && skill.id !== 'H-2E10') expect(WORD_IDS.has(wordAsked(skill.id, 1, seed) ?? ''), `${skill.id} seed ${seed}`).toBe(true);
    }
    // Not an ear skill, or not a skill at all: no word.
    expect(wordAsked('M-K-A1', 1, 1)).toBeNull();
  });
});

describe('heardWords', () => {
  it('nothing practised, nothing heard', () => {
    expect(heardWords([], []).size).toBe(0);
    expect(heardWords([state('H-1E1', 0)], []).size).toBe(0);
  });

  it(`a skill at a Skill Score of ${HEARD_SCORE} passes every word it teaches; one point below passes none`, () => {
    expect(HEARD_SCORE).toBe(80);
    expect(heardWords([state('H-1E1', 79)], []).size).toBe(0);
    expect([...heardWords([state('H-1E1', 80)], [])].sort()).toEqual(['bandar', 'billi', 'gaay', 'ghoda', 'haathi', 'kutta', 'machhli', 'sher']);
    expect([...heardWords([state('H-1E1', 100), state('H-1E2', 90), state('H-1E3', 10)], [])].sort()).toEqual(['bandar', 'billi', 'gaay', 'ghoda', 'haathi', 'hara', 'kala', 'kutta', 'laal', 'machhli', 'neela', 'peela', 'safed', 'sher']);
    // A skill the check-in placed the child past is saved at 80, so its words are passed.
    expect(heardWords([{ ...state('H-1E6', 80), placedOut: true }], []).has('naak')).toBe(true);
    // A skill of another subject, or one that teaches no words of its own, passes none.
    expect(heardWords([state('M-K-A1', 100), state('H-1E13', 100), state('H-1E10', 100)], []).size).toBe(0);
  });

  it(`a word asked for and answered right ${HEARD_TIMES} times is passed, in whatever ear skill it was asked`, () => {
    expect(HEARD_TIMES).toBe(2);
    const [one, two] = seedsFor('H-1E6', 1, 'naak', 2) as [number, number];
    expect(heardWords([], [attempt('H-1E6', 1, one)]).size).toBe(0);
    expect([...heardWords([], [attempt('H-1E6', 1, one), attempt('H-1E6', 1, two)])]).toEqual(['naak']);
    // Once in its own skill and once in the yes-or-no skill counts too.
    const [yesNo] = seedsFor('H-1E13', 2, 'naak', 1) as [number];
    expect([...heardWords([], [attempt('H-1E6', 1, one), attempt('H-1E13', 2, yesNo)])]).toEqual(['naak']);
    // The three first skills name their word by its spelling; it is matched to the word list all the same.
    const [cat1, cat2] = seedsFor('H-1E1', 1, 'billi', 2) as [number, number];
    expect([...heardWords([], [attempt('H-1E1', 1, cat1), attempt('H-1E1', 1, cat2, { kind: 'review' })])]).toEqual(['billi']);
    // A sentence skill passes the word its sentence names.
    const [want1, want2] = seedsFor('H-2E1', 1, 'pani', 2) as [number, number];
    expect([...heardWords([], [attempt('H-2E1', 1, want1), attempt('H-2E1', 1, want2)])]).toEqual(['pani']);
  });

  it('a wrong answer, a hinted answer, and an answer on an older version of the skill do not count', () => {
    const [one, two, three] = seedsFor('H-1E7', 1, 'ghar', 3) as [number, number, number];
    expect(heardWords([], [attempt('H-1E7', 1, one), attempt('H-1E7', 1, two, { correct: false })]).size).toBe(0);
    expect(heardWords([], [attempt('H-1E7', 1, one), attempt('H-1E7', 1, two, { hinted: true })]).size).toBe(0);
    expect(heardWords([], [attempt('H-1E7', 1, one), attempt('H-1E7', 1, two, { contentVersion: 99 })]).size).toBe(0);
    expect([...heardWords([], [attempt('H-1E7', 1, one), attempt('H-1E7', 1, two, { correct: false }), attempt('H-1E7', 1, three)])]).toEqual(['ghar']);
    // Answers of other subjects are passed over.
    expect(heardWords([], [attempt('M-K-A1', 1, 1), attempt('M-K-A1', 1, 2)]).size).toBe(0);
  });

  it('both rules add up, and the answer is a set of word-list ids', () => {
    const [one, two] = seedsFor('H-1E9', 1, 'v-so', 2) as [number, number];
    const heard = heardWords([state('H-1E12', 85)], [attempt('H-1E9', 1, one), attempt('H-1E9', 1, two)]);
    expect([...heard].sort()).toEqual(['n1', 'n10', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8', 'n9', 'v-so']);
    for (const id of heard) expect(WORD_IDS.has(id)).toBe(true);
  });
});
