import { BASE_LINE, GLYPH_GAP, GLYPH_HEIGHT, LETTER_STROKES, MIDDLE_LINE, TOP_LINE, WORD_GAP } from '../../../content/data/letterStrokes';
import styles from '../Worksheet.module.css';
import type { GlyphMode } from './StrokeGlyph';
import StrokeGlyph from './StrokeGlyph';

// A row of writing lines (top, dashed middle, base), with letters or numbers on it drawn from their strokes.
// Every row is the same width, so rows line up down the page. No pieces: empty lines to write on.
const ROW_WIDTH = 1000;
const LEFT = 24;
const ABOVE = 28;

export default function WritingRow({ pieces = [], mode = 'trace', label }: { pieces?: readonly string[]; mode?: GlyphMode; label: string }) {
  const placed: { char: string; x: number }[] = [];
  let x = LEFT;
  pieces.forEach((piece, p) => {
    if (p > 0) x += WORD_GAP;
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
    <svg className={styles.writingRow} viewBox={`0 ${-ABOVE} ${ROW_WIDTH} ${GLYPH_HEIGHT + ABOVE + 8}`} role="img" aria-label={label} data-writing-row={mode} data-pieces={pieces.join(' ')}>
      <path d={`M 0 ${TOP_LINE} H ${ROW_WIDTH} M 0 ${BASE_LINE} H ${ROW_WIDTH}`} className={styles.rowLine} />
      <path d={`M 0 ${MIDDLE_LINE} H ${ROW_WIDTH}`} className={styles.rowMiddle} />
      {placed.map(({ char, x: at }, i) => {
        const glyph = LETTER_STROKES[char];
        return glyph ? <StrokeGlyph key={i} glyph={glyph} x={at} mode={mode} /> : null;
      })}
    </svg>
  );
}
