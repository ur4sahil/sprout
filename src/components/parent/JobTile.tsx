import type { ReactNode } from 'react';
import Icon, { type IconName } from '../Icon';
import IconTile from './IconTile';
import styles from './JobTile.module.css';

interface Props {
  icon: IconName;
  title: string;
  detail: string; // one short line
  count?: ReactNode; // how many things wait there
  across?: boolean; // one slim tile the whole row wide, with an arrow
  name?: string; // data-job, for tests
  onClick: () => void;
}

// One of the grown-ups' jobs, as a big tile on the phone's Home. The whole tile is the button.
export default function JobTile({ icon, title, detail, count, across, name, onClick }: Props) {
  return (
    <button type="button" className={styles.tile} data-across={across ? '' : undefined} data-job={name} onClick={onClick}>
      <IconTile name={icon} />
      <span className={styles.words}>
        <b>{title}</b>
        <small>{detail}</small>
      </span>
      {count && <span className={styles.count}>{count}</span>}
      {across && (
        <span className={styles.chevron}>
          <Icon name="chevronRight" />
        </span>
      )}
    </button>
  );
}
