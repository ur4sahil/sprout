import { LETTER_STROKES } from '../../../content/data/letterStrokes';
import styles from '../Worksheet.module.css';

// Words or numbers to trace over with a pencil (plan section 21), drawn as one dotted line down the middle of each
// stroke, the way a child writes it (the owner's choice, Dec 1, 2026: a single dotted line, never a dotted outline).
// The strokes are the app's own, in src/content/data/letterStrokes.ts. Anything they do not hold (a sign such as +,
// or Hindi) is drawn as before, as dotted outline text.
// faint: lighter still, for Try with me, where the answer is shown to trace together.
const GAP = 14; // between two letters, in the strokes' units (a letter is 100 tall)
const SPACE = 40;
const ROOM = 12; // round the letters, so a dot at an edge is not cut off

export default function TraceText({ text, faint = false, small = false }: { text: string; faint?: boolean; small?: boolean }) {
  const chars = [...text];
  const drawn = chars.every((char) => char === ' ' || LETTER_STROKES[char] !== undefined);
  if (!drawn) {
    const width = Math.max(1, text.length) * 0.66 + 0.2;
    return (
      <svg className={small ? styles.traceSmall : styles.trace} viewBox={`0 0 ${width} 1.25`} role="img" aria-label={`Trace ${text}`} data-trace={text} data-faint={faint ? '' : undefined}>
        <text x={width / 2} y={1} textAnchor="middle" fontSize={1.1} className={faint ? styles.traceFaint : styles.traceLine}>
          {text}
        </text>
      </svg>
    );
  }
  let x = 0;
  const placed = chars.map((char) => {
    const glyph = char === ' ' ? undefined : LETTER_STROKES[char];
    const at = x;
    x += (glyph ? glyph.width : SPACE) + GAP;
    return { glyph, at };
  });
  const width = Math.max(x - GAP, 1);
  // A tail (g, j, p, q, y) goes below the base line: only then is the box that deep.
  const bottom = chars.some((char) => 'gjpqy'.includes(char)) ? 150 : 100;
  return (
    <svg
      className={small ? styles.traceSmall : styles.trace}
      viewBox={`${-ROOM} ${-ROOM} ${width + ROOM * 2} ${bottom + ROOM * 2}`}
      role="img"
      aria-label={`Trace ${text}`}
      data-trace={text}
      data-faint={faint ? '' : undefined}
      data-single-line=""
    >
      {placed.map(({ glyph, at }, i) =>
        glyph ? (
          <g key={i} transform={`translate(${at} 0)`}>
            {glyph.strokes.map((stroke, s) => (
              <path key={s} d={stroke} className={faint ? `${styles.traceDots} ${styles.traceDotsFaint}` : styles.traceDots} />
            ))}
          </g>
        ) : null,
      )}
    </svg>
  );
}
