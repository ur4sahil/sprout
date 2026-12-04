import type { ReactNode } from 'react';
import Icon from '../Icon';
import styles from './PageHeader.module.css';

interface Props {
  eyebrow?: string; // who or where: "Grown-ups", a child's name
  title: string; // the thing itself ("Mark: Today's plan"), not the kind of page
  back?: { label: string; onClick: () => void }; // the way back to the page before, on a phone
  action?: ReactNode; // at most one button
  children?: ReactNode; // a second line inside the bar, such as a section's own tabs
}

// The top bar of a grown-ups page. It stays put while the page scrolls under it.
export default function PageHeader({ eyebrow, title, back, action, children }: Props) {
  return (
    <header className={styles.top}>
      <div className={styles.line}>
        {back && (
          <button type="button" className={styles.back} aria-label={back.label} onClick={back.onClick}>
            <Icon name="chevronLeft" />
          </button>
        )}
        <div className={styles.titles}>
          {eyebrow && <span className={styles.eyebrow}>{eyebrow}</span>}
          <h1 className={styles.title}>{title}</h1>
        </div>
        {action}
      </div>
      {children}
    </header>
  );
}
