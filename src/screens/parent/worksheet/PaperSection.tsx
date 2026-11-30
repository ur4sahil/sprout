import type { SheetSection } from '../../../app/worksheet';
import styles from '../Worksheet.module.css';
import PaperHow from './PaperHow';
import PaperQuestion from './PaperQuestion';
import TraceText from './TraceText';
import WatchMe from './WatchMe';

// One skill on the sheet: its heading, Watch me, Try with me, then Your turn, and for a young child a row to
// trace at the end (plan section 21).
export default function PaperSection({ section }: { section: SheetSection }) {
  const [together, ...yours] = section.items;
  return (
    <section className={styles.section} aria-label={section.skill.name} data-sheet-section={section.skill.id}>
      <h2 className={styles.sectionTitle}>
        {section.skill.code} {section.skill.name}
      </h2>
      {section.example && <WatchMe example={section.example} />}
      {together && (
        <div className={styles.together} data-together="">
          <p className={styles.stage}>Try with me</p>
          <ol className={styles.items} start={together.number}>
            <li className={styles.numbered} data-question={together.number}>
              <span className={styles.number} aria-hidden="true">
                {together.number}
              </span>
              <PaperQuestion question={together.question} form={together.form} prompt={together.prompt} show="faint" readAloud={together.readAloud} />
            </li>
          </ol>
        </div>
      )}
      {yours.length > 0 && (
        <>
          <p className={styles.stage}>Your turn</p>
          <ol className={styles.items} start={yours[0]?.number}>
            {yours.map((item) => (
              <li key={item.number} className={styles.numbered} data-question={item.number}>
                <span className={styles.number} aria-hidden="true">
                  {item.number}
                </span>
                <PaperQuestion question={item.question} form={item.form} prompt={item.prompt} readAloud={item.readAloud} />
              </li>
            ))}
          </ol>
        </>
      )}
      {section.traceRow.length > 0 && (
        <div className={styles.item} data-section-trace="">
          <PaperHow picture="trace" words="Trace each one." />
          <div className={styles.traceRow}>
            {section.traceRow.map((each) => (
              <TraceText key={each} text={each} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
