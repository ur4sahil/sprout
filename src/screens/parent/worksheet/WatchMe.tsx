import type { SheetExample } from '../../../app/worksheet';
import styles from '../Worksheet.module.css';
import PaperQuestion from './PaperQuestion';

// Watch me: a worked example at the top of a section, its answer marked and its steps written out (plan section 21).
// For a listen skill the grown-up does the example aloud, so its script is written in.
export default function WatchMe({ example }: { example: SheetExample }) {
  return (
    <div className={styles.watch} data-watch-me="">
      <p className={styles.stage}>Watch me</p>
      {example.readAloud && (
        <p className={styles.script} data-watch-script="">
          Grown-up, say: “{example.script}”
        </p>
      )}
      <PaperQuestion question={example.question} form={example.form} prompt={example.prompt} show="worked" readAloud={example.readAloud} />
      <p className={styles.workedAnswer}>
        Answer: <strong>{example.answer}</strong>
      </p>
      <ol className={styles.steps}>
        {example.steps.map((step, i) => (
          <li key={i}>{step}</li>
        ))}
      </ol>
    </div>
  );
}
