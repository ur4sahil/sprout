import { isWide } from "../../../app/sheetLayout";
import type { SheetSection } from "../../../app/worksheet";
import styles from "../Worksheet.module.css";
import PaperHow from "./PaperHow";
import PaperQuestion from "./PaperQuestion";
import TraceText from "./TraceText";
import WatchMe from "./WatchMe";

// One skill on the sheet: its heading, Watch me, Try with me, then Your turn, and for a young child a row to
// trace at the end (plan section 21). startsPart: the first skill of a plan part ("Review") carries the part's name.
export default function PaperSection({ section, startsPart = false }: { section: SheetSection; startsPart?: boolean }) {
  const [together, ...yours] = section.items;
  return (
    <section
      className={styles.section}
      aria-label={section.skill.name}
      data-sheet-section={section.skill.id}
    >
      <div className={styles.sectionHead}>
        {startsPart && (
          <h2 className={`${styles.title} ${styles.part}`} data-sheet-part={section.kind}>
            {section.part}
          </h2>
        )}
        <h2 className={styles.sectionTitle}>
          {section.skill.code} {section.skill.name}
        </h2>
      </div>
      <div className={styles.lead}>
        {section.example && <WatchMe example={section.example} />}
        {together && (
          <div className={styles.together} data-together="">
            <p className={styles.stage}>Try with me</p>
            <ol className={styles.items} start={together.number}>
              <li className={styles.numbered} data-question={together.number} data-pdf-place={`q${together.number}`} data-pdf-box="">
                <span className={styles.number} aria-hidden="true" data-pdf-box="b">
                  {together.number}
                </span>
                <PaperQuestion
                  question={together.question}
                  form={together.form}
                  prompt={together.prompt}
                  show="faint"
                  readAloud={together.readAloud}
                  script={together.script}
                />
              </li>
            </ol>
          </div>
        )}
      </div>
      {yours.length > 0 && (
        <>
          <p className={styles.stage}>Your turn</p>
          <ol
            className={`${styles.items} ${styles.yours}`}
            start={yours[0]?.number}
          >
            {yours.map((item) => (
              <li
                key={item.number}
                className={isWide(item) ? `${styles.numbered} ${styles.wide}` : styles.numbered}
                data-question={item.number}
                data-pdf-place={`q${item.number}`}
                data-pdf-box=""
              >
                <span className={styles.number} aria-hidden="true" data-pdf-box="b">
                  {item.number}
                </span>
                <PaperQuestion
                  question={item.question}
                  form={item.form}
                  prompt={item.prompt}
                  readAloud={item.readAloud}
                  script={item.script}
                />
              </li>
            ))}
          </ol>
        </>
      )}
      {section.traceRow.length > 0 && (
        <div className={`${styles.item} ${styles.sectionTrace}`} data-section-trace="">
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
