import styles from '../Worksheet.module.css';
import PaperHow from './PaperHow';
import WritingRow from './WritingRow';

// One letter, number or word to learn by hand (plan section 21, W5): how it is written (start dots, arrows and
// numbered strokes), a row to trace, then a row to write it with only the start dots, or empty lines.
// `model` is what the top row shows (a capital and its small letter, or the number; none for a word); `repeat` is what the
// trace row holds, and the write row too unless `blankWrite`.
export default function TraceBlock({ name, model, repeat, blankWrite = false }: { name: string; model: readonly string[]; repeat: readonly string[]; blankWrite?: boolean }) {
  return (
    <section className={styles.practiceBlock} aria-label={name} data-practice-block={name}>
      <PaperHow picture="trace" words={model.length > 0 ? 'Start at the dot. Follow the arrows and the numbers.' : 'Trace the word. Start at each dot.'} />
      {model.length > 0 && <WritingRow pieces={model} mode="model" label={`How to write ${name}`} />}
      <WritingRow pieces={repeat} mode="trace" label={`Trace ${name}`} />
      <PaperHow picture="write" words={blankWrite ? 'Now write it on the lines.' : 'Now write it. Start at each dot.'} />
      <WritingRow pieces={blankWrite ? [] : repeat} mode="dots" label={`Write ${name}`} />
    </section>
  );
}
