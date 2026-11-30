// The voice speeds (the owner's choice, Nov 30, 2026): the one list that Grown-ups → Settings and the child's own
// turtle button both read. A speed is a `speechRate`: 0.85 is the recording as it was made, and a recording is
// played at `rate / 0.85` times its speed, at the same pitch (clips.ts). The device's own voice takes the same
// number as its rate.

export interface VoiceSpeed {
  rate: number; // saved as the child's `speechRate`
  label: string; // what a grown-up chooses
}

// Slowest first.
export const VOICE_SPEEDS: readonly VoiceSpeed[] = [
  { rate: 0.6, label: 'Very slow' },
  { rate: 0.7, label: 'Slow' },
  { rate: 0.85, label: 'Normal' },
  { rate: 1, label: 'Fast' },
  { rate: 1.15, label: 'Very fast' },
];

export const NORMAL_RATE = 0.85;
export const SLOWEST_RATE = 0.6;
export const FASTEST_RATE = 1.15;

// How many steps the child's turtle button slows the voice by.
export const TURTLE_STEPS = 2;

const CLOSE = 1e-6; // a saved 0.7 and the list's 0.7 are the same step

// One step slower: the nearest step below this rate. The slowest step stays where it is, and so does a rate that is
// already below every step.
export function slower(rate: number): number {
  for (let index = VOICE_SPEEDS.length - 1; index >= 0; index -= 1) {
    const step = VOICE_SPEEDS[index];
    if (step && step.rate < rate - CLOSE) return step.rate;
  }
  return Math.min(rate, SLOWEST_RATE);
}

// One step faster: the nearest step above this rate. The fastest step stays where it is.
export function faster(rate: number): number {
  for (const step of VOICE_SPEEDS) if (step.rate > rate + CLOSE) return step.rate;
  return Math.max(rate, FASTEST_RATE);
}

// The rate while the child's turtle is on: two steps slower than their own, never below the slowest step.
export function turtleRate(rate: number): number {
  let slow = rate;
  for (let step = 0; step < TURTLE_STEPS; step += 1) slow = slower(slow);
  return slow;
}

// How many times its recorded speed a recording plays at for this rate.
export function playbackSpeed(rate: number): number {
  return rate / NORMAL_RATE;
}

// What a rate is called, or null for one that is not a step (an old saved value).
export function speedLabel(rate: number): string | null {
  return VOICE_SPEEDS.find((step) => Math.abs(step.rate - rate) < CLOSE)?.label ?? null;
}
