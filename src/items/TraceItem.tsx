import TracePad from '../components/TracePad';
import { hindiGlyph } from '../content/data/hindi/strokes';
import { feelSound } from './itemFeel';
import type { ItemProps } from './itemProps';
import styles from './items.module.css';

// Trace a Hindi letter or sign with a finger (plan section 22). The pad shows the strokes in writing order, the
// headline last; each stroke followed turns solid with a small sound. The answer is there only once every stroke
// is traced, so Submit appears when the letter is done. Nothing is ever marked wrong: a line that wanders fades.
export default function TraceItem({ question, disabled, onChange }: ItemProps<'trace'>) {
  const glyph = hindiGlyph(question.glyph);
  if (!glyph) return null;
  return (
    <div className={styles.column} data-trace={question.glyph} data-locked={disabled ? '' : undefined}>
      <TracePad
        key={question.glyph}
        glyph={glyph}
        label={`Trace ${question.glyph}`}
        onStroke={(index, total) => feelSound(index + 1 === total ? 'star' : 'tick', index)}
        onDone={() => onChange({ traced: true })}
      />
    </div>
  );
}
