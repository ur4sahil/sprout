// How each letter and digit is written by hand (plan section 21, paper-only practice): the app's own single-line
// strokes, in the order a child writes them, in school manuscript (ball and stick) form. No font is used.
//
// Every glyph sits in a box `width` wide and GLYPH_HEIGHT tall. The writing lines are at y = 0 (the top line),
// y = 50 (the dashed middle line) and y = 100 (the base line); a tail (g, j, p, q, y) goes down to y = 150.
// Capitals and digits stand from the top line to the base line; small letters from the middle line, with tall
// ones reaching the top. Each stroke is an SVG path using only absolute M, L and C, starting with M: its first
// point is where the pencil starts.

export interface Glyph {
  width: number;
  strokes: readonly string[];
}

export const GLYPH_HEIGHT = 150;
export const TOP_LINE = 0;
export const MIDDLE_LINE = 50;
export const BASE_LINE = 100;

const n = (value: number): string => String(Math.round(value * 10) / 10);

// Part of an ellipse as cubic curves, from angle `from` to angle `to` in degrees (0 points right, 90 up, so a
// rising angle goes round anticlockwise on the page, the way a "c" is written). `start` begins the path there.
function arc(cx: number, cy: number, rx: number, ry: number, from: number, to: number, start = false): string {
  const at = (deg: number): [number, number] => {
    const t = (deg * Math.PI) / 180;
    return [cx + rx * Math.cos(t), cy - ry * Math.sin(t)];
  };
  const slope = (deg: number): [number, number] => {
    const t = (deg * Math.PI) / 180;
    return [-rx * Math.sin(t), -ry * Math.cos(t)];
  };
  const pieces = Math.max(1, Math.ceil(Math.abs(to - from) / 45));
  const step = (to - from) / pieces;
  const k = (4 / 3) * Math.tan((step * Math.PI) / 180 / 4);
  const [x0, y0] = at(from);
  let path = start ? `M ${n(x0)} ${n(y0)}` : `L ${n(x0)} ${n(y0)}`;
  for (let i = 0; i < pieces; i += 1) {
    const a = from + i * step;
    const b = a + step;
    const [ax, ay] = at(a);
    const [bx, by] = at(b);
    const [sax, say] = slope(a);
    const [sbx, sby] = slope(b);
    path += ` C ${n(ax + k * sax)} ${n(ay + k * say)} ${n(bx - k * sbx)} ${n(by - k * sby)} ${n(bx)} ${n(by)}`;
  }
  return path;
}

const line = (...points: [number, number][]): string => points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${n(x)} ${n(y)}`).join(' ');
const glyph = (width: number, ...strokes: string[]): Glyph => ({ width, strokes });

// The dot over i and j: a very short stroke, drawn as a dot.
const dot = (x: number, y: number): string => line([x, y], [x, y + 2]);

export const LETTER_STROKES: Readonly<Record<string, Glyph>> = {
  // ---- capitals: top line to base line ----
  A: glyph(64, line([32, 0], [2, 100]), line([32, 0], [62, 100]), line([13, 64], [51, 64])),
  B: glyph(58, line([2, 0], [2, 100]), `${line([2, 0], [28, 0])} ${arc(28, 25, 24, 25, 90, -90)} L 2 50 L 30 50 ${arc(30, 75, 26, 25, 90, -90)} L 2 100`),
  C: glyph(74, arc(38, 50, 35, 49, 45, 315, true)),
  D: glyph(62, line([2, 0], [2, 100]), `${line([2, 0], [20, 0])} ${arc(20, 50, 40, 50, 90, -90)} L 2 100`),
  E: glyph(52, line([2, 0], [2, 100]), line([2, 0], [50, 0]), line([2, 50], [42, 50]), line([2, 100], [50, 100])),
  F: glyph(50, line([2, 0], [2, 100]), line([2, 0], [48, 0]), line([2, 50], [40, 50])),
  G: glyph(76, arc(38, 50, 35, 49, 45, 360, true), line([73, 50], [44, 50])),
  H: glyph(58, line([2, 0], [2, 100]), line([56, 0], [56, 100]), line([2, 50], [56, 50])),
  I: glyph(32, line([16, 0], [16, 100]), line([2, 0], [30, 0]), line([2, 100], [30, 100])),
  J: glyph(46, `${line([42, 0], [42, 75])} ${arc(23, 75, 19, 24, 0, -180)}`),
  K: glyph(54, line([2, 0], [2, 100]), line([52, 0], [2, 58]), line([20, 38], [52, 100])),
  L: glyph(48, line([2, 0], [2, 100]), line([2, 100], [46, 100])),
  M: glyph(76, line([2, 0], [2, 100]), line([2, 0], [38, 72], [74, 0], [74, 100])),
  N: glyph(58, line([2, 0], [2, 100]), line([2, 0], [56, 100], [56, 0])),
  O: glyph(78, arc(39, 50, 37, 49, 90, 450, true)),
  P: glyph(54, line([2, 0], [2, 100]), `${line([2, 0], [26, 0])} ${arc(26, 25, 26, 25, 90, -90)} L 2 50`),
  Q: glyph(80, arc(39, 50, 37, 49, 90, 450, true), line([48, 72], [78, 100])),
  R: glyph(56, line([2, 0], [2, 100]), `${line([2, 0], [26, 0])} ${arc(26, 25, 26, 25, 90, -90)} L 2 50`, line([24, 50], [54, 100])),
  S: glyph(56, `${arc(28, 25, 24, 24, 30, 270, true)} ${arc(28, 75, 26, 25, 90, -150)}`),
  T: glyph(56, line([28, 0], [28, 100]), line([2, 0], [54, 0])),
  U: glyph(58, `${line([2, 0], [2, 70])} ${arc(29, 70, 27, 30, 180, 360)} L 56 0`),
  V: glyph(64, line([2, 0], [32, 100], [62, 0])),
  W: glyph(88, line([2, 0], [23, 100], [44, 0], [65, 100], [86, 0])),
  X: glyph(58, line([2, 0], [56, 100]), line([56, 0], [2, 100])),
  Y: glyph(58, line([2, 0], [29, 50]), line([56, 0], [29, 50]), line([29, 50], [29, 100])),
  Z: glyph(56, line([2, 0], [54, 0], [2, 100], [54, 100])),
  // ---- small letters: middle line to base line, tall ones from the top line, tails to y = 150 ----
  a: glyph(50, arc(24, 75, 22, 25, 30, 390, true), line([46, 50], [46, 100])),
  b: glyph(50, line([2, 0], [2, 100]), arc(25, 75, 23, 25, 180, -180, true)),
  c: glyph(46, arc(24, 75, 22, 25, 45, 315, true)),
  d: glyph(50, arc(24, 75, 22, 25, 30, 390, true), line([46, 0], [46, 100])),
  e: glyph(48, `${line([2, 75], [46, 75])} ${arc(24, 75, 22, 25, 0, 320)}`),
  f: glyph(40, `${arc(28, 20, 12, 14, 30, 180, true)} L 16 100`, line([2, 50], [34, 50])),
  g: glyph(50, arc(24, 75, 22, 25, 30, 390, true), `${line([46, 50], [46, 128])} ${arc(25, 128, 21, 21, 0, -150)}`),
  h: glyph(48, line([2, 0], [2, 100]), `${arc(24, 72, 22, 22, 180, 0, true)} L 46 100`),
  i: glyph(12, line([6, 50], [6, 100]), dot(6, 28)),
  j: glyph(32, `${line([26, 50], [26, 128])} ${arc(14, 128, 12, 20, 0, -180)}`, dot(26, 28)),
  k: glyph(42, line([2, 0], [2, 100]), line([38, 50], [2, 82]), line([16, 70], [40, 100])),
  l: glyph(12, line([6, 0], [6, 100])),
  m: glyph(70, line([2, 50], [2, 100]), `${arc(18, 70, 16, 20, 180, 0, true)} L 34 100`, `${arc(51, 70, 17, 20, 180, 0, true)} L 68 100`),
  n: glyph(48, line([2, 50], [2, 100]), `${arc(24, 72, 22, 22, 180, 0, true)} L 46 100`),
  o: glyph(50, arc(25, 75, 23, 25, 90, 450, true)),
  p: glyph(50, line([2, 50], [2, 150]), arc(25, 75, 23, 25, 180, -180, true)),
  q: glyph(50, arc(24, 75, 22, 25, 30, 390, true), line([46, 50], [46, 150])),
  r: glyph(38, line([2, 50], [2, 100]), arc(20, 72, 18, 22, 180, 45, true)),
  s: glyph(38, `${arc(19, 62.5, 16, 12.5, 30, 270, true)} ${arc(19, 87.5, 17, 12.5, 90, -150)}`),
  t: glyph(32, line([16, 10], [16, 100]), line([2, 50], [30, 50])),
  u: glyph(48, `${line([2, 50], [2, 78])} ${arc(24, 78, 22, 22, 180, 360)} L 46 50`, line([46, 50], [46, 100])),
  v: glyph(48, line([2, 50], [24, 100], [46, 50])),
  w: glyph(66, line([2, 50], [18, 100], [33, 50], [48, 100], [64, 50])),
  x: glyph(44, line([2, 50], [42, 100]), line([42, 50], [2, 100])),
  y: glyph(48, line([2, 50], [25, 100]), line([46, 50], [6, 150])),
  z: glyph(44, line([2, 50], [42, 50], [2, 100], [42, 100])),
  // ---- digits: top line to base line ----
  '0': glyph(54, arc(27, 50, 25, 49, 90, 450, true)),
  '1': glyph(30, line([15, 0], [15, 100])),
  '2': glyph(54, `${arc(26, 27, 22, 25, 150, -30, true)} L 3 100 L 52 100`),
  '3': glyph(52, `${arc(24, 25, 22, 25, 150, -90, true)} ${arc(24, 75, 24, 25, 90, -150)}`),
  '4': glyph(54, line([4, 0], [4, 62], [52, 62]), line([40, 0], [40, 100])),
  '5': glyph(52, `${line([6, 0], [6, 53])} ${arc(25, 68, 22, 30, 150, -150)}`, line([6, 0], [48, 0])),
  '6': glyph(52, `M 42 3 C 18 6 3 35 3 75 ${arc(26, 75, 23, 25, 180, 540)}`),
  '7': glyph(52, line([2, 0], [50, 0], [16, 100])),
  '8': glyph(52, `${arc(26, 25, 20, 25, 30, 270, true)} ${arc(26, 75, 24, 25, 90, -270)} ${arc(26, 25, 20, 25, 270, 390)}`),
  '9': glyph(50, `${arc(24, 26, 22, 24, 0, 360, true)} L 46 100`),
};

// Space between the glyphs of one word, and between words, in the same units.
export const GLYPH_GAP = 14;
export const WORD_GAP = 56;
