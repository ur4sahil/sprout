// Straightening a photographed page: the map that takes a point on the printed page (in points) to where it is in
// the photo (in pixels). A flat sheet seen by a camera is one "homography" (eight numbers); a sheet that curls a
// little is that plus a small, smooth push, known at the marks and at each question's number badge and spread
// between them by distance.

export type Point = [number, number];
export type Homography = [number, number, number, number, number, number, number, number, number];

// Solves a small system of equations in place (Gaussian elimination with pivoting). Null when it has no one answer.
function solve(matrix: number[][], right: number[]): number[] | null {
  const n = right.length;
  for (let column = 0; column < n; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < n; row += 1) if (Math.abs(matrix[row]?.[column] ?? 0) > Math.abs(matrix[pivot]?.[column] ?? 0)) pivot = row;
    const pivotRow = matrix[pivot];
    const here = matrix[column];
    if (!pivotRow || !here || Math.abs(pivotRow[column] ?? 0) < 1e-12) return null;
    matrix[column] = pivotRow;
    matrix[pivot] = here;
    [right[column], right[pivot]] = [right[pivot] ?? 0, right[column] ?? 0];
    const top = matrix[column] ?? [];
    for (let row = column + 1; row < n; row += 1) {
      const line = matrix[row] ?? [];
      const factor = (line[column] ?? 0) / (top[column] ?? 1);
      if (factor === 0) continue;
      for (let k = column; k < n; k += 1) line[k] = (line[k] ?? 0) - factor * (top[k] ?? 0);
      right[row] = (right[row] ?? 0) - factor * (right[column] ?? 0);
    }
  }
  const out = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row -= 1) {
    const line = matrix[row] ?? [];
    let total = right[row] ?? 0;
    for (let k = row + 1; k < n; k += 1) total -= (line[k] ?? 0) * (out[k] ?? 0);
    out[row] = total / (line[row] ?? 1);
  }
  return out;
}

// The homography taking each `from` point to its `to` point: exact for four pairs, the best fit (least squares) for
// more. Null when the points do not pin one down (three in a line, or fewer than four).
export function homography(from: readonly Point[], to: readonly Point[]): Homography | null {
  if (from.length < 4 || from.length !== to.length) return null;
  const normal: number[][] = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
  const right = new Array<number>(8).fill(0);
  const add = (row: number[], value: number): void => {
    for (let i = 0; i < 8; i += 1) {
      const line = normal[i] ?? [];
      for (let j = 0; j < 8; j += 1) line[j] = (line[j] ?? 0) + (row[i] ?? 0) * (row[j] ?? 0);
      right[i] = (right[i] ?? 0) + (row[i] ?? 0) * value;
    }
  };
  from.forEach(([x, y], index) => {
    const [u, v] = to[index] ?? [0, 0];
    add([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    add([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  });
  const found = solve(normal, right);
  if (!found || found.some((value) => !Number.isFinite(value))) return null;
  return [found[0] ?? 0, found[1] ?? 0, found[2] ?? 0, found[3] ?? 0, found[4] ?? 0, found[5] ?? 0, found[6] ?? 0, found[7] ?? 0, 1];
}

export function apply(h: Homography, x: number, y: number): Point {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

// A place on the page where the photo was seen to differ from the flat fit: `push` is how far, in photo pixels.
export interface Nudge {
  at: Point; // on the page, in points
  push: Point;
}

export interface PageMap {
  flat: Homography;
  nudges: Nudge[];
}

// Where a point of the page is in the photo: the flat fit, then the nudges near it. Each nudge counts by one over
// its distance squared, so a point at a nudge takes that nudge whole and a point between two takes some of each.
export function toPhoto(map: PageMap, x: number, y: number): Point {
  const [u, v] = apply(map.flat, x, y);
  if (map.nudges.length === 0) return [u, v];
  let weights = 0;
  let pushX = 0;
  let pushY = 0;
  for (const nudge of map.nudges) {
    const dx = x - nudge.at[0];
    const dy = y - nudge.at[1];
    const weight = 1 / (dx * dx + dy * dy + 4);
    weights += weight;
    pushX += weight * nudge.push[0];
    pushY += weight * nudge.push[1];
  }
  return [u + pushX / weights, v + pushY / weights];
}

// Photo pixels to one point of the page, near (x, y): the size the page is seen at there.
export function scaleAt(map: PageMap, x: number, y: number): number {
  const [u0, v0] = apply(map.flat, x, y);
  const [u1, v1] = apply(map.flat, x + 10, y);
  const [u2, v2] = apply(map.flat, x, y + 10);
  return (Math.hypot(u1 - u0, v1 - v0) + Math.hypot(u2 - u0, v2 - v0)) / 20;
}
