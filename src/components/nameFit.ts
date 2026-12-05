// How a child's name is written where it must stay on one line (the head of home, a profile card): a long name
// is written smaller, in two steps, before it is ever cut. Counted in letters as a reader sees them.
export type NameFit = 'long' | 'longer';

const LONG = 9; // from this many letters: one size down
const LONGER = 12; // from this many: two sizes down

export function nameFit(name: string): NameFit | undefined {
  const letters = [...name.trim()].length;
  if (letters >= LONGER) return 'longer';
  if (letters >= LONG) return 'long';
  return undefined;
}
