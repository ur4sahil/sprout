import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { PracticeSheet as Sheet } from '../../app/paperPractice';
import { buildPractice, hasTopLine, hindiRepeats, isPracticeKind, kindName, kindsFor } from '../../app/paperPractice';
import { hasPass } from '../../app/pin';
import { isYoung } from '../../app/worksheet';
import BigButton from '../../components/BigButton';
import CenterRow from '../../components/CenterRow';
import Icon from '../../components/Icon';
import Notice from '../../components/Notice';
import { now } from '../../lib/clock';
import { logError } from '../../lib/errorLog';
import { openRepo } from '../../storage/index';
import type { Child } from '../../storage/schema';
import Gate from './Gate';
import styles from './Worksheet.module.css';
import ColourByNumber from './worksheet/ColourByNumber';
import ColourPictureView from './worksheet/ColourPictureView';
import CopySentence from './worksheet/CopySentence';
import CutAndGlue from './worksheet/CutAndGlue';
import TraceBlock from './worksheet/TraceBlock';
import WriteNumbers from './worksheet/WriteNumbers';
import PrintPdf from './worksheet/PrintPdf';
import { usePaperFit } from './worksheet/usePaperFit';

// /parent/practice-sheet?child=&kind=&items=&seed=. A paper-only practice sheet (plan section 21, W5), laid out
// for US Letter paper like a worksheet, with its answer key on a page of its own when it has answers. The
// address holds everything, so the same sheet prints again. Print makes the sheet as a PDF on the server (`PrintPdf`);
// only the sheet is in it: the buttons stay on screen.
function body(sheet: Sheet) {
  switch (sheet.kind) {
    case 'traceLetters':
      return sheet.letters.map((small) => {
        const capital = small.toUpperCase();
        return <TraceBlock key={small} name={`${capital} ${small}`} model={[capital, small]} repeat={[capital, capital, capital, small, small, small]} />;
      });
    case 'traceNumbers':
      return sheet.numbers.map((number) => <TraceBlock key={number} name={number} model={[number]} repeat={Array.from({ length: number.length === 1 ? 6 : 4 }, () => number)} />);
    case 'writeNumbers':
      return <WriteNumbers counts={sheet.counts} upTo={sheet.upTo} given={sheet.given} />;
    case 'sightWords':
      return sheet.words.map((word) => <TraceBlock key={word} name={word} model={[]} repeat={[word, word]} blankWrite />);
    case 'copySentence':
      return sheet.sentences.map((sentence, i) => <CopySentence key={sentence} number={i + 1} sentence={sentence} />);
    case 'colourByNumber':
      return <ColourByNumber picture={sheet.picture} sums={sheet.sums} colourKey={sheet.key} />;
    case 'cutAndGlue':
      return <CutAndGlue groups={sheet.groups} pictures={sheet.pictures} />;
    case 'traceHindiLetters':
      return sheet.letters.map((letter) => (
        <TraceBlock key={letter} name={letter} model={[letter]} repeat={Array.from({ length: hindiRepeats(letter) }, () => letter)} script="hindi" topLineLast={hasTopLine(letter)} />
      ));
    case 'traceHindiNumbers':
      return sheet.numbers.map((number) => <TraceBlock key={number} name={number} model={[number]} repeat={Array.from({ length: hindiRepeats(number) }, () => number)} script="hindi" />);
  }
}

export default function PracticeSheet() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [, setPassed] = useState(0);
  const [found, setFound] = useState<{ child: Child; sheet: Sheet } | null | 'missing'>(null);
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
  const passed = hasPass();
  const childId = params.get('child') ?? '';
  const kind = params.get('kind') ?? '';
  const items = (params.get('items') ?? '').split(',').filter((each) => each.length > 0);
  const seed = Number(params.get('seed') ?? '1') || 1;
  const key = `${childId}|${kind}|${items.join(',')}|${seed}`;

  useEffect(() => {
    if (!passed) return;
    let alive = true;
    void (async () => {
      const { repo } = await openRepo();
      const child = (await repo.listChildren()).find((each) => each.id === childId);
      if (!child || !isPracticeKind(kind) || !kindsFor(child.grade).includes(kind)) {
        if (alive) setFound('missing');
        return;
      }
      if (alive) setFound({ child, sheet: buildPractice({ kind, items, seed, grade: child.grade }) });
    })().catch((error: unknown) => {
      logError(error);
      if (alive) setFound('missing');
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the address decides the sheet
  }, [passed, key]);

  if (!passed) return <Gate onPass={() => setPassed((n) => n + 1)} onCancel={() => void navigate('/', { replace: true })} />;
  if (found === null) return null;
  const day = now().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  return (
    <main ref={mainRef} style={fit.style} className={styles.page} data-parent-page="practice-sheet">
      {/* The buttons first, above the sheet, as on a worksheet; they never print. */}
      <div className={`${styles.screenOnly} ${styles.controls}`} data-print-controls="">
        {found !== 'missing' && <PrintPdf main={() => mainBox.current} title={`Sprout practice sheet, sheet ${seed}`} />}
        <CenterRow>
          <BigButton tone="quiet" onClick={() => void navigate(`/parent/worksheets/${encodeURIComponent(childId)}`, { replace: true })}>
            <Icon name="back" />
            Back
          </BigButton>
        </CenterRow>
      </div>
      {found === 'missing' ? (
        <Notice role="alert">This practice sheet could not be made. Go back and choose again.</Notice>
      ) : (
        <>
          <article className={styles.sheet} aria-label="Practice sheet" data-practice-kind={found.sheet.kind} data-sheet-seed={seed}>
            <header className={styles.head}>
              <h1 className={styles.title}>{kindName(found.sheet.kind)}</h1>
              <p className={styles.meta}>
                Name: <strong>{found.child.name}</strong> · {day}
              </p>
            </header>
            {isYoung(found.child.grade) && (
              <p className={styles.grownUp} data-grown-up="">
                Grown-up: read each instruction aloud. The little picture beside it shows what to do.
              </p>
            )}
            {body(found.sheet)}
            <p className={styles.seed}>Sheet {seed}</p>
          </article>
          {found.sheet.answers.length > 0 && (
            <article className={`${styles.sheet} ${styles.key}`} aria-label="Answer key" data-answer-key="">
              <h2 className={styles.title} data-pdf-place="key">
                Answer key
              </h2>
              {found.sheet.kind === 'colourByNumber' && <ColourPictureView picture={found.sheet.picture} sums={found.sheet.sums} coloured />}
              <ul className={styles.answers}>
                {found.sheet.answers.map((answer, i) => (
                  <li key={i} data-answer="">
                    {answer}
                  </li>
                ))}
              </ul>
              <p className={styles.seed}>Sheet {seed}</p>
            </article>
          )}
        </>
      )}
    </main>
  );
}
