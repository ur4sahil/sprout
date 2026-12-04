import styles from './Segmented.module.css';

interface Props<T extends string> {
  label: string;
  options: { id: T; label: string }[]; // two to four
  value: T;
  onPick: (id: T) => void;
}

// A choice among two to four things, side by side: all of them in view, one tap to change. More than four is a select.
export default function Segmented<T extends string>({ label, options, value, onPick }: Props<T>) {
  return (
    <div className={styles.seg} role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.id} type="button" className={styles.option} aria-pressed={option.id === value} onClick={() => onPick(option.id)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
