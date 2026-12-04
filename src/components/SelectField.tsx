import { useId } from 'react';
import styles from './SelectField.module.css';

export interface SelectOption {
  value: string;
  label: string;
  hint?: string; // one line said under the field while this option is the one chosen
  group?: string; // options that name the same group sit under it as one heading
}

interface Props {
  label: string;
  value: string;
  options: SelectOption[];
  onValue: (value: string) => void;
  disabled?: boolean;
  hint?: string; // one line under the field, whatever is chosen
}

// Options in the order given, those of one group gathered under the group's first place.
function grouped(options: SelectOption[]): { group: string | null; options: SelectOption[] }[] {
  const out: { group: string | null; options: SelectOption[] }[] = [];
  for (const option of options) {
    const group = option.group ?? null;
    const home = group === null ? null : out.find((each) => each.group === group);
    if (home) home.options.push(option);
    else out.push({ group, options: [option] });
  }
  return out;
}

const optionOf = (option: SelectOption) => (
  <option key={option.value} value={option.value}>
    {option.label}
  </option>
);

// A labelled choice from a short list. For grown-up screens. The label sits above a field as wide as its card: a
// select left to itself is as wide as its longest option and runs past the card on a phone. So an option's words
// stay short, and what explains it is the hint line under the field (outside the label, so the field's name is
// the label alone).
export default function SelectField({ label, value, options, onValue, disabled, hint }: Props) {
  const hintId = useId();
  const said = options.find((option) => option.value === value)?.hint ?? hint;
  return (
    <div className={styles.field}>
      <label className={styles.label}>
        <span>{label}</span>
        <select value={value} disabled={disabled} aria-describedby={said ? hintId : undefined} onChange={(event) => onValue(event.target.value)}>
          {grouped(options).map((each) =>
            each.group === null ? (
              each.options.map(optionOf)
            ) : (
              <optgroup key={each.group} label={each.group}>
                {each.options.map(optionOf)}
              </optgroup>
            ),
          )}
        </select>
      </label>
      {said && (
        <p id={hintId} className={styles.hint} data-select-hint="">
          {said}
        </p>
      )}
    </div>
  );
}
