import type { ReactNode } from 'react';
import styles from './PageColumn.module.css';

// One column of a two-column page: its cards in a stack. On a phone the columns follow one another.
export default function PageColumn({ children }: { children: ReactNode }) {
  return <div className={styles.column}>{children}</div>;
}
