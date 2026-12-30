import { NORMAL_RATE } from '../audio/speeds';

// The waits in the answer flow (plan section 10). Tests shorten them.
export const TIMING = {
  tapGuardMs: 400, // taps this soon after a question appears are ignored, which stops double-tap carry-over
  praiseMinMs: 1200, // the next question loads once the praise has finished: this early at the soonest
  praiseMaxMs: 2500, // and this late at the latest
  holdToExitMs: 2000, // leaving practice needs a press and hold this long. A plain tap does nothing
  holdHintMs: 2500, // after a quick tap, "Press and hold" shows for this long
  tryPauseMs: 2000, // "Try it together" waits this long before showing the answer
  beatGapMs: 700, // the pause between two beats of a lesson
  momentGapMs: 700, // the pause after each moment of a lesson that teaches (plan section 16)
  readWordMs: 526, // a word of a line that could not be said (muted, or no voice for it): the lesson voice's 1.9 words a second
  readLeastMs: 2000, // and the least such a line stays up
  pairsLookMs: 1100, // two cards that do not match stay face up this long, then turn back
  missLookMs: import.meta.env.MODE === 'test' ? 0 : 700, // after a miss the child's own answer stays up this long, with a wobble, before the steps show
  saveMaxMs: 8000, // a save that has not answered by now counts as failed, and the child is asked to tap again
  maxAnswerMs: 120_000, // one abandoned question never counts as more than two minutes
};

// The longest praise is waited for at this voice speed (the child's `speechRate`, or slower with the turtle on): a
// slower voice takes longer over the same words, so its praise is not cut short. Never less than the usual limit.
export function praiseLimitMs(rate: number): number {
  return TIMING.praiseMaxMs * Math.max(1, NORMAL_RATE / rate);
}

// How long a line of a lesson stays up when nothing said it (the owner's choice, Dec 30, 2026): time to read it, at the
// child's voice speed. Without it a muted lesson runs through all its pictures in seconds.
export function readingMs(text: string, rate: number): number {
  const words = text.split(/\s+/).filter((word) => word.length > 0).length;
  return Math.max(TIMING.readLeastMs, (words * TIMING.readWordMs * NORMAL_RATE) / rate);
}

export function setTimingForTests(change: Partial<typeof TIMING>): void {
  Object.assign(TIMING, change);
}
