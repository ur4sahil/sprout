import { BASE_LINE, GLYPH_GAP, GLYPH_HEIGHT, LETTER_STROKES, MIDDLE_LINE, TOP_LINE, WORD_GAP } from '../../../content/data/letterStrokes';
import styles from '../Worksheet.module.css';
import type { GlyphMode } from './StrokeGlyph';
import StrokeGlyph from './StrokeGlyph';

// A row of writing lines (top, dashed middle, base), with letters or numbers on it drawn from their strokes.
// Every row is the same width, so rows line up down the page. No pieces: empty lines to write on.
const ROW_WIDTH = 1000;
const LEFT = 24;
const ABOVE = 28;
// The model row is drawn about twice as big, with room around each letter for its arrows and numbers
// (owner's edit, Nov 30, 2026: the arrows and numbers were cramped).
const MODEL_WIDTH = 520;
const MODEL_LEFT = 44;
const MODEL_ABOVE = 44;
const MODEL_GAP = 110;

export default function WritingRow({ pieces = [], mode = 'trace', label }: { pieces?: readonly string[]; mode?: GlyphMode; label: string }) {
  const model = mode === 'model';
  const width = model ? MODEL_WIDTH : ROW_WIDTH;
  const above = model ? MODEL_ABOVE : ABOVE;
  const placed: { char: string; x: number }[] = [];
  let x = model ? MODEL_LEFT : LEFT;
  pieces.forEach((piece, p) => {
    if (p > 0) x += model ? MODEL_GAP : WORD_GAP;
    [...piece].forEach((char, c) => {
      const glyph = LETTER_STROKES[char];
      if (c > 0) x += GLYPH_GAP;
      if (!glyph) {
        x += WORD_GAP;
        return;
      }
      placed.push({ char, x });
      x += glyph.width;
    });
  });
  return (
    <svg className={styles.writingRow} viewBox={`0 ${-above} ${width} ${GLYPH_HEIGHT + above + 8}`} role="img" aria-label={label} data-writing-row={mode} data-pieces={pieces.join(' ')}>
      <path d={`M 0 ${TOP_LINE} H ${width} M 0 ${BASE_LINE} H ${width}`} className={styles.rowLine} />
      <path d={`M 0 ${MIDDLE_LINE} H ${width}`} className={styles.rowMiddle} />
      {placed.map(({ char, x: at }, i) => {
        const glyph = LETTER_STROKES[char];
        return glyph ? <StrokeGlyph key={i} glyph={glyph} x={at} mode={mode} /> : null;
      })}
    </svg>
  );
}
