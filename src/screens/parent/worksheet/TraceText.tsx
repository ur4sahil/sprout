import styles from '../Worksheet.module.css';

// Words or numbers in dotted lines, for a child to trace over with a pencil (plan section 21).
// faint: lighter still, for Try with me, where the answer is shown to trace together.
export default function TraceText({ text, faint = false, small = false }: { text: string; faint?: boolean; small?: boolean }) {
  const width = Math.max(1, text.length) * 0.66 + 0.2;
  return (
    <svg className={small ? styles.traceSmall : styles.trace} viewBox={`0 0 ${width} 1.25`} role="img" aria-label={`Trace ${text}`} data-trace={text} data-faint={faint ? '' : undefined}>
      <text x={width / 2} y={1} textAnchor="middle" fontSize={1.1} className={faint ? styles.traceFaint : styles.traceLine}>
        {text}
      </text>
    </svg>
  );
}
