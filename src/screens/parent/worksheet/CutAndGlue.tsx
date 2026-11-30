import { groupName } from '../../../app/paperPractice';
import type { GroupWord, WordGroup } from '../../../content/data/categories';
import Art from '../../../visuals/Art';
import styles from '../Worksheet.module.css';
import PaperHow from './PaperHow';

// Cut and glue (plan section 21, W5): two labelled groups at the top to glue into, and the pictures at the
// bottom in dashed boxes to cut out.
export default function CutAndGlue({ groups, pictures }: { groups: readonly [WordGroup, WordGroup]; pictures: readonly GroupWord[] }) {
  return (
    <>
      <section className={styles.practiceBlock} aria-label="Glue them here" data-practice-block="glue">
        <PaperHow picture="glue" words="Glue each picture into its group." />
        <div className={styles.glueGroups}>
          {groups.map((group) => (
            <div key={group} className={styles.glueBox} data-glue-group={group}>
              <p className={styles.glueLabel}>{groupName(group)}</p>
            </div>
          ))}
        </div>
      </section>
      <section className={styles.practiceBlock} aria-label="Cut them out" data-practice-block="cut">
        <PaperHow picture="scissors" words="Cut out each picture along the dashed lines." />
        <ul className={styles.cutRow}>
          {pictures.map((picture) => (
            <li key={picture.word} className={styles.cutBox} data-cut={picture.word} data-group={picture.group}>
              <span className={styles.cutPicture}>
                <Art emoji={picture.emoji} />
              </span>
              {picture.word}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
