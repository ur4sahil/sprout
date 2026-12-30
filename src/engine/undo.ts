import type { Attempt, AwardEarned, PrintedSheet, SheetUndo, SkillState } from '../storage/schema';
import { newSkillState } from '../storage/schema';
import { FAST_SCORE, SKIPPED_SCORE } from './fastTrack';
import { recount } from './merge';
import { REVIEW_QUESTIONS, applyReview, reviewRight, scheduleFirstReview } from './review';
import { applyPractice } from './skillscore';

// Undoing the marking of a printed sheet (the owner's choice, Dec 4, 2026, after the photo reader marked a 68-question
// sheet as 3 right). The sheet goes back to "not marked", and the child's record is as if it had never been marked.
// Pure functions; `app/undoMarking.ts` and the Repo do the saving.
//
// How it travels to other devices: the printed sheet is the one record that says so. Each undo raises the sheet's
// `round`, and a copy with a higher round always wins a merge. From the sheet alone every device can tell what is
// gone: an answer `paper-<sheet>-<n>` of an earlier round, a session or a sticker named in `undo`. Those rows are
// removed where they are found and never taken in again. `undo.states` holds each skill's state as it was before the
// marking; a skill state last changed before the undo gives way to one made after it, and when a device has none
// made after it, it builds the state again itself (`restoredState`).
//
// The state before the marking: from now on a marking keeps it on the sheet (`before`), which is exact. A sheet marked
// before this was built has no such copy, and `stateBefore` works it out from the answer log (see there for what is
// exact and what is worked out).

// The id of a paper answer. The first marking's ids are as they always were; a marking after an undo names its round,
// so its answers are new rows and never meet the removed ones.
export function paperAttemptId(sheetId: string, number: number, round: number): string {
  return round === 0 ? `paper-${sheetId}-${number}` : `paper-${sheetId}-${number}-r${round}`;
}

// The round of a sheet's paper answer, or null when the id is not one of that sheet's.
export function paperRound(sheetId: string, attemptId: string): number | null {
  const prefix = `paper-${sheetId}-`;
  if (!attemptId.startsWith(prefix)) return null;
  const found = /^\d+(?:-r(\d+))?$/.exec(attemptId.slice(prefix.length));
  if (!found) return null;
  return found[1] === undefined ? 0 : Number(found[1]);
}

// The question number of a sheet's paper answer, or null when the id is not one of that sheet's.
export function paperNumber(sheetId: string, attemptId: string): number | null {
  const prefix = `paper-${sheetId}-`;
  if (!attemptId.startsWith(prefix)) return null;
  const found = /^(\d+)(?:-r\d+)?$/.exec(attemptId.slice(prefix.length));
  return found ? Number(found[1]) : null;
}

// Rows an undo took away, told from the sheet alone.
export function attemptUndone(sheet: PrintedSheet, attemptId: string): boolean {
  const round = paperRound(sheet.id, attemptId);
  return round !== null && round < sheet.round;
}
export const sessionUndone = (sheet: PrintedSheet, sessionId: string): boolean => sheet.undo !== null && sheet.undo.sessions.includes(sessionId);
// A sticker earned between the marking and its undo that the record without the marking does not earn. One earned
// again later, honestly, has a later date and stays.
export function awardUndone(sheet: PrintedSheet, award: Pick<AwardEarned, 'childId' | 'awardId' | 'earnedAt'>): boolean {
  const undo = sheet.undo;
  return undo !== null && award.childId === sheet.childId && undo.awards.includes(award.awardId) && award.earnedAt >= undo.markedAt && award.earnedAt <= undo.at;
}

const inOrder = (attempts: readonly Attempt[]): Attempt[] => [...attempts].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

// Where the fast track took the score on this answer when it was given, or null when it did not act. No ordinary answer
// moves a score by more than 13 (10 and a streak bonus of 3). Read from the answer itself, so a jump keeps the size it
// had whatever the rule is now and whatever grade the child is in by then.
function recordedJump(attempt: Pick<Attempt, 'correct' | 'scoreBefore' | 'scoreAfter'>): number | null {
  return attempt.correct && attempt.scoreAfter - attempt.scoreBefore > 13 ? attempt.scoreAfter : null;
}

// A skill's state after these answers, in order, through the same rules the app applies as they are given: each
// practice answer through `applyPractice`, each review once its 3 answers are in through `applyReview`. Check-in
// answers move nothing themselves (a placement does, and is not in the log). `fastTo`: where the fast track takes this
// child now, for a jump that first happens in the replay (the answers undone had stood in its way).
export function replay(start: SkillState, attempts: readonly Attempt[], gentle: boolean, fastTo: number = FAST_SCORE): SkillState {
  let state = start;
  const reviews = new Map<string, { asked: number; right: number; helped: number }>();
  for (const attempt of inOrder(attempts)) {
    if (attempt.kind === 'practice') state = applyPractice(state, attempt.correct, gentle, attempt.createdAt, attempt.hinted, attempt.itemType === 'trace', recordedJump(attempt) ?? fastTo).state;
    else if (attempt.kind === 'review') {
      const so = reviews.get(attempt.sessionId) ?? { asked: 0, right: 0, helped: 0 };
      const next = { asked: so.asked + 1, right: so.right + (attempt.correct ? 1 : 0), helped: so.helped + (attempt.correct && attempt.hinted ? 1 : 0) };
      if (next.asked < REVIEW_QUESTIONS) reviews.set(attempt.sessionId, next);
      else {
        reviews.delete(attempt.sessionId);
        state = applyReview(state, reviewRight(next.right - next.helped, next.helped), attempt.createdAt).state;
      }
    }
  }
  return state;
}

// A skill's state as it was just before a marking that kept no copy of it, from what is on record.
//   `current`  the state now; `paper` the marking's answers on this skill; `prior` the skill's other answers from
//   before the marking; `untouchedSince` whether nothing but the marking has happened to the skill since.
// Exact: the score (the first paper answer recorded it as `scoreBefore`); whether it was mastered (a mastered skill is
// at 100 and no other is); the answer counts and last ten results (recounted from the log, as a merge does); placed
// out; and, for a skill the marking did not review and nothing has touched since, the mastery date, the review box and
// date and the best score, which the marking did not change.
// Worked out from the log: the streak and the "last practised" time (the earlier answers replayed), and, for a skill
// the marking reviewed, the mastery date (the answer that reached 100) and the review box and date (the reviews
// since then, replayed). These are right whenever the log is whole, which it is unless answers were lost with a reset.
export function stateBefore(input: { current: SkillState | undefined; paper: readonly Attempt[]; prior: readonly Attempt[]; childId: string; skillId: string; markedAt: string; gentle: boolean; untouchedSince: boolean }): SkillState {
  const { current, childId, skillId, markedAt, gentle, untouchedSince } = input;
  const paper = inOrder(input.paper);
  const prior = inOrder(input.prior);
  const first = paper[0];
  const score = first ? first.scoreBefore : (current?.score ?? 0);
  const walked = replay(newSkillState(childId, skillId, markedAt), prior, gentle);
  const reviewedOnPaper = paper.some((attempt) => attempt.kind === 'review');
  const unchanged = current !== undefined && untouchedSince && !reviewedOnPaper;

  let masteredAt: string | null = null;
  let reviewBox = 0;
  let reviewDueAt: string | null = null;
  if (score >= 100) {
    let reached: string | null = null;
    for (const attempt of prior) if (attempt.kind === 'practice' && attempt.scoreAfter >= 100 && attempt.scoreBefore < 100) reached = attempt.createdAt;
    const kept = current && current.masteredAt !== null && current.masteredAt < markedAt ? current.masteredAt : null;
    masteredAt = kept ?? reached ?? prior[prior.length - 1]?.createdAt ?? markedAt;
    if (unchanged) {
      reviewBox = current.reviewBox;
      reviewDueAt = current.reviewDueAt;
    } else {
      const since = masteredAt;
      const mastered: SkillState = { ...walked, score: 100, masteredAt, ...scheduleFirstReview(masteredAt) };
      const reviewed = replay(
        mastered,
        prior.filter((attempt) => attempt.kind === 'review' && attempt.createdAt > since),
        gentle,
      );
      // The marking reviewed it, so it was due: a history that says otherwise is not believed.
      reviewBox = reviewed.masteredAt === null ? 0 : reviewed.reviewBox;
      reviewDueAt = reviewed.masteredAt === null || reviewed.reviewDueAt === null ? markedAt : reviewed.reviewDueAt;
    }
  }

  let lastPractised: string | null = null;
  for (const attempt of prior) if (attempt.kind === 'practice') lastPractised = attempt.createdAt;
  const placedOut = current?.placedOut ?? false;
  const paperBest = Math.max(0, ...paper.map((attempt) => attempt.scoreAfter));
  const loggedBest = Math.max(score, placedOut ? SKIPPED_SCORE : 0, ...prior.map((attempt) => Math.max(attempt.scoreBefore, attempt.scoreAfter)));
  const bestScore = current && untouchedSince && current.bestScore > paperBest ? current.bestScore : Math.min(loggedBest, current?.bestScore ?? loggedBest);

  const made: SkillState = {
    ...walked,
    childId,
    skillId,
    score,
    bestScore: Math.max(bestScore, score),
    streak: walked.streak,
    masteredAt,
    placedOut,
    reviewBox,
    reviewDueAt,
    lastPracticedAt: lastPractised,
    updatedAt: prior[prior.length - 1]?.createdAt ?? markedAt,
  };
  return recount(made, prior);
}

// A skill's state with the marking undone: the state from before it, then everything the child did afterwards
// (`log`: the child's answers that still stand; only this skill's, from `markedAt` on, are used). `current` is the
// state now, for what no answer shows: a skill placed past since then stays placed past.
export function restoredState(before: SkillState, markedAt: string, at: string, log: readonly Attempt[], gentle: boolean, current?: SkillState, fastTo: number = FAST_SCORE): SkillState {
  const mine = log.filter((attempt) => attempt.childId === before.childId && attempt.skillId === before.skillId);
  let state = replay(
    before,
    mine.filter((attempt) => attempt.createdAt >= markedAt),
    gentle,
    fastTo,
  );
  if (current?.placedOut && !state.placedOut) state = { ...state, placedOut: true, score: Math.max(state.score, SKIPPED_SCORE), bestScore: Math.max(state.bestScore, SKIPPED_SCORE) };
  return recount({ ...state, updatedAt: at }, mine);
}

export interface Undone {
  sheet: PrintedSheet; // not marked any more, its round one higher, with what the undo took away
  states: SkillState[]; // every skill the marking changed, as it is without the marking
  attemptIds: string[]; // the marking's answers, to remove
  sessionIds: string[]; // and their sessions
}

// Undoes a sheet's marking. `attempts` is every answer of the child that stands now (the marking's among them),
// `states` the child's skill states now, `at` the time of the undo, which must be after every answer of the marking
// (`undoTime` in app/undoMarking.ts sees to it). Null when the sheet is not marked.
export function undoSheet(input: { sheet: PrintedSheet; states: readonly SkillState[]; attempts: readonly Attempt[]; gentle: boolean; fastTo?: number; at: string }): Undone | null {
  const { sheet, gentle, at } = input;
  if (sheet.markedAt === null) return null;
  const markedAt = sheet.markedAt;
  const paper = input.attempts.filter((attempt) => paperRound(sheet.id, attempt.id) === sheet.round);
  const others = input.attempts.filter((attempt) => paperRound(sheet.id, attempt.id) === null);
  if (paper.some((attempt) => attempt.createdAt >= at) || markedAt >= at) throw new Error('An undo is later than the marking it undoes');

  const stateOf = new Map(input.states.map((state) => [state.skillId, state]));
  const kept = new Map((sheet.before ?? []).map((state) => [state.skillId, state]));
  const skillIds = [...new Set([...paper.map((attempt) => attempt.skillId), ...kept.keys()])].sort();
  const before: SkillState[] = [];
  const states: SkillState[] = [];
  // A skill first marked later than the sheet (marks added afterwards) is put back from when it was first marked.
  const since: Record<string, string> = {};
  for (const skillId of skillIds) {
    const mine = others.filter((attempt) => attempt.skillId === skillId);
    const onPaper = paper.filter((attempt) => attempt.skillId === skillId);
    const first = onPaper.reduce((time, attempt) => (attempt.createdAt < time ? attempt.createdAt : time), onPaper[0]?.createdAt ?? markedAt);
    const from = kept.has(skillId) ? (sheet.beforeAt[skillId] ?? markedAt) : first;
    if (from !== markedAt) since[skillId] = from;
    const base =
      kept.get(skillId) ??
      stateBefore({
        current: stateOf.get(skillId),
        paper: onPaper,
        prior: mine.filter((attempt) => attempt.createdAt < from),
        childId: sheet.childId,
        skillId,
        markedAt: from,
        gentle,
        untouchedSince: !mine.some((attempt) => attempt.createdAt >= from),
      });
    before.push(base);
    states.push(restoredState(base, from, at, others, gentle, stateOf.get(skillId), input.fastTo));
  }
  const sessionIds = [...new Set(paper.map((attempt) => attempt.sessionId))].sort();
  const undo: SheetUndo = { at, markedAt, states: before, sessions: [...new Set([...(sheet.undo?.sessions ?? []), ...sessionIds])].sort(), awards: sheet.undo?.awards ?? [], since };
  return {
    // The photos' readings go too: they are what marked it wrongly, and would mark it the same way again.
    sheet: { ...sheet, markedAt: null, wrong: [], right: 0, counted: 0, photoJob: null, photoPages: [], before: null, beforeAt: {}, round: sheet.round + 1, undo, updatedAt: at },
    states,
    attemptIds: paper.map((attempt) => attempt.id).sort(),
    sessionIds,
  };
}
