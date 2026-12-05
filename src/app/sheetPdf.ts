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
//
// Where things land on the paper (the owner's choice of Dec 4, 2026, for photo marking page by page): every element
// of the page with `data-pdf-place="<name>"` (each numbered question, `q<number>`, and the answer key, `key`) gets an
// empty link at its top in the copy sent. The browser writes each link onto the PDF page it is drawn on, and the
// server reads them back (worker/pdfLayout.ts) and answers which page each place is on.
//
// Reading answers on the phone (the owner's design of Dec 4, 2026): a sheet sent with `mark` (the printed sheet's own
// number) comes back with the page marks and page code drawn on its pages. For that the app must know exactly where
// the print engine put each choice, letter, badge and answer box, so every element with `data-pdf-box` gets a second
// empty link, laid over the whole of it, and the server answers each one's page and rectangle (`layout.boxes`).

import { z } from 'zod';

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
  mark?: { sheet: number }; // the printed sheet's own number: its pages get the page marks and this in their code
}

// What the server read back from the PDF: the sheet's own pages (the key's come after them) and the page of each place.
export const sheetLayoutSchema = z.object({
  pages: z.number().int().min(1),
  sheetPages: z.number().int().min(1),
  places: z.record(z.string(), z.number().int().min(1)),
  // A sheet sent with `mark`: each box's [page, x, y, width, height] in points, and what its page codes say.
  boxes: z.record(z.string(), z.tuple([z.number().int().min(1), z.number(), z.number(), z.number(), z.number()])).optional(),
  mark: z.object({ sheet: z.number().int().min(0), tag: z.number().int().min(0).max(255) }).optional(),
});
export type SheetLayout = z.infer<typeof sheetLayoutSchema>;

export interface MadePdf {
  url: string; // the address it can be opened at for a while (same origin)
  layout: SheetLayout | null; // null when the server could not read it back
}

export interface MakeOptions {
  // Called once, when the first ask is given up and the second one is about to be sent.
  onRetry?: () => void;
}

export interface SheetPdfApi {
  make(sheet: SheetForPdf, options?: MakeOptions): Promise<MadePdf>;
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
export const PLACE_NAME = /^[a-z0-9-]{1,20}$/;
// The link a place gets: empty, one pixel, out of the flow, so it changes nothing on the page. Tapped in the PDF it
// opens the app.
export const placeHref = (name: string): string => `/?sheet-place=${name}`;
const PLACE_STYLE = 'position:absolute;width:1px;height:1px;overflow:hidden';

function markPlaces(copy: HTMLElement, doc: Document): void {
  for (const place of copy.querySelectorAll<HTMLElement>('[data-pdf-place]')) {
    const name = place.getAttribute('data-pdf-place') ?? '';
    if (!PLACE_NAME.test(name)) continue;
    const link = doc.createElement('a');
    link.setAttribute('href', placeHref(name));
    link.setAttribute('aria-hidden', 'true');
    link.setAttribute('tabindex', '-1');
    link.setAttribute('style', PLACE_STYLE);
    link.setAttribute('data-pdf-link', name);
    place.prepend(link);
  }
}

// A box link: as large as the thing it lies over, which is made the link's frame (`position: relative` moves
// nothing). The name is the question's (`q12`, from the numbered question the thing is in) and then the thing's own
// (`o1` the second choice, `o1l` its letter, `b` the badge, `w0` the first box to write in, `t3` a letter to trace).
export const boxHref = (name: string): string => `/?sheet-box=${name}`;
const BOX_STYLE = 'position:absolute;inset:0;overflow:hidden';
const SVG = 'http://www.w3.org/2000/svg';

function markBoxes(copy: HTMLElement, doc: Document): void {
  for (const thing of copy.querySelectorAll<HTMLElement | SVGElement>('[data-pdf-box]')) {
    const question = thing.closest('[data-question]')?.getAttribute('data-question') ?? '';
    const name = `q${question}${thing.getAttribute('data-pdf-box') ?? ''}`;
    if (!/^\d{1,3}$/.test(question) || !PLACE_NAME.test(name)) continue;
    // A shape inside a drawing (a letter of a row to trace): the drawing's own kind of link goes round it.
    if (thing.namespaceURI === SVG) {
      const link = doc.createElementNS(SVG, 'a');
      link.setAttribute('href', boxHref(name));
      link.setAttribute('data-pdf-box-link', name);
      thing.replaceWith(link);
      link.append(thing);
      continue;
    }
    const style = thing.getAttribute('style') ?? '';
    if (/position\s*:/.test(style)) continue;
    thing.setAttribute('style', style.length > 0 ? `${style};position:relative` : 'position:relative');
    const link = doc.createElement('a');
    link.setAttribute('href', boxHref(name));
    link.setAttribute('aria-hidden', 'true');
    link.setAttribute('tabindex', '-1');
    link.setAttribute('style', BOX_STYLE);
    link.setAttribute('data-pdf-box-link', name);
    thing.append(link);
  }
}

// The printable page as HTML: a copy of the page's main element (which carries the print choices as data
// attributes) without its screen-only buttons, and the paths of the app's own stylesheets on the page.
export function sheetForPdf(main: HTMLElement, title: string, doc: Document = document, mark?: { sheet: number }): SheetForPdf {
  const copy = main.cloneNode(true) as HTMLElement;
  for (const screenOnly of copy.querySelectorAll('[data-print-controls]')) screenOnly.remove();
  if (mark) markBoxes(copy, doc);
  markPlaces(copy, doc);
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
  return { html: copy.outerHTML, styles, title, ...(mark ? { mark } : {}) };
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
      const body = (await reply.json().catch(() => ({}))) as { url?: unknown; layout?: unknown };
      if (typeof body.url !== 'string' || !body.url.startsWith('/api/sheet-pdf/')) throw new PdfError('failed');
      const layout = sheetLayoutSchema.safeParse(body.layout);
      return { url: body.url, layout: layout.success ? layout.data : null };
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
