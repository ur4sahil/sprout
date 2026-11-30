import { heardFor } from '../../app/hindiGate';
import { Fragment, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { hasPass } from '../../app/pin';
import { printedSheetFor, requestSkills } from '../../app/planSheet';
import type { Sheet, SheetRequest, Shift } from '../../app/worksheet';
import { buildSheet } from '../../app/worksheet';
import BigButton from '../../components/BigButton';
import CenterRow from '../../components/CenterRow';
import Icon from '../../components/Icon';
import Notice from '../../components/Notice';
import { now } from '../../lib/clock';
import { logError } from '../../lib/errorLog';
import { openRepo } from '../../storage/index';
import type { Child, PrintedSheet, SkillState } from '../../storage/schema';
import Gate from './Gate';
import styles from './Worksheet.module.css';
import PaperSection from './worksheet/PaperSection';

// /parent/worksheet?child=&skills=&n=&shift=&seed=. A worksheet and its answer key, laid out for US Letter
// paper (plan section 21). The address holds everything, so the same sheet prints again. Only the sheet
// is printed: the buttons stay on the screen. Print keeps the sheet in the child's printed sheets (W2), so it
// can be marked. /parent/worksheet?child=&sheet=<id> builds a printed sheet again from its record, the same sheet.
export default function Worksheet() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [, setPassed] = useState(0);
  const [found, setFound] = useState<{ child: Child; sheet: Sheet; request: SheetRequest; states: SkillState[] } | null | 'missing'>(null);
  const [record, setRecord] = useState<PrintedSheet | null>(null);
  const [saveError, setSaveError] = useState(false);
  const passed = hasPass();
  const childId = params.get('child') ?? '';
  const skillIds = (params.get('skills') ?? '').split(',').filter((id) => id.length > 0);
  const count = Math.min(Math.max(Number(params.get('n') ?? '10') || 10, 1), 40);
  const shift = (Number(params.get('shift') ?? '0') || 0) as Shift;
  const sheetId = params.get('sheet');
  const key = `${childId}|${skillIds.join(',')}|${count}|${shift}|${params.get('seed') ?? ''}|${sheetId ?? ''}`;

  useEffect(() => {
    if (!passed) return;
    let alive = true;
    void (async () => {
      const { repo } = await openRepo();
      const child = (await repo.listChildren()).find((each) => each.id === childId);
      const kept = child && sheetId !== null ? ((await repo.listPrintedSheets(child.id)).find((each) => each.id === sheetId) ?? null) : null;
      // A printed sheet is built from its own record, with the levels kept in it; a new one from the address.
      const made: SheetRequest | null = kept ? kept.request : child && sheetId === null ? { skillIds, count, shift, seed: Number(params.get('seed') ?? '1') || 1, grade: child.grade } : null;
      // A new sheet with Hindi letters skills keeps the words the child has heard by ear (the listening gate).
      const heard = child && made && !kept ? await heardFor(repo, child.id, requestSkills(made)) : null;
      const request: SheetRequest | null = made && heard ? { ...made, heard: [...heard].sort() } : made;
      const skills = request ? requestSkills(request) : [];
      if (!child || !request || skills.length === 0) {
        if (alive) setFound('missing');
        return;
      }
      const states = kept ? [] : await repo.getSkillStates(child.id);
      const sheet = buildSheet(skills, states, request);
      if (!alive) return;
      setRecord(kept);
      setFound({ child, sheet, request, states });
    })().catch((error: unknown) => {
      logError(error);
      if (alive) setFound('missing');
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the address decides the sheet
  }, [passed, key]);

  const back = (): void => {
    void navigate(`/parent/worksheets/${encodeURIComponent(childId)}`, { replace: true });
  };
  // Print keeps a new sheet in the child's printed sheets first, so it can be marked; a kept one just prints again.
  const print = async (): Promise<void> => {
    if (found === null || found === 'missing') return;
    if (!record) {
      const made = printedSheetFor(found.child, found.request, found.states, 'Worksheet');
      try {
        const { repo } = await openRepo();
        await repo.savePrintedSheet(made);
      } catch (error) {
        logError(error);
        setSaveError(true);
        return;
      }
      setRecord(made);
    }
    setSaveError(false);
    window.print();
  };
  if (!passed) return <Gate onPass={() => setPassed((n) => n + 1)} onCancel={() => void navigate('/', { replace: true })} />;
  if (found === null) return null;
  const day = now().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const seed = found === 'missing' ? 0 : found.request.seed;
  return (
    <main className={styles.page} data-parent-page="worksheet">
      {found === 'missing' ? (
        <Notice role="alert">This worksheet could not be made. Go back and choose again.</Notice>
      ) : (
        <>
          <article className={styles.sheet} aria-label="Worksheet" data-sheet-seed={seed}>
            <header className={styles.head}>
              <h1 className={styles.title}>Sprout worksheet</h1>
              <p className={styles.meta}>
                Name: <strong>{found.child.name}</strong> · {day}
              </p>
            </header>
            {found.sheet.left.length > 0 && (
              <p className={styles.note} data-left-off="">
                Left off: {found.sheet.left.map(({ skill }) => skill.name).join(', ')}, because {found.sheet.left.length === 1 ? 'it is' : 'they are'} answered by listening, with nothing for a grown-up to read aloud.
              </p>
            )}
            {(found.sheet.young || found.sheet.readAloud) && (
              <p className={styles.grownUp} data-grown-up={found.sheet.young ? '' : undefined} data-read-aloud-note={found.sheet.readAloud ? '' : undefined}>
                Grown-up: {found.sheet.young ? 'read each question aloud. ' : ''}
                {found.sheet.readAloud ? 'For a question with the ear, say the words under its number in Read aloud, on the answer key page. ' : ''}
                The little picture by each question shows what to do.
              </p>
            )}
            {found.sheet.sections.map((section, index) => (
              <Fragment key={`${index}|${section.skill.id}`}>
                {/* Today's plan: a small heading where each part starts. */}
                {section.part !== '' && section.part !== found.sheet.sections[index - 1]?.part && (
                  <h2 className={styles.title} data-sheet-part={section.kind}>
                    {section.part}
                  </h2>
                )}
                <PaperSection section={section} />
              </Fragment>
            ))}
            <p className={styles.seed}>Sheet {seed}</p>
          </article>
          <article className={`${styles.sheet} ${styles.key}`} aria-label="Answer key" data-answer-key="">
            <h2 className={styles.title}>Answer key</h2>
            {found.sheet.readAloud && (
              <section aria-label="Read aloud" data-read-aloud="">
                <h3 className={styles.sectionTitle}>Read aloud</h3>
                <ol className={styles.answers}>
                  {found.sheet.items
                    .filter((item) => item.readAloud)
                    .map((item) => (
                      <li key={item.number} value={item.number} data-script={item.number}>
                        Say: “{item.script}”
                      </li>
                    ))}
                </ol>
              </section>
            )}
            {found.sheet.readAloud && <h3 className={styles.sectionTitle}>Answers</h3>}
            <ol className={styles.answers}>
              {found.sheet.items.map((item) => (
                <li key={item.number} value={item.number} data-answer={item.number}>
                  {item.answer} <span className={styles.from}>({item.skill.code} {item.skill.name}{item.together ? ', done together' : ''})</span>
                </li>
              ))}
            </ol>
            <p className={styles.seed}>Sheet {seed}</p>
          </article>
        </>
      )}
      <div className={styles.screenOnly}>
        {saveError && <Notice role="alert">This sheet could not be kept in Printed sheets, so it was not printed. Tap Print to try again.</Notice>}
        <CenterRow>
          {found !== 'missing' && (
            <BigButton onClick={() => void print()}>
              <Icon name="printer" />
              Print
            </BigButton>
          )}
          <BigButton tone="quiet" onClick={back}>
            <Icon name="back" />
            Back
          </BigButton>
        </CenterRow>
      </div>
    </main>
  );
}
