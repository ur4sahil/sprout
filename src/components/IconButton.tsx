import type { ButtonHTMLAttributes } from 'react';
import Icon, { type IconName } from './Icon';
import styles from './IconButton.module.css';

type Props = {
  icon: IconName; // a drawing from the app's own set
  label: string; // what a screen reader says
  onClick: () => void;
  disabled?: boolean;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'disabled' | 'className' | 'children' | 'aria-label' | 'type'>; // data attributes for tests

// A round button that carries an icon, never text alone.
export default function IconButton({ icon, label, onClick, disabled = false, ...rest }: Props) {
  return (
    <button type="button" className={styles.button} aria-label={label} disabled={disabled} onClick={onClick} {...rest}>
      <span aria-hidden="true"><Icon name={icon} /></span>
    </button>
  );
}
