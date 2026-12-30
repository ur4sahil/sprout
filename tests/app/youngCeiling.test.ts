import { describe, expect, it, vi } from 'vitest';
import { CHECK_IN_SUBJECTS, diagnosticLadders } from '../../src/app/checkIn';
import { isListenNext } from '../../src/app/childDay';
import { popTurn } from '../../src/app/games';
import { mixedTurn } from '../../src/app/mixedBag';
import { pickQuestion } from '../../src/app/usePractice';
import { reviewTurn } from '../../src/app/useReview';
import { buildSheet } from '../../src/app/worksheet';
import { CATALOGUE, skillById } from '../../src/content/catalogue';
import type { Skill } from '../../src/content/catalogue';
import { maxLevelFor, YOUNG_REASONING_MAX_LEVEL } from '../../src/engine/grades';
import { REVIEW_LEVEL } from '../../src/engine/review';
import { LESSONS_YOUNG, teachingFor, teachingPart2For } from '../../src/lessons';
import type { Child, Grade, SkillState } from '../../src/storage/schema';
import { defaultSettings, newSkillState } from '../../src/storage/schema';

// A young child's ceiling (the owner's choice, Nov 22, 2026): a pre-K or kindergarten child is never asked number
// analogies (R-A8) above level 1, "goes up by 1" with dots, and masters it there. A grade 1 child climbs all four
// levels, as before. Every other Reasoning skill stops at level 2 for a pre-K or kindergarten child (the owner's
// choice, Dec 10, 2026, after a kindergarten child was asked the growing series 7, 9, 13, 19, 27). `maxLevelFor`
// decides it, and every place that chooses a level for a child reads it.

// The levels the day's summary asks the generators for, to see which level its listen check looks at.
const asked = vi.hoisted(() => [] as number[]);
vi.mock('../../src/content/registry', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/content/registry')>();
  return {
    ...real,
    generateQuestion: (skillId: string, level: number, seed: number) => {
      asked.push(level);
      return real.generateQuestion(skillId, level, seed);
    },
  };
});

const NOW = '2026-03-09T16:30:00.000Z';
const YOUNG: readonly Grade[] = ['PK', 'K'];
const OLDER: readonly Grade[] = ['1', '2', '3'];
const child = (grade: Grade): Child => ({ id: 'kid-1', name: 'Robin', avatar: '🐢', grade, settings: defaultSettings(grade), resetAt: null, levelWeeks: [], storiesRead: [], stickersPlaced: [], hindiDefaulted: true, createdAt: NOW, updatedAt: NOW, deletedAt: null });
// In progress at a score that asks for the given stage: 95 is level 4, 75 level 3, 45 level 2.
const state = (score: number): SkillState => ({ ...newSkillState('kid-1', 'R-A8', NOW), attempts: 12, correct: 11, score, bestScore: score, recent: [true, true, true], lastPracticedAt: NOW });
const analogies = (): Skill => {
  const skill = skillById('R-A8');
  if (!skill) throw new Error('R-A8 is missing');
  return skill;
};

describe('the young-grade ceiling', () => {
  it('is named by the skills whose top levels are past pre-K or kindergarten (the owner, "Cap all of them", Dec 30, 2026)', () => {
    expect(Object.fromEntries(CATALOGUE.filter((skill) => skill.youngMaxLevel !== undefined).map((skill) => [skill.id, skill.youngMaxLevel]))).toEqual({
      'M-PK-D5': 1,
      'M-K-A1': 3, 'M-K-A8': 2, 'M-K-A12': 2, 'M-K-A13': 2, 'M-K-B3': 2, 'M-K-B4': 2, 'M-K-E7': 2, 'M-K-G2': 2,
      'E-K-B10': 1, 'E-K-C3': 3,
      'R-A8': 1, 'R-A10': 1, 'R-A11': 1, 'R-A17': 1,
    });
  });

  it('caps a pre-K or kindergarten child at level 1 and leaves every other grade the whole skill', () => {
    for (const grade of YOUNG) expect(maxLevelFor(analogies(), grade), grade).toBe(1);
    for (const grade of [...OLDER, '4', '5'] as Grade[]) expect(maxLevelFor(analogies(), grade), grade).toBe(4);
    // Any other skill is asked to its top from grade 1, and below grade 1 too unless it is a Reasoning skill.
    for (const skill of CATALOGUE.filter((each) => each.youngMaxLevel === undefined)) {
      for (const grade of OLDER) expect(maxLevelFor(skill, grade), `${skill.id} ${grade}`).toBe(skill.maxLevel);
      const young = skill.subject === 'reasoning' ? Math.min(skill.maxLevel, YOUNG_REASONING_MAX_LEVEL) : skill.maxLevel;
      for (const grade of YOUNG) expect(maxLevelFor(skill, grade), `${skill.id} ${grade}`).toBe(young);
    }
  });

  it('stops every other Reasoning skill at level 2 below grade 1, and number series at level 1 (no fives, no counting down)', () => {
    expect(YOUNG_REASONING_MAX_LEVEL).toBe(2);
    const series = skillById('R-A10') as Skill;
    for (const grade of YOUNG) expect(maxLevelFor(series, grade), grade).toBe(1);
    for (const grade of OLDER) expect(maxLevelFor(series, grade), grade).toBe(series.maxLevel);
    // Math, Language Arts and Hindi are not touched, unless the row names a ceiling of its own.
    for (const skill of CATALOGUE.filter((each) => each.subject !== 'reasoning' && each.youngMaxLevel === undefined)) {
      for (const grade of YOUNG) expect(maxLevelFor(skill, grade), `${skill.id} ${grade}`).toBe(skill.maxLevel);
    }
  });
});

describe('every place that chooses a level for a child reads the ceiling', () => {
  it('practice, at a score that asks for the top level', () => {
    for (const grade of YOUNG) for (const score of [45, 75, 95, 99]) expect(pickQuestion(child(grade), analogies(), state(score), []).level, `${grade} ${score}`).toBe(1);
    for (const grade of OLDER) {
      expect(pickQuestion(child(grade), analogies(), state(45), []).level).toBe(2);
      expect(pickQuestion(child(grade), analogies(), state(75), []).level).toBe(3);
      expect(pickQuestion(child(grade), analogies(), state(95), []).level).toBe(4);
    }
  });

  it('the short skip test, which asks at the hardest level the child is asked', () => {
    for (const grade of YOUNG) expect(pickQuestion(child(grade), analogies(), newSkillState('kid-1', 'R-A8', NOW), [], true).level, grade).toBe(1);
    for (const grade of OLDER) expect(pickQuestion(child(grade), analogies(), newSkillState('kid-1', 'R-A8', NOW), [], true).level, grade).toBe(4);
  });

  it('the Mixed bag', () => {
    for (const grade of YOUNG) expect(mixedTurn(child(grade), analogies(), state(95), []).level, grade).toBe(1);
    for (const grade of OLDER) expect(mixedTurn(child(grade), analogies(), state(95), []).level, grade).toBe(4);
  });

  it('Pop: a kindergarten child gets a level 1 balloon where a grade 1 child gets level 3, or none at the typed level', () => {
    for (const grade of YOUNG) {
      for (const score of [75, 95]) expect(popTurn(child(grade), state(score))?.question.level, `${grade} ${score}`).toBe(1);
    }
    for (const grade of OLDER) {
      expect(popTurn(child(grade), state(75))?.question.level).toBe(3);
      // Level 4 is typed, so Pop has no balloon question for it.
      expect(popTurn(child(grade), state(95))).toBeNull();
    }
  });

  it('a review', () => {
    for (const grade of YOUNG) expect(reviewTurn(child(grade), analogies(), 0, []).level, grade).toBe(1);
    for (const grade of OLDER) expect(reviewTurn(child(grade), analogies(), 0, []).level, grade).toBe(REVIEW_LEVEL);
  });

  it('the day\'s check on whether the next question is a listen question', () => {
    for (const grade of YOUNG) {
      asked.length = 0;
      expect(isListenNext(child(grade), analogies(), state(95))).toBe(false);
      expect(asked, grade).toEqual([1]);
    }
    for (const grade of OLDER) {
      asked.length = 0;
      isListenNext(child(grade), analogies(), state(95));
      expect(asked, grade).toEqual([4]);
    }
  });

  it('a worksheet, even one harder, and its worked example', () => {
    // 4 Your turn questions, the one done together and Watch me (plan section 21).
    const sheet = (grade: Grade, shift: -1 | 0 | 1) => {
      const made = buildSheet([analogies()], [state(95)], { skillIds: ['R-A8'], count: 4, shift, seed: 3, grade });
      return [...made.items.map((item) => item.question.level), ...made.sections.map((section) => section.example?.question.level)];
    };
    for (const grade of YOUNG) {
      expect(sheet(grade, 1), grade).toEqual([1, 1, 1, 1, 1, 1]);
      expect(sheet(grade, 0), grade).toEqual([1, 1, 1, 1, 1, 1]);
    }
    for (const grade of OLDER) {
      expect(sheet(grade, 0), grade).toEqual([4, 4, 4, 4, 4, 4]);
      expect(sheet(grade, -1), grade).toEqual([3, 3, 3, 3, 3, 3]);
    }
  });

  it('the check-in walks each skill only up to what the child is asked (Reasoning is never checked)', () => {
    for (const grade of [...YOUNG, ...OLDER]) {
      for (const subject of CHECK_IN_SUBJECTS) {
        for (const ladder of diagnosticLadders(subject, grade)) {
          for (const each of ladder.skills) expect(each.maxLevel, `${each.id} ${grade}`).toBe(maxLevelFor(skillById(each.id) as Skill, grade));
        }
      }
    }
  });

  it('the second lesson, which teaches the harder levels, is not offered to a child who is never asked them', () => {
    for (const grade of YOUNG) expect(teachingPart2For('R-A8', grade), grade).toBeNull();
    for (const grade of OLDER) expect(teachingPart2For('R-A8', grade), grade).not.toBeNull();
    // Number series stops at level 2 below grade 1, so its second lesson waits for grade 1 too.
    for (const grade of YOUNG) expect(teachingPart2For('R-A10', grade), grade).toBeNull();
    for (const grade of OLDER) expect(teachingPart2For('R-A10', grade), grade).not.toBeNull();
  });

  it('the first lesson never asks a young child a level past their ceiling, and an older child gets the whole lesson', () => {
    for (const skill of CATALOGUE.filter((each) => each.youngMaxLevel !== undefined)) {
      for (const grade of YOUNG) {
        const lesson = teachingFor(skill.id, grade);
        const levels = (lesson?.parts ?? []).flatMap((part) => (part.kind === 'turn' ? [part.turn.question.level] : []));
        for (const level of levels) expect(level, `${skill.id} ${grade}`).toBeLessThanOrEqual(maxLevelFor(skill, grade));
      }
      for (const grade of OLDER) expect(teachingFor(skill.id, grade), `${skill.id} ${grade}`).toBe(teachingFor(skill.id));
    }
    expect(Object.keys(LESSONS_YOUNG).sort()).toEqual(['E-K-B10', 'R-A10', 'R-A11', 'R-A17', 'R-A8']);
  });
});
