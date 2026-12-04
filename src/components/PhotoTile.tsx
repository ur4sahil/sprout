import type { ButtonHTMLAttributes } from 'react';
import Icon from './Icon';
import styles from './PhotoTile.module.css';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  label: string; // "Page 3"
  image: string | null; // the photo as a data address, or null for a page with no photo yet
  status: string; // what is happening to it, in a few words
  tone: 'empty' | 'busy' | 'done' | 'problem' | 'none';
  selected: boolean;
};

// One page in the grid of photos for marking a sheet (the owner's choice of Dec 4, 2026): its photo (or a camera
// where there is none), its page number and how it is getting on. A tap chooses it, to take it again, try again,
// move or remove it. Grown-up screens only.
export default function PhotoTile({ label, image, status, tone, selected, className, ...rest }: Props) {
  return (
    <button type="button" className={`${styles.tile} ${className ?? ''}`} aria-pressed={selected} data-tone={tone} aria-label={`${label}: ${status}`} {...rest}>
      {image ? <img className={styles.picture} src={image} alt="" /> : <span className={styles.empty}>{tone === 'none' ? null : <Icon name="camera" />}</span>}
      <span className={styles.label}>{label}</span>
      <span className={styles.status}>{status}</span>
    </button>
  );
}
