import type { BrowserRunPDFOptions } from '@cloudflare/workers-types';
import { z } from 'zod';
import { json } from './auth';
import { readText } from './body';
import { MAX_CODE_PAGE, layoutTag } from './pageCode';
import type { PdfBox, PdfLayout } from './pdfLayout';
import { openPdf, readPdfBoxes, readPdfLayout } from './pdfLayout';
import { stampPdf } from './pdfMarks';
import type { SheetPdfStore } from './store';

// Worksheet PDFs (plan section 21, the owner's choice of Dec 1, 2026: every device prints the same Letter PDF, made
// by one print engine). The device sends the sheet it has drawn, as HTML, with the app's own stylesheets named by
// path; Cloudflare's browser (Browser Run, the `BROWSER` binding, the `pdf` quick action) lays it out on US Letter
// and the PDF is kept for PDF_LIFETIME_MS under a random id, so the device can open it from a plain address.
//
// The HTML comes from a device, so it is never trusted: the body is capped, every script, frame, form, style and
// link element and every event attribute is taken out (`cleanSheetHtml`), the page is drawn with JavaScript off,
// and the browser may load nothing but the app's own files (`allowRequestPattern`), so this cannot be used to fetch
// another address or run a script.

export const MAX_SHEET_BYTES = 4 * 1024 * 1024; // the request: a long plan sheet's HTML is under 1 MB
export const MAX_STYLESHEETS = 20;
export const PDF_LIFETIME_MS = 30 * 60 * 1000;
export const PDF_ROUTE = /^\/api\/sheet-pdf\/([0-9a-f]{32})$/;
const STYLESHEET_PATH = /^\/assets\/[A-Za-z0-9._-]+\.css$/;

export type PdfMaker = (options: BrowserRunPDFOptions) => Promise<Response>;

export interface SheetPdfDeps {
  appOrigin: string;
  sheetPdfs: SheetPdfStore;
  // The browser, or null where there is none (local runs, unit tests without a stand-in).
  pdfMaker: PdfMaker | null;
  now: () => Date;
  defer: (work: Promise<void>) => void;
  // For tests: the second render's time budget (SECOND_PASS when left out).
  pdfBudget?: { startBeforeMs: number; replyByMs: number };
}

// The second render's time budget (see makeSheetPdf): well inside the app's first wait of 20 seconds.
export const SECOND_PASS = { startBeforeMs: 8000, replyByMs: 15_000 };

const sheetBody = z.object({
  html: z.string().min(1),
  styles: z.array(z.string()).max(MAX_STYLESHEETS),
  title: z.string().max(200).default('Sprout worksheet'),
  // The printed sheet's own number (the owner's design of Dec 4, 2026: answers read on the phone). When it is given,
  // the sheet's pages get the page marks and the page code that says this number (worker/pdfMarks.ts).
  mark: z.object({ sheet: z.number().int().min(0).max(0xffffffff) }).optional(),
});

// Elements dropped with everything inside them, and elements dropped alone (they have no content of their own to
// lose). An SVG animation could set a link after the checks below, and paper does not move.
const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'frame', 'frameset', 'object', 'applet', 'template', 'noscript', 'noembed', 'noframes', 'xmp', 'title', 'textarea', 'select', 'form', 'portal', 'math', 'foreignobject']);
const DROP_ALONE = new Set(['link', 'meta', 'base', 'embed', 'input', 'button', 'param', 'source', 'track', 'html', 'head', 'body', 'animate', 'set', 'animatetransform', 'animatemotion', 'animatecolor', 'discard']);
const URL_ATTRIBUTES = new Set(['href', 'src', 'xlink:href', 'action', 'formaction', 'poster', 'background', 'data', 'cite', 'longdesc', 'usemap', 'manifest', 'codebase', 'xml:base']);
// Attributes that hold CSS, which can name a file to load.
const CSS_ATTRIBUTES = new Set(['style', 'fill', 'stroke', 'filter', 'mask', 'clip-path', 'marker', 'marker-start', 'marker-mid', 'marker-end', 'cursor']);
const DROP_ATTRIBUTES = new Set(['srcset', 'srcdoc', 'formaction', 'action', 'ping', 'http-equiv', 'autofocus', 'contenteditable']);
const ATTRIBUTE_NAME = /^[A-Za-z_:][-A-Za-z0-9_:.]*$/;

// Named characters left after `decodeForCheck`, other than the ones a browser writes itself. None can be part of an
// address the app makes.
const UNREAD_ENTITY = /&(?!(amp|quot|apos|lt|gt);)[a-z][a-z0-9]*;/i;

function decodeForCheck(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16) % 0x110000))
    .replace(/&#([0-9]+);?/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10) % 0x110000))
    .replace(/&colon;/gi, ':')
    .replace(/&(tab|newline);/gi, '')
    .split('')
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code > 0x20 && (code < 0x7f || code > 0x9f);
    })
    .join('');
}

// CSS that loads nothing: no url() but one of a thing in the same drawing (`url(#shade)`), no image function, no
// import, and no backslash, which could spell any of them another way. The app's own sheets write none of these.
export function isSafeCss(value: string): boolean {
  const plain = decodeForCheck(value).replace(/&(quot|apos|#39);/gi, '').toLowerCase();
  if (plain.includes('\\') || UNREAD_ENTITY.test(plain)) return false;
  if (/@import|image-set\(|(^|[^a-z-])(image|src)\(/.test(plain)) return false;
  return [...plain.matchAll(/url\((.?)(.?)/g)].every(([, first, second]) => first === '#' || ((first === '"' || first === "'") && second === '#'));
}

// A link inside the sheet may only point inside the app: a path, or a picture written into the page.
export function isSafeUrl(value: string): boolean {
  const plain = decodeForCheck(value).toLowerCase();
  // A named character this does not know (&sol; is a slash): refused, since the browser would read it.
  if (UNREAD_ENTITY.test(plain)) return false;
  if (plain.startsWith('data:image/') && !plain.startsWith('data:image/svg')) return true;
  if (plain.startsWith('//') || plain.startsWith('\\') || plain.startsWith('/\\')) return false;
  const scheme = /^([a-z][a-z0-9+.-]*):/.exec(plain);
  return scheme === null;
}

interface Attribute {
  name: string;
  value: string | null;
}

// Reads one tag's attributes from `at` (just after the tag name) to its closing `>`. Gives the attributes and where
// the tag ends (after the `>`), honouring quotes so a `>` inside a value does not end the tag.
function readAttributes(html: string, at: number): { attributes: Attribute[]; end: number } {
  const attributes: Attribute[] = [];
  let i = at;
  const n = html.length;
  while (i < n) {
    while (i < n && /[\s/]/.test(html[i] ?? '')) i += 1;
    if (i >= n) break;
    if (html[i] === '>') return { attributes, end: i + 1 };
    let name = '';
    while (i < n && !/[\s/>=]/.test(html[i] ?? '')) {
      name += html[i];
      i += 1;
    }
    while (i < n && /\s/.test(html[i] ?? '')) i += 1;
    let value: string | null = null;
    if (html[i] === '=') {
      i += 1;
      while (i < n && /\s/.test(html[i] ?? '')) i += 1;
      const quote = html[i];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, i + 1);
        const stop = close === -1 ? n : close;
        value = html.slice(i + 1, stop);
        i = stop + 1;
      } else {
        let raw = '';
        while (i < n && !/[\s>]/.test(html[i] ?? '')) {
          raw += html[i];
          i += 1;
        }
        value = raw;
      }
    }
    if (name.length > 0) attributes.push({ name, value });
  }
  return { attributes, end: n };
}

function keepAttribute({ name, value }: Attribute): boolean {
  const lower = name.toLowerCase();
  if (!ATTRIBUTE_NAME.test(name)) return false;
  if (lower.startsWith('on')) return false;
  if (DROP_ATTRIBUTES.has(lower)) return false;
  if (URL_ATTRIBUTES.has(lower) && value !== null && !isSafeUrl(value)) return false;
  if (CSS_ATTRIBUTES.has(lower) && value !== null && !isSafeCss(value)) return false;
  return true;
}

function writeAttribute({ name, value }: Attribute): string {
  return value === null ? ` ${name}` : ` ${name}="${value.replace(/"/g, '&quot;').replace(/</g, '&lt;')}"`;
}

// The sheet's HTML with nothing in it that runs, loads a page or leaves the app: tags are read one by one and written
// again with only the attributes that are kept. Text between tags is kept as it is.
export function cleanSheetHtml(html: string): string {
  let out = '';
  let i = 0;
  const n = html.length;
  while (i < n) {
    const open = html.indexOf('<', i);
    if (open === -1) {
      out += html.slice(i);
      break;
    }
    out += html.slice(i, open);
    const next = html[open + 1] ?? '';
    if (html.startsWith('<!--', open)) {
      const close = html.indexOf('-->', open + 4);
      i = close === -1 ? n : close + 3;
      continue;
    }
    if (next === '!' || next === '?') {
      const close = html.indexOf('>', open);
      i = close === -1 ? n : close + 1;
      continue;
    }
    const closing = next === '/';
    const nameAt = open + (closing ? 2 : 1);
    const nameMatch = /^[A-Za-z][A-Za-z0-9:-]*/.exec(html.slice(nameAt, nameAt + 64));
    if (!nameMatch) {
      out += '&lt;';
      i = open + 1;
      continue;
    }
    const tag = nameMatch[0];
    const lower = tag.toLowerCase();
    const { attributes, end } = readAttributes(html, nameAt + tag.length);
    if (closing) {
      if (!DROP_WITH_CONTENT.has(lower) && !DROP_ALONE.has(lower)) out += `</${tag}>`;
      i = end;
      continue;
    }
    if (DROP_WITH_CONTENT.has(lower)) {
      // Everything up to its own closing tag goes too (an unclosed one takes the rest of the page).
      const closeTag = new RegExp(`</${lower}[\\s>/]`, 'i');
      const rest = html.slice(end);
      const found = closeTag.exec(rest);
      if (!found) {
        i = n;
        continue;
      }
      const after = html.indexOf('>', end + found.index);
      i = after === -1 ? n : after + 1;
      continue;
    }
    if (DROP_ALONE.has(lower)) {
      i = end;
      continue;
    }
    const selfClosing = html[end - 2] === '/';
    out += `<${tag}${attributes.filter(keepAttribute).map(writeAttribute).join('')}${selfClosing ? ' /' : ''}>`;
    i = end;
  }
  return out;
}

function escapeText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

// The page the browser draws: the cleaned sheet, the app's stylesheets from its own address, and a base address so
// the pictures (/art/...) and the fonts load from the app.
// `sheetPages`, when given, is the number of the sheet's own pages (the pages before the answer key): the server's
// own rule after the app's stylesheets writes it into "Page N of M" (`pageCountStyle`).
export function sheetDocument(appOrigin: string, body: string, styles: string[], title: string, sheetPages: number | null = null): string {
  const links = styles.map((path) => `<link rel="stylesheet" href="${escapeText(appOrigin + path)}">`).join('');
  const count = sheetPages === null ? '' : `<style>${pageCountStyle(sheetPages)}</style>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><base href="${escapeText(appOrigin)}/"><title>${escapeText(title)}</title>${links}${count}</head><body>${cleanSheetHtml(body)}</body></html>`;
}

// "Page N of M" at the foot of every page of a sheet (the owner's choice of Dec 4, 2026). The app's stylesheet
// (Worksheet.module.css) names the sheet's pages SHEET_PAGE and the key's KEY_PAGE, and writes "Page N of M" with M
// every page in the file, key and all, and "Answer key" on the key's pages. CSS cannot count only the sheet's own
// pages, so when a key follows them the PDF is made a second time with this rule, which writes the real M. The
// words at the foot sit in the page's margin, so the second PDF breaks its pages exactly as the first.
export const SHEET_PAGE = 'sheet-page';
export const KEY_PAGE = 'answer-key-page';
export const KEY_PLACE = 'key';
export const pageCountStyle = (sheetPages: number): string => `@page ${SHEET_PAGE} { @bottom-center { content: "Page " counter(page) " of ${Math.max(1, Math.floor(sheetPages))}"; } }`;

// What the app is told about a made PDF: how many pages the sheet itself has (before the key) and the page each
// numbered question is on, so a grown-up can photograph it page by page for marking.
export interface SheetLayout {
  pages: number; // every page, key and all
  sheetPages: number; // the sheet's own pages
  places: Record<string, number>;
  // When the pages were marked: where every box is (`readPdfBoxes`), and what the page codes say.
  boxes?: Record<string, PdfBox>;
  mark?: { sheet: number; tag: number };
}

// The boxes on the sheet's own pages, and the tag that stands for where they all are: two PDFs that lay out alike
// have the same tag, so either print can be photographed.
export function sheetBoxes(boxes: Record<string, PdfBox>, sheetPages: number): { boxes: Record<string, PdfBox>; tag: number } {
  const kept: Record<string, PdfBox> = {};
  for (const name of Object.keys(boxes).sort()) {
    const box = boxes[name];
    if (box && box[0] <= sheetPages) kept[name] = box;
  }
  return { boxes: kept, tag: layoutTag(JSON.stringify(kept)) };
}

export function sheetLayout(read: PdfLayout | null): SheetLayout | null {
  if (!read) return null;
  const key = read.places[KEY_PLACE];
  const sheetPages = key !== undefined && key > 1 ? key - 1 : read.pages;
  return { pages: read.pages, sheetPages, places: read.places };
}

// What the browser is asked to do: Letter paper, the sheet's own @page margins, backgrounds printed, JavaScript off,
// and only the app's own files (and pictures written into the page) loaded.
export function pdfOptions(appOrigin: string, html: string): BrowserRunPDFOptions {
  return {
    html,
    setJavaScriptEnabled: false,
    emulateMediaType: 'print',
    allowRequestPattern: [`^${escapeRegex(appOrigin)}/`, '^data:image/'],
    gotoOptions: { waitUntil: 'networkidle0', timeout: 45000 },
    viewport: { width: 816, height: 1056 },
    cacheTTL: 0,
    pdfOptions: { format: 'letter', printBackground: true, preferCSSPageSize: true, timeout: 60000 },
  };
}

function newId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

// POST /api/sheet-pdf (behind the session): { html, styles, title } → { id, url }, the PDF kept for PDF_LIFETIME_MS.
export async function makeSheetPdf(deps: SheetPdfDeps, request: Request): Promise<Response> {
  const text = await readText(request, MAX_SHEET_BYTES);
  if (text === null) return json(413, { error: 'too_big' });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return json(400, { error: 'bad_request' });
  }
  const parsed = sheetBody.safeParse(raw);
  if (!parsed.success) return json(400, { error: 'bad_request' });
  if (!parsed.data.styles.every((path) => STYLESHEET_PATH.test(path))) return json(400, { error: 'bad_styles' });
  if (!deps.pdfMaker) return json(503, { error: 'no_pdf' });
  const made = deps.now();
  deps.defer(deps.sheetPdfs.sweep(new Date(made.getTime() - PDF_LIFETIME_MS)).catch(() => undefined));
  const html = sheetDocument(deps.appOrigin, parsed.data.html, parsed.data.styles, parsed.data.title);
  // How long the browser took, for the logs: the binding's own X-Browser-Ms-Used header says 0 for a quick action,
  // and one PDF took 75 seconds on Dec 4, 2026 where the same sheet took 2 to 4 (a measure only, so Date.now).
  const started = Date.now();
  const reply = await deps.pdfMaker(pdfOptions(deps.appOrigin, html));
  const browserMs = Date.now() - started;
  if (reply.status === 429) {
    console.log('sheet pdf busy after', browserMs, 'ms');
    return json(429, { error: 'busy' });
  }
  const type = reply.headers.get('Content-Type') ?? '';
  if (!reply.ok || !type.startsWith('application/pdf')) {
    console.error('sheet pdf failed', reply.status, 'after', browserMs, 'ms');
    return json(502, { error: 'pdf_failed' });
  }
  let pdf = await reply.arrayBuffer();
  // The PDF is opened once and read from that (its 2 MB as text is most of the work).
  let opened = openPdf(pdf);
  let layout = sheetLayout(opened ? readPdfLayout(opened) : null);
  let secondMs: number | null = null;
  // A key after the sheet: made again with the sheet's own page count at the foot, but only inside the time budget
  // (`SECOND_PASS`), so the app's first wait (PDF_FIRST_WAIT_MS, 20 s) never runs out on a normal request and asks
  // again: the second render starts only when the first took under `startBeforeMs`, and the reply goes back by
  // `replyByMs` from the start whatever the second is doing. A second render that is late, busy or fails keeps the
  // first PDF, whose feet count the key's pages too. A slow first render (the one a retry follows) never starts a
  // second, so one print is three renders at most, never four.
  const budget = deps.pdfBudget ?? SECOND_PASS;
  if (layout && layout.sheetPages < layout.pages && browserMs < budget.startBeforeMs) {
    const secondStarted = Date.now();
    const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), Math.max(0, budget.replyByMs - browserMs)));
    const second = (async (): Promise<ArrayBuffer | null> => {
      const again = await deps.pdfMaker?.(pdfOptions(deps.appOrigin, sheetDocument(deps.appOrigin, parsed.data.html, parsed.data.styles, parsed.data.title, layout?.sheetPages ?? null)));
      if (!again || !again.ok || !(again.headers.get('Content-Type') ?? '').startsWith('application/pdf')) {
        console.error('sheet pdf, second pass failed', again?.status ?? 'no maker');
        return null;
      }
      return await again.arrayBuffer();
    })().catch((error: unknown) => {
      console.error('sheet pdf, second pass failed', error instanceof Error ? error.message : 'unknown');
      return null;
    });
    const got = await Promise.race([second, late]);
    secondMs = Date.now() - secondStarted;
    if (got) {
      pdf = got;
      opened = openPdf(got);
      layout = sheetLayout(opened ? readPdfLayout(opened) : null) ?? layout;
    } else console.log('sheet pdf, second pass not used after', secondMs, 'ms');
  }
  // The page marks and the page code, drawn onto the finished PDF (nothing is made again, no page break moves). A PDF
  // that cannot be marked is sent as it is, and the app is told nothing of marks or boxes.
  const mark = parsed.data.mark;
  let marked = 'not asked for';
  if (mark && layout) {
    const read = opened ? readPdfBoxes(opened) : null;
    marked = 'not marked: the boxes could not be read';
    if (opened && read) {
      const { boxes, tag } = sheetBoxes(read, layout.sheetPages);
      const stamped = stampPdf(pdf, layout.sheetPages, mark.sheet, tag, opened);
      if (stamped) {
        pdf = stamped.buffer.slice(stamped.byteOffset, stamped.byteOffset + stamped.byteLength) as ArrayBuffer;
        layout = { ...layout, boxes, mark: { sheet: mark.sheet, tag } };
        // For the logs: how many boxes came back, how many pages were marked, and what the page codes say.
        // By kind too, so a print whose questions came back but whose choices did not shows at a glance.
        const names = Object.keys(boxes);
        const count = (kind: RegExp): number => names.filter((name) => kind.test(name)).length;
        marked = `${names.length} boxes (${count(/^q\d+$/)} questions, ${count(/^q\d+b$/)} badges, ${count(/^q\d+o\d+$/)} choices, ${count(/^q\d+w\d+$/)} answer boxes, ${count(/^q\d+t\d+$/)} letters to trace), ${Object.keys(read).length - names.length} on key pages left out, marks on ${Math.min(layout.sheetPages, MAX_CODE_PAGE)} of ${layout.pages} pages, sheet ${mark.sheet} tag ${tag}, ${pdf.byteLength} bytes`;
      } else marked = `not marked: ${Object.keys(read).length} boxes read, the pages could not be drawn on`;
    }
  }
  console.log('sheet pdf marks:', marked);
  const id = newId();
  await deps.sheetPdfs.put(id, pdf, made.toISOString());
  console.log('sheet pdf made', pdf.byteLength, 'bytes in', browserMs, 'ms', secondMs === null ? '' : `+ ${secondMs} ms`, layout ? `${layout.sheetPages} of ${layout.pages} pages` : 'no layout');
  return json(200, { id, url: `/api/sheet-pdf/${id}`, layout });
}

// GET /api/sheet-pdf/<id>: the PDF, shown in the browser (inline), while it is fresh. The id is 128 random bits and
// is the only key: the address opens in a view that may not hold the session (an iPhone's Home Screen app opens a
// new-tab link in a Safari view of its own), so the session is not asked for here.
export async function sheetPdf(deps: SheetPdfDeps, id: string): Promise<Response> {
  const found = await deps.sheetPdfs.get(id);
  if (!found || deps.now().getTime() - new Date(found.madeAt).getTime() > PDF_LIFETIME_MS) return json(404, { error: 'not_found' });
  return new Response(found.pdf, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="sprout-worksheet.pdf"',
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
