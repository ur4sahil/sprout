import type { Visual } from '../../../engine/types';
import visualStyles from '../../../visuals/visuals.module.css';
import DigitBoxes from './DigitBoxes';

const SIGNS: Record<string, string> = { '-': '−', '*': '×', x: '×' };

// A number sentence whose blank is where the child writes, so a written answer has one place, inside the sum
// (owner's edit, Nov 30, 2026): a box for each digit the answer may have (`digits`; the owner's choice of Dec 4, 2026).
// worked: the answer in ink (Watch me); faint: dotted, to trace together.
export default function PaperEquation({ visual, answer, digits, show }: { visual: Extract<Visual, { kind: 'equation' }>; answer: string; digits: number; show?: 'faint' | 'worked' }) {
  return (
    <span className={visualStyles.equation} data-visual="equation" data-paper-sum="">
      {visual.parts.map((part, i) =>
        part === 'blank' ? (
          <DigitBoxes key={i} count={digits} answer={answer} inSum {...(show ? { show } : {})} />
        ) : (
          <span key={i}>{typeof part === 'string' ? (SIGNS[part] ?? part) : part}</span>
        ),
      )}
    </span>
  );
}
