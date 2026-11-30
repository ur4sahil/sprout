// Judging a finger's line against one stroke of a letter (plan section 22, tracing): pure geometry, no screen.
// Everything is in the stroke's own units (the glyph box of src/content/data/letterStrokes.ts and
// src/content/data/hindi/strokes.ts, where a letter is 100 tall), so the rules mean the same on every screen.
//
// A traced stroke is accepted when the finger went down near the stroke's start, stayed close to the stroke,
// and followed it in its own direction far enough along. Following is measured in order: the finger's place
// on the stroke may only move forward a little at a time, so tracing backwards, or hopping to the far side of
// a loop, makes no progress. A dot is accepted by a touch on it.
import type { Point } from './strokePath';
import { isDot, pointsAlong, startOf } from './strokePath';

export interface TraceRules {
  startRadius: number; // how near the start dot the finger must go down
  tolerance: number; // how far from the stroke still counts as on it
  cover: number; // the share of the stroke's length that must be followed, 0 to 1
  within: number; // the share of the finger's line that must be on the stroke, 0 to 1
}

// Generous, for a small child's finger: the start dot is about a fingertip wide at these sizes.
export const TRACE_RULES: TraceRules = { startRadius: 26, tolerance: 20, cover: 0.85, within: 0.8 };

const SAMPLE_STEP = 3; // the stroke is measured at points this far apart
const FINGER_STEP = 2; // a fast finger's line is filled in to points this far apart
const END_SLACK = 2; // a start this much nearer the stroke's end than its start is still its start
const LOOK_AHEAD = 30; // how far along the stroke one step of the finger may move its place

const distance = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

// A line through `points` as points no more than `step` apart.
function filled(points: readonly Point[], step: number): Point[] {
  const first = points[0];
  if (!first) return [];
  const out: Point[] = [first];
  for (let i = 1; i < points.length; i += 1) {
    const from = points[i - 1] ?? first;
    const to = points[i] ?? from;
    const pieces = Math.max(1, Math.ceil(distance(from, to) / step));
    for (let p = 1; p <= pieces; p += 1) out.push([from[0] + ((to[0] - from[0]) * p) / pieces, from[1] + ((to[1] - from[1]) * p) / pieces]);
  }
  return out;
}

// Points along a stroke about SAMPLE_STEP apart, in the order the pencil goes.
export function strokeSamples(d: string): Point[] {
  return filled(pointsAlong(d, 16), SAMPLE_STEP);
}

// The length of a stroke, in its own units.
export function strokeLength(d: string): number {
  const points = pointsAlong(d, 16);
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += distance(points[i - 1] ?? [0, 0], points[i] ?? [0, 0]);
  return total;
}

// Did the finger go down where this stroke starts: near enough to its start, and no nearer to its end? (A very
// short stroke has both ends inside the start dot's reach, so the nearer end decides which way it is written.)
export function startsNear(point: Point, d: string, rules: TraceRules = TRACE_RULES): boolean {
  const start = startOf(d);
  const points = pointsAlong(d, 1);
  const end = points[points.length - 1] ?? [start.x, start.y];
  const fromStart = distance(point, [start.x, start.y]);
  if (fromStart > rules.startRadius) return false;
  // A dot has no direction, and a ring ends where it starts.
  return isDot(d) || fromStart <= distance(point, end) + END_SLACK;
}

export interface TraceResult {
  ok: boolean;
  started: boolean; // the finger went down near the start
  covered: number; // how far along the stroke the finger followed it, in order, 0 to 1
  within: number; // the share of the finger's line that stayed on the stroke, 0 to 1
}

// How well `drawn` (the finger's points, in the stroke's units, in order) traces the stroke `d`.
export function checkTrace(drawn: readonly Point[], d: string, rules: TraceRules = TRACE_RULES): TraceResult {
  const first = drawn[0];
  if (!first) return { ok: false, started: false, covered: 0, within: 0 };
  const started = startsNear(first, d, rules);
  if (isDot(d)) {
    // A dot: a touch on it, with the finger never wandering off.
    const start = startOf(d);
    const on = drawn.filter((point) => distance(point, [start.x, start.y]) <= rules.startRadius).length / drawn.length;
    return { ok: started && on >= rules.within, started, covered: started ? 1 : 0, within: on };
  }
  const samples = strokeSamples(d);
  const last = samples.length - 1;
  const ahead = Math.max(2, Math.round(LOOK_AHEAD / SAMPLE_STEP));
  const finger = filled(drawn, FINGER_STEP);
  let place = 0; // the sample the finger has followed the stroke to
  let on = 0;
  for (const point of finger) {
    // Its place may move forward only, and only within reach: the nearest sample just ahead that it is on.
    let best = -1;
    let bestDistance = rules.tolerance;
    for (let i = place; i <= Math.min(last, place + ahead); i += 1) {
      const gap = distance(point, samples[i] ?? [0, 0]);
      if (gap <= bestDistance) {
        best = i;
        bestDistance = gap;
      }
    }
    if (started && best >= 0) place = best;
    // On the stroke at all: near the part already followed or the part just ahead.
    let near = best >= 0;
    for (let i = 0; !near && i < place; i += 1) near = distance(point, samples[i] ?? [0, 0]) <= rules.tolerance;
    if (near) on += 1;
  }
  const covered = last > 0 ? place / last : 0;
  const within = on / finger.length;
  return { ok: started && covered >= rules.cover && within >= rules.within, started, covered, within };
}
