import type { Homography, Point } from './geometry';
import { apply, homography } from './geometry';
import type { Gray } from './image';
import { sample } from './image';
import type { PageCode } from './pageCode';
import { CODE, CODE_AT, CODE_MODULES, MARKS, MARK_SIZE, copySureness, decodeBits, markCentre, moduleCentre } from './pageCode';
import type { SeenMark } from './scan';

// Which page a photo shows and how it lies: from the marks seen, find the four that are the page's corners, which
// way up the page is, and read the page code. The code's own check decides: a guess at the corners or the turn that
// is wrong reads nonsense, and nonsense does not pass.

export interface Located {
  code: PageCode;
  flat: Homography; // page points to photo pixels: through the four corner marks, or the best fit when one is missing
  marks: (SeenMark | null)[]; // the six marks in the order of MARKS, null for one not seen
}

export type NotLocated = 'noMarks' | 'fewMarks' | 'noCode';

// How dark each square of one copy of the code is in the photo, with the whole copy slid by (dx, dy) points.
function copyDark(gray: Gray, flat: Homography, copy: number, dx: number, dy: number): number[] {
  const out: number[] = [];
  const third = CODE.module / 4;
  for (let index = 0; index < CODE_MODULES; index += 1) {
    const [x, y] = moduleCentre(copy, index);
    let total = 0;
    for (const [ox, oy] of [
      [0, 0],
      [-third, -third],
      [third, -third],
      [-third, third],
      [third, third],
    ] as const) {
      const [u, v] = apply(flat, x + dx + ox, y + dy + oy);
      total += sample(gray, u, v, 255);
    }
    out.push(255 - total / 5);
  }
  return out;
}

// The slides tried when the code does not read where the flat fit puts it (a curled page moves it a little): none,
// then a ring of one and a half points, then three.
const SLIDES: Point[] = [[0, 0]];
for (const far of [1.5, 3]) for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const) SLIDES.push([x * far, y * far]);

// Reads the page code under one fit: each copy alone, then the two together (a square covered in one copy is read
// from the other).
export function readCode(gray: Gray, flat: Homography, thorough: boolean): PageCode | null {
  const slides = thorough ? SLIDES : SLIDES.slice(0, 1);
  const best: (number[] | null)[] = [null, null];
  for (let copy = 0; copy < CODE_AT.length; copy += 1) {
    for (const [dx, dy] of slides) {
      const sure = copySureness(copyDark(gray, flat, copy, dx, dy), copy);
      if (!sure) continue;
      const code = decodeBits(sure);
      if (code) return code;
      if (dx === 0 && dy === 0) best[copy] = sure;
    }
  }
  const [one, two] = best;
  if (one && two) return decodeBits(one.map((value, index) => value + (two[index] ?? 0)));
  return null;
}

const ROLES: Point[] = MARKS.map((_, index) => markCentre(index));
// The marks in the order they come walking clockwise round the page: top left, top right, middle right, bottom right,
// bottom left, middle left.
const CLOCKWISE = [0, 1, 5, 2, 3, 4];

// Every way of choosing 4 of n things, in rising order.
function foursOf(n: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let a = 0; a < n; a += 1) for (let b = a + 1; b < n; b += 1) for (let c = b + 1; c < n; c += 1) for (let d = c + 1; d < n; d += 1) out.push([a, b, c, d]);
  return out;
}
const ROLE_FOURS = foursOf(6);

const area = (points: readonly Point[]): number => {
  let total = 0;
  points.forEach(([x, y], index) => {
    const [nx, ny] = points[(index + 1) % points.length] ?? [0, 0];
    total += x * ny - nx * y;
  });
  return total / 2;
};

// Four marks seen in the photo, walked clockwise, could be any four of the page's six, starting anywhere. Each
// guess gives a fit, and the page code is read under it: the first guess whose code passes its check is the page.
// Then every other mark seen is given its place.
export function locate(gray: Gray, seen: readonly SeenMark[]): Located | NotLocated {
  if (seen.length === 0) return 'noMarks';
  if (seen.length < 4) return 'fewMarks';
  // Marks of one page are all about one size: leave out anything far from the usual, then keep a dozen.
  const sizes = seen.map((mark) => mark.size).sort((a, b) => a - b);
  const usual = sizes[Math.floor(sizes.length / 2)] ?? 1;
  const marks = seen.filter((mark) => mark.size > usual * 0.5 && mark.size < usual * 2).slice(0, 12);
  if (marks.length < 4) return 'fewMarks';
  // Each four, taken clockwise round their middle (the photo's y runs down, so a rising angle is clockwise), the
  // widest first: the page's corners span the most.
  const fours = foursOf(marks.length)
    .map((four) => {
      const points = four.map((index) => marks[index]).filter((mark): mark is SeenMark => mark !== undefined);
      const cx = points.reduce((total, mark) => total + mark.x, 0) / 4;
      const cy = points.reduce((total, mark) => total + mark.y, 0) / 4;
      const round = [...points].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
      return { round, size: Math.abs(area(round.map((mark) => [mark.x, mark.y] as Point))) };
    })
    .sort((a, b) => b.size - a.size);
  for (const thorough of [false, true]) {
    for (const { round } of fours.slice(0, thorough ? 4 : fours.length)) {
      for (const roles of ROLE_FOURS) {
        for (let turn = 0; turn < 4; turn += 1) {
          const from: Point[] = [];
          const to: Point[] = [];
          for (let index = 0; index < 4; index += 1) {
            const mark = round[(index + turn) % 4];
            const role = ROLES[CLOCKWISE[roles[index] ?? 0] ?? 0];
            if (!mark || !role) continue;
            from.push(role);
            to.push([mark.x, mark.y]);
          }
          const guess = from.length === 4 ? homography(from, to) : null;
          if (!guess) continue;
          const code = readCode(gray, guess, thorough);
          if (!code) continue;
          // Every mark the photo shows, at its place on the page.
          const reach = (usual / MARK_SIZE) * 30;
          const placed = ROLES.map(([x, y]) => {
            const [u, v] = apply(guess, x, y);
            const near = [...marks].sort((a, b) => Math.hypot(a.x - u, a.y - v) - Math.hypot(b.x - u, b.y - v))[0];
            return near && Math.hypot(near.x - u, near.y - v) < reach ? near : null;
          });
          const corners = placed.slice(0, 4);
          const have = placed.flatMap((mark, index) => (mark ? [{ mark, role: ROLES[index] ?? ([0, 0] as Point) }] : []));
          const all = corners.every((mark) => mark !== null);
          const pairs = all ? have.slice(0, 4) : have;
          const flat = homography(
            pairs.map((each) => each.role),
            pairs.map((each) => [each.mark.x, each.mark.y] as Point),
          );
          return { code, flat: flat ?? guess, marks: placed };
        }
      }
    }
  }
  return 'noCode';
}
