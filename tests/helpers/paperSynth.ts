import { CODE, CODE_AT, MARKS, MARK_SIZE, PAGE, codeModules } from '../../worker/pageCode';
import type { PageCode } from '../../worker/pageCode';
import { makeRng } from '../../src/engine/rng';
import type { Rng } from '../../src/engine/rng';
import type { Point } from '../../src/lib/paper/geometry';
import { apply, homography } from '../../src/lib/paper/geometry';
import type { Gray } from '../../src/lib/paper/image';
import type { Box, PaperChoice, PaperPage, PaperQuestion } from '../../src/lib/paper/layout';

// A made-up worksheet page and a made-up photo of it, for the reader's tests: the page is drawn as the print engine
// would (the marks and the page code from the Worker's own numbers, badges, letters, choices), pencil is drawn on it
// (circles, crosses, ticks, scribbles, each a little different every time), and then it is "photographed": turned,
// tilted, curled, shadowed, dimmed, blurred and made noisy. Every random choice comes from a seed.

export const DRAW_SCALE = 3; // pixels to a point on the drawn page

export interface Drawn {
  width: number;
  height: number;
  light: Float32Array; // 1 paper, 0 black
}

export function blankPage(): Drawn {
  const width = PAGE.width * DRAW_SCALE;
  const height = PAGE.height * DRAW_SCALE;
  return { width, height, light: new Float32Array(width * height).fill(1) };
}

function fillRect(page: Drawn, box: Box, light: number): void {
  const x0 = Math.max(0, Math.round(box[0] * DRAW_SCALE));
  const y0 = Math.max(0, Math.round(box[1] * DRAW_SCALE));
  const x1 = Math.min(page.width, Math.round((box[0] + box[2]) * DRAW_SCALE));
  const y1 = Math.min(page.height, Math.round((box[1] + box[3]) * DRAW_SCALE));
  for (let y = y0; y < y1; y += 1) page.light.fill(light, y * page.width + x0, y * page.width + Math.max(x0, x1));
}

function fillDisc(page: Drawn, cx: number, cy: number, radius: number, light: number): void {
  const r = radius * DRAW_SCALE;
  for (let y = Math.floor(cy * DRAW_SCALE - r); y <= cy * DRAW_SCALE + r; y += 1) {
    for (let x = Math.floor(cx * DRAW_SCALE - r); x <= cx * DRAW_SCALE + r; x += 1) {
      if (x < 0 || y < 0 || x >= page.width || y >= page.height) continue;
      if (Math.hypot(x + 0.5 - cx * DRAW_SCALE, y + 0.5 - cy * DRAW_SCALE) <= r) page.light[y * page.width + x] = light;
    }
  }
}

// The six marks and both copies of the code, exactly where the Worker draws them.
export function drawMarks(page: Drawn, code: PageCode): void {
  for (const [x, y] of MARKS) {
    fillRect(page, [x, y, MARK_SIZE, MARK_SIZE], 0.08);
    fillRect(page, [x + 2, y + 2, MARK_SIZE - 4, MARK_SIZE - 4], 1);
    fillRect(page, [x + 4, y + 4, MARK_SIZE - 8, MARK_SIZE - 8], 0.08);
  }
  CODE_AT.forEach(([left, top], copy) => {
    codeModules(code, copy).forEach((on, index) => {
      if (on) fillRect(page, [left + (index % CODE.cols) * CODE.module, top + Math.floor(index / CODE.cols) * CODE.module, CODE.module, CODE.module], 0.08);
    });
  });
}

// A few letters and digits as 5 by 7 dots, enough to stand for print.
const FONT: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['10010', '10010', '10010', '11111', '00010', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
};

function drawGlyph(page: Drawn, glyph: string, box: Box, light: number): void {
  const rows = FONT[glyph] ?? FONT.A ?? [];
  const cell = Math.min(box[2] / 5, box[3] / 7);
  const left = box[0] + (box[2] - cell * 5) / 2;
  const top = box[1] + (box[3] - cell * 7) / 2;
  rows.forEach((row, r) => {
    [...row].forEach((dot, c) => {
      if (dot === '1') fillRect(page, [left + c * cell, top + r * cell, cell, cell], light);
    });
  });
}

const LETTERS = ['A', 'B', 'C', 'D'];

export type ChoiceLook = 'rows' | 'pictures';

// A page of questions two to a line, as a real sheet has them: `rows` questions offer three rows of numbers, one
// under the other, each with its letter; `pictures` questions offer four pictures side by side.
export function makePage(page: number, looks: readonly ChoiceLook[]): PaperPage {
  const questions: PaperQuestion[] = [];
  looks.forEach((look, index) => {
    const column = index % 2;
    const line = Math.floor(index / 2);
    const left = 30 + column * 280;
    const top = 60 + line * 150;
    const badge: Box = [left, top, 26, 26];
    const textLeft = left + 36;
    const ink: Box[] = [
      [textLeft, top + 2, 190, 14],
      [textLeft, top + 20, 150, 12],
    ];
    const choices: PaperChoice[] = [];
    if (look === 'rows') {
      for (let row = 0; row < 3; row += 1) {
        const y = top + 44 + row * 30;
        choices.push({ box: [textLeft, y, 92, 18], letter: [textLeft, y + 2, 10, 14] });
      }
    } else {
      for (let n = 0; n < 4; n += 1) {
        const x = textLeft + n * 58;
        choices.push({ box: [x, top + 50, 46, 30], letter: [x, top + 58, 10, 14] });
      }
    }
    questions.push({ number: index + 1, kind: 'pickOne', box: [left, top, 270, 140], badge, choices, writes: [], ink });
  });
  return { page, questions };
}

// The page as printed: the marks, and every question's badge, words and choices.
export function drawSheet(layout: PaperPage, code: PageCode): Drawn {
  const page = blankPage();
  drawMarks(page, code);
  for (const question of layout.questions) {
    const badge = question.badge;
    if (badge) {
      fillDisc(page, badge[0] + badge[2] / 2, badge[1] + badge[3] / 2, badge[2] / 2, 0.42);
      drawGlyph(page, String((question.number % 5) + 1), [badge[0] + 8, badge[1] + 6, 10, 14], 1);
    }
    for (const line of question.ink) {
      // Words: a run of small dark dashes.
      for (let x = line[0]; x < line[0] + line[2] - 6; x += 9) fillRect(page, [x, line[1] + 3, 6, line[3] - 6], 0.18);
    }
    question.choices.forEach((choice, n) => {
      if (choice.letter) drawGlyph(page, LETTERS[n] ?? 'A', [choice.letter[0], choice.letter[1] + 2, choice.letter[2], choice.letter[3] - 4], 0.15);
      const from = choice.letter ? choice.letter[0] + choice.letter[2] + 6 : choice.box[0];
      const wide = choice.box[0] + choice.box[2] - from;
      if (choice.box[3] > 24) {
        // A picture: a filled shape with a dark outline.
        fillRect(page, [from + 2, choice.box[1] + 2, wide - 4, choice.box[3] - 4], 0.2);
        fillRect(page, [from + 4, choice.box[1] + 4, wide - 8, choice.box[3] - 8], n % 2 === 0 ? 0.55 : 0.75);
      } else {
        for (let k = 0; k < 3; k += 1) drawGlyph(page, String(((n + k * 2) % 5) + 1), [from + k * 26, choice.box[1] + 1, 12, choice.box[3] - 2], 0.15);
      }
    });
  }
  return page;
}

// ---- Pencil ----

export interface Hand {
  rng: Rng;
  dark: number; // how dark the pencil is: 0.25 light, 0.6 firm
  thick: number; // points
}

export const hand = (seed: number, dark = 0.45, thick = 0.8): Hand => ({ rng: makeRng(seed), dark, thick });
const wobble = (h: Hand, by: number): number => (h.rng.int(-100, 100) / 100) * by;

// A pencil line through the points: paper is darkened under a round tip moved along it.
export function drawLine(page: Drawn, h: Hand, points: readonly Point[]): void {
  const radius = (h.thick / 2) * DRAW_SCALE;
  const paint = new Map<number, number>();
  for (let n = 0; n + 1 < points.length; n += 1) {
    const [ax, ay] = points[n] ?? [0, 0];
    const [bx, by] = points[n + 1] ?? [0, 0];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * DRAW_SCALE * 2));
    for (let s = 0; s <= steps; s += 1) {
      const cx = (ax + ((bx - ax) * s) / steps) * DRAW_SCALE;
      const cy = (ay + ((by - ay) * s) / steps) * DRAW_SCALE;
      for (let y = Math.floor(cy - radius - 1); y <= cy + radius + 1; y += 1) {
        for (let x = Math.floor(cx - radius - 1); x <= cx + radius + 1; x += 1) {
          if (x < 0 || y < 0 || x >= page.width || y >= page.height) continue;
          const cover = Math.max(0, Math.min(1, radius + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy)));
          const at = y * page.width + x;
          if (cover > (paint.get(at) ?? 0)) paint.set(at, cover);
        }
      }
    }
  }
  for (const [at, cover] of paint) page.light[at] = (page.light[at] ?? 1) * (1 - h.dark * cover);
}

// A circle a child draws: an oval that wobbles, starts anywhere, and ends a little short of or past its start.
export function drawCircle(page: Drawn, h: Hand, box: Box, loose = 4): void {
  const cx = box[0] + box[2] / 2 + wobble(h, 1.5);
  const cy = box[1] + box[3] / 2 + wobble(h, 1.5);
  const rx = box[2] / 2 + loose + wobble(h, 1.5);
  const ry = box[3] / 2 + loose + wobble(h, 1.5);
  const start = (h.rng.int(0, 359) / 180) * Math.PI;
  const sweep = Math.PI * 2 * (1 + h.rng.int(-4, 12) / 100);
  const points: Point[] = [];
  const lean = wobble(h, 0.12);
  for (let n = 0; n <= 60; n += 1) {
    const angle = start + (sweep * n) / 60;
    const grow = 1 + (n / 60) * lean;
    points.push([cx + Math.cos(angle) * rx * grow + wobble(h, 0.3), cy + Math.sin(angle) * ry * grow + wobble(h, 0.3)]);
  }
  drawLine(page, h, points);
}

// A cross beside a choice: two strokes of about 10 points that meet near their middles.
export function drawCross(page: Drawn, h: Hand, at: Point): void {
  const size = 5 + wobble(h, 1.2);
  const turn = h.rng.bool() ? Math.PI / 4 + wobble(h, 0.2) : wobble(h, 0.2);
  for (const side of [0, Math.PI / 2]) {
    const angle = turn + side + wobble(h, 0.12);
    drawLine(page, h, [
      [at[0] - Math.cos(angle) * size, at[1] - Math.sin(angle) * size],
      [at[0] + wobble(h, 0.5), at[1] + wobble(h, 0.5)],
      [at[0] + Math.cos(angle) * size, at[1] + Math.sin(angle) * size],
    ]);
  }
}

// A scribble over a box: a zigzag from side to side.
export function drawScribble(page: Drawn, h: Hand, box: Box): void {
  const points: Point[] = [];
  for (let n = 0; n <= 9; n += 1) points.push([box[0] - 3 + ((box[2] + 6) * n) / 9 + wobble(h, 1), n % 2 === 0 ? box[1] - 4 + wobble(h, 1.5) : box[1] + box[3] + 4 + wobble(h, 1.5)]);
  drawLine(page, h, points);
}

// A short stray line, such as a slip of the pencil.
export function drawSlip(page: Drawn, h: Hand, at: Point): void {
  drawLine(page, h, [at, [at[0] + 5 + wobble(h, 2), at[1] + 2 + wobble(h, 2)]]);
}

// ---- The photo ----

export interface Shot {
  width?: number;
  height?: number;
  turns?: number; // quarter turns of the page in the photo: 0, 1, 2 or 3
  roll?: number; // degrees
  tilt?: number; // 0 flat on; 0.2: the far edge a fifth shorter
  fill?: number; // how much of the photo the page takes: 0.9
  curl?: number; // points the middle of the page bows by
  shadow?: number; // 0 none; 0.5: half the light gone on one side
  dim?: number; // 1 full light; 0.4 a dim room
  blur?: number; // pixels
  noise?: number; // grey levels each way
  cover?: Box; // a rectangle of the page hidden under a hand (points)
  seed?: number;
}

function blurred(data: Float32Array, width: number, height: number, radius: number): Float32Array {
  if (radius < 1) return data;
  let from = data;
  for (let pass = 0; pass < 2; pass += 1) {
    const across = new Float32Array(width * height);
    for (let y = 0; y < height; y += 1) {
      let total = 0;
      let count = 0;
      for (let x = -radius; x < width; x += 1) {
        if (x + radius < width) {
          total += from[y * width + x + radius] ?? 0;
          count += 1;
        }
        if (x - radius - 1 >= 0) {
          total -= from[y * width + x - radius - 1] ?? 0;
          count -= 1;
        }
        if (x >= 0) across[y * width + x] = total / count;
      }
    }
    const down = new Float32Array(width * height);
    for (let x = 0; x < width; x += 1) {
      let total = 0;
      let count = 0;
      for (let y = -radius; y < height; y += 1) {
        if (y + radius < height) {
          total += across[(y + radius) * width + x] ?? 0;
          count += 1;
        }
        if (y - radius - 1 >= 0) {
          total -= across[(y - radius - 1) * width + x] ?? 0;
          count -= 1;
        }
        if (y >= 0) down[y * width + x] = total / count;
      }
    }
    from = down;
  }
  return from;
}

export function photograph(page: Drawn, shot: Shot = {}): Gray {
  const width = shot.width ?? 1500;
  const height = shot.height ?? 2000;
  const rng = makeRng(shot.seed ?? 1);
  const fill = shot.fill ?? 0.9;
  const turns = (((shot.turns ?? 0) % 4) + 4) % 4;
  // The page's four corners in the photo: a Letter page that fits, then tilted, rolled and turned.
  const sideways = turns % 2 === 1;
  const pageWide = sideways ? PAGE.height : PAGE.width;
  const pageHigh = sideways ? PAGE.width : PAGE.height;
  const size = Math.min((width * fill) / pageWide, (height * fill) / pageHigh);
  const w = pageWide * size;
  const h = pageHigh * size;
  const tilt = shot.tilt ?? 0;
  let corners: Point[] = [
    [-w / 2 + (w * tilt) / 2, -h / 2 + (h * tilt) / 4],
    [w / 2 - (w * tilt) / 2, -h / 2 + (h * tilt) / 4],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ];
  const roll = ((shot.roll ?? 0) * Math.PI) / 180;
  corners = corners.map(([x, y]) => [width / 2 + x * Math.cos(roll) - y * Math.sin(roll), height / 2 + x * Math.sin(roll) + y * Math.cos(roll)]);
  // Which photo corner each page corner is at: a quarter turn moves them all one place round.
  const pageCorners: Point[] = [
    [0, 0],
    [PAGE.width, 0],
    [PAGE.width, PAGE.height],
    [0, PAGE.height],
  ];
  const placed = pageCorners.map((_, index) => corners[(index + turns) % 4] ?? ([0, 0] as Point));
  const back = homography(placed, pageCorners);
  if (!back) throw new Error('the made-up photo has no fit');
  const curl = shot.curl ?? 0;
  const cover = shot.cover;
  const raw = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let [px, py] = apply(back, x + 0.5, y + 0.5);
      // A bowed sheet: what the camera sees at a place is a point of the page a little further along.
      if (curl !== 0 && px > 0 && py > 0 && px < PAGE.width && py < PAGE.height) {
        const bow = Math.sin((Math.PI * px) / PAGE.width) * Math.sin((Math.PI * py) / PAGE.height);
        px += curl * 0.6 * bow;
        py += curl * bow;
      }
      let value: number;
      if (px < 0 || py < 0 || px >= PAGE.width || py >= PAGE.height) value = 0.2 + (((x * 7 + y * 13) % 17) / 17) * 0.06;
      else if (cover && px >= cover[0] && px < cover[0] + cover[2] && py >= cover[1] && py < cover[1] + cover[3]) value = 0.5;
      else {
        const sx = px * DRAW_SCALE - 0.5;
        const sy = py * DRAW_SCALE - 0.5;
        const x0 = Math.max(0, Math.min(page.width - 2, Math.floor(sx)));
        const y0 = Math.max(0, Math.min(page.height - 2, Math.floor(sy)));
        const fx = Math.max(0, Math.min(1, sx - x0));
        const fy = Math.max(0, Math.min(1, sy - y0));
        const at = y0 * page.width + x0;
        const top = (page.light[at] ?? 1) * (1 - fx) + (page.light[at + 1] ?? 1) * fx;
        const low = (page.light[at + page.width] ?? 1) * (1 - fx) + (page.light[at + page.width + 1] ?? 1) * fx;
        value = (top * (1 - fy) + low * fy) * 0.92;
      }
      raw[y * width + x] = value;
    }
  }
  const soft = blurred(raw, width, height, Math.round(shot.blur ?? 0));
  const data = new Uint8Array(width * height);
  const shadow = shot.shadow ?? 0;
  const dim = shot.dim ?? 1;
  const noise = shot.noise ?? 3;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      // A shadow with a soft edge running across the photo at a slant.
      const edge = 1 / (1 + Math.exp(-(x * 0.8 + y * 0.5 - width * 0.75) / 25));
      const lit = (soft[y * width + x] ?? 0) * (1 - shadow * edge) * dim;
      data[y * width + x] = Math.max(0, Math.min(255, Math.round(lit * 245 + (noise > 0 ? rng.int(-noise, noise) : 0))));
    }
  }
  return { width, height, data };
}

// ---- Dotted letters to trace ----

// The path of a made-up dotted letter in a box: an upright with a foot (L), a ring (O) or a zigzag (N).
export function letterPath(box: Box, shape: 'L' | 'O' | 'N'): Point[] {
  const x0 = box[0] + 4;
  const x1 = box[0] + box[2] - 4;
  const y0 = box[1] + 5;
  const y1 = box[1] + box[3] - 5;
  if (shape === 'L') return [[x0, y0], [x0, y1], [x1, y1]];
  if (shape === 'N') return [[x0, y1], [x0, y0], [x1, y1], [x1, y0]];
  const points: Point[] = [];
  for (let n = 0; n <= 24; n += 1) points.push([(x0 + x1) / 2 + (Math.cos((n / 24) * Math.PI * 2) * (x1 - x0)) / 2, (y0 + y1) / 2 + (Math.sin((n / 24) * Math.PI * 2) * (y1 - y0)) / 2]);
  return points;
}

// The path printed as dots, as a sheet prints a letter to trace: a soft grey dot of one point every three points.
export function drawDotted(page: Drawn, path: readonly Point[]): void {
  let carried = 0;
  for (let n = 0; n + 1 < path.length; n += 1) {
    const [ax, ay] = path[n] ?? [0, 0];
    const [bx, by] = path[n + 1] ?? [0, 0];
    const long = Math.hypot(bx - ax, by - ay);
    for (let at = carried; at <= long; at += 3) fillDisc(page, ax + ((bx - ax) * at) / long, ay + ((by - ay) * at) / long, 0.55, 0.4);
    carried = (carried + Math.ceil((long - carried) / 3) * 3 - long + 3) % 3;
  }
}

// A child's tracing of a path: the same line, a little off it.
export function drawTracing(page: Drawn, h: Hand, path: readonly Point[]): void {
  const points: Point[] = [];
  for (let n = 0; n + 1 < path.length; n += 1) {
    const [ax, ay] = path[n] ?? [0, 0];
    const [bx, by] = path[n + 1] ?? [0, 0];
    const steps = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 3));
    for (let s = 0; s <= steps; s += 1) points.push([ax + ((bx - ax) * s) / steps + wobble(h, 0.5), ay + ((by - ay) * s) / steps + wobble(h, 0.5)]);
  }
  drawLine(page, h, points);
}

// A solid printed line across the page, as a writing row has (a headline, a base line).
export function drawRule(page: Drawn, x: number, y: number, wide: number): void {
  fillRect(page, [x, y - 0.3, wide, 0.6], 0.45);
}
