import styles from '../Worksheet.module.css';
import TraceText from './TraceText';

// A number answer on paper: one box for each digit, side by side like a form (the owner's choice of Dec 4, 2026, so
// each digit a child writes can be found and read on a photo). `count` is how many digits the question takes at the
// most, never how many the answer has, so the boxes give nothing away; the answer is written from the right, as a
// number is. worked: the answer in ink (Watch me); faint: dotted, to trace together. `inSum`: the boxes are the
// blank of a number sentence and are sized by its text.
export default function DigitBoxes({ count, answer, show, inSum = false }: { count: number; answer: string; show?: 'faint' | 'worked'; inSum?: boolean }) {
  const boxes = Math.max(1, count, show ? answer.length : 0);
  const digits = answer.padStart(boxes, ' ');
  return (
    <span className={inSum ? `${styles.digitBoxes} ${styles.digitBoxesInSum}` : styles.digitBoxes} data-write-here="" data-digit-boxes={boxes}>
      {Array.from({ length: boxes }, (_, n) => {
        const digit = show ? (digits[n] ?? ' ').trim() : '';
        return (
          <span key={n} className={styles.digitBox} data-digit-box="" data-pdf-box={`w${n}`}>
            {digit === '' ? null : show === 'worked' ? <strong className={styles.inkAnswer}>{digit}</strong> : <TraceText text={digit} faint small={inSum} />}
          </span>
        );
      })}
    </span>
  );
}
