import type { Grade } from '../storage/schema';

// Skills a kindergarten child meets only once others are known (the owner's choice, Dec 30, 2026: "After letter
// sounds"; a brand-new kindergartner was given "Read a word", sight words and "Read a sentence" beside the first
// letters). Each ladder used to start on its own, so nothing held them back.
// It holds back only what Sprout offers as new: a skill already started, one in a grown-up's plan and one opened from its
// tile are never held. Only for kindergarten: an older child's ladders start above these letter skills.
const LETTER_SOUNDS = ['E-K-B1', 'E-K-B3'] as const; // First letter of a word, Middle vowel

// The skills a kindergarten child reads. The phonics ladder's two spelling skills that come after "Read a word" wait
// with it, or passing over the one would offer the next, harder one first.
const READING = ['E-K-B4', 'E-K-B5', 'E-K-B11', 'E-K-B6', 'E-K-B7', 'E-K-C1', 'E-K-C2', 'E-K-C3', 'E-K-C4', 'E-K-D7', 'E-K-E1', 'E-K-E6', 'E-K-E7'] as const;

export const WAITS_FOR: Readonly<Record<string, readonly string[]>> = {
  ...Object.fromEntries(READING.map((skillId) => [skillId, LETTER_SOUNDS])),
  'M-K-D1': ['M-K-A1', 'M-K-C4'], // Teen numbers as ten and more, after Count to 20 and Add to 10
};

export const KNOWN_SCORE = 80; // mastered, near it, or placed past by the check-in

// Whether a skill the child has not started still waits. `stateOf` gives the child's record of a skill.
export function stillWaits(skillId: string, grade: Grade, stateOf: (skillId: string) => { score: number; attempts: number } | undefined): boolean {
  if (grade !== 'K' || (stateOf(skillId)?.attempts ?? 0) > 0) return false;
  return (WAITS_FOR[skillId] ?? []).some((first) => (stateOf(first)?.score ?? 0) < KNOWN_SCORE);
}
