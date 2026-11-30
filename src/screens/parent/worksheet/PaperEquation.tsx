import type { Visual } from '../../../engine/types';
import visualStyles from '../../../visuals/visuals.module.css';
import styles from '../Worksheet.module.css';
import TraceText from './TraceText';

const SIGNS: Record<string, string> = { '-': '−', '*': '×', x: '×' };

// A number sentence whose blank is the box the child writes in, so a written answer has one box, inside the sum
// (owner's edit, Nov 30, 2026). worked: the answer in ink (Watch me); faint: dotted, to trace together.
export default function PaperEquation({ visual, answer, show }: { visual: Extract<Visual, { kind: 'equation' }>; answer: string; show?: 'faint' | 'worked' }) {
  return (
    <span className={visualStyles.equation} data-visual="equation" data-paper-sum="">
      {visual.parts.map((part, i) =>
        part === 'blank' ? (
          <span key={i} className={styles.sumBox} data-write-here="">
            {show === 'worked' ? <strong className={styles.inkAnswer}>{answer}</strong> : show === 'faint' ? <TraceText text={answer} faint small /> : null}
          </span>
        ) : (
          <span key={i}>{typeof part === 'string' ? (SIGNS[part] ?? part) : part}</span>
        ),
      )}
    </span>
  );
}
