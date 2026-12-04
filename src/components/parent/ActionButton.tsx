import type { ButtonHTMLAttributes } from 'react';
import Icon, { type IconName } from '../Icon';
import styles from './ActionButton.module.css';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: 'quiet' | 'main'; // main is the page's one filled button; every other button is quiet
  size?: 'regular' | 'small'; // small sits at the end of a row or in the top bar
  icon?: IconName;
  wide?: boolean; // as wide as what holds it
};

// A button on a grown-ups page. Quiet (outlined) unless it is the page's one main action.
export default function ActionButton({ tone = 'quiet', size = 'regular', icon, wide, type = 'button', children, ...rest }: Props) {
  return (
    <button type={type} className={styles.button} data-tone={tone} data-size={size} data-wide={wide ? '' : undefined} {...rest}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}
