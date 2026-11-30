import styles from './StepList.module.css';
import Words from './Words';

// The numbered steps of a worked answer.
export default function StepList({ steps }: { steps: readonly string[] }) {
  return (
    <ol className={styles.steps}>
      {steps.map((step, i) => (
        <li key={i}>
          <Words text={step} />
        </li>
      ))}
    </ol>
  );
}
