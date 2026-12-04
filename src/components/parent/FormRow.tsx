import { cloneElement, useId } from 'react';
import type { ReactElement } from 'react';
import styles from './FormRow.module.css';

interface Props {
  label: string; // one to three words
  hint?: string; // one line. Anything longer than an option's few words goes here, not in the option
  children: ReactElement<{ 'aria-describedby'?: string }>; // the field: one select or one text box
}

// One row of a form: the label above a full-width field on a phone, beside it (in a fixed label column) from iPad
// width. The field is as wide as its row and never wider, whatever its longest option says. The hint sits outside
// the label, so the field's name is the label alone, and describes the field.
export default function FormRow({ label, hint, children }: Props) {
  const hintId = useId();
  return (
    <div className={styles.row}>
      <label className={styles.field}>
        <span className={styles.label}>{label}</span>
        <span className={styles.control}>{hint ? cloneElement(children, { 'aria-describedby': hintId }) : children}</span>
      </label>
      {hint && (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      )}
    </div>
  );
}
