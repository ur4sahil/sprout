import type { ReactNode } from 'react';
import Icon, { type IconName } from '../Icon';
import styles from './ListRow.module.css';

interface Props {
  icon?: IconName;
  iconTone?: 'plain' | 'warn';
  title: string; // one bold line, cut short with an ellipsis: it never wraps under the button
  detail?: string; // at most one small line
  end?: ReactNode; // a value, a chip or one button
  onOpen?: () => void; // the row leads somewhere: the whole row is the button
  wrap?: boolean; // let a long title take a second line instead of being cut short
  name?: string; // data-row, for tests
}

// One row of a card's list: an optional icon, a line and at most one small line, then one thing at the end.
export default function ListRow({ icon, iconTone = 'plain', title, detail, end, onOpen, wrap, name }: Props) {
  const inside = (
    <>
      {icon && (
        <span className={styles.icon} data-tone={iconTone}>
          <Icon name={icon} />
        </span>
      )}
      <span className={styles.words} data-wrap={wrap ? '' : undefined}>
        <b>{title}</b>
        {detail && <small>{detail}</small>}
      </span>
      {(end || onOpen) && (
        <span className={styles.end}>
          {end}
          {onOpen && (
            <span className={styles.chevron}>
              <Icon name="chevronRight" />
            </span>
          )}
        </span>
      )}
    </>
  );
  return (
    <li className={styles.item} data-row={name}>
      {onOpen ? (
        <button type="button" className={styles.row} onClick={onOpen}>
          {inside}
        </button>
      ) : (
        <div className={styles.row}>{inside}</div>
      )}
    </li>
  );
}
