import type { Grade, SkillState } from '../storage/schema';

// The fast track (the owner's choice, Nov 17, 2026), for a child who already knows a skill.
// 1. The first five answers on a skill all right: the score goes straight to 90, the challenge zone (70 for a young child).
// 2. A skill mastered without one miss earns a short test on the next skill of its ladder:
//    five questions at that skill's hardest level (two until Dec 12, 2026, when the owner found two right too few to
//    skip a skill). All right and the skill is passed without practising it.
// Pure functions.

export const FAST_RUN = 5;
// Where those five take the score. A pre-K or kindergarten child goes to 70, not 90 (the owner's choice, Dec 30, 2026:
// from "4, 5, 6, ?" with three choices to "64, 65, 66, ?" typed was too far), so the next questions are a level lower
// and there is more practice before the hardest ones.
export const FAST_SCORE = 90;
export const YOUNG_FAST_SCORE = 70;
export function fastScore(grade: Grade): number {
  return grade === 'PK' || grade === 'K' ? YOUNG_FAST_SCORE : FAST_SCORE;
}
export const SKIP_TEST_QUESTIONS = 5;
// The test is off (the owner's choice, Dec 29, 2026: "No skipping at all", so a child practises every new skill the
// usual way). `earnsSkipTest` keeps the rule for the day it is turned back on.
export const SKIP_TEST_ON = false;
export const SKIPPED_SCORE = 80; // the same score the check-in gives a skill it places a child past

// Mastered, never answered wrong on the way, and never helped by a hint.
export function flawless(state: Pick<SkillState, 'masteredAt' | 'attempts' | 'correct' | 'hintedRight'> | undefined): boolean {
  return state !== undefined && state.masteredAt !== null && state.attempts > 0 && state.attempts === state.correct && state.hintedRight === 0;
}

// Whether a child opening this skill starts with the test: the skill is untouched, and the one before
// it on its ladder was mastered without a miss.
export function earnsSkipTest(state: SkillState | undefined, before: SkillState | undefined): boolean {
  const untouched = state === undefined || (state.attempts === 0 && state.score === 0 && !state.placedOut && state.masteredAt === null);
  return untouched && flawless(before);
}

// The skill's state once the test is passed: placed past it, exactly as the check-in would have.
// The two test answers leave no trace on the score, the streak or the "practised lately" date.
export function passedByTest(state: SkillState, nowIso: string): SkillState {
  return { ...state, score: SKIPPED_SCORE, bestScore: Math.max(state.bestScore, SKIPPED_SCORE), streak: 0, placedOut: true, lastPracticedAt: null, updatedAt: nowIso };
}

// A skill the check-in placed the child past, never practised since: there is nothing to pick up again.
// One the old skip test passed is NOT (the owner's choice, Dec 30, 2026: "Bring them all back"): it is an ordinary skill
// in progress, at the 80 it was given. The two are told apart by the answers: the test's own answers are practice
// answers (`attempts`), and a check-in's are not. Nothing stored is changed for it: `placedOut` stays as it was, so no
// merge, undo or device on an older build can take the choice back, and there is nothing to run once.
export function isPlacedPast(state: Pick<SkillState, 'placedOut' | 'score' | 'lastPracticedAt' | 'masteredAt' | 'attempts'> | undefined): boolean {
  return state !== undefined && state.placedOut && state.masteredAt === null && state.lastPracticedAt === null && state.score >= SKIPPED_SCORE && (SKIP_TEST_ON || state.attempts === 0);
}
