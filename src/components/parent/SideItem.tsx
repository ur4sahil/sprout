import type { ReactNode } from 'react';
import Icon, { type IconName } from '../Icon';
import styles from './SideItem.module.css';

interface Props {
  icon: IconName;
  label: string;
  current?: boolean; // the place the page on show belongs to
  end?: ReactNode; // a count of things waiting there
  onClick: () => void;
}

// One place in the sidebar of the grown-ups pages.
export default function SideItem({ icon, label, current, end, onClick }: Props) {
  return (
    <button type="button" className={styles.item} aria-current={current ? 'page' : undefined} onClick={onClick}>
      <Icon name={icon} />
      <span className={styles.label}>{label}</span>
      {end}
    </button>
  );
}
