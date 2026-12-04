import Art from '../../visuals/Art';
import styles from './ChildSwitch.module.css';

interface Props {
  children: { id: string; name: string; avatar: string; detail: string }[]; // detail: the child's grade
  current: string | null;
  onPick: (id: string) => void;
  stacked?: boolean; // one under another, in the sidebar
}

// Which child the grown-ups pages are showing. A row that scrolls inside itself on a phone, a column in the sidebar.
export default function ChildSwitch({ children, current, onPick, stacked }: Props) {
  return (
    <div className={styles.kids} role="group" aria-label="Child" data-stacked={stacked ? '' : undefined}>
      {children.map((child) => (
        <button key={child.id} type="button" className={styles.kid} aria-pressed={child.id === current} data-child={child.id} onClick={() => onPick(child.id)}>
          <span className={styles.face}>
            <Art emoji={child.avatar} />
          </span>
          <span className={styles.name}>{child.name}</span>
          <small>{child.detail}</small>
        </button>
      ))}
    </div>
  );
}
