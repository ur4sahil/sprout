import styles from '../Worksheet.module.css';

// The words a grown-up reads aloud for a listen question, printed with the question itself (the owner's choice,
// Dec 1, 2026: next to the question, not on a page of their own). Shared by Watch me, Try with me and Your turn.
export default function GrownUpSay({ script }: { script: string }) {
  return (
    <p className={styles.script} data-script="">
      Grown-up, say: “{script}”
    </p>
  );
}
