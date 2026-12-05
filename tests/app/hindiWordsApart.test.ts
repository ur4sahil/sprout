// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { planSheetRequest } from '../../src/app/planSheet';
import type { SheetRequest } from '../../src/app/worksheet';
import { buildSheet } from '../../src/app/worksheet';
import { CATALOGUE, skillById } from '../../src/content/catalogue';
import type { Skill } from '../../src/content/catalogue';
import { wordAsked } from '../../src/content/generators/hindi/heard';
import { SUBJECT_WINDOW, generateQuestion, generatorFor, nextQuestion, nextQuestionFrom, subjectOfKey, subjectWindow } from '../../src/content/registry';
import { canonicalJson } from '../../src/engine/canonical';
import { seedFor } from '../../src/engine/seed';
import type { Level, Question } from '../../src/engine/types';
import { sheetRequestSchema } from '../../src/storage/schema';
import before from './sheetsBeforeApart.json';

// Never one of the last 3 words (the owner's choice, Dec 4, 2026). A Hindi listening skill asked the same word twice
// running in about 8 runs of 10 questions out of 10, because a question's key also names the two wrong pictures, so
// the same word beside other pictures was another question. A skill now names its subject (the word asked), and the
// app and a printed sheet keep a subject away from the child's last 3 subjects, or two fewer than the level has
// (4 words: the last 2), so two words are always free and the words do not come in the same order round after
// round. Checked here for every skill and level, 300 children of 10 questions each.

const EAR: readonly Skill[] = CATALOGUE.filter((skill) => skill.hindi?.track === 'ear');
// The skills with no subject, each for its own reason (the level's own rule already keeps their questions apart,
// or two or three words held apart would simply take turns). Typed here so a skill never loses its subject unseen.
const NO_SUBJECT = ['H-1E14', 'H-2E10', 'H-2E11'];
const WITH_SUBJECT = EAR.filter((skill) => !NO_SUBJECT.includes(skill.id));
const levelsOf = (skill: Skill): Level[] => Array.from({ length: skill.maxLevel }, (_, i) => (i + 1) as Level);
const subjectOf = (question: Question): string | null => generatorFor(question.skillId).subject?.of(question.facts) ?? null;
const CHILDREN = 300;
const QUESTIONS = 10;
// How many subjects a level of `pool` holds back: 3, or two fewer than it has, and always the last one.
const windowFor = (pool: number): number => Math.max(1, Math.min(SUBJECT_WINDOW, pool - 2));

// One child's first questions on a skill, picked as practice picks them: the seed of each answer, the latest 6 keys.
function run(skillId: string, level: Level, child: number, kind: 'practice' | 'review' = 'practice'): Question[] {
  const asked: Question[] = [];
  let keys: string[] = [];
  for (let n = 0; n < QUESTIONS; n += 1) {
    const question = nextQuestion(skillId, level, seedFor(`child-${child}`, skillId, kind, n), keys);
    keys = [...keys, question.key].slice(-6);
    asked.push(question);
  }
  return asked;
}

// The subjects a level asks, found seed by seed.
const subjectsAt = (skillId: string, level: Level): Set<string> => {
  const found = new Set<string>();
  for (let seed = 1; seed <= 3000; seed += 1) {
    const subject = subjectOf(generateQuestion(skillId, level, seed));
    if (subject !== null) found.add(subject);
  }
  return found;
};

describe('the subject of a Hindi listening question', () => {
  it('is named by every ear skill that asks for one word at a time, and by no other skill', () => {
    expect(EAR.filter((skill) => generatorFor(skill.id).subject === undefined).map((skill) => skill.id)).toEqual(NO_SUBJECT);
    expect(CATALOGUE.filter((skill) => skill.hindi?.track !== 'ear' && generatorFor(skill.id).subject !== undefined)).toEqual([]);
    expect(WITH_SUBJECT.length).toBe(23);
  });

  it('is the word the listening gate counts, and is read back from the key', () => {
    for (const skill of WITH_SUBJECT) {
      for (const level of levelsOf(skill)) {
        for (let seed = 1; seed <= 60; seed += 1) {
          const question = generateQuestion(skill.id, level, seed);
          const subject = subjectOf(question);
          expect(subjectOfKey(generatorFor(skill.id), question.key), question.key).toBe(subject);
          if (subject === null) continue;
          // A command is not a word of the word list, and the three first skills name the word as it is written.
          const word = wordAsked(skill.id, level, seed);
          if (skill.id === 'H-1E10') expect(subject).toBe(question.facts.commandId);
          else if (['H-1E1', 'H-1E2', 'H-1E3'].includes(skill.id)) expect(subject).toBe(question.facts.word);
          else expect(subject).toBe(word);
        }
      }
    }
    // Only बड़ा and छोटा (two words, which would take turns) have no subject.
    for (const level of [1, 2] as const) for (let seed = 1; seed <= 60; seed += 1) expect(subjectOf(generateQuestion('H-1E11', level, seed))).toBeNull();
    const generator = generatorFor('H-1E1');
    expect(subjectOfKey(generator, 'H-1E4|1|{"wordId":"bhaloo"}')).toBeNull();
    expect(subjectOfKey(generator, 'H-1E1|1|not json')).toBeNull();
    expect(subjectOfKey(generator, 'H-1E1')).toBeNull();
    expect(subjectOfKey(generatorFor('M-K-C4'), generateQuestion('M-K-C4', 1, 1).key)).toBeNull();
  });

  it('has the pool each level says, so the window is 3, or two fewer than a smaller pool', () => {
    const small: string[] = [];
    for (const skill of WITH_SUBJECT) {
      const generator = generatorFor(skill.id);
      for (const level of levelsOf(skill)) {
        const found = subjectsAt(skill.id, level).size;
        if (found === 0) {
          expect(generator.subject?.pool[level], `${skill.id} level ${level}`).toBeUndefined();
          continue;
        }
        expect(generator.subject?.pool[level], `${skill.id} level ${level}`).toBe(found);
        expect(subjectWindow(generator, level)).toBe(windowFor(found));
        expect(subjectWindow(generator, level)).toBeGreaterThanOrEqual(1);
        if (found < 5) small.push(`${skill.id}|${level}`);
      }
    }
    expect(SUBJECT_WINDOW).toBe(3);
    // The levels with 4 words hold back 2. A level of 3 would hold back 1, and one of 1 nothing.
    expect(small).toEqual(['H-1E2|1', 'H-1E8|1', 'H-2E8|1']);
    for (const level of small) expect(subjectWindow(generatorFor(level.slice(0, -2)), 1)).toBe(2);
    const sized = (pool: number): number => subjectWindow({ ...generatorFor('H-1E4'), subject: { of: () => null, pool: { 1: pool } } }, 1);
    expect([1, 2, 3, 4, 5, 6, 30].map(sized)).toEqual([0, 1, 1, 2, 3, 3, 3]);
    expect(subjectWindow(generatorFor('M-K-C4'), 1)).toBe(0);
  });
});

describe('300 children, 10 questions each, on every Hindi word skill and level', () => {
  for (const skill of WITH_SUBJECT) {
    for (const level of levelsOf(skill)) {
      const pool = generatorFor(skill.id).subject?.pool[level];
      if (pool === undefined) continue;
      it(`${skill.id} level ${level}: no word within the last ${windowFor(pool)}, among ${pool}`, () => {
        const window = windowFor(pool);
        let allBy = 0; // children who met every word of a small level within its first pool + 3 questions
        let allByTen = 0;
        let roundsDiffer = 0; // children whose second round of words was not in the order of the first
        const places = [0, 0, 0];
        const share = new Map<string, number>();
        for (let child = 0; child < CHILDREN; child += 1) {
          const asked = run(skill.id, level, child);
          const subjects = asked.map(subjectOf);
          subjects.forEach((subject, at) => {
            expect(subject).not.toBeNull();
            // Never back to back, and never one of the last `window`.
            expect(subjects.slice(Math.max(0, at - window), at), `child ${child}, question ${at + 1}: ${subjects.join(' ')}`).not.toContain(subject);
            share.set(String(subject), (share.get(String(subject)) ?? 0) + 1);
          });
          if (new Set(subjects.slice(0, pool + 3)).size === pool) allBy += 1;
          if (new Set(subjects).size === pool) allByTen += 1;
          if (subjects.slice(0, pool).join() !== subjects.slice(pool, 2 * pool).join()) roundsDiffer += 1;
          for (const question of asked) {
            // The seed kept with the answer makes the same question again.
            expect(canonicalJson(generateQuestion(skill.id, level, question.seed))).toBe(canonicalJson(question));
            if (question.type === 'choice' && question.options.length === 3 && question.fixedOrder !== true) places[question.answerIndex] = (places[question.answerIndex] ?? 0) + 1;
          }
        }
        // A level of 4 or 5 words: nearly every child meets every word within 3 questions more than the level has
        // words (measured: 95% to 99% at 5 words, 98% at 4), and all of them in the 10 (98% to 100%). The places of
        // "who, what, where" level 2 are not picked evenly (the bed is rare), so its bounds are lower (88% and 94%).
        // And the words do not come round in one fixed order: the second round differs from the first (96% to 100%).
        if (pool <= 5) {
          const uneven = skill.id === 'H-2E9';
          expect(allBy / CHILDREN).toBeGreaterThanOrEqual(uneven ? 0.8 : 0.9);
          expect(allByTen / CHILDREN).toBeGreaterThanOrEqual(uneven ? 0.88 : 0.96);
          expect(roundsDiffer / CHILDREN).toBeGreaterThanOrEqual(0.9);
        }
        // The right picture is still in each of the three places about a third of the time.
        const placed = places.reduce((sum, each) => sum + each, 0);
        if (placed > 0) for (const count of places) expect(count / placed).toBeGreaterThan(0.27);
        // Every word of the level is asked, none more than its fair share and a half. (The places and the doers of
        // "who, what, where" are not picked evenly by the generator itself, so only the even levels are held to it.)
        expect(share.size).toBe(pool);
        if (skill.id !== 'H-2E9' && skill.id !== 'H-1E13' && skill.id !== 'H-1E15' && skill.id !== 'H-2E6') {
          for (const [subject, count] of share) expect(count / (CHILDREN * QUESTIONS), subject).toBeLessThan(1.5 / pool);
          for (const [subject, count] of share) expect(count / (CHILDREN * QUESTIONS), subject).toBeGreaterThan(0.5 / pool);
        }
      });
    }
  }

  it('holds for a review, for a child who moves between levels, and with keys that cannot be read', () => {
    for (const skill of WITH_SUBJECT) {
      for (let child = 0; child < 40; child += 1) {
        const subjects = run(skill.id, skill.maxLevel as Level, child, 'review').map(subjectOf);
        subjects.forEach((subject, at) => {
          if (subject !== null && at > 0) expect(subjects[at - 1], `${skill.id} review, child ${child}`).not.toBe(subject);
        });
        // Up a level after 4 right, down after a miss: the word just asked is never the next one, whatever the level.
        let keys: string[] = [];
        let last: string | null = null;
        for (let n = 0; n < 16; n += 1) {
          const level = (1 + (Math.floor(n / 4) % skill.maxLevel)) as Level;
          const question = nextQuestion(skill.id, level, seedFor(`mover-${child}`, skill.id, 'practice', n), keys);
          const subject = subjectOf(question);
          if (subject !== null) expect(subject, `${skill.id}, child ${child}, question ${n + 1}`).not.toBe(last);
          last = subject;
          keys = [...keys, question.key].slice(-6);
        }
      }
    }
    // Keys it cannot read hold nothing back, and never throw.
    const first = generateQuestion('H-1E1', 1, 7);
    expect(nextQuestion('H-1E1', 1, 7, ['gone', 'H-1E1|1|{', 'H-1E1|1|[1]', 'H-1E1|1|null'])).toEqual(first);
  });

  it('with no latest questions the seed itself is asked, with or without a filter', () => {
    for (const skill of WITH_SUBJECT) {
      for (const level of levelsOf(skill)) {
        for (let seed = 1; seed <= 20; seed += 1) {
          expect(nextQuestion(skill.id, level, seed, []).seed).toBe(seed);
          const recent = run(skill.id, level, seed).map((question) => question.key).slice(-6);
          expect(nextQuestion(skill.id, level, seed, recent, () => true)).toEqual(nextQuestion(skill.id, level, seed, recent));
        }
      }
    }
  });

  it('a filter that leaves one word asks that word, and one that leaves two never asks one twice running', () => {
    const generator = generatorFor('H-1E4');
    const only = (ids: readonly string[]) => (question: Question): boolean => ids.includes(String(question.facts.wordId));
    let keys: string[] = [];
    let last: string | null = null;
    for (let n = 0; n < 60; n += 1) {
      const one = nextQuestionFrom(generator, 1, n * 7919, keys, only(['titli']));
      expect(one.facts.wordId).toBe('titli');
      const two = nextQuestionFrom(generator, 1, n * 7919, keys, only(['titli', 'chooha']));
      expect(['titli', 'chooha']).toContain(two.facts.wordId);
      expect(two.facts.wordId).not.toBe(last);
      last = String(two.facts.wordId);
      keys = [...keys, two.key].slice(-6);
    }
    // A filter that refuses everything still gives a question.
    expect(nextQuestionFrom(generator, 1, 5, keys, () => false)).toEqual(generateQuestion('H-1E4', 1, 5));
  });
});

describe('a printed sheet made with apart', () => {
  const sheetOf = (skill: Skill, level: Level, seed: number, apart: boolean): Question[] => {
    const request: SheetRequest = { skillIds: [skill.id], count: 9, shift: 0, seed, grade: 'K', levels: { [skill.id]: level }, distinct: true, ...(apart ? { apart: true } : {}) };
    const sheet = buildSheet([skill], [], request);
    expect(sheet.left).toEqual([]);
    return (sheet.sections[0]?.items ?? []).map((item) => item.question);
  };

  it('keeps the words of a section of 10 apart, on every Hindi word skill and level, 300 sheets each', () => {
    for (const skill of WITH_SUBJECT) {
      for (const level of levelsOf(skill)) {
        const pool = generatorFor(skill.id).subject?.pool[level];
        if (pool === undefined) continue;
        const window = windowFor(pool);
        let allOn = 0;
        for (let n = 0; n < CHILDREN; n += 1) {
          const questions = sheetOf(skill, level, 1000 + n * 7, true);
          const where = `${skill.id} level ${level}, sheet ${n}`;
          expect(questions.length, where).toBe(10);
          expect(new Set(questions.map((question) => question.key)).size, where).toBe(10);
          const subjects = questions.map(subjectOf);
          subjects.forEach((subject, at) => expect(subjects.slice(Math.max(0, at - window), at), `${where}: ${subjects.join(' ')}`).not.toContain(subject));
          if (new Set(subjects).size === pool) allOn += 1;
        }
        // A section of 10 at a level of 4 or 5 words nearly always asks every one (measured: 99% to 100%; 95% for the
        // uneven places of "who, what, where" level 2).
        if (pool <= 5) expect(allOn / CHILDREN, `${skill.id} level ${level}`).toBeGreaterThanOrEqual(skill.id === 'H-2E9' ? 0.88 : 0.96);
      }
    }
  }, 120_000);

  it('is every sheet made from now on, and is the same sheet when it is built again', () => {
    expect(planSheetRequest({ id: 'kid-1', grade: 'K' } as Parameters<typeof planSheetRequest>[0], [], [], 5).apart).toBe(true);
    expect(sheetRequestSchema.parse({ skillIds: [], count: 0, shift: 0, seed: 1, grade: 'K', apart: true }).apart).toBe(true);
    expect(sheetRequestSchema.parse({ skillIds: [], count: 0, shift: 0, seed: 1, grade: 'K' }).apart).toBeUndefined();
    const skill = skillById('H-1E1') as Skill;
    expect(sheetOf(skill, 1, 77, true)).toEqual(sheetOf(skill, 1, 77, true));
  });

  it('changes nothing on a sheet of a skill with no subject', () => {
    for (const id of ['M-K-C4', 'E-K-E4', 'H-1E14', 'H-2E11', 'H-2L1']) {
      const skill = skillById(id) as Skill;
      for (let seed = 1; seed <= 5; seed += 1) expect(sheetOf(skill, 1, seed, true), id).toEqual(sheetOf(skill, 1, seed, false));
    }
  });

  it('a sheet printed before the rule builds exactly as it did', () => {
    const hashes = before.hashes as Record<string, string>;
    let checked = 0;
    for (const skill of EAR) {
      for (const level of levelsOf(skill)) {
        const request: SheetRequest = { skillIds: [skill.id], count: 9, shift: 0, seed: 4242, grade: 'K', levels: { [skill.id]: level }, distinct: true };
        expect(createHash('sha256').update(JSON.stringify(buildSheet([skill], [], request))).digest('hex').slice(0, 16), `${skill.id} level ${level}`).toBe(hashes[`${skill.id}|${level}`]);
        checked += 1;
      }
    }
    expect(checked).toBe(Object.keys(hashes).length);
    expect(checked).toBe(58);
  });
});
