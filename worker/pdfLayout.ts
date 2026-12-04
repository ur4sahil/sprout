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

function latin1(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return text;
}

// The byte offset of every object, from the last cross-reference table, and the trailer after it.
function crossReference(text: string): { offsets: Map<number, number>; trailer: string } | null {
  const start = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(text.slice(-1024));
  if (!start) return null;
  let at = Number(start[1]);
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

// Reads a PDF made by the browser: its page count and the page of each place link. Null when it cannot be read.
export function readPdfLayout(pdf: ArrayBuffer | Uint8Array): PdfLayout | null {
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
    const pages: string[] = [];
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
      pages.push(node);
      return true;
    };
    if (!walk(top, 0) || pages.length === 0 || pages.length > MAX_PAGES) return null;

    const places: Record<string, number> = {};
    pages.forEach((page, index) => {
      const inline = /\/Annots\s*\[([^\]]*)\]/.exec(page);
      const indirect = inline ? null : ref(page, 'Annots');
      const list = inline ? (inline[1] ?? '') : indirect !== null ? (/\[([^\]]*)\]/.exec(object(indirect) ?? '')?.[1] ?? '') : '';
      for (const n of refs(list)) {
        const uri = uriOf(object(n) ?? '');
        const name = uri === null ? null : placeOf(uri);
        if (name !== null && !(name in places)) places[name] = index + 1;
      }
    });
    return { pages: pages.length, places };
  } catch {
    return null;
  }
}
