import type { Grade } from '../storage/schema';
import type { Level, SkillGrade } from './types';

const ORDER: readonly Grade[] = ['PK', 'K', '1', '2', '3', '4', '5'];

// Where a grade sits, lowest first. Reasoning skills ('all') sit at the child's own grade.
export function gradeRank(grade: SkillGrade | Grade, childGrade?: Grade): number {
  if (grade === 'all') return childGrade ? ORDER.indexOf(childGrade) : 0;
  return ORDER.indexOf(grade);
}

// Whether a skill is at or below the child's grade. Sprout never puts one above it in today's plan, the Mixed bag or
// Pop, and the check-in stops at it (the owner's choice, Dec 30, 2026: "Limit both"); a grown-up's own plan may name
// one, and the subject pages stay open.
export function withinGrade(skill: { grade: SkillGrade }, grade: Grade): boolean {
  return gradeRank(skill.grade, grade) <= gradeRank(grade);
}

// Whether a skill is offered to a child of this grade: every skill is, except one whose catalogue row names a youngest
// grade the child has not reached. The word puzzles R-A15 and R-A16 are words only, so a pre-K or kindergarten child is
// never offered them (the owner's choice, Nov 22, 2026): not in today's plan, the picks, the Mixed bag, Pop, a review,
// the garden or the Reasoning page. This is the one place that decides it.
export function offeredTo(skill: { fromGrade?: Exclude<SkillGrade, 'all'> }, grade: Grade): boolean {
  return skill.fromGrade === undefined || ORDER.indexOf(grade) >= ORDER.indexOf(skill.fromGrade);
}

// Who a skill is offered to: the child's grade, and whether a grown-up turned Hindi on for them (plan section 22).
export interface Learner {
  grade: Grade;
  hindi: boolean;
}

// What says who is learning: a child record, a learner, or a bare grade (Hindi then counts as off).
export type Offered = Grade | Learner | { grade: Grade; settings: { hindi: boolean } };

// A child as a learner. A bare grade is a learner with Hindi off, which is how every child starts.
export function learnerOf(who: Offered): Learner {
  if (typeof who === 'string') return { grade: who, hindi: false };
  return 'settings' in who ? { grade: who.grade, hindi: who.settings.hindi } : who;
}

// Whether a skill is offered to this child: the grade rule above, and a Hindi skill only when Hindi is on for the
// child. With Hindi off a child sees no trace of it. This is the one place that decides, and every offer reads it:
// the picks (rankCandidates), today's plan, reviews due, the Mixed bag, Pop, the garden, the subject pages and the
// home menu, stickers and certificates (awardSkills), worksheets and the grown-ups' lists for one child.
export function offeredToChild(skill: { subject?: string; fromGrade?: Exclude<SkillGrade, 'all'> }, who: Offered): boolean {
  const learner = learnerOf(who);
  if (skill.subject === 'hindi' && !learner.hindi) return false;
  return offeredTo(skill, learner.grade);
}

// Whether a subject is on a child's home at all: every subject is, except Hindi while it is off.
export function subjectOffered(subject: string, who: Offered): boolean {
  return subject !== 'hindi' || learnerOf(who).hindi;
}

// Whether a child may be shown a Hindi question's one English line (`explanation.english`, plan section 22): from
// grade 1. Pre-K and kindergarten get pictures, Devanagari and the voice only.
export function showsEnglishLine(grade: Grade): boolean {
  return ORDER.indexOf(grade) >= ORDER.indexOf('1');
}

// A subject whose questions are never mixed with another's: Hindi stays out of the Mixed bag and out of Pop (the
// owner's choice for now, plan section 22). Practice, today's Hindi part and reviews ask it on its own.
export function keptApart(skill: { subject?: string }): boolean {
  return skill.subject === 'hindi';
}

// The highest level a pre-K or kindergarten child is asked on a reasoning skill that names no `youngMaxLevel` of its
// own (the owner's choice, Dec 10, 2026: a kindergarten child at a Skill Score of 92 was asked the growing series
// 7, 9, 13, 19, 27 at level 4).
export const YOUNG_REASONING_MAX_LEVEL: Level = 2;

// The highest level a child of this grade is asked on a skill: the skill's own top level, except that a pre-K or
// kindergarten child stops at the row's `youngMaxLevel` when it names one, and at YOUNG_REASONING_MAX_LEVEL on any
// other reasoning skill. Number analogies (R-A8) has 1, so a young child masters it on "goes up by 1" (the owner's
// choice, Nov 22, 2026). This is the one place that decides it, and every place that chooses a level for a child
// reads it: practice and its short skip test, the Mixed bag, Pop, reviews, the check on a listen question in today's
// day, and worksheets.
export function maxLevelFor(skill: { maxLevel: Level; youngMaxLevel?: Level; subject?: string }, grade: Grade): Level {
  const young = grade === 'PK' || grade === 'K';
  const cap = !young ? undefined : (skill.youngMaxLevel ?? (skill.subject === 'reasoning' ? YOUNG_REASONING_MAX_LEVEL : undefined));
  return cap !== undefined ? (Math.min(skill.maxLevel, cap) as Level) : skill.maxLevel;
}
