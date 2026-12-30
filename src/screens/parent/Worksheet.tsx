import { heardFor } from '../../app/hindiGate';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { endPassButPrint, hasPass, hasPrintPass } from '../../app/pin';
import { paperCodeOf, paperLayoutFor } from '../../app/paperLayout';
import { pageLayoutFor } from '../../app/photoPages';
import { printTodaysPlan } from '../../app/printPlan';
import { printedSheetFor, requestSkills } from '../../app/planSheet';
import { sameSheet } from '../../app/sheetLists';
import type { SheetLayout } from '../../app/sheetPdf';
import type { Sheet, SheetRequest, Shift } from '../../app/worksheet';
import { buildSheet } from '../../app/worksheet';
import BigButton from '../../components/BigButton';
import CenterRow from '../../components/CenterRow';
import Icon from '../../components/Icon';
import LinkButton from '../../components/LinkButton';
import Notice from '../../components/Notice';
import { now } from '../../lib/clock';
import { logError } from '../../lib/errorLog';
import { openRepo } from '../../storage/index';
import type { Child, PrintedSheet, SkillState } from '../../storage/schema';
import Gate from './Gate';
import styles from './Worksheet.module.css';
import PaperSection from './worksheet/PaperSection';
import type { PrintChoice } from './worksheet/PrintChoices';
import PrintChoices from './worksheet/PrintChoices';
import PrintPdf from './worksheet/PrintPdf';
import { usePaperFit } from './worksheet/usePaperFit';

// /parent/worksheet?child=&skills=&n=&shift=&seed=. A worksheet and its answer key, laid out for US Letter
// paper (plan section 21): the same page on every device, shown smaller on a narrow screen. The address holds everything, so the same sheet prints again. Only the sheet
// is printed: the buttons stay on the screen. Print keeps the sheet in the child's printed sheets (W2), so it
// can be marked. /parent/worksheet?child=&sheet=<id> builds a printed sheet again from its record, the same sheet.
// The two print choices (answer key, worked examples) only keep those parts off the paper; they are remembered in
// the device record. The questions, their numbers, the marking and the kept record never depend on them.
export default function Worksheet() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [, setPassed] = useState(0);
  const [found, setFound] = useState<{ child: Child; sheet: Sheet; request: SheetRequest; states: SkillState[] } | null | 'missing'>(null);
  const [record, setRecordState] = useState<PrintedSheet | null>(null);
  // The record as it is now, for the PDF's answer, which comes after the tap that kept it.
  const recordNow = useRef<PrintedSheet | null>(null);
  const setRecord = (next: PrintedSheet | null): void => {
    recordNow.current = next;
    setRecordState(next);
  };
  const [saveError, setSaveError] = useState(false);
  const [choice, setChoice] = useState<PrintChoice>({ answerKey: true, workedExamples: true });
  const [choiceError, setChoiceError] = useState(false);
  const fit = usePaperFit();
  // The page itself, for the PDF: the paper fit watches it too.
  const mainBox = useRef<HTMLElement | null>(null);
  const fitRef = fit.ref;
  const mainRef = useCallback(
    (box: HTMLElement | null) => {
      mainBox.current = box;
      fitRef(box);
    },
    [fitRef],
  );
  const fromHome = params.get('back') === 'home';
  const passed = fromHome ? hasPrintPass() : hasPass();
  const childId = params.get('child') ?? '';
  const skillIds = (params.get('skills') ?? '').split(',').filter((id) => id.length > 0);
  const count = Math.min(Math.max(Number(params.get('n') ?? '10') || 10, 1), 40);
  const shift = (Number(params.get('shift') ?? '0') || 0) as Shift;
  const sheetId = params.get('sheet');
  // From the child's own Print button on home (`planPrintPath`): today's plan sheet is made once the PIN is passed,
  // its PDF starts by itself (`auto`), and Back goes to the child's home.
  const planToday = params.get('plan') === 'today' && sheetId === null;
  const auto = params.get('auto') === '1';
  const autoUsed = useRef(false);
  const [nothingFor, setNothingFor] = useState<string | null>(null);
  const key = `${childId}|${skillIds.join(',')}|${count}|${shift}|${params.get('seed') ?? ''}|${sheetId ?? ''}`;

  useEffect(() => {
    if (!passed) return;
    let alive = true;
    void (async () => {
      const { repo } = await openRepo();
      const child = (await repo.listChildren()).find((each) => each.id === childId);
      if (planToday && child) {
        // One plan sheet a day: the one kept today when the plan is the same (printTodaysPlan).
        const plan = await printTodaysPlan(child);
        if (!alive) return;
        if (!plan) setNothingFor(child.name);
        else void navigate(`/parent/worksheet?child=${encodeURIComponent(child.id)}&sheet=${encodeURIComponent(plan.id)}&back=home&auto=1`, { replace: true });
        return;
      }
      const kept = child && sheetId !== null ? ((await repo.listPrintedSheets(child.id)).find((each) => each.id === sheetId) ?? null) : null;
      // A printed sheet is built from its own record, with the levels kept in it; a new one from the address.
      const made: SheetRequest | null = kept ? kept.request : child && sheetId === null ? { skillIds, count, shift, seed: Number(params.get('seed') ?? '1') || 1, grade: child.grade, distinct: true, apart: true } : null;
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
      const device = await repo.getDeviceState();
      if (!alive) return;
      setChoice({ answerKey: device.printAnswerKey, workedExamples: device.printWorkedExamples });
      // A made sheet printed already today, the very same one and not marked yet: Print keeps to its record rather
      // than keeping a second (the owner's choice, Dec 4, 2026).
      const again = kept ? null : sameSheet(await repo.listPrintedSheets(child.id), printedSheetFor(child, request, states, 'Worksheet'));
      if (!alive) return;
      setRecord(kept ?? again);
      setFound({ child, sheet, request, states });
    })().catch((error: unknown) => {
      logError(error);
      if (alive) setFound('missing');
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the address decides the sheet
  }, [passed, key, planToday]);

  const back = (): void => {
    // Back on the child's home the gate is closed again, but for printing the plan once more.
    if (fromHome) endPassButPrint();
    void navigate(fromHome ? '/home' : `/parent/worksheets/${encodeURIComponent(childId)}`, { replace: true });
  };
  // A print choice applies at once and is remembered on this device for the next sheet.
  const choose = async (next: PrintChoice): Promise<void> => {
    setChoice(next);
    try {
      const { repo } = await openRepo();
      await repo.updateDeviceState({ printAnswerKey: next.answerKey, printWorkedExamples: next.workedExamples });
      setChoiceError(false);
    } catch (error) {
      logError(error);
      setChoiceError(true);
    }
  };
  // Print (plan section 21): the server makes the PDF (`PrintPdf`). In the Print tap itself a new sheet is kept in the
  // child's printed sheets, so it can be marked; a kept one is just made again. It answers the sheet's own number,
  // which the PDF's pages then carry in their page code (answers read on the phone, Dec 4, 2026).
  const keep = (): { sheet: number } | void => {
    if (found === null || found === 'missing') return;
    autoUsed.current = true;
    setSaveError(false);
    if (record && !saveError) return { sheet: paperCodeOf(record.id) };
    // A sheet that could not be kept is tried again as the very same one: its number is already in the page code of
    // any PDF made, and where its questions are is already in it.
    const made = recordNow.current ?? printedSheetFor(found.child, found.request, found.states, 'Worksheet');
    setRecord(made);
    void (async () => {
      try {
        const { repo } = await openRepo();
        await repo.savePrintedSheet(made);
      } catch (error) {
        logError(error);
        setSaveError(true);
      }
    })();
    return { sheet: paperCodeOf(made.id) };
  };
  // The PDF is made: where it put each question is kept on the printed sheet, so it can be photographed page by page
  // for marking (Dec 4, 2026). The PDF made last is the one printed, so its layout replaces any before it.
  const pdfMade = (layout: SheetLayout | null): void => {
    const current = recordNow.current;
    if (found === null || found === 'missing' || !current || current.markedAt !== null) return;
    const pageLayout = pageLayoutFor(found.sheet, layout);
    // Where every choice and answer box is, when the PDF carries the page marks for this sheet.
    const paperLayout = layout?.mark?.sheet === paperCodeOf(current.id) ? paperLayoutFor(found.sheet, layout) : null;
    if (JSON.stringify(pageLayout) === JSON.stringify(current.pageLayout) && JSON.stringify(paperLayout) === JSON.stringify(current.paperLayout)) return;
    const next: PrintedSheet = { ...current, pageLayout, paperLayout, updatedAt: now().toISOString() };
    setRecord(next);
    void (async () => {
      try {
        const { repo } = await openRepo();
        await repo.savePrintedSheet(next);
        // This keeps the sheet itself too, if it could not be kept when Print was tapped.
        setSaveError(false);
      } catch (error) {
        // Not kept: the sheet can still be marked from photos, without page numbers.
        logError(error);
      }
    })();
  };
  if (!passed) return <Gate onPass={() => setPassed((n) => n + 1)} onCancel={() => void navigate(fromHome ? '/home' : '/', { replace: true })} />;
  if (nothingFor !== null) {
    return (
      <main className={styles.page} data-parent-page="worksheet">
        <Notice role="status">Nothing is left in {nothingFor}'s plan for today.</Notice>
        <CenterRow>
          <BigButton tone="quiet" onClick={back}>
            <Icon name="back" />
            Back
          </BigButton>
        </CenterRow>
      </main>
    );
  }
  if (found === null) return null;
  const day = now().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const seed = found === 'missing' ? 0 : found.request.seed;
  return (
    <main ref={mainRef} style={fit.style} className={styles.page} data-parent-page="worksheet" data-print-key={choice.answerKey ? 'on' : 'off'} data-print-examples={choice.workedExamples ? 'on' : 'off'}>
      {/* The buttons and the print choices come first, above the sheet, and never print (the owner's choice, Dec 1, 2026). */}
      <div className={`${styles.screenOnly} ${styles.controls}`} data-print-controls="">
        {/* A new PDF when a print choice changes: the one made before has the old choice. */}
        {found !== 'missing' && <PrintPdf key={`${choice.answerKey}|${choice.workedExamples}`} main={() => mainBox.current} title={`Sprout worksheet, sheet ${seed}`} onPrint={keep} onMade={pdfMade} autoStart={auto && !autoUsed.current} />}
        <CenterRow>
          <BigButton tone="quiet" onClick={back}>
            <Icon name="back" />
            Back
          </BigButton>
        </CenterRow>
        {found !== 'missing' && <PrintChoices choice={choice} onChange={(next) => void choose(next)} />}
        {saveError && (
          <>
            <Notice role="alert">This sheet could not be kept in Printed sheets, so it cannot be marked yet.</Notice>
            <LinkButton onClick={keep}>Keep it in Printed sheets</LinkButton>
          </>
        )}
        {choiceError && <Notice role="alert">This choice could not be saved. It still applies to this sheet.</Notice>}
      </div>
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
                {found.sheet.readAloud ? 'For a question with the ear, say the words written with it.' : ''}
              </p>
            )}
            {found.sheet.sections.map((section, index) => (
              // Today's plan: the part's name where each part starts, on the line of its first skill's heading.
              <PaperSection key={`${index}|${section.skill.id}`} section={section} startsPart={section.part !== '' && section.part !== found.sheet.sections[index - 1]?.part} />
            ))}
            <p className={styles.seed}>Sheet {seed}</p>
          </article>
          <article className={`${styles.sheet} ${styles.key}`} aria-label="Answer key" data-answer-key="">
            <h2 className={`${styles.title} ${styles.keyOnly}`} data-pdf-place="key">
              Answer key
            </h2>
            <div className={styles.keyOnly} data-key-answers="">
              <ol className={`${styles.answers} ${styles.keyColumns}`}>
                {found.sheet.items.map((item) => (
                  <li key={item.number} value={item.number} data-answer={item.number}>
                    {item.answer}
                    {item.together && <span className={styles.from}> (together)</span>}
                  </li>
                ))}
              </ol>
            </div>
            <p className={styles.seed}>Sheet {seed}</p>
          </article>
        </>
      )}
    </main>
  );
}
