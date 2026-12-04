import Icon, { type IconName } from '../Icon';
import styles from './IconTile.module.css';

// An icon on its small tinted square, at the start of a row or the top of a tile. `warn` is for something that
// needs a grown-up.
export default function IconTile({ name, tone = 'plain' }: { name: IconName; tone?: 'plain' | 'warn' }) {
  return (
    <span className={styles.tile} data-tone={tone}>
      <Icon name={name} />
    </span>
  );
}
