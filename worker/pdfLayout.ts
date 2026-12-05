// Where things landed in a worksheet PDF (the owner's choice of Dec 4, 2026: photo marking page by page). The app
// puts an empty link at the top of each numbered question and of the answer key (`sheetForPdf`, `data-pdf-place`),
// pointing at `/?sheet-place=<name>`. Chrome writes every link as an annotation on the page it is drawn on, so
// reading the PDF's page tree gives, for each name, the page it is on: which questions each printed page holds, and
// how many pages come before the key. Nothing else in the PDF is read.
//
// Chrome's PDFs (Skia) keep their objects uncompressed with a plain cross-reference table; only the drawing streams
// are compressed. A PDF this does not understand gives null, and photo marking then works without page numbers.

export const PLACE_PARAM = 'sheet-place';
const PLACE_NAME = /^[a-z0-9-]{1,20}$/;
const MAX_PAGES = 500;

export interface PdfLayout {
  pages: number; // every page in the file
  places: Record<string, number>; // a place's name and the page (from 1) its link is first drawn on
}

// The bytes as text, one character a byte. The pieces are joined once at the end: adding each to a growing string
// took six times as long on a 2 MB PDF (190 ms against 30).
function latin1(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x2000) parts.push(String.fromCharCode(...bytes.subarray(i, i + 0x2000)));
  return parts.join('');
}

// One cross-reference table: the byte offset of each object it lists, and the trailer after it.
function tableAt(text: string, from: number): { offsets: Map<number, number>; trailer: string } | null {
  let at = from;
  if (!text.startsWith('xref', at)) return null;
  at += 4;
  const offsets = new Map<number, number>();
  const section = /\s*(\d+)\s+(\d+)\s*/y;
  const entry = /(\d{10}) (\d{5}) ([nf])\s*/y;
  for (;;) {
    section.lastIndex = at;
    const head = section.exec(text);
    if (!head) break;
    at = section.lastIndex;
    const first = Number(head[1]);
    const count = Number(head[2]);
    for (let n = 0; n < count; n += 1) {
      entry.lastIndex = at;
      const row = entry.exec(text);
      if (!row) return null;
      at = entry.lastIndex;
      if (row[3] === 'n') offsets.set(first + n, Number(row[1]));
    }
  }
  if (!text.startsWith('trailer', at)) return null;
  const end = text.indexOf('startxref', at);
  return { offsets, trailer: text.slice(at, end === -1 ? undefined : end) };
}

// The byte offset of every object, and the last trailer. A file that was added to (the page marks, worker/pdfMarks.ts)
// has a table for each addition, the newest last, each naming the one before it (/Prev): the newest copy of an
// object wins.
function crossReference(text: string): { offsets: Map<number, number>; trailer: string } | null {
  const start = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(text.slice(-1024));
  if (!start) return null;
  const last = tableAt(text, Number(start[1]));
  if (!last) return null;
  let older = /\/Prev\s+(\d+)/.exec(last.trailer);
  for (let hops = 0; older && hops < 8; hops += 1) {
    const table = tableAt(text, Number(older[1]));
    if (!table) return null;
    for (const [n, at] of table.offsets) if (!last.offsets.has(n)) last.offsets.set(n, at);
    older = /\/Prev\s+(\d+)/.exec(table.trailer);
  }
  return last;
}

const ref = (text: string, key: string): number | null => {
  const found = new RegExp(`/${key}\\s+(\\d+)\\s+0\\s+R`).exec(text);
  return found ? Number(found[1]) : null;
};
const refs = (list: string): number[] => [...list.matchAll(/(\d+)\s+0\s+R/g)].map((found) => Number(found[1]));

function unescapeLiteral(body: string): string {
  return body.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, code: string) => {
    if (/^[0-7]/.test(code)) return String.fromCharCode(Number.parseInt(code, 8));
    return { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[code] ?? code;
  });
}

function uriOf(annotation: string): string | null {
  const literal = /\/URI\s*\(((?:\\.|[^\\)])*)\)/.exec(annotation);
  if (literal) return unescapeLiteral(literal[1] ?? '');
  const hex = /\/URI\s*<([0-9A-Fa-f\s]*)>/.exec(annotation);
  if (!hex) return null;
  const digits = (hex[1] ?? '').replace(/\s/g, '');
  let out = '';
  for (let i = 0; i + 1 < digits.length; i += 2) out += String.fromCharCode(Number.parseInt(digits.slice(i, i + 2), 16));
  return out;
}

// The name a link stands for, when it is one of the app's place links.
export function placeOf(uri: string): string | null {
  const found = new RegExp(`[?&]${PLACE_PARAM}=([^&#]*)`).exec(uri);
  const name = found ? decodeURIComponent(found[1] ?? '') : null;
  return name !== null && PLACE_NAME.test(name) ? name : null;
}

// A PDF made by the browser, opened far enough to walk its pages: each page's object number and dictionary, in
// order. Null when it is not a PDF this understands.
export interface OpenPdf {
  text: string; // the file's bytes, one character a byte
  startxref: number; // where its cross-reference table is
  size: number; // one more than its highest object number
  trailer: string;
  object(n: number): string | null; // an object's dictionary (a stream's bytes are left out)
  pages: { n: number; body: string }[];
}

export function openPdf(pdf: ArrayBuffer | Uint8Array): OpenPdf | null {
  try {
    const text = latin1(pdf instanceof Uint8Array ? pdf : new Uint8Array(pdf));
    const table = crossReference(text);
    if (!table) return null;
    const object = (n: number): string | null => {
      const at = table.offsets.get(n);
      if (at === undefined) return null;
      const end = text.indexOf('endobj', at);
      const body = text.slice(at, end === -1 ? undefined : end);
      // A stream's bytes are not read: only the dictionary before them.
      const stream = body.indexOf('stream');
      return stream === -1 ? body : body.slice(0, stream);
    };
    const root = ref(table.trailer, 'Root');
    const catalog = root === null ? null : object(root);
    const top = catalog === null ? null : ref(catalog, 'Pages');
    if (top === null) return null;

    // The pages in order: the page tree walked depth first.
    const pages: { n: number; body: string }[] = [];
    const seen = new Set<number>();
    const walk = (n: number, depth: number): boolean => {
      if (seen.has(n) || depth > 32 || pages.length > MAX_PAGES) return false;
      seen.add(n);
      const node = object(n);
      if (node === null) return false;
      if (/\/Type\s*\/Pages\b/.test(node)) {
        const kids = /\/Kids\s*\[([^\]]*)\]/.exec(node);
        if (!kids) return false;
        return refs(kids[1] ?? '').every((kid) => walk(kid, depth + 1));
      }
      if (!/\/Type\s*\/Page\b/.test(node)) return false;
      pages.push({ n, body: node });
      return true;
    };
    if (!walk(top, 0) || pages.length === 0 || pages.length > MAX_PAGES) return null;
    const start = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(text.slice(-1024));
    const size = /\/Size\s+(\d+)/.exec(table.trailer);
    if (!start || !size) return null;
    return { text, startxref: Number(start[1]), size: Number(size[1]), trailer: table.trailer, object, pages };
  } catch {
    return null;
  }
}

// The link annotations drawn on a page, as their dictionaries.
function annotations(open: OpenPdf, page: string): string[] {
  const inline = /\/Annots\s*\[([^\]]*)\]/.exec(page);
  const indirect = inline ? null : ref(page, 'Annots');
  const list = inline ? (inline[1] ?? '') : indirect !== null ? (/\[([^\]]*)\]/.exec(open.object(indirect) ?? '')?.[1] ?? '') : '';
  return refs(list).map((n) => open.object(n) ?? '');
}

// Reads a PDF made by the browser: its page count and the page of each place link. Null when it cannot be read.
export function readPdfLayout(pdf: ArrayBuffer | Uint8Array | OpenPdf): PdfLayout | null {
  try {
    const open = pdf instanceof ArrayBuffer || pdf instanceof Uint8Array ? openPdf(pdf) : pdf;
    if (!open) return null;
    const places: Record<string, number> = {};
    open.pages.forEach((page, index) => {
      for (const annotation of annotations(open, page.body)) {
        const uri = uriOf(annotation);
        const name = uri === null ? null : placeOf(uri);
        if (name !== null && !(name in places)) places[name] = index + 1;
      }
    });
    return { pages: open.pages.length, places };
  } catch {
    return null;
  }
}

// Where the boxes are (the owner's design of Dec 4, 2026: circled answers read on the phone). Beside the place links,
// the app lays an empty link over every thing whose place on the paper it needs: each choice of a question, its
// letter, a box to write in, the question's number badge and the question itself (`data-pdf-box`, a link to
// `/?sheet-box=<name>` as large as the thing). Chrome writes each link's rectangle onto the page it is drawn on, so
// the PDF says exactly where the print engine put it. A box is [page, x, y, width, height] in points from the
// page's top left corner, to a tenth of a point. A box drawn in pieces (broken over two pages, or wrapped over two
// lines) is left out: it is not one rectangle.
export const BOX_PARAM = 'sheet-box';
export type PdfBox = [page: number, x: number, y: number, width: number, height: number];

export function boxOf(uri: string): string | null {
  const found = new RegExp(`[?&]${BOX_PARAM}=([^&#]*)`).exec(uri);
  const name = found ? decodeURIComponent(found[1] ?? '') : null;
  return name !== null && PLACE_NAME.test(name) ? name : null;
}

const tenth = (value: number): number => Math.round(value * 10) / 10;

export function readPdfBoxes(pdf: ArrayBuffer | Uint8Array | OpenPdf): Record<string, PdfBox> | null {
  try {
    const open = pdf instanceof ArrayBuffer || pdf instanceof Uint8Array ? openPdf(pdf) : pdf;
    if (!open) return null;
    const boxes: Record<string, PdfBox> = {};
    const broken = new Set<string>();
    open.pages.forEach((page, index) => {
      const media = /\/MediaBox\s*\[\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\]/.exec(page.body);
      const top = media ? Number(media[4]) : 792;
      const left = media ? Number(media[1]) : 0;
      for (const annotation of annotations(open, page.body)) {
        const uri = uriOf(annotation);
        const name = uri === null ? null : boxOf(uri);
        const rect = /\/Rect\s*\[\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\]/.exec(annotation);
        if (name === null || !rect) continue;
        if (name in boxes) {
          broken.add(name);
          continue;
        }
        const [x0, y0, x1, y1] = [Number(rect[1]), Number(rect[2]), Number(rect[3]), Number(rect[4])];
        boxes[name] = [index + 1, tenth(Math.min(x0, x1) - left), tenth(top - Math.max(y0, y1)), tenth(Math.abs(x1 - x0)), tenth(Math.abs(y1 - y0))];
      }
    });
    for (const name of broken) delete boxes[name];
    return boxes;
  } catch {
    return null;
  }
}
