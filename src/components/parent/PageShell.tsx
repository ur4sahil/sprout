import type { ReactNode } from 'react';
import styles from './PageShell.module.css';

interface Props {
  page?: string; // the page's name for tests and styles, kept on the main column as data-parent-page
  side?: ReactNode; // the sidebar, given only when the screen is wide enough for one
  sideLabel?: string;
  header: ReactNode; // a PageHeader
  bar?: ReactNode; // an ActionBar, pinned under the page
  columns?: 'one' | 'two'; // two: side by side from landscape-iPad width
  children: ReactNode;
}

// The frame of a grown-ups page: a top bar that stays put, one column that scrolls, and an action bar pinned at
// the foot when the page has one. With a sidebar it stands beside all three. The page itself never scrolls and
// never moves sideways: the column is the only scroller.
export default function PageShell({ page, side, sideLabel = 'Grown-ups', header, bar, columns = 'one', children }: Props) {
  return (
    <div className={styles.shell} data-side={side ? '' : undefined}>
      {side && (
        <nav className={styles.side} aria-label={sideLabel}>
          {side}
        </nav>
      )}
      <main className={styles.main} data-parent-page={page}>
        {header}
        <div className={styles.scroll} data-page-scroll="">
          <div className={styles.content} data-columns={columns}>
            {children}
          </div>
        </div>
        {bar}
      </main>
    </div>
  );
}
