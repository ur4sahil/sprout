import type { Box } from './layout';
import { bottom, right } from './layout';
import type { Patch } from './patch';

// Pencil on a straightened patch, found with no copy of the blank page to compare with (the owner asked whether one
// was needed: a page's picture would be 50 to 100 KB a page in every device's records, and nothing on the server
// can draw one). Instead the layout says where every printed thing is, so everything dark OUTSIDE those boxes is
// the child's. A circle round a letter or a choice has to cross the white round it, and that is where it is found.
// From there a stroke is followed where it runs on over a choice's own box (a circle drawn tight cuts across its
// corners), for as long as it stays a thin grey line clear of anything printed black; pencil that only ever lies on
// top of print is not looked for.

// A pencil line is thin and often light, so it is looked for as a pixel darker than the patch round it (the average
// of a 7-point square), not as a dark pixel: the print showing through from the back of the sheet and a soft
// shadow are both lighter than the paper and both smooth, and neither is darker than its own surroundings.
export const FIRM = 0.085; // this much darker than its surroundings (paper is 1): surely a mark
export const FAINT = 0.04; // a light stroke: counts where it touches a firm one
export const DARK = 0.86; // darker than this share of the paper: dark, whatever is round it
const ROUND = 3.5; // points each way
// How far the print may be from where the layout says, in points: the boxes are grown by this before anything
// outside them is called pencil.
export const SLACK = 1.4;

export interface Pencil {
  marks: Uint8Array; // 1 where there is pencil on white paper
  printed: Uint8Array; // 1 inside a printed thing's box (grown by SLACK): nothing is known there
  dark: Uint8Array; // 1 where the patch is dark at all, print or pencil
}

// Print is black; pencil is grey. Darker than this share of the paper is print.
const PRINT_DARK = 0.5;
const CLEAR_OF_PRINT = 1.1; // points a followed stroke keeps from anything that dark
const FOLLOW = 70; // points a stroke is followed over a box, at the most

// `follow`: the boxes a stroke found on white paper may be followed over (the choices of the question being read).
export function findPencil(patch: Patch, printed: readonly Box[], follow: readonly Box[] = [], slack = SLACK): Pencil {
  const { width, height, scale, light } = patch;
  const size = width * height;
  const zone = new Uint8Array(size);
  for (const box of printed) {
    const x0 = Math.max(0, Math.floor((box[0] - slack - patch.x) * scale));
    const y0 = Math.max(0, Math.floor((box[1] - slack - patch.y) * scale));
    const x1 = Math.min(width, Math.ceil((right(box) + slack - patch.x) * scale));
    const y1 = Math.min(height, Math.ceil((bottom(box) + slack - patch.y) * scale));
    for (let y = y0; y < y1; y += 1) zone.fill(1, y * width + x0, y * width + Math.max(x0, x1));
  }
  // The average brightness round each pixel, from a table of sums (paper brighter than paper counts as paper).
  const stride = width + 1;
  const sums = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let row = 0;
    for (let x = 0; x < width; x += 1) {
      row += Math.min(1, light[y * width + x] ?? 1);
      sums[(y + 1) * stride + x + 1] = (sums[y * stride + x + 1] ?? 0) + row;
    }
  }
  const reach = Math.max(2, Math.round(ROUND * scale));
  const dark = new Uint8Array(size);
  const faint = new Uint8Array(size);
  const grey = new Uint8Array(size); // inside a box: a grey line that may be pencil
  const inkDark = new Uint8Array(size); // inside a box: print
  for (let y = 0; y < height; y += 1) {
    const top = Math.max(0, y - reach);
    const low = Math.min(height, y + reach + 1);
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      const value = light[i] ?? 1;
      if (value < DARK) dark[i] = 1;
      const inZone = zone[i] === 1;
      if (inZone && value < PRINT_DARK) inkDark[i] = 1;
      const left = Math.max(0, x - reach);
      const far = Math.min(width, x + reach + 1);
      const round = ((sums[low * stride + far] ?? 0) - (sums[top * stride + far] ?? 0) - (sums[low * stride + left] ?? 0) + (sums[top * stride + left] ?? 0)) / ((low - top) * (far - left));
      const darker = Math.min(round, 1) - value;
      if (inZone) {
        if (darker > FAINT && value >= PRINT_DARK) grey[i] = 1;
      } else if (darker > FAINT || value < DARK) faint[i] = darker > FIRM || value < DARK - 0.08 ? 2 : 1;
    }
  }
  // Keep each run of touching faint pixels that holds a firm one and is more than a speck.
  const marks = new Uint8Array(size);
  const seen = new Uint8Array(size);
  const stack: number[] = [];
  const members: number[] = [];
  const least = Math.max(6, Math.round(1.2 * scale * scale));
  for (let start = 0; start < size; start += 1) {
    if (faint[start] === 0 || seen[start] === 1) continue;
    stack.length = 0;
    members.length = 0;
    stack.push(start);
    seen[start] = 1;
    let firm = 0;
    while (stack.length > 0) {
      const at = stack.pop() ?? 0;
      members.push(at);
      if (faint[at] === 2) firm += 1;
      const x = at % width;
      const y = (at - x) / width;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const next = ny * width + nx;
          if (faint[next] !== 0 && seen[next] === 0) {
            seen[next] = 1;
            stack.push(next);
          }
        }
      }
    }
    if (firm >= 3 && members.length >= least) for (const at of members) marks[at] = 1;
  }
  followOver(patch, marks, zone, grey, inkDark, follow, slack);
  return { marks, printed: zone, dark };
}

// Follows each stroke from the white paper on over the boxes in `follow`: from a pencil pixel to any touching grey
// pixel inside such a box that is clear of print, and on from there, up to FOLLOW points.
function followOver(patch: Patch, marks: Uint8Array, zone: Uint8Array, grey: Uint8Array, inkDark: Uint8Array, follow: readonly Box[], slack: number): void {
  if (follow.length === 0) return;
  const { width, height, scale } = patch;
  const size = width * height;
  const allowed = new Uint8Array(size);
  for (const box of follow) {
    const x0 = Math.max(0, Math.floor((box[0] - slack - patch.x) * scale));
    const y0 = Math.max(0, Math.floor((box[1] - slack - patch.y) * scale));
    const x1 = Math.min(width, Math.ceil((right(box) + slack - patch.x) * scale));
    const y1 = Math.min(height, Math.ceil((bottom(box) + slack - patch.y) * scale));
    for (let y = y0; y < y1; y += 1) allowed.fill(1, y * width + x0, y * width + Math.max(x0, x1));
  }
  // Nothing within CLEAR_OF_PRINT of print is followed: the soft edge of a printed letter is grey too.
  const keep = Math.max(1, Math.round(CLEAR_OF_PRINT * scale));
  const near = new Uint8Array(size);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (inkDark[y * width + x] !== 1) continue;
      for (let dy = -keep; dy <= keep; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        near.fill(1, ny * width + Math.max(0, x - keep), ny * width + Math.min(width, x + keep + 1));
      }
    }
  }
  let edge: number[] = [];
  for (let at = 0; at < size; at += 1) if (marks[at] === 1) edge.push(at);
  for (let step = 0; step < FOLLOW * scale && edge.length > 0; step += 1) {
    const next: number[] = [];
    for (const at of edge) {
      const x = at % width;
      const y = (at - x) / width;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const to = ny * width + nx;
          if (marks[to] === 1 || zone[to] !== 1 || allowed[to] !== 1 || grey[to] !== 1 || near[to] === 1) continue;
          marks[to] = 1;
          next.push(to);
        }
      }
    }
    edge = next;
  }
}
