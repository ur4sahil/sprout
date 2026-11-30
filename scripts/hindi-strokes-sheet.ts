// A contact sheet of every Devanagari glyph's strokes (src/content/data/hindi/strokes.ts), for checking them
// by eye: each stroke in its own colour with its number at its start dot and a small arrow the way it goes,
// the headline and base line drawn faint, and a vowel sign's dotted guide.
//
//   npx tsx scripts/hindi-strokes-sheet.ts <out.svg> [--outlines <outlines.json>] [--group <NAME>] [--cols <n>] [--skip <n>] [--take <n>]
//
// --outlines draws the real font's outline under each glyph (the file scripts/hindi-strokes-import.mjs writes
// with its own --outlines); without it each glyph's own text is shown beside it in whatever Devanagari font
// the viewer has. --group keeps one list (HINDI_VOWELS, HINDI_CONSONANTS, ...), --skip and --take a part of it, to look closer. To make review/hindi-strokes.png
// on the Mac: `qlmanage -t -s 2400 -o <dir> <out.svg>`.
import { readFileSync, writeFileSync } from 'node:fs';
import * as data from '../src/content/data/hindi/strokes';
import { isDot, pointsAlong, startOf } from '../src/visuals/strokePath';

const args = process.argv.slice(2);
const out = args[0];
if (!out) {
  console.error('usage: npx tsx scripts/hindi-strokes-sheet.ts <out.svg> [--outlines <file>] [--group <NAME>] [--cols <n>]');
  process.exit(1);
}
const option = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const outlinesFile = option('--outlines');
const outlines: Record<string, string[]> = outlinesFile ? (JSON.parse(readFileSync(outlinesFile, 'utf8')) as Record<string, string[]>) : {};
const group = option('--group');
const cols = Number(option('--cols') ?? '10');

const GROUPS: Record<string, readonly string[]> = {
  HINDI_VOWELS: data.HINDI_VOWELS,
  HINDI_CONSONANTS: data.HINDI_CONSONANTS,
  HINDI_CONJUNCTS: data.HINDI_CONJUNCTS,
  HINDI_NUKTA: data.HINDI_NUKTA,
  HINDI_MATRAS: data.HINDI_MATRAS,
  HINDI_DIGITS: data.HINDI_DIGITS,
};
const skip = Number(option('--skip') ?? '0');
const take = Number(option('--take') ?? '1000');
const keys = (group ? (GROUPS[group] ?? []) : Object.values(GROUPS).flat()).slice(skip, skip + take);

// Review colours only: this sheet is never part of the app.
const INKS = ['#d62728', '#1f77b4', '#2ca02c', '#9467bd', '#ff7f0e', '#17becf', '#8c564b'];
const CELL_W = 250;
const CELL_H = data.HINDI_GLYPH_HEIGHT + 50;
const rows = Math.ceil(keys.length / cols);
const parts: string[] = [];
// Square, because the Mac's thumbnailer crops to a square.
const side = Math.max(cols * CELL_W, rows * CELL_H);
parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" width="${side}" height="${side}">`);
parts.push(`<rect width="100%" height="100%" fill="#ffffff"/>`);
keys.forEach((key, i) => {
  const glyph = data.HINDI_STROKES[key];
  if (!glyph) return;
  const x = (i % cols) * CELL_W;
  const y = Math.floor(i / cols) * CELL_H;
  const left = (CELL_W - glyph.width) / 2;
  parts.push(`<g transform="translate(${x} ${y})">`);
  parts.push(`<rect width="${CELL_W}" height="${CELL_H}" fill="none" stroke="#dddddd"/>`);
  parts.push(`<text x="6" y="16" font-size="13" fill="#555555">${key} (${[...key].map((c) => c.codePointAt(0)?.toString(16)).join(' ')}) ${glyph.strokes.length}</text>`);
  parts.push(`<g transform="translate(${left} 30)">`);
  parts.push(`<path d="M -20 ${data.HINDI_HEADLINE} H ${glyph.width + 20} M -20 ${data.HINDI_BASE} H ${glyph.width + 20}" stroke="#bbddff" stroke-width="1" fill="none"/>`);
  parts.push(`<rect width="${glyph.width}" height="${data.HINDI_GLYPH_HEIGHT}" fill="none" stroke="#eeeeee"/>`);
  for (const d of outlines[key] ?? []) parts.push(`<path d="${d}" fill="#d9d9d9"/>`);
  if (!outlinesFile) parts.push(`<text x="${glyph.width + 8}" y="${data.HINDI_BASE}" font-size="60" fill="#bbbbbb">${key}</text>`);
  for (const d of glyph.guide ?? []) parts.push(`<path d="${d}" fill="none" stroke="#999999" stroke-width="2" stroke-dasharray="1 6" stroke-linecap="round"/>`);
  glyph.strokes.forEach((d, s) => {
    const ink = INKS[s % INKS.length] ?? '#000000';
    const start = startOf(d);
    if (isDot(d)) parts.push(`<circle cx="${start.x}" cy="${start.y + 1}" r="5" fill="${ink}"/>`);
    else parts.push(`<path d="${d}" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`);
    // An arrow head a third of the way along, pointing the way the pencil goes.
    const points = pointsAlong(d, 12);
    const at = Math.floor(points.length / 3);
    const [ax, ay] = points[at] ?? [start.x, start.y];
    const [bx, by] = points[at + 1] ?? [ax, ay];
    const length = Math.hypot(bx - ax, by - ay);
    if (length > 0.5) {
      const ux = (bx - ax) / length;
      const uy = (by - ay) / length;
      parts.push(`<path d="M ${ax - ux * 7 - uy * 5} ${ay - uy * 7 + ux * 5} L ${ax} ${ay} L ${ax - ux * 7 + uy * 5} ${ay - uy * 7 - ux * 5}" fill="none" stroke="#000000" stroke-width="1.5"/>`);
    }
    parts.push(`<circle cx="${start.x}" cy="${start.y}" r="3.5" fill="#000000"/>`);
    parts.push(`<text x="${start.x - start.dx * 12 - 4}" y="${start.y - start.dy * 12 + 5}" font-size="14" font-weight="bold" fill="${ink}">${s + 1}</text>`);
  });
  parts.push(`</g></g>`);
});
parts.push(`</svg>`);
writeFileSync(out, parts.join('\n'));
console.log(`wrote ${out}: ${keys.length} glyphs`);
