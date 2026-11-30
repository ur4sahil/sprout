// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { BASE_LINE, GLYPH_HEIGHT, LETTER_STROKES, MIDDLE_LINE, TOP_LINE } from '../../src/content/data/letterStrokes';
import { isDot, parseStroke, pointsAlong, startOf } from '../../src/visuals/strokePath';

const CAPITALS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const SMALL = 'abcdefghijklmnopqrstuvwxyz'.split('');
const DIGITS = '0123456789'.split('');
const TAILS = new Set(['g', 'j', 'p', 'q', 'y']);
const TALL = new Set(['b', 'd', 'f', 'h', 'k', 'l', 't']);
const SLACK = 0.05;

// The hand-writing strokes for worksheets (plan section 21, W5): the app's own lines, never a font.
describe('the letter strokes', () => {
  it('every letter, capital and small, and every digit has strokes', () => {
    for (const char of [...CAPITALS, ...SMALL, ...DIGITS]) {
      expect(LETTER_STROKES[char]?.strokes.length ?? 0, char).toBeGreaterThan(0);
    }
    expect(Object.keys(LETTER_STROKES)).toHaveLength(62);
  });

  it('every stroke is a path this app can read: one M, then straight lines and curves', () => {
    for (const [char, glyph] of Object.entries(LETTER_STROKES)) {
      for (const stroke of glyph.strokes) expect(parseStroke(stroke), `${char}: ${stroke}`).not.toBeNull();
    }
    expect(parseStroke('M 0 0 A 1 1 0 0 0 2 2')).toBeNull();
    expect(parseStroke('L 0 0 L 2 2')).toBeNull();
    expect(parseStroke('M 0 0 L 2')).toBeNull();
    expect(parseStroke('M 0 0 L 1 1 M 3 3 L 4 4')).toBeNull();
  });

  it('every stroke stays inside its box, at every point along it', () => {
    for (const [char, glyph] of Object.entries(LETTER_STROKES)) {
      for (const stroke of glyph.strokes) {
        for (const [x, y] of pointsAlong(stroke, 40)) {
          expect(x, `${char} x`).toBeGreaterThanOrEqual(-SLACK);
          expect(x, `${char} x`).toBeLessThanOrEqual(glyph.width + SLACK);
          expect(y, `${char} y`).toBeGreaterThanOrEqual(-SLACK);
          expect(y, `${char} y`).toBeLessThanOrEqual(GLYPH_HEIGHT + SLACK);
        }
      }
    }
  });

  it('sits on the writing lines: capitals and digits from the top line to the base line, small letters from the middle, tails below', () => {
    const extent = (char: string) => {
      const ys = (LETTER_STROKES[char]?.strokes ?? []).flatMap((stroke) => pointsAlong(stroke, 40).map(([, y]) => y));
      return { top: Math.min(...ys), bottom: Math.max(...ys) };
    };
    for (const char of [...CAPITALS, ...DIGITS]) {
      const { top, bottom } = extent(char);
      expect(top, char).toBeLessThan(TOP_LINE + 5);
      expect(bottom, char).toBeGreaterThan(BASE_LINE - 5);
      expect(bottom, char).toBeLessThanOrEqual(BASE_LINE + SLACK);
    }
    for (const char of SMALL) {
      const { top, bottom } = extent(char);
      if (TALL.has(char)) expect(top, char).toBeLessThan(MIDDLE_LINE - 20);
      else if (char === 'i' || char === 'j') expect(top, char).toBeLessThan(MIDDLE_LINE);
      else expect(top, char).toBeGreaterThan(MIDDLE_LINE - 5);
      if (TAILS.has(char)) expect(bottom, char).toBeGreaterThan(BASE_LINE + 30);
      else expect(bottom, char).toBeLessThanOrEqual(BASE_LINE + SLACK);
    }
  });

  it('knows where each stroke starts and which way it goes, and only the dots over i and j are dots', () => {
    const down = startOf(LETTER_STROKES.l?.strokes[0] ?? '');
    expect([down.x, down.y, down.dx, down.dy]).toEqual([6, 0, 0, 1]);
    // c is written anticlockwise from the top right: it first moves up and to the left.
    const c = startOf(LETTER_STROKES.c?.strokes[0] ?? '');
    expect(c.dx).toBeLessThan(0);
    expect(c.dy).toBeLessThan(0);
    const dots = Object.entries(LETTER_STROKES).flatMap(([char, glyph]) => glyph.strokes.filter(isDot).map(() => char));
    expect(dots.sort()).toEqual(['i', 'j']);
  });

  it('writes in school order: a line down comes first in letters like b, h, k, l and p', () => {
    for (const char of ['B', 'D', 'E', 'F', 'H', 'K', 'L', 'b', 'h', 'k', 'l', 'p']) {
      const start = startOf(LETTER_STROKES[char]?.strokes[0] ?? '');
      expect(start.dy, char).toBeCloseTo(1, 5);
    }
  });
});
