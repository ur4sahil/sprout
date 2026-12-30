import { addDays, localDayOf } from '../lib/clock';
import type { SkillState } from '../storage/schema';
import type { Level } from './types';

// Spaced review (plan section 7). Pure functions.

export const REVIEW_INTERVALS = [2, 5, 12, 30, 60] as const; // days, by box
export const REVIEW_QUESTIONS = 3;
export const REVIEW_LEVEL: Level = 3;
// Up to 7 skills a review, 21 questions (the owner's choice, Dec 30, 2026: about 20 a day; 8 from Dec 9, 4 before). A
// review begun the same day with 8 is finished cleanly: a skill begun is kept (reviewForToday), and one not begun waits.
export const REVIEW_SESSION_SKILLS = 7;
export const FAILED_REVIEW_SCORE = 85;

function interval(box: number): number {
  const index = Math.min(Math.max(box, 0), REVIEW_INTERVALS.length - 1);
  return REVIEW_INTERVALS[index] as number;
}

// Mastering a skill puts it in box 0, due in 2 days.
export function scheduleFirstReview(nowIso: string): Pick<SkillState, 'reviewBox' | 'reviewDueAt'> {
  return { reviewBox: 0, reviewDueAt: addDays(nowIso, interval(0)) };
}

// Due once today's local day reaches the local day of reviewDueAt. The time of day does not matter.
export function isReviewDue(state: Pick<SkillState, 'masteredAt' | 'reviewDueAt'>, nowIso: string): boolean {
  if (state.masteredAt === null || state.reviewDueAt === null) return false;
  return localDayOf(nowIso) >= localDayOf(state.reviewDueAt);
}

// Every skill due for review, the longest overdue first.
export function allDueForReview(states: readonly SkillState[], nowIso: string): SkillState[] {
  return states
    .filter((state) => isReviewDue(state, nowIso))
    .sort((a, b) => (a.reviewDueAt ?? '').localeCompare(b.reviewDueAt ?? '') || a.skillId.localeCompare(b.skillId));
}

// The skills for one review session: up to 7, the longest overdue first.
export function dueForReview(states: readonly SkillState[], nowIso: string): SkillState[] {
  return allDueForReview(states, nowIso).slice(0, REVIEW_SESSION_SKILLS);
}

// One review a day (the owner's choice, Dec 29, 2026: a finished review of 24 questions opened the next 8 skills at
// once). `due` is every skill due that the child can be asked, the longest overdue first; `reviewedToday` the skills
// with a review answer today (on any device). A skill reviewed today and still due (its 3 questions not all answered)
// is kept, so a review left in the middle can be finished; the others fill only the session's places not yet taken
// today. Skills left over wait for tomorrow, still the longest overdue first.
export function reviewForToday(due: readonly string[], reviewedToday: ReadonlySet<string>): string[] {
  let places = Math.max(REVIEW_SESSION_SKILLS - reviewedToday.size, 0);
  return due.filter((skillId) => {
    if (reviewedToday.has(skillId)) return true;
    if (places === 0) return false;
    places -= 1;
    return true;
  });
}

// A skill that had its medal and lost it in a review, and has not earned it back.
export function lostMedal(state: Pick<SkillState, 'masteredAt' | 'bestScore'>): boolean {
  return state.masteredAt === null && state.bestScore >= 100;
}

export function reviewLevel(maxLevel: Level): Level {
  return Math.min(REVIEW_LEVEL, maxLevel) as Level;
}

// What a review's right answers count as when some came after a hint (the owner's choice, Nov 21, 2026: a hinted
// right answer counts for half). Rounded down, so moving up a box needs all 3 right with no hint, and two hinted
// answers keep the medal only beside a third right on its own.
export function reviewRight(unaided: number, hinted: number): number {
  return Math.min(REVIEW_QUESTIONS, Math.floor(unaided + hinted / 2));
}

// The skill state after a review of 3 questions.
// 3 right: up one box. 2 right: same box. 0 or 1 right: back to 85, no medal, box 0, normal practice.
export function applyReview(state: SkillState, right: number, nowIso: string): { state: SkillState; passed: boolean } {
  if (!Number.isInteger(right) || right < 0 || right > REVIEW_QUESTIONS) {
    throw new Error(`A review has 0 to ${REVIEW_QUESTIONS} right answers, not ${right}`);
  }
  if (right <= 1) {
    return {
      passed: false,
      state: {
        ...state,
        score: FAILED_REVIEW_SCORE,
        masteredAt: null,
        reviewBox: 0,
        reviewDueAt: null,
        streak: 0,
        updatedAt: nowIso,
      },
    };
  }
  const box = right === REVIEW_QUESTIONS ? Math.min(state.reviewBox + 1, REVIEW_INTERVALS.length - 1) : state.reviewBox;
  return {
    passed: true,
    state: { ...state, reviewBox: box, reviewDueAt: addDays(nowIso, interval(box)), updatedAt: nowIso },
  };
}
