// Worksheet PDFs (plan section 21, the owner's choice of Dec 1, 2026): every device prints the same Letter PDF, made
// by one print engine on the server (`POST /api/sheet-pdf`), because each device's own print box breaks the pages its
// own way (an iPhone overlapped questions, cut boxes in half and printed the key in one long column). The app sends
// the sheet it has drawn, with its print choices applied, and the server gives back a short-lived address of the PDF.
// Tests swap the call for a stand-in with setSheetPdfApiForTests.
//
// Waiting (the owner's choice, Dec 4, 2026, after one PDF took 75 seconds in the print engine where the same sheet
// took 2 to 4, while the iPhone app went to the background and its request was lost): the app waits PDF_FIRST_WAIT_MS,
// then quietly asks once more and waits PDF_RETRY_WAIT_MS. A lost request (no reply in time, or a network error) is
// asked again the same way, but only while the device says it is online. The second ask waits until the app is on
// screen again. Only when the device says it is offline is the problem 'offline'; a lost request on a device that is
// online is 'slow'. There is never more than one second ask.

export type PdfProblem = 'offline' | 'slow' | 'busy' | 'unavailable' | 'signedOut' | 'failed';

export class PdfError extends Error {
  problem: PdfProblem;
  constructor(problem: PdfProblem) {
    super(`The PDF could not be made: ${problem}`);
    this.name = 'PdfError';
    this.problem = problem;
  }
}

export interface SheetForPdf {
  html: string; // the page's main element, with the buttons left out
  styles: string[]; // the app's built stylesheets, as paths (/assets/....css)
  title: string;
}

export interface MakeOptions {
  // Called once, when the first ask is given up and the second one is about to be sent.
  onRetry?: () => void;
}

export interface SheetPdfApi {
  // Makes the PDF; gives the address it can be opened at for a while (same origin).
  make(sheet: SheetForPdf, options?: MakeOptions): Promise<string>;
  // The PDF itself, for the share sheet.
  fetchPdf(url: string): Promise<Blob>;
}

// How long the app waits for the PDF: the first ask, then the one second ask. After that it gives up and offers the
// device's own print.
export const PDF_FIRST_WAIT_MS = 20_000;
export const PDF_RETRY_WAIT_MS = 60_000;

// What the server's answer means for the grown-up.
export function problemOf(status: number): PdfProblem {
  if (status === 401) return 'signedOut';
  if (status === 429) return 'busy';
  if (status === 503 || status === 404) return 'unavailable';
  return 'failed';
}

const STYLESHEET_PATH = /^\/assets\/[A-Za-z0-9._-]+\.css$/;

// The printable page as HTML: a copy of the page's main element (which carries the print choices as data
// attributes) without its screen-only buttons, and the paths of the app's own stylesheets on the page.
export function sheetForPdf(main: HTMLElement, title: string, doc: Document = document): SheetForPdf {
  const copy = main.cloneNode(true) as HTMLElement;
  for (const screenOnly of copy.querySelectorAll('[data-print-controls]')) screenOnly.remove();
  const origin = doc.location?.origin ?? '';
  const styles: string[] = [];
  for (const link of doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')) {
    let address: URL;
    try {
      address = new URL(link.href, doc.baseURI);
    } catch {
      continue;
    }
    if (address.origin === origin && STYLESHEET_PATH.test(address.pathname) && !styles.includes(address.pathname)) styles.push(address.pathname);
  }
  return { html: copy.outerHTML, styles, title };
}

function deviceOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

// A request that got no answer: 'offline' only when the device says so, otherwise the service was slow.
function lostProblem(): PdfProblem {
  return deviceOffline() ? 'offline' : 'slow';
}

// Resolves at once while the app is on screen, otherwise when it comes back.
function whenVisible(): Promise<void> {
  if (typeof document === 'undefined' || document.visibilityState !== 'hidden') return Promise.resolve();
  return new Promise((resolve) => {
    const back = (): void => {
      if (document.visibilityState === 'hidden') return;
      document.removeEventListener('visibilitychange', back);
      resolve();
    };
    document.addEventListener('visibilitychange', back);
  });
}

// One ask: the server's reply, or null when none came within `waitMs` or the network failed.
async function askOnce(sheet: SheetForPdf, waitMs: number): Promise<Response | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), waitMs);
  try {
    return await fetch('/api/sheet-pdf', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sheet),
      signal: stop.signal,
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function httpSheetPdfApi(): SheetPdfApi {
  return {
    async make(sheet, options) {
      if (deviceOffline()) throw new PdfError('offline');
      let reply = await askOnce(sheet, PDF_FIRST_WAIT_MS);
      if (!reply) {
        if (deviceOffline()) throw new PdfError('offline');
        options?.onRetry?.();
        await whenVisible();
        reply = await askOnce(sheet, PDF_RETRY_WAIT_MS);
        if (!reply) throw new PdfError(lostProblem());
      }
      if (!reply.ok) throw new PdfError(problemOf(reply.status));
      const body = (await reply.json().catch(() => ({}))) as { url?: unknown };
      if (typeof body.url !== 'string' || !body.url.startsWith('/api/sheet-pdf/')) throw new PdfError('failed');
      return body.url;
    },
    async fetchPdf(url) {
      let reply: Response;
      try {
        reply = await fetch(url, { cache: 'no-store' });
      } catch {
        throw new PdfError(lostProblem());
      }
      if (!reply.ok) throw new PdfError(problemOf(reply.status));
      return await reply.blob();
    },
  };
}

let current: SheetPdfApi | null = null;

export function sheetPdfApi(): SheetPdfApi {
  current ??= httpSheetPdfApi();
  return current;
}

export function setSheetPdfApiForTests(api: SheetPdfApi | null): void {
  current = api;
}
