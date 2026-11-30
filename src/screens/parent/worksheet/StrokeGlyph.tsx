import type { Glyph } from '../../../content/data/letterStrokes';
import { isDot, startOf } from '../../../visuals/strokePath';
import styles from '../Worksheet.module.css';

// One letter or digit drawn from its strokes (src/content/data/letterStrokes.ts, or the Devanagari ones in
// src/content/data/hindi/strokes.ts), at x on a writing row. A Hindi vowel sign also has a `guide`: the dotted
// circle standing for the letter it joins and the headline it hangs from, drawn in every mode and never traced.
// model: solid strokes, a start dot, an arrow the way the pencil goes and the stroke's number.
// trace: dashed strokes to go over, with a start dot on each. dots: only the first start dot, to write from.
export type GlyphMode = 'model' | 'trace' | 'dots';

// On the model, numbers sit further from the start and arrows further to its side, so they never crowd.
const NUMBER_GAP = 26;
const NUMBER_CLASH = 20;
const ARROW_SIDE = 15;
const ARROW_LENGTH = 22;
const HEAD = 6;

export default function StrokeGlyph({ glyph, x, mode }: { glyph: Glyph & { guide?: readonly string[] }; x: number; mode: GlyphMode }) {
  const starts = glyph.strokes.map((stroke) => startOf(stroke));
  const dots = glyph.strokes.map((stroke) => isDot(stroke));
  const numberAt: [number, number][] = [];
  for (const { x: sx, y: sy, dx, dy } of starts) {
    // Behind the start, against the way it goes; to one side when an earlier number is already there.
    let spot: [number, number] = [sx - dx * NUMBER_GAP, sy - dy * NUMBER_GAP];
    if (numberAt.some(([px, py]) => Math.hypot(px - spot[0], py - spot[1]) < NUMBER_CLASH)) spot = [sx + dy * NUMBER_GAP, sy - dx * NUMBER_GAP];
    numberAt.push(spot);
  }
  return (
    <g transform={`translate(${x} 0)`} data-glyph-mode={mode}>
      {(glyph.guide ?? []).map((d, i) => (
        <path key={`guide-${i}`} d={d} className={styles.glyphGuide} data-guide="" />
      ))}
      {mode !== 'dots' &&
        glyph.strokes.map((stroke, i) =>
          dots[i] ? (
            <circle key={i} cx={starts[i]?.x} cy={(starts[i]?.y ?? 0) + 1} r={mode === 'model' ? 5 : 4} className={mode === 'model' ? styles.glyphDot : styles.glyphTraceDot} data-stroke={i + 1} />
          ) : (
            <path key={i} d={stroke} className={mode === 'model' ? styles.glyphInk : styles.glyphTrace} data-stroke={i + 1} />
          ),
        )}
      {starts.map(({ x: sx, y: sy, dx, dy }, i) => {
        if (mode === 'dots' && i > 0) return null;
        const ax = sx - dy * ARROW_SIDE;
        const ay = sy + dx * ARROW_SIDE;
        const bx = ax + dx * ARROW_LENGTH;
        const by = ay + dy * ARROW_LENGTH;
        const [nx, ny] = numberAt[i] ?? [sx, sy];
        const head = `M ${bx - dx * HEAD - dy * HEAD} ${by - dy * HEAD + dx * HEAD} L ${bx} ${by} L ${bx - dx * HEAD + dy * HEAD} ${by - dy * HEAD - dx * HEAD}`;
        return (
          <g key={`start-${i}`}>
            {!(mode === 'model' && dots[i]) && <circle cx={sx} cy={sy} r={mode === 'model' ? 6 : 5} className={styles.startDot} data-start-dot={i + 1} />}
            {mode === 'model' && !dots[i] && <path d={`M ${ax} ${ay} L ${bx} ${by} ${head}`} className={styles.strokeArrow} data-arrow={i + 1} />}
            {mode === 'model' && (
              <text x={nx} y={ny + 6} textAnchor="middle" className={styles.strokeNumber}>
                {i + 1}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}
