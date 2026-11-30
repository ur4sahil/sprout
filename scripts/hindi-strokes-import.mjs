// Makes src/content/data/hindi/strokes.ts (plan section 22: Devanagari strokes in the app's own stroke format,
// headline last) from the open Jayasree stroke data for Hindi, npm `@jayasree-stroke/hi` 1.0.1:
// "Jayasree" by Sachin Nandakumar and contributors, https://github.com/sachn1/jayasree, CC BY-SA 4.0, hand-traced
// single-line strokes fitted to Noto Sans Devanagari (SIL OFL 1.1). The package is NOT a dependency of the app:
// download it somewhere outside the repo and name its two files.
//
//   npm pack @jayasree-stroke/hi   (then unpack the .tgz)
//   node scripts/hindi-strokes-import.mjs <stroke-data.json> <glyph-data.json> [--outlines <out.json>]
//
// What this does to the source data:
//   - moves each glyph from font units into the app's box (headline at y = 55, base line at y = 155);
//   - snaps stroke ends that touch the headline or stand on the base line onto those lines;
//   - applies the corrections in FIXES (checked by eye against the font's outlines, see
//     scripts/hindi-strokes-sheet.ts): strokes that went back over themselves are split, a few are re-ordered,
//     and the glyphs the source does not hold as one letter (त्र, श्र) are written here;
//   - adds the headline (shirorekha) as the LAST stroke of every letter, over the stretch the font draws it;
//   - gives the vowel signs a dotted circle and a dotted headline to hang from (`guide`).
// --outlines also writes the font's own outlines, moved the same way, for the review sheet to draw underneath.
// The outlines are never bundled.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [strokeFile, glyphFile, ...rest] = process.argv.slice(2);
if (!strokeFile || !glyphFile) {
  console.error('usage: node scripts/hindi-strokes-import.mjs <stroke-data.json> <glyph-data.json> [--outlines <out.json>]');
  process.exit(1);
}
const outlinesOut = rest[0] === '--outlines' ? rest[1] : null;
const strokeData = JSON.parse(readFileSync(strokeFile, 'utf8'));
const glyphData = JSON.parse(readFileSync(glyphFile, 'utf8'));

// ---- the glyphs the app holds, in teaching order ----
const VOWELS = ['अ', 'आ', 'इ', 'ई', 'उ', 'ऊ', 'ऋ', 'ए', 'ऐ', 'ओ', 'औ', 'अं', 'अः'];
const CONSONANTS = [...'कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसह'];
const CONJUNCTS = ['क्ष', 'त्र', 'ज्ञ', 'श्र'];
const NUKTA = ['ड़', 'ढ़'].map((each) => each.normalize('NFC'));
const MATRAS = [...'ािीुूृेैोौंँः'];
const DIGITS = [...'०१२३४५६७८९'];
// The source holds ड़ and ढ़ under their single code points.
const SOURCE_KEY = { [NUKTA[0]]: 'ड़', [NUKTA[1]]: 'ढ़' };

// ---- the box ----
// Font units: the headline's middle is at y = -586.5 and pen strokes stand at about y = -35 (half a stem above
// the font's base line). They become HEADLINE and BASE, 100 apart, the height of a Latin capital.
const HEADLINE = 55;
const BASE = 155;
const HEIGHT = 215;
const FONT_HEADLINE = -586.5;
const FONT_STAND = -35;
const SCALE = (BASE - HEADLINE) / (FONT_STAND - FONT_HEADLINE);
const MARGIN = 2;
const SNAP = 4;

const r1 = (value) => Math.round(value * 10) / 10;

// ---- paths ----
// A stroke as [command, ...numbers] pieces, absolute M, L and C only.
function parse(d) {
  const tokens = d.trim().split(/[\s,]+/);
  const out = [];
  let i = 0;
  while (i < tokens.length) {
    const command = tokens[i];
    const arity = { M: 2, L: 2, C: 6 }[command];
    if (!arity) throw new Error(`cannot read stroke: ${d}`);
    out.push([command, ...tokens.slice(i + 1, i + 1 + arity).map(Number)]);
    i += 1 + arity;
  }
  return out;
}
const write = (pieces) => pieces.map(([command, ...values]) => `${command} ${values.map(r1).join(' ')}`).join(' ');

// The same stroke drawn the other way.
function reverse(d) {
  const pieces = parse(d);
  const ends = pieces.map((piece) => piece.slice(-2));
  const out = [['M', ...ends[ends.length - 1]]];
  for (let i = pieces.length - 1; i > 0; i -= 1) {
    const [command, ...values] = pieces[i];
    if (command === 'L') out.push(['L', ...ends[i - 1]]);
    else out.push(['C', values[2], values[3], values[0], values[1], ...ends[i - 1]]);
  }
  return write(out);
}

// Pieces `from` to `to` of a stroke (piece 0 is its M; a slice starts where piece `from - 1` ended).
function part(d, from, to) {
  const pieces = parse(d);
  const start = pieces[from - 1].slice(-2);
  return write([['M', ...start], ...pieces.slice(from, to === undefined ? undefined : to + 1)]);
}

// One stroke after another as a single pencil line (the second must start where the first ends, or a short
// straight line joins them).
function join(...strokes) {
  const out = parse(strokes[0]);
  for (const next of strokes.slice(1)) {
    const [, x, y] = parse(next)[0];
    const [lx, ly] = out[out.length - 1].slice(-2);
    if (Math.hypot(x - lx, y - ly) > 1) out.push(['L', x, y]);
    out.push(...parse(next).slice(1));
  }
  return write(out);
}

// A stroke cut in two where piece `index` (a curve) crosses the upright line at `x`.
function cutAtX(d, index, x) {
  const pieces = parse(d);
  const [x0, y0] = pieces[index - 1].slice(-2);
  const [, x1, y1, x2, y2, x3, y3] = pieces[index];
  const at = (t, a, b, c, e) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * e;
  let low = 0;
  let high = 1;
  const rising = x3 > x0;
  for (let i = 0; i < 40; i += 1) {
    const mid = (low + high) / 2;
    if (at(mid, x0, x1, x2, x3) < x === rising) low = mid;
    else high = mid;
  }
  const t = (low + high) / 2;
  const mix = (a, b) => a + (b - a) * t;
  const [ax, ay, bx, by, cx, cy] = [mix(x0, x1), mix(y0, y1), mix(x1, x2), mix(y1, y2), mix(x2, x3), mix(y2, y3)];
  const [dx, dy, ex, ey] = [mix(ax, bx), mix(ay, by), mix(bx, cx), mix(by, cy)];
  const [fx, fy] = [mix(dx, ex), mix(dy, ey)];
  return [write([...pieces.slice(0, index), ['C', ax, ay, dx, dy, fx, fy]]), write([['M', fx, fy], ['C', ex, ey, cx, cy, x3, y3], ...pieces.slice(index + 1)])];
}

const FONT_TOP = -574;
// The upright line (danda) at x, from the headline down.
const stem = (x, bottom) => `M ${x} ${FONT_TOP} L ${x} ${bottom}`;
const endOf = (d) => parse(d).pop().slice(-2);

// ---- corrections, in font units, each checked by eye on the review sheet ----
// A function takes the source's strokes for the glyph and gives the strokes to keep, in writing order.

// अ and its family: the source draws the little bar, runs up the upright line and comes down it again in one
// stroke. Here the bar stops at the line, and the line is its own stroke from the top.
const barThenStem = (d) => {
  const [x, bottom] = endOf(d);
  const bar = parse(part(d, 1, 1));
  const [, y] = bar[bar.length - 1].slice(-2);
  return [write([...bar, ['L', x, y - 32]]), stem(x, bottom)];
};
const likeA = ([shape, bar, ...others]) => [shape, ...barThenStem(bar), ...others];

const FIXES = {
  अ: likeA,
  आ: likeA,
  ओ: likeA,
  औ: likeA,
  अं: likeA,
  अः: likeA,
  // The short neck and the body are one pencil line, as they already are in ट, ठ, ड, ढ and द.
  इ: (s) => [join(s[0], s[1])],
  ई: (s) => [join(s[0], s[1]), s[2]],
  // ह: the neck, the top curve and on down the left side to the tail are one pencil line; then the hump, from
  // where it leaves that line round to its curled end (the source draws the hump backwards, from its end).
  ह: (s) => [join(s[0], s[1], cutAtX(s[2], 5, 165)[1]), reverse(part(s[2], 1, 4))],
  // ऋ: the wave on the left, the slanting line, the upright line, then the curl on the right.
  ऋ: (s) => [part(s[2], 1, 2), s[1], s[0], part(s[2], 3)],
  // क and फ: the source crosses the upright line in one stroke. Left part, the line, then the hook on the right.
  क: (s) => {
    const [left, right] = cutAtX(s[1], 5, 414);
    return [left, s[0], right];
  },
  फ: (s) => {
    const [left, right] = cutAtX(s[0], 3, 413);
    return [left, s[1], right];
  },
  // ख, घ, च: the source runs up the upright line and back down it. The body stops where it meets the line.
  ख: (s) => [s[0], part(s[1], 1, 6), stem(694, -40)],
  घ: (s) => [part(s[0], 1, 9), stem(468, -17)],
  च: (s) => [join(s[0], part(s[1], 1, 5)), stem(506, -39)],
  // ज: the bar and the curve under it are one pencil line.
  ज: (s) => [join(s[1], s[2]), s[0]],
  // ल: written from the left: the big curve up from its foot, the small curve into the line, then the line.
  ल: (s) => [reverse(s[2]), reverse(s[1]), stem(546, -29)],
  // ष: the source has a stray tick at the top; the slanting line comes before the upright one.
  ष: (s) => [s[0], s[3], s[1]],
  // ो and ौ: the upright line first, as in ा, then the marks above it (the source draws the marks first).
  'ो': (s) => [s[1], s[0]],
  'ौ': (s) => [s[2], s[0], s[1]],
  // १ is one pencil line.
  '१': (s) => [join(s[0], s[1])],
  // Not in the source as one letter: written here against the font's outline.
  'त्र': () => ['M 41 -380 C 85 -402 130 -418 180 -418 C 262 -418 325 -345 392 -264', 'M 389 -266 L 80 -105', stem(422.5, -30)],
  'श्र': () => [
    'M 41 -250 C 130 -288 215 -322 285 -360 C 345 -393 381 -440 381 -500 C 381 -565 335 -599 265 -599 C 195 -599 146 -562 146 -500 C 146 -440 190 -390 255 -350 C 330 -306 440 -284 537 -276',
    'M 528 -264 L 197 -68',
    stem(577.5, -30),
  ],
};
// Letters whose order above is final: the rule below leaves them alone.
const ORDER_SET = new Set(['ऋ']);

// School order: the parts of a letter that lie to the left of its upright line are written before the line
// (the source writes the line first when a part starts from it). Parts to its right, and dots, come after.
function bodyBeforeStem(strokes) {
  const at = strokes.findIndex((d) => {
    const pieces = parse(d);
    return pieces.length === 2 && pieces[1][0] === 'L' && Math.abs(pieces[0][1] - pieces[1][1]) < 3 && pieces[0][2] < -560 && pieces[1][2] > -60;
  });
  if (at < 0) return strokes;
  const x = parse(strokes[at])[0][1];
  const isLeft = (d) => !isDot(parse(d)) && parse(d).every((piece) => piece.slice(1).every((value, i) => i % 2 === 1 || value <= x + 12));
  // Only left-hand parts written after the line move, to just before it: everything else keeps its place.
  const after = strokes.slice(at + 1);
  return [...strokes.slice(0, at), ...after.filter(isLeft), strokes[at], ...after.filter((d) => !isLeft(d))];
}

function sourceStrokes(key, kind) {
  const entry = strokeData[SOURCE_KEY[key] ?? key];
  const strokes = entry ? entry.strokes.map((stroke) => stroke.d) : [];
  const fix = FIXES[key];
  const fixed = fix ? fix(strokes) : strokes;
  if (fixed.length === 0) throw new Error(`no strokes for ${key}`);
  return kind !== 'letter' || ORDER_SET.has(key) ? fixed : bodyBeforeStem(fixed);
}

const isDot = (pieces) => {
  const [, x, y] = pieces[0];
  return pieces.every((piece) => {
    for (let i = 1; i < piece.length; i += 2) if (Math.hypot(piece[i] - x, piece[i + 1] - y) > 12) return false;
    return true;
  });
};

function build(key, kind) {
  const cluster = glyphData.clusters[SOURCE_KEY[key] ?? key];
  if (!cluster) throw new Error(`no outline for ${key}`);
  const mapY = (y) => BASE + SCALE * (y - FONT_STAND);
  // Strokes in box units, x still measured from the font's origin.
  let strokes = sourceStrokes(key, kind).map((d) => {
    const pieces = parse(d).map(([command, ...values]) => [command, ...values.map((value, i) => (i % 2 === 0 ? value * SCALE : mapY(value)))]);
    if (isDot(pieces)) {
      // A dot is a very short stroke straight down, as in the Latin letters.
      const [, x, y] = pieces[0];
      return [
        ['M', x, y - 1],
        ['L', x, y + 1],
      ];
    }
    // Ends that touch the headline or stand on the base line go exactly onto them.
    const snap = (piece, first) => {
      const at = piece.length - 2;
      for (const line of [HEADLINE, BASE]) {
        if (Math.abs(piece[at + 1] - line) < SNAP) {
          const move = line - piece[at + 1];
          piece[at + 1] = line;
          if (piece[0] === 'C' && !first) piece[at - 1] += move;
        }
      }
    };
    snap(pieces[0], true);
    if (pieces[1]?.[0] === 'C' && pieces[0][2] === HEADLINE) pieces[1][2] = Math.max(pieces[1][2], HEADLINE);
    snap(pieces[pieces.length - 1], false);
    return pieces;
  });
  const xs = strokes.flatMap((pieces) => pieces.flatMap((piece) => piece.slice(1).filter((_, i) => i % 2 === 0)));
  const ranges = kind === 'letter' ? (glyphData.shirorekha.inkRanges[SOURCE_KEY[key] ?? key] ?? [[0, cluster.advance]]) : [];
  const left = Math.min(0, ...xs.map((x) => x - 3));
  const shift = MARGIN - left;
  const width = Math.ceil(Math.max(cluster.advance * SCALE, ...xs.map((x) => x + 3)) + shift + MARGIN);
  strokes = strokes.map((pieces) => pieces.map(([command, ...values]) => [command, ...values.map((value, i) => (i % 2 === 0 ? value + shift : value))]));
  const out = strokes.map(write);
  // Stretches of headline that touch are one line (अः: over the letter and on over its two dots).
  const merged = [];
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = merged[merged.length - 1];
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  for (const [from, to] of merged) {
    const a = Math.max(MARGIN, from * SCALE + shift);
    const b = Math.min(width - MARGIN, to * SCALE + shift);
    out.push(write([['M', a, HEADLINE], ['L', b, HEADLINE]]));
  }
  const glyph = { width, strokes: out };
  if (kind === 'sign') {
    // The dotted circle the font shows a sign on (it sits after ि, which is written before its letter), and
    // the headline the sign hangs from or sits on.
    const circleX = (key === 'ि' ? 259 : 0) + 255;
    const cx = circleX * SCALE + shift;
    const cy = mapY(-311);
    const radius = 190 * SCALE;
    const k = 0.5523 * radius;
    glyph.guide = [
      write([
        ['M', cx + radius, cy],
        ['C', cx + radius, cy + k, cx + k, cy + radius, cx, cy + radius],
        ['C', cx - k, cy + radius, cx - radius, cy + k, cx - radius, cy],
        ['C', cx - radius, cy - k, cx - k, cy - radius, cx, cy - radius],
        ['C', cx + k, cy - radius, cx + radius, cy - k, cx + radius, cy],
      ]),
      write([['M', MARGIN, HEADLINE], ['L', width - MARGIN, HEADLINE]]),
    ];
  }
  // The font's outline, moved the same way, for the review sheet.
  const outline = cluster.glyphs.map((each) => {
    const tokens = each.d.match(/[A-Za-z]|-?\d+\.?\d*/g) ?? [];
    let command = '';
    let index = 0;
    return tokens
      .map((token) => {
        if (/[A-Za-z]/.test(token)) {
          command = token;
          index = 0;
          return token;
        }
        const value = Number(token);
        const isX = command === 'H' ? true : command === 'V' ? false : index % 2 === 0;
        index += 1;
        return String(r1(isX ? (value + each.x) * SCALE + shift : mapY(value + each.y)));
      })
      .join(' ');
  });
  return { glyph, outline };
}

const groups = [
  ['HINDI_VOWELS', VOWELS, 'letter', 'The standalone vowels, with अं and अः'],
  ['HINDI_CONSONANTS', CONSONANTS, 'letter', 'The 33 consonants, क to ह'],
  ['HINDI_CONJUNCTS', CONJUNCTS, 'letter', 'The four joined letters taught as letters'],
  ['HINDI_NUKTA', NUKTA, 'letter', 'The two letters with a dot below'],
  ['HINDI_MATRAS', MATRAS, 'sign', 'The vowel signs and ं ँ ः, each drawn on a dotted circle'],
  ['HINDI_DIGITS', DIGITS, 'digit', 'The digits ० to ९'],
];

const built = {};
const outlines = {};
for (const [, keys, kind] of groups) {
  for (const key of keys) {
    const { glyph, outline } = build(key, kind);
    built[key] = glyph;
    outlines[key] = outline;
  }
}

const quote = (text) => `'${text}'`;
const lines = [];
lines.push(`// MADE BY scripts/hindi-strokes-import.mjs. Do not edit by hand: change the corrections in that script and run it again.
//
// How each Devanagari letter, vowel sign and digit is written by hand (plan section 22): single-line strokes in
// the order a child writes them, the headline (shirorekha) LAST, in the same format as the Latin letters in
// ../letterStrokes.ts (each stroke absolute M, L and C, starting with M where the pencil goes down).
//
// The strokes come from "Jayasree" by Sachin Nandakumar and contributors (https://github.com/sachn1/jayasree),
// licensed CC BY-SA 4.0, fitted to Noto Sans Devanagari (SIL OFL 1.1), and were changed for this app. This
// file is therefore also under CC BY-SA 4.0. See LICENSE-strokes.txt beside it.
//
// Every glyph sits in a box \`width\` wide and HINDI_GLYPH_HEIGHT tall. Devanagari hangs from its headline: the
// headline is at y = HINDI_HEADLINE and letters stand on y = HINDI_BASE, 100 below it. Signs written above the
// headline (ि ी े ै ो ौ ं ँ) use the room above, down to y = 0; signs written below (ु ू ृ) and the dot of ड़ and ढ़
// use the room under the base line. A vowel sign has no headline of its own: its \`guide\` is the dotted circle
// standing for the letter it joins, and the headline it hangs from, drawn dotted and never traced. Digits have
// no headline.
import type { Glyph } from '../letterStrokes';

export interface HindiGlyph extends Glyph {
  guide?: readonly string[];
}

export const HINDI_GLYPH_HEIGHT = ${HEIGHT};
export const HINDI_HEADLINE = ${HEADLINE};
export const HINDI_BASE = ${BASE};
// Space between two glyphs on a writing row, in the same units.
export const HINDI_GLYPH_GAP = 40;
`);
for (const [name, keys, , note] of groups) {
  lines.push(`// ${note}.`);
  lines.push(`export const ${name}: readonly string[] = [${keys.map(quote).join(', ')}];`);
}
lines.push(`
// The letters whose last stroke is the headline: everything but the vowel signs and the digits.
export const HINDI_LETTERS: readonly string[] = [...HINDI_VOWELS, ...HINDI_CONSONANTS, ...HINDI_CONJUNCTS, ...HINDI_NUKTA];
`);
lines.push('export const HINDI_STROKES: Readonly<Record<string, HindiGlyph>> = {');
for (const [name, keys] of groups) {
  lines.push(`  // ---- ${name} ----`);
  for (const key of keys) {
    const glyph = built[key];
    lines.push(`  ${quote(key)}: {`);
    lines.push(`    width: ${glyph.width},`);
    lines.push(`    strokes: [`);
    for (const stroke of glyph.strokes) lines.push(`      ${quote(stroke)},`);
    lines.push(`    ],`);
    if (glyph.guide) {
      lines.push(`    guide: [`);
      for (const stroke of glyph.guide) lines.push(`      ${quote(stroke)},`);
      lines.push(`    ],`);
    }
    lines.push(`  },`);
  }
}
lines.push('};');
lines.push(`
// The strokes for a letter, sign or digit however it was typed (ड़ may arrive as one code point or two).
export function hindiGlyph(text: string): HindiGlyph | undefined {
  return HINDI_STROKES[text.normalize('NFC')];
}
`);

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(root, 'src/content/data/hindi/strokes.ts');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, lines.join('\n'));
console.log(`wrote ${target}: ${Object.keys(built).length} glyphs`);
if (outlinesOut) {
  writeFileSync(outlinesOut, JSON.stringify(outlines));
  console.log(`wrote ${outlinesOut}`);
}
