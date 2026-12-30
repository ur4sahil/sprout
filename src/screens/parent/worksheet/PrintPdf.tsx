import { useEffect, useRef, useState } from 'react';
import type { PdfProblem, SheetLayout } from '../../../app/sheetPdf';
import { PdfError, sheetForPdf, sheetPdfApi } from '../../../app/sheetPdf';
import BigButton from '../../../components/BigButton';
import CenterRow from '../../../components/CenterRow';
import Icon from '../../../components/Icon';
import Notice from '../../../components/Notice';
import { logError } from '../../../lib/errorLog';
import styles from '../Worksheet.module.css';

// Print on a worksheet, today's plan, a reprint or a paper practice sheet (plan section 21, the owner's choice of
// Dec 1, 2026): the server makes the sheet as a US Letter PDF with one print engine, so every device prints the same
// pages. A tap on Print sends the sheet and says "Making your PDF…"; then "Open PDF" opens the file in a new tab (on
// an iPhone's Home Screen app, a Safari view with Share, then Print), and where the device can share a file, "Share
// or print" hands the PDF to the share sheet. Both are taps of their own: an iPhone refuses to open or share anything
// once something has been awaited after a tap. When the PDF cannot be made (offline, the service busy or missing),
// "Print from this device" opens the device's own print box, in its own tap. When the first ask gets no answer in
// time, the app asks once more by itself and says "Still making your PDF…" (the owner's choice, Dec 4, 2026).
// `onPrint` runs in the Print tap itself (the worksheet keeps its printed-sheet record there). `onMade` hears where
// the server found each numbered question in the PDF made (null when it could not tell), for photo marking.

type Stage = { at: 'idle' } | { at: 'making'; again: boolean } | { at: 'ready'; url: string; file: File | null } | { at: 'failed'; problem: PdfProblem };

const PROBLEM_WORDS: Record<PdfProblem, string> = {
  offline: 'This device is offline, so the PDF could not be made.',
  slow: 'The PDF service was slow, so the PDF was not made. Tap Try again.',
  busy: 'The PDF maker is busy. Wait a few seconds, then try again.',
  unavailable: 'The PDF maker is not available right now.',
  signedOut: 'You are signed out, so the PDF could not be made. Sign in again to make it.',
  failed: 'The PDF could not be made.',
};

interface Props {
  main: () => HTMLElement | null;
  title: string;
  // May answer the printed sheet's own number: the PDF's pages then carry the page marks and that number.
  onPrint?: () => { sheet: number } | void;
  onMade?: (layout: SheetLayout | null) => void;
  // Make the PDF as soon as the page is shown, as if Print were tapped (the child's own Print button on home).
  autoStart?: boolean;
}

function canShareFile(file: File): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export default function PrintPdf({ main, title, onPrint, onMade, autoStart = false }: Props) {
  const [stage, setStage] = useState<Stage>({ at: 'idle' });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const make = (): void => {
    const mark = onPrint?.();
    const page = main();
    if (!page) {
      setStage({ at: 'failed', problem: 'failed' });
      return;
    }
    const sheet = sheetForPdf(page, title, document, mark ?? undefined);
    setStage({ at: 'making', again: false });
    void (async () => {
      try {
        const api = sheetPdfApi();
        const { url, layout } = await api.make(sheet, {
          onRetry: () => {
            if (alive.current) setStage({ at: 'making', again: true });
          },
        });
        onMade?.(layout);
        // The file itself too, for the share sheet; without it, Open PDF still works.
        const file = await api
          .fetchPdf(url)
          .then((blob) => new File([blob], 'sprout-worksheet.pdf', { type: 'application/pdf' }))
          .catch(() => null);
        if (alive.current) setStage({ at: 'ready', url, file: file && canShareFile(file) ? file : null });
      } catch (error) {
        const problem = error instanceof PdfError ? error.problem : 'failed';
        // Offline, slow, busy or signed out is said on the page; only a real failure goes in the error list.
        if (problem === 'failed') logError(error);
        if (alive.current) setStage({ at: 'failed', problem });
      }
    })();
  };

  // Started once, however often the effect runs.
  const started = useRef(false);
  const makeNow = useRef(make);
  makeNow.current = make;
  useEffect(() => {
    if (!autoStart || started.current) return;
    started.current = true;
    makeNow.current();
  }, [autoStart]);

  const share = (file: File): void => {
    // Called in the tap itself. A grown-up who closes the share sheet is not an error.
    navigator.share({ files: [file], title }).catch((error: unknown) => {
      if (error instanceof Error && error.name === 'AbortError') return;
      logError(error);
    });
  };

  return (
    <div className={styles.printPdf} data-print-pdf={stage.at}>
      <CenterRow>
        {stage.at === 'ready' ? (
          <>
            <a className={styles.openPdf} href={stage.url} target="_blank" rel="noopener noreferrer" data-open-pdf="">
              <Icon name="printer" />
              Open PDF
            </a>
            {stage.file && (
              <BigButton tone="quiet" onClick={() => stage.file && share(stage.file)}>
                Share or print
              </BigButton>
            )}
            {/* The server keeps a PDF for half an hour; the link opens nothing after that. */}
            <BigButton tone="quiet" onClick={make}>
              Make it again
            </BigButton>
          </>
        ) : (
          <BigButton onClick={make} disabled={stage.at === 'making'}>
            <Icon name="printer" />
            {stage.at === 'failed' ? 'Try again' : 'Print'}
          </BigButton>
        )}
      </CenterRow>
      {stage.at === 'making' && <Notice role="status">{stage.again ? 'Still making your PDF…' : 'Making your PDF…'}</Notice>}
      {stage.at === 'ready' && <Notice role="status">Your PDF is ready. Open it, then print it from there{stage.file ? ', or share it to a printer' : ''}.</Notice>}
      {stage.at === 'failed' && (
        <>
          <Notice role="alert">{PROBLEM_WORDS[stage.problem]} You can print from this device instead, though its pages may break differently.</Notice>
          <BigButton tone="quiet" onClick={() => window.print()}>
            <Icon name="printer" />
            Print from this device
          </BigButton>
        </>
      )}
    </div>
  );
}
