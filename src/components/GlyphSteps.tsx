import { HINDI_BASE, HINDI_GLYPH_HEIGHT, HINDI_HEADLINE, hindiGlyph } from '../content/data/hindi/strokes';
import { isDot, startOf } from '../visuals/strokePath';
import styles from './GlyphSteps.module.css';

interface Props {
  // The Hindi letter or sign: a key of the stroke data.
  glyph: string;
  // How many of its strokes are written so far, in writing order. The rest are shown dashed, still to come.
  drawn: number;
}

const ROOM = 14;
const DOT = 6;

// How a Hindi letter is written, one stroke at a time (plan section 22): a lesson shows it with one more stroke in
// each moment, the headline last. The stroke just written is picked out; nothing moves, so it needs no calm form.
export default function GlyphSteps({ glyph, drawn }: Props) {
  const found = hindiGlyph(glyph);
  if (!found) return null;
  const total = found.strokes.length;
  return (
    <svg
      className={styles.steps}
      viewBox={`${-ROOM} ${-ROOM} ${found.width + ROOM * 2} ${HINDI_GLYPH_HEIGHT + ROOM * 2}`}
      role="img"
      aria-label={drawn >= total ? `${glyph}, written` : `${glyph}, ${drawn} of ${total} strokes written`}
      data-glyph-steps={glyph}
      data-drawn={Math.min(drawn, total)}
      data-strokes={total}
    >
      <path d={`M ${-ROOM} ${HINDI_HEADLINE} H ${found.width + ROOM}`} className={styles.line} />
      <path d={`M ${-ROOM} ${HINDI_BASE} H ${found.width + ROOM}`} className={styles.lineSoft} />
      {(found.guide ?? []).map((d, i) => (
        <path key={`guide-${i}`} d={d} className={styles.guide} />
      ))}
      {found.strokes.map((stroke, i) => {
        const state = i < drawn - 1 ? 'done' : i === drawn - 1 ? 'new' : 'later';
        const look = `${styles.stroke} ${state === 'done' ? styles.done : state === 'new' ? styles.fresh : styles.later}`;
        if (isDot(stroke)) {
          const dot = startOf(stroke);
          return <circle key={i} cx={dot.x} cy={dot.y + 1} r={DOT} className={`${look} ${styles.dot}`} data-stroke={i + 1} data-state={state} />;
        }
        return <path key={i} d={stroke} className={look} data-stroke={i + 1} data-state={state} />;
      })}
    </svg>
  );
}
