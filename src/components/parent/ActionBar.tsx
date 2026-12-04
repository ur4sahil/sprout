import type { ReactNode } from 'react';
import styles from './ActionBar.module.css';

interface Props {
  summary?: string; // one line: where things stand ("22 of 24 right")
  detail?: string; // a smaller line under it
  children: ReactNode; // the page's one filled button
}

// Pinned at the foot of a page, always in reach of a thumb: a one-line summary and the page's one filled button.
export default function ActionBar({ summary, detail, children }: Props) {
  return (
    <footer className={styles.bar} data-action-bar="">
      <span className={styles.sum} role="status">
        {summary}
        {detail && <small>{detail}</small>}
      </span>
      {children}
    </footer>
  );
}
