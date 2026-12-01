import ToggleField from '../../../components/ToggleField';
import styles from '../Worksheet.module.css';

// What goes to the printer besides the questions. A print choice only: the sheet, its numbers and its marking
// are the same either way.
export interface PrintChoice {
  answerKey: boolean;
  workedExamples: boolean; // the Watch me boxes
}

// The two switches by the Print button (plan section 21, "Fewer pages").
export default function PrintChoices({ choice, onChange }: { choice: PrintChoice; onChange: (next: PrintChoice) => void }) {
  return (
    <div className={styles.choices} role="group" aria-label="What to print">
      <ToggleField label="Answer key" checked={choice.answerKey} onChange={(answerKey) => onChange({ ...choice, answerKey })} />
      <ToggleField label="Worked examples" hint="The Watch me boxes" checked={choice.workedExamples} onChange={(workedExamples) => onChange({ ...choice, workedExamples })} />
    </div>
  );
}
