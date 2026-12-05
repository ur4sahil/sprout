import { HINDI_BASE, HINDI_GLYPH_GAP, HINDI_GLYPH_HEIGHT, HINDI_HEADLINE, hindiGlyph } from '../../../content/data/hindi/strokes';
import { BASE_LINE, GLYPH_GAP, GLYPH_HEIGHT, LETTER_STROKES, MIDDLE_LINE, TOP_LINE, WORD_GAP } from '../../../content/data/letterStrokes';
import styles from '../Worksheet.module.css';
import type { GlyphMode } from './StrokeGlyph';
import StrokeGlyph from './StrokeGlyph';

// A row of writing lines (top, dashed middle, base), with letters or numbers on it drawn from their strokes.
// Every row is the same width, so rows line up down the page. No pieces: empty lines to write on.
// A Hindi row (`script="hindi"`) has the headline the letters hang from and a base line under them, in place
// of the three Latin lines, and each piece is one whole letter, sign or digit (never split into code points).
const ROW_WIDTH = 1000;
const LEFT = 24;
const ABOVE = 28;
// The model row is drawn about twice as big, with room around each letter for its arrows and numbers
// (owner's edit, Nov 30, 2026: the arrows and numbers were cramped).
const MODEL_WIDTH = 520;
const MODEL_LEFT = 44;
const MODEL_ABOVE = 44;
const MODEL_GAP = 110;
// A Hindi glyph's box already holds the room above its headline, so the row needs little more.
const HINDI_ABOVE = 6;
const HINDI_MODEL_ABOVE = 18;

export type RowScript = 'latin' | 'hindi';

export default function WritingRow({ pieces = [], mode = 'trace', label, script = 'latin' }: { pieces?: readonly string[]; mode?: GlyphMode; label: string; script?: RowScript }) {
  const model = mode === 'model';
  const hindi = script === 'hindi';
  const width = model ? MODEL_WIDTH : ROW_WIDTH;
  const above = hindi ? (model ? HINDI_MODEL_ABOVE : HINDI_ABOVE) : model ? MODEL_ABOVE : ABOVE;
  const height = hindi ? HINDI_GLYPH_HEIGHT : GLYPH_HEIGHT;
  const glyphOf = (char: string) => (hindi ? hindiGlyph(char) : LETTER_STROKES[char]);
  const placed: { char: string; x: number }[] = [];
  let x = model ? MODEL_LEFT : LEFT;
  pieces.forEach((piece, p) => {
    if (p > 0) x += model ? MODEL_GAP : hindi ? HINDI_GLYPH_GAP : WORD_GAP;
    (hindi ? [piece] : [...piece]).forEach((char, c) => {
      const glyph = glyphOf(char);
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
    <svg className={styles.writingRow} viewBox={`0 ${-above} ${width} ${height + above + 8}`} role="img" aria-label={label} data-writing-row={mode} data-row-script={script} data-pieces={pieces.join(' ')}>
      {hindi ? (
        <>
          <path d={`M 0 ${HINDI_HEADLINE} H ${width}`} className={styles.rowLine} data-row-line="headline" />
          <path d={`M 0 ${HINDI_BASE} H ${width}`} className={styles.rowMiddle} data-row-line="base" />
        </>
      ) : (
        <>
          <path d={`M 0 ${TOP_LINE} H ${width} M 0 ${BASE_LINE} H ${width}`} className={styles.rowLine} />
          <path d={`M 0 ${MIDDLE_LINE} H ${width}`} className={styles.rowMiddle} />
        </>
      )}
      {/* Where each letter to trace is, for a sheet whose answers are read from a photo (sheetForPdf lays a link over
          each; it draws nothing). */}
      {mode === 'trace' &&
        placed.map(({ char, x: at }, i) => {
          const glyph = glyphOf(char);
          return glyph ? <rect key={`box-${i}`} x={at} y={0} width={glyph.width} height={height} fill="none" data-pdf-box={`t${i}`} /> : null;
        })}
      {placed.map(({ char, x: at }, i) => {
        const glyph = glyphOf(char);
        return glyph ? <StrokeGlyph key={i} glyph={glyph} x={at} mode={mode} /> : null;
      })}
    </svg>
  );
}
