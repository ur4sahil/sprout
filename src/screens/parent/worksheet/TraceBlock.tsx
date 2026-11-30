import styles from '../Worksheet.module.css';
import PaperHow from './PaperHow';
import type { RowScript } from './WritingRow';
import WritingRow from './WritingRow';

// One letter, number or word to learn by hand (plan section 21, W5): how it is written (start dots, arrows and
// numbered strokes), a row to trace, then a row to write it with only the start dots, or empty lines.
// `model` is what the top row shows (a capital and its small letter, or the number; none for a word); `repeat` is what the
// trace row holds, and the write row too unless `blankWrite`. `script="hindi"` draws Devanagari on a headline
// and a base line; `topLineLast` adds the reminder that a Hindi letter's top line is written last.
interface Props {
  name: string;
  model: readonly string[];
  repeat: readonly string[];
  blankWrite?: boolean;
  script?: RowScript;
  topLineLast?: boolean;
}

export default function TraceBlock({ name, model, repeat, blankWrite = false, script = 'latin', topLineLast = false }: Props) {
  const how = model.length > 0 ? `Start at the dot. Follow the arrows and the numbers.${topLineLast ? ' The line on top comes last.' : ''}` : 'Trace the word. Start at each dot.';
  return (
    <section className={styles.practiceBlock} aria-label={name} data-practice-block={name}>
      <PaperHow picture="trace" words={how} />
      {model.length > 0 && <WritingRow pieces={model} mode="model" label={`How to write ${name}`} script={script} />}
      <WritingRow pieces={repeat} mode="trace" label={`Trace ${name}`} script={script} />
      <PaperHow picture="write" words={blankWrite ? 'Now write it on the lines.' : 'Now write it. Start at each dot.'} />
      <WritingRow pieces={blankWrite ? [] : repeat} mode="dots" label={`Write ${name}`} script={script} />
    </section>
  );
}
