import Art from '../../../visuals/Art';
import styles from '../Worksheet.module.css';
import PaperHow from './PaperHow';

// Write numbers (plan section 21, W5): count the pictures in each box and write how many, then write the
// missing numbers from 1 up.
export default function WriteNumbers({ counts, upTo, given }: { counts: readonly { emoji: string; count: number }[]; upTo: number; given: readonly boolean[] }) {
  return (
    <>
      <section className={styles.practiceBlock} aria-label="Count and write" data-practice-block="count">
        <PaperHow picture="write" words="Count the pictures. Write how many in the box." />
        <ol className={styles.countBoxes}>
          {counts.map(({ emoji, count }, i) => (
            <li key={i} className={styles.countBox} data-count-box={i + 1}>
              <span className={styles.countPictures} data-pictures={count}>
                {Array.from({ length: count }, (_, p) => (
                  <Art key={p} emoji={emoji} />
                ))}
              </span>
              <span className={styles.writeBox} data-write-box="" />
            </li>
          ))}
        </ol>
      </section>
      <section className={styles.practiceBlock} aria-label={`The numbers from 1 to ${upTo}`} data-practice-block="sequence">
        <PaperHow picture="write" words={`Write the missing numbers, from 1 to ${upTo}.`} />
        <ol className={styles.sequence}>
          {given.map((shown, i) => (
            <li key={i} className={styles.sequenceCell} data-given={shown ? i + 1 : undefined} data-blank={shown ? undefined : i + 1}>
              {shown ? i + 1 : ''}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
