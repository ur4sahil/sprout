import type { HTMLAttributes, ReactNode } from 'react';
import styles from './Chip.module.css';

type Props = HTMLAttributes<HTMLSpanElement> & {
  tone?: 'brand' | 'todo' | 'plain' | 'count'; // count: a number of things waiting, on a filled round badge
  children: ReactNode;
};

// A small label at the end of a heading or a row: a value, a state, or how many are waiting.
export default function Chip({ tone = 'brand', children, ...rest }: Props) {
  return (
    <span className={styles.chip} data-tone={tone} {...rest}>
      {children}
    </span>
  );
}
