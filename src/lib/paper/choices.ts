import type { Box, PaperChoice } from './layout';
import { around, bottom, grown, right } from './layout';
import type { Patch } from './patch';
import type { Pencil } from './pencil';

// Which choice a child circled, from the pencil round each one (the owner's design of Dec 4, 2026).
//
// For each choice two things are measured. Ring: standing on the choice (its letter, then the whole choice) and
// looking out in every direction, in what share of the directions is pencil met within a short way? A circle is met
// nearly everywhere, a tick or a cross in a few. Ink: how much pencil lies nearer to this choice than to any other.
// A cross beside a choice (two short strokes that meet in the middle, enclosing nothing) means "not this one": it is
// never taken as the answer.
//
// The answer is given only when it is plain: one choice ringed and nothing much on the others. Anything else is
// "unclear" for a grown-up to settle, and no pencil at all is "blank". Neither is ever marked wrong here.

export type ChoiceStatus = 'read' | 'unclear' | 'blank';

export interface ChoiceScore {
  ring: number; // 0 to 1: the share of directions in which pencil is met
  ink: number; // square points of pencil in the strokes that are this choice's (each stroke goes to the choice most of it is nearest)
  beside: number; // square points of pencil nearest this choice, whoever's stroke it is: a scribble over two choices shows in both
  crossed: boolean; // a cross beside it
}

export interface ChoiceReading {
  status: ChoiceStatus;
  picked: number[]; // the choices read as circled, by place (one, or several for a pick-many question)
  crossed: number[]; // the choices crossed out
  scores: ChoiceScore[];
  why: string; // in a few plain words, for the grown-up and for tests
}

const DIRECTIONS = 48;
const LOOK = 15; // points looked outwards from a choice for its ring
const NEAR = 13; // pencil further than this from every choice belongs to none
export const RINGED = 0.72; // this share of directions closed: a circle
const PART_RINGED = 0.5;
const SOME_INK = 9; // square points: less is a stray dot
const CLEAR_INK = 22; // a mark with no ring must be at least this much to be an answer

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const toRect = (patch: Patch, box: Box): Rect => ({ x0: (box[0] - patch.x) * patch.scale, y0: (box[1] - patch.y) * patch.scale, x1: (right(box) - patch.x) * patch.scale, y1: (bottom(box) - patch.y) * patch.scale });

// The share of directions, looking out from a box, in which pencil is met within `look` points. A direction that
// runs into print before meeting pencil is not counted either way when the print there is dark (pencil may be
// hidden under it). Fewer than a third of the directions counted: 0, nothing can be said.
function ringOf(patch: Patch, pencil: Pencil, marks: Uint8Array, box: Box, look: number): number {
  const { width, height, scale } = patch;
  const rect = toRect(patch, box);
  const cx = (rect.x0 + rect.x1) / 2;
  const cy = (rect.y0 + rect.y1) / 2;
  let met = 0;
  let open = 0;
  for (let n = 0; n < DIRECTIONS; n += 1) {
    const angle = (n / DIRECTIONS) * Math.PI * 2;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    // Where this direction leaves the box.
    const tx = dx === 0 ? Infinity : ((dx > 0 ? rect.x1 : rect.x0) - cx) / dx;
    const ty = dy === 0 ? Infinity : ((dy > 0 ? rect.y1 : rect.y0) - cy) / dy;
    const start = Math.min(tx, ty);
    let found = false;
    let hidden = false;
    let outside = false;
    for (let t = start; t <= start + look * scale; t += 0.7) {
      const x = Math.round(cx + dx * t);
      const y = Math.round(cy + dy * t);
      if (x < 0 || y < 0 || x >= width || y >= height) {
        outside = true;
        break;
      }
      const at = y * width + x;
      // Pencil here, or just beside the line of sight (a thin stroke seen at a slant).
      if (marks[at] === 1 || (x + 1 < width && marks[at + 1] === 1) || (y + 1 < height && marks[at + width] === 1)) {
        found = true;
        break;
      }
      if (pencil.printed[at] === 1 && pencil.dark[at] === 1) hidden = true;
    }
    if (found) met += 1;
    else if (!hidden && !outside) open += 1;
    else if (outside && !hidden) open += 1;
  }
  return met + open < DIRECTIONS / 3 ? 0 : met / (met + open);
}

// The pencil nearest each choice (and within NEAR points of it), as runs of touching pixels.
interface Stroke {
  owner: number;
  votes: number[]; // how many of its pixels are nearest each choice
  area: number; // pixels
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  pixels: number[];
}

function distanceTo(rect: Rect, x: number, y: number): number {
  const dx = Math.max(rect.x0 - x, 0, x - rect.x1);
  const dy = Math.max(rect.y0 - y, 0, y - rect.y1);
  return Math.hypot(dx, dy);
}

function strokes(patch: Patch, pencil: Pencil, rects: readonly Rect[]): Stroke[] {
  const { width, height, scale } = patch;
  const seen = new Uint8Array(width * height);
  const out: Stroke[] = [];
  const stack: number[] = [];
  for (let start = 0; start < width * height; start += 1) {
    if (pencil.marks[start] !== 1 || seen[start] === 1) continue;
    const stroke: Stroke = { owner: -1, votes: [], area: 0, x0: width, y0: height, x1: 0, y1: 0, pixels: [] };
    stack.length = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length > 0) {
      const at = stack.pop() ?? 0;
      const x = at % width;
      const y = (at - x) / width;
      stroke.pixels.push(at);
      stroke.area += 1;
      stroke.x0 = Math.min(stroke.x0, x);
      stroke.x1 = Math.max(stroke.x1, x);
      stroke.y0 = Math.min(stroke.y0, y);
      stroke.y1 = Math.max(stroke.y1, y);
      for (let dy = -2; dy <= 2; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -2; dx <= 2; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const next = ny * width + nx;
          if (pencil.marks[next] === 1 && seen[next] === 0) {
            seen[next] = 1;
            stack.push(next);
          }
        }
      }
    }
    // Whose it is: the choice most of its pixels are nearest.
    const votes = new Array<number>(rects.length).fill(0);
    for (const at of stroke.pixels) {
      const x = at % width;
      const y = (at - x) / width;
      let best = -1;
      let bestFar = NEAR * scale;
      rects.forEach((rect, index) => {
        const far = distanceTo(rect, x, y);
        if (far < bestFar) {
          bestFar = far;
          best = index;
        }
      });
      if (best >= 0) votes[best] = (votes[best] ?? 0) + 1;
    }
    let owner = -1;
    votes.forEach((count, index) => {
      if (count > 0 && (owner < 0 || count > (votes[owner] ?? 0))) owner = index;
    });
    stroke.owner = owner;
    stroke.votes = votes;
    if (owner >= 0) out.push(stroke);
  }
  return out;
}

// A cross: small, about as wide as tall, thin strokes, pencil at its middle and little along the frame of its box
// (a circle is the other way round: empty in the middle, pencil all round).
function isCross(patch: Patch, pencil: Pencil, stroke: Stroke): boolean {
  const { width, scale } = patch;
  const wide = (stroke.x1 - stroke.x0 + 1) / scale;
  const high = (stroke.y1 - stroke.y0 + 1) / scale;
  if (wide < 4 || high < 4 || wide > 24 || high > 24 || wide > high * 2.2 || high > wide * 2.2) return false;
  if (stroke.area > wide * high * scale * scale * 0.45) return false;
  const cx = (stroke.x0 + stroke.x1) / 2;
  const cy = (stroke.y0 + stroke.y1) / 2;
  const reach = Math.max(1, Math.round(Math.min(wide, high) * scale * 0.18));
  let middle = 0;
  for (let y = Math.round(cy - reach); y <= cy + reach; y += 1) for (let x = Math.round(cx - reach); x <= cx + reach; x += 1) if (pencil.marks[y * width + x] === 1) middle += 1;
  if (middle < reach * 2) return false;
  // Looking out from the middle, a cross is met along its arms: three or four narrow, separate directions, each
  // with pencil all the way from the middle. A ring is met everywhere and a single line in two.
  const far = (Math.min(wide, high) * scale) / 2;
  const hit: boolean[] = [];
  for (let n = 0; n < 24; n += 1) {
    const angle = (n / 24) * Math.PI * 2;
    let on = 0;
    let steps = 0;
    for (let t = far * 0.25; t <= far * 0.9; t += 0.7) {
      steps += 1;
      const x = Math.round(cx + Math.cos(angle) * t);
      const y = Math.round(cy + Math.sin(angle) * t);
      if (pencil.marks[y * width + x] === 1 || pencil.marks[y * width + x + 1] === 1 || pencil.marks[(y + 1) * width + x] === 1) on += 1;
    }
    hit.push(steps > 0 && on >= steps * 0.7);
  }
  let arms = 0;
  let widest = 0;
  let run = 0;
  const first = hit.indexOf(false);
  if (first < 0) return false;
  for (let n = 1; n <= 24; n += 1) {
    if (hit[(first + n) % 24]) run += 1;
    else {
      if (run > 0) arms += 1;
      widest = Math.max(widest, run);
      run = 0;
    }
  }
  return (arms === 3 || arms === 4) && widest <= 4;
}

// The area on the page to cut out for a question's choices: the choices and a margin for the pencil round them.
export function choiceArea(choices: readonly PaperChoice[]): Box {
  return grown(around(choices.map((choice) => choice.box)), LOOK + 3);
}

export function readChoices(patch: Patch, pencil: Pencil, choices: readonly PaperChoice[], many = false): ChoiceReading {
  const { scale } = patch;
  const rects = choices.map((choice) => toRect(patch, choice.box));
  const found = strokes(patch, pencil, rects);
  // Each choice is judged by its own pencil: the strokes nearest it that are not crosses. A big circle round the
  // choice above does not ring this one.
  const scores: ChoiceScore[] = choices.map(() => ({ ring: 0, ink: 0, beside: 0, crossed: false }));
  const own = choices.map(() => new Uint8Array(patch.width * patch.height));
  for (const stroke of found) {
    const score = scores[stroke.owner];
    const mine = own[stroke.owner];
    if (!score || !mine) continue;
    if (isCross(patch, pencil, stroke)) {
      score.crossed = true;
      continue;
    }
    score.ink += stroke.area / (scale * scale);
    stroke.votes.forEach((count, index) => {
      const near = scores[index];
      if (near) near.beside += count / (scale * scale);
    });
    for (const at of stroke.pixels) mine[at] = 1;
  }
  choices.forEach((choice, index) => {
    const score = scores[index];
    const mine = own[index];
    if (!score || !mine || score.ink === 0) return;
    const letter = choice.letter ? ringOf(patch, pencil, mine, choice.letter, LOOK) : 0;
    score.ring = Math.max(letter, ringOf(patch, pencil, mine, choice.box, LOOK - 3));
  });
  const crossed = scores.flatMap((score, index) => (score.crossed && score.ink < SOME_INK ? [index] : []));
  const live = scores.map((score, index) => ({ index, ...score })).filter((each) => !crossed.includes(each.index));
  const ringed = live.filter((each) => each.ring >= RINGED && each.ink >= SOME_INK);
  const inked = live.filter((each) => each.ink >= SOME_INK);
  const base = { crossed, scores };
  if (inked.length === 0) {
    return crossed.length > 0 ? { ...base, status: 'unclear', picked: [], why: 'only crosses' } : { ...base, status: 'blank', picked: [], why: 'no pencil near any choice' };
  }
  if (many) {
    const half = live.filter((each) => each.ring >= PART_RINGED && each.ring < RINGED && each.ink >= SOME_INK);
    if (ringed.length > 0 && half.length === 0) return { ...base, status: 'read', picked: ringed.map((each) => each.index), why: 'circled' };
    return { ...base, status: 'unclear', picked: ringed.map((each) => each.index), why: 'marks that are not clear circles' };
  }
  const byMark = [...inked].sort((a, b) => b.ring * 100 + b.ink - (a.ring * 100 + a.ink));
  const top = byMark[0];
  const next = byMark[1];
  if (!top) return { ...base, status: 'blank', picked: [], why: 'no pencil near any choice' };
  if (ringed.length === 1 && ringed[0]) {
    const one = ringed[0];
    // A scribble or a tick on another choice does not unseat a clear circle; a second half-made circle does.
    const rival = inked.find((each) => each.index !== one.index && each.ring >= PART_RINGED);
    if (!rival) return { ...base, status: 'read', picked: [one.index], why: 'circled' };
    return { ...base, status: 'unclear', picked: [], why: 'a circle, and a mark on another choice' };
  }
  if (ringed.length > 1) return { ...base, status: 'unclear', picked: [], why: 'more than one circled' };
  // No full ring: a part ring or a clear mark on one choice alone still says which, but only when the pencil keeps
  // to that choice. A scribble that runs over two choices says nothing.
  const spills = live.some((each) => each.index !== top.index && each.beside >= CLEAR_INK);
  if (spills) return { ...base, status: 'unclear', picked: [], why: 'pencil over more than one choice' };
  if (top.ink >= CLEAR_INK && top.ring >= PART_RINGED && (!next || (next.ring < 0.3 && next.ink < top.ink * 0.35))) return { ...base, status: 'read', picked: [top.index], why: 'circled, not closed' };
  if (top.ink >= CLEAR_INK * 1.5 && !next) return { ...base, status: 'read', picked: [top.index], why: 'marked, not circled' };
  return { ...base, status: 'unclear', picked: [], why: next ? 'marks on more than one choice' : 'a mark too small to be sure' };
}
