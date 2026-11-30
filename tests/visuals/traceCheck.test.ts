// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { HINDI_STROKES } from '../../src/content/data/hindi/strokes';
import { LETTER_STROKES } from '../../src/content/data/letterStrokes';
import type { Point } from '../../src/visuals/strokePath';
import { isDot, pointsAlong, startOf } from '../../src/visuals/strokePath';
import { checkTrace, startsNear, strokeLength, strokeSamples, TRACE_RULES } from '../../src/visuals/traceCheck';

// A finger following a stroke: every `every`-th point along it, each moved by `wobble(i)`.
function finger(d: string, every = 6, wobble: (i: number) => Point = () => [0, 0]): Point[] {
  return strokeSamples(d)
    .filter((_, i, all) => i % every === 0 || i === all.length - 1)
    .map(([x, y], i) => {
      const [wx, wy] = wobble(i);
      return [x + wx, y + wy];
    });
}

const LINE = 'M 10 0 L 10 100';
const ALL: [string, string][] = [...Object.entries(HINDI_STROKES), ...Object.entries(LETTER_STROKES)].flatMap(([key, glyph]) => glyph.strokes.map((stroke): [string, string] => [key, stroke]));

// The geometry behind on-screen tracing (plan section 22).
describe('judging a traced stroke', () => {
  it('measures a stroke: evenly spaced points from its start to its end, and its length', () => {
    const samples = strokeSamples(LINE);
    expect(samples[0]).toEqual([10, 0]);
    expect(samples[samples.length - 1]).toEqual([10, 100]);
    for (let i = 1; i < samples.length; i += 1) expect(Math.hypot((samples[i]?.[0] ?? 0) - (samples[i - 1]?.[0] ?? 0), (samples[i]?.[1] ?? 0) - (samples[i - 1]?.[1] ?? 0))).toBeLessThanOrEqual(3.01);
    expect(strokeLength(LINE)).toBeCloseTo(100, 5);
    expect(strokeLength(LETTER_STROKES.O?.strokes[0] ?? '')).toBeGreaterThan(250);
  });

  it('accepts a line that starts at the dot and follows the stroke to its end, even a wobbly one', () => {
    expect(checkTrace(finger(LINE), LINE)).toEqual({ ok: true, started: true, covered: 1, within: 1 });
    const wobbly = checkTrace(finger(LINE, 4, (i) => [i % 2 === 0 ? 9 : -9, 0]), LINE);
    expect(wobbly.ok).toBe(true);
    // Only two points, a fast straight swipe: the line between them is filled in.
    expect(checkTrace([[10, 2], [10, 98]], LINE).ok).toBe(true);
  });

  it('every stroke of every Hindi and Latin glyph is accepted when followed exactly, and when followed a little off', () => {
    for (const [key, stroke] of ALL) {
      const exact = checkTrace(finger(stroke, 3), stroke);
      expect(exact.ok, `${key} exact: ${stroke}`).toBe(true);
      const off = checkTrace(finger(stroke, 3, (i) => [i % 2 === 0 ? 5 : -5, i % 3 === 0 ? 4 : -4]), stroke);
      expect(off.ok, `${key} off: ${stroke}`).toBe(true);
    }
  });

  it('refuses the wrong direction: no stroke is accepted traced from its end to its start', () => {
    for (const [key, stroke] of ALL) {
      if (isDot(stroke)) continue;
      const backwards = checkTrace(finger(stroke, 3).reverse(), stroke);
      expect(backwards.ok, `${key}: ${stroke}`).toBe(false);
    }
    // A ring starts where it ends, so the start is right either way: going round the wrong way makes no progress.
    const ring = LETTER_STROKES.O?.strokes[0] ?? '';
    const wrongWay = checkTrace(finger(ring, 3).reverse(), ring);
    expect(wrongWay.started).toBe(true);
    expect(wrongWay.covered).toBeLessThan(0.3);
  });

  it('refuses a line that starts away from the start dot, however well it follows after', () => {
    const late = finger(LINE).filter(([, y]) => y > 40);
    expect(checkTrace(late, LINE)).toMatchObject({ ok: false, started: false });
    expect(startsNear([10, 0], LINE)).toBe(true);
    expect(startsNear([10 + TRACE_RULES.startRadius - 1, 0], LINE)).toBe(true);
    expect(startsNear([10 + TRACE_RULES.startRadius + 1, 0], LINE)).toBe(false);
  });

  it('refuses a line that stops early, and one that leaves the stroke', () => {
    const half = finger(LINE).filter(([, y]) => y <= 50);
    const stopped = checkTrace(half, LINE);
    expect(stopped.ok).toBe(false);
    expect(stopped.covered).toBeGreaterThan(0.4);
    expect(stopped.covered).toBeLessThan(0.6);
    // Starts well, then runs off to the side.
    const away = checkTrace([[10, 0], [10, 30], [80, 60], [90, 100]], LINE);
    expect(away.ok).toBe(false);
    expect(away.within).toBeLessThan(TRACE_RULES.within);
    // A straight cut across क's loop from its start to its end is not the loop.
    const loop = HINDI_STROKES['क']?.strokes[0] ?? '';
    const points = pointsAlong(loop, 8);
    expect(checkTrace([points[0] ?? [0, 0], points[points.length - 1] ?? [0, 0]], loop).ok).toBe(false);
  });

  it('a scribble all over the letter is not a trace', () => {
    const stroke = HINDI_STROKES['प']?.strokes[0] ?? '';
    const start = startOf(stroke);
    const scribble: Point[] = [[start.x, start.y]];
    for (let i = 0; i < 12; i += 1) scribble.push([i % 2 === 0 ? 5 : 95, 60 + i * 8]);
    expect(checkTrace(scribble, stroke).ok).toBe(false);
  });

  it('a dot is accepted by a touch on it, and by nothing else', () => {
    const dot = HINDI_STROKES['ं']?.strokes[0] ?? '';
    const { x, y } = startOf(dot);
    expect(isDot(dot)).toBe(true);
    expect(checkTrace([[x + 3, y + 4]], dot).ok).toBe(true);
    expect(checkTrace([[x, y], [x + 4, y + 2], [x + 2, y - 3]], dot).ok).toBe(true);
    expect(checkTrace([[x + 40, y]], dot).ok).toBe(false);
    expect(checkTrace([[x, y], [x + 60, y + 60], [x + 90, y + 90], [x + 120, y + 90]], dot).ok).toBe(false);
  });

  it('nothing drawn is nothing, and the rules can be made stricter', () => {
    expect(checkTrace([], LINE)).toEqual({ ok: false, started: false, covered: 0, within: 0 });
    const strict = { ...TRACE_RULES, tolerance: 4 };
    const wobble = finger(LINE, 4, (i) => [i % 2 === 0 ? 9 : -9, 0]);
    expect(checkTrace(wobble, LINE).ok).toBe(true);
    expect(checkTrace(wobble, LINE, strict).ok).toBe(false);
  });
});
