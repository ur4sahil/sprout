import type { HTMLAttributes, ReactNode } from 'react';
import styles from './SectionCard.module.css';

type Props = Omit<HTMLAttributes<HTMLElement>, 'title'> & {
  title: string; // every card has a heading that shows
  label?: string; // the region's name when it differs from the heading
  aside?: ReactNode; // beside the heading: a chip, a count or one small button
  tone?: 'plain' | 'todo'; // todo: something is waiting for a grown-up
  kind?: 'rows' | 'body'; // rows: ListRows divided by lines. body: anything else, padded
  children?: ReactNode;
};

// A card on a grown-ups page: a heading row, then rows or a body. Never a card inside a card. The card sets the
// width: nothing inside it can run past its edge.
export default function SectionCard({ title, label, aside, tone = 'plain', kind = 'body', children, ...rest }: Props) {
  return (
    <section className={styles.card} aria-label={label ?? title} data-tone={tone} {...rest}>
      <div className={styles.head}>
        <h2 className={styles.title}>{title}</h2>
        {aside}
      </div>
      {kind === 'rows' ? <ul className={styles.rows}>{children}</ul> : <div className={styles.body}>{children}</div>}
    </section>
  );
}
