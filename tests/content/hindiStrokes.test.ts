// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  HINDI_BASE,
  HINDI_CONJUNCTS,
  HINDI_CONSONANTS,
  HINDI_DIGITS,
  HINDI_GLYPH_HEIGHT,
  HINDI_HEADLINE,
  HINDI_LETTERS,
  HINDI_MATRAS,
  HINDI_NUKTA,
  HINDI_STROKES,
  HINDI_VOWELS,
  hindiGlyph,
} from '../../src/content/data/hindi/strokes';
import { isDot, parseStroke, pointsAlong, startOf } from '../../src/visuals/strokePath';

// Written out here, not read from the data, so a glyph dropped from the data fails the test.
const VOWELS = ['अ', 'आ', 'इ', 'ई', 'उ', 'ऊ', 'ऋ', 'ए', 'ऐ', 'ओ', 'औ', 'अं', 'अः'];
const CONSONANTS = [...'कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसह'];
const CONJUNCTS = ['क्ष', 'त्र', 'ज्ञ', 'श्र'];
const NUKTA = ['ड़', 'ढ़'];
const MATRAS = [...'ािीुूृेैोौंँः'];
const DIGITS = [...'०१२३४५६७८९'];
const LETTERS = [...VOWELS, ...CONSONANTS, ...CONJUNCTS, ...NUKTA];
const NO_HEADLINE = [...MATRAS, ...DIGITS];
const ALL = [...LETTERS, ...NO_HEADLINE];
const SLACK = 0.05;

const strokesOf = (key: string): readonly string[] => HINDI_STROKES[key]?.strokes ?? [];
const isHeadline = (stroke: string): boolean => {
  const pieces = parseStroke(stroke) ?? [];
  const [piece] = pieces;
  const end = piece?.points[0];
  return pieces.length === 1 && piece?.kind === 'L' && piece.from[1] === HINDI_HEADLINE && end?.[1] === HINDI_HEADLINE && end[0] - piece.from[0] > 20;
};

// The Devanagari strokes for tracing on screen and on paper (plan section 22): the app's own lines, never a font.
describe('the Hindi strokes', () => {
  it('every vowel, consonant, joined letter, vowel sign and digit has strokes, and nothing else is there', () => {
    expect(VOWELS).toHaveLength(13);
    expect(CONSONANTS).toHaveLength(33);
    for (const key of ALL) expect(strokesOf(key).length, key).toBeGreaterThan(0);
    expect(Object.keys(HINDI_STROKES).sort()).toEqual([...ALL].sort());
    expect(new Set(ALL).size).toBe(75);
    expect([HINDI_VOWELS, HINDI_CONSONANTS, HINDI_CONJUNCTS, HINDI_NUKTA, HINDI_MATRAS, HINDI_DIGITS]).toEqual([VOWELS, CONSONANTS, CONJUNCTS, NUKTA, MATRAS, DIGITS]);
    expect(HINDI_LETTERS).toEqual(LETTERS);
  });

  it('finds ड़ and ढ़ however they were typed: one code point or the letter and its dot', () => {
    expect(hindiGlyph('ड़')).toBe(HINDI_STROKES['ड़']);
    expect(hindiGlyph('ढ़')).toBe(hindiGlyph('ढ़'));
    expect(hindiGlyph('क')).toBe(HINDI_STROKES['क']);
    expect(hindiGlyph('a')).toBeUndefined();
  });

  it('every stroke, and every guide line, is a path this app can read: one M, then straight lines and curves', () => {
    for (const [key, glyph] of Object.entries(HINDI_STROKES)) {
      for (const stroke of [...glyph.strokes, ...(glyph.guide ?? [])]) expect(parseStroke(stroke), `${key}: ${stroke}`).not.toBeNull();
    }
  });

  it('no stroke is empty: each is a dot or a line with some length, and no two strokes of a glyph are the same', () => {
    for (const [key, glyph] of Object.entries(HINDI_STROKES)) {
      for (const stroke of glyph.strokes) {
        const points = pointsAlong(stroke, 20);
        let length = 0;
        for (let i = 1; i < points.length; i += 1) length += Math.hypot((points[i]?.[0] ?? 0) - (points[i - 1]?.[0] ?? 0), (points[i]?.[1] ?? 0) - (points[i - 1]?.[1] ?? 0));
        if (isDot(stroke)) expect(length, `${key} dot`).toBeGreaterThan(1);
        else expect(length, `${key}: ${stroke}`).toBeGreaterThan(12);
      }
      expect(new Set(glyph.strokes).size, key).toBe(glyph.strokes.length);
    }
  });

  it('every stroke and guide stays inside its box, at every point along it', () => {
    for (const [key, glyph] of Object.entries(HINDI_STROKES)) {
      expect(glyph.width, key).toBeGreaterThan(40);
      expect(glyph.width, key).toBeLessThanOrEqual(200);
      for (const stroke of [...glyph.strokes, ...(glyph.guide ?? [])]) {
        for (const [x, y] of pointsAlong(stroke, 40)) {
          expect(x, `${key} x`).toBeGreaterThanOrEqual(-SLACK);
          expect(x, `${key} x`).toBeLessThanOrEqual(glyph.width + SLACK);
          expect(y, `${key} y`).toBeGreaterThanOrEqual(-SLACK);
          expect(y, `${key} y`).toBeLessThanOrEqual(HINDI_GLYPH_HEIGHT + SLACK);
        }
      }
    }
  });

  it('the last stroke of every letter is the headline: one straight line, left to right, at the headline', () => {
    for (const key of LETTERS) {
      const strokes = strokesOf(key);
      const last = strokes[strokes.length - 1] ?? '';
      expect(isHeadline(last), `${key}: ${last}`).toBe(true);
      const start = startOf(last);
      expect([start.dx, start.dy], key).toEqual([1, 0]);
      // And only the last: the headline is one line, written once.
      expect(strokes.slice(0, -1).filter(isHeadline), key).toEqual([]);
    }
  });

  it('the headline covers the letter, except over the open tops of अ, थ, ध, भ, श and their family', () => {
    const open = new Set(['अ', 'आ', 'ओ', 'औ', 'अं', 'अः', 'थ', 'ध', 'भ', 'श', 'क्ष', 'श्र']);
    for (const key of LETTERS) {
      const glyph = HINDI_STROKES[key];
      const last = glyph?.strokes[glyph.strokes.length - 1] ?? '';
      const from = startOf(last).x;
      const to = pointsAlong(last, 1)[1]?.[0] ?? 0;
      // (ढ and ढ़ bulge a little past the end of their headline, as they do in print.)
      expect(to, key).toBeGreaterThan((glyph?.width ?? 0) - 12);
      if (open.has(key)) expect(from, key).toBeGreaterThan(40);
      else expect(from, key).toBeLessThan(8);
    }
  });

  it('vowel signs and digits have no headline stroke; a vowel sign has its dotted circle and headline as a guide', () => {
    for (const key of NO_HEADLINE) expect(strokesOf(key).filter(isHeadline), key).toEqual([]);
    for (const key of MATRAS) {
      const guide = HINDI_STROKES[key]?.guide ?? [];
      expect(guide, key).toHaveLength(2);
      expect(isHeadline(guide[1] ?? ''), key).toBe(true);
    }
    for (const key of [...LETTERS, ...DIGITS]) expect(HINDI_STROKES[key]?.guide, key).toBeUndefined();
  });

  it('letters hang from the headline and stand on the base line; signs sit above or below; digits sit between', () => {
    const extent = (key: string, skipLast = false) => {
      const strokes = skipLast ? strokesOf(key).slice(0, -1) : strokesOf(key);
      const ys = strokes.flatMap((stroke) => pointsAlong(stroke, 40).map(([, y]) => y));
      return { top: Math.min(...ys), bottom: Math.max(...ys) };
    };
    expect(HINDI_BASE - HINDI_HEADLINE).toBe(100);
    for (const key of [...CONSONANTS, 'अ', 'आ', 'इ', 'उ', 'ऊ', 'ऋ', 'ए']) {
      const { top, bottom } = extent(key, true);
      expect(top, key).toBeGreaterThanOrEqual(HINDI_HEADLINE - 4);
      expect(top, key).toBeLessThan(HINDI_HEADLINE + 30);
      expect(bottom, key).toBeGreaterThan(HINDI_BASE - 12);
    }
    // Reaching above the headline: ई ऐ ओ औ अं and the signs written on top.
    for (const key of ['ई', 'ऐ', 'ओ', 'औ', 'अं', 'ि', 'ी', 'े', 'ै', 'ो', 'ौ', 'ं', 'ँ']) expect(extent(key).top, key).toBeLessThan(HINDI_HEADLINE - 20);
    // Hanging under the base line: the signs written below, and the dot of ड़ and ढ़.
    for (const key of ['ु', 'ू', 'ृ', ...NUKTA]) expect(extent(key).bottom, key).toBeGreaterThan(HINDI_BASE + 20);
    for (const key of ['ु', 'ू', 'ृ']) expect(extent(key).top, key).toBeGreaterThan(HINDI_BASE);
    for (const key of DIGITS) {
      const { top, bottom } = extent(key);
      expect(top, key).toBeGreaterThan(HINDI_HEADLINE - 6);
      expect(bottom, key).toBeGreaterThan(HINDI_BASE - 30);
    }
  });

  it('stroke counts are sane: a letter 2 to 7 with its headline, a sign or digit 1 to 3', () => {
    for (const key of LETTERS) {
      expect(strokesOf(key).length, key).toBeGreaterThanOrEqual(2);
      expect(strokesOf(key).length, key).toBeLessThanOrEqual(7);
    }
    for (const key of NO_HEADLINE) expect(strokesOf(key).length, key).toBeLessThanOrEqual(3);
    // A few known ones: क is its loop, its line, its hook and the headline; र is one line and the headline.
    expect(strokesOf('क')).toHaveLength(4);
    expect(strokesOf('र')).toHaveLength(2);
    expect(strokesOf('ा')).toHaveLength(1);
  });

  it('only real dots are dots: the bindu, the two dots of the visarga, ङ, and the dot under ड़ and ढ़', () => {
    const dots = Object.fromEntries(Object.entries(HINDI_STROKES).map(([key, glyph]) => [key, glyph.strokes.filter(isDot).length] as const).filter(([, count]) => count > 0));
    expect(dots).toEqual({ 'अं': 1, 'अः': 2, 'ङ': 1, 'ड़': 1, 'ढ़': 1, 'ं': 1, 'ँ': 1, 'ः': 2 });
  });

  it('writes in school order: the upright line comes after the parts to its left and before the headline', () => {
    const upright = (stroke: string): number | null => {
      const pieces = parseStroke(stroke) ?? [];
      const [piece] = pieces;
      const end = piece?.points[0];
      if (pieces.length !== 1 || piece?.kind !== 'L' || !end) return null;
      return Math.abs(piece.from[0] - end[0]) < 1 && piece.from[1] === HINDI_HEADLINE && end[1] - piece.from[1] > 90 ? end[0] : null;
    };
    let checked = 0;
    for (const key of [...CONSONANTS, ...CONJUNCTS]) {
      const strokes = strokesOf(key);
      const at = strokes.findIndex((stroke) => upright(stroke) !== null);
      if (at < 0) continue;
      checked += 1;
      const x = upright(strokes[at] ?? '') ?? 0;
      // Every later stroke but the headline has something to the right of the line (a hook, as in क and फ).
      for (const stroke of strokes.slice(at + 1, -1)) {
        expect(Math.max(...pointsAlong(stroke, 20).map(([px]) => px)), key).toBeGreaterThan(x + 2);
      }
      // The line is drawn from the headline down.
      expect(startOf(strokes[at] ?? '').dy, key).toBeCloseTo(1, 5);
    }
    expect(checked).toBeGreaterThan(20);
    // The first letters taught (क ब स म प न ल): the body, then the line.
    for (const key of ['ब', 'स', 'म', 'प', 'न', 'ल']) {
      const strokes = strokesOf(key);
      expect(upright(strokes[strokes.length - 2] ?? ''), key).not.toBeNull();
    }
    expect(strokesOf('क').map((stroke) => upright(stroke) !== null)).toEqual([false, true, false, false]);
  });
});
