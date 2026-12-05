import type { ChoiceReading, ChoiceScore } from './choices';
import type { PaperChoice } from './layout';
import { bottom, right } from './layout';
import type { Patch } from './patch';

// "Trace the one you choose": every choice is printed in dots and the child draws over one (the owner's choice of
// Dec 4, 2026: read on the phone, by which dotted letter has pencil over it). Printed dots are small and apart; a
// traced letter is a line. So each choice is judged by the longest unbroken dark run inside its box: a few points
// long at the most for dots, most of the letter for a tracing. No copy of the blank page is needed for this either.

const LINE = 0.72; // darker than this share of the paper: a drawn line, or a printed dot seen sharply (dots blurred together are lighter)
// On real sheets an untouched dotted letter has runs of up to 8 points where its dots meet (a corner, a join), and a
// traced one a run of 20 to 30: the letter is 22 points high.
const TRACED = 14; // points: an unbroken dark run this long is a tracing
const DOTS = 10; // points: nothing longer than this is only the printed dots

// The longest run of touching pixels darker than `level` inside a box, by the longer side of the run's own frame,
// in points.
function longestRun(patch: Patch, choice: PaperChoice, level: number): number {
  const { width, height, scale, light } = patch;
  const x0 = Math.max(0, Math.floor((choice.box[0] - patch.x) * scale));
  const y0 = Math.max(0, Math.floor((choice.box[1] - patch.y) * scale));
  const x1 = Math.min(width, Math.ceil((right(choice.box) - patch.x) * scale));
  const y1 = Math.min(height, Math.ceil((bottom(choice.box) - patch.y) * scale));
  const wide = x1 - x0;
  const high = y1 - y0;
  if (wide <= 0 || high <= 0) return 0;
  const seen = new Uint8Array(wide * high);
  const stack: number[] = [];
  let longest = 0;
  for (let start = 0; start < wide * high; start += 1) {
    if (seen[start] === 1) continue;
    const sx = start % wide;
    const sy = (start - sx) / wide;
    if ((light[(y0 + sy) * width + x0 + sx] ?? 1) >= level) continue;
    let left = sx;
    let rightmost = sx;
    let top = sy;
    let low = sy;
    stack.length = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length > 0) {
      const at = stack.pop() ?? 0;
      const x = at % wide;
      const y = (at - x) / wide;
      left = Math.min(left, x);
      rightmost = Math.max(rightmost, x);
      top = Math.min(top, y);
      low = Math.max(low, y);
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= high) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= wide) continue;
          const next = ny * wide + nx;
          if (seen[next] === 0 && (light[(y0 + ny) * width + x0 + nx] ?? 1) < level) {
            seen[next] = 1;
            stack.push(next);
          }
        }
      }
    }
    longest = Math.max(longest, Math.max(rightmost - left + 1, low - top + 1) / scale);
  }
  return longest;
}

// Which dotted choice was traced. Exactly one traced and the others plainly untouched: that one. None touched:
// blank. Anything between (two traced, or a half-made line) is unclear. `ink` in the scores is the longest run.
export function readTracedPick(patch: Patch, choices: readonly PaperChoice[]): ChoiceReading {
  const lines = choices.map((choice) => longestRun(patch, choice, LINE));
  const scores: ChoiceScore[] = choices.map((_, index) => ({ ring: 0, ink: lines[index] ?? 0, beside: 0, crossed: false }));
  const traced = choices.flatMap((_, index) => ((lines[index] ?? 0) >= TRACED ? [index] : []));
  const touched = choices.flatMap((_, index) => ((lines[index] ?? 0) > DOTS ? [index] : []));
  const base = { crossed: [], scores };
  if (touched.length === 0) return { ...base, status: 'blank', picked: [], why: 'no dotted choice traced' };
  if (traced.length === 1 && touched.length === 1) return { ...base, status: 'read', picked: traced, why: 'traced' };
  return { ...base, status: 'unclear', picked: [], why: traced.length > 1 ? 'more than one traced' : 'a faint or part tracing' };
}
