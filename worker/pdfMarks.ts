import type { OpenPdf } from './pdfLayout';
import { openPdf } from './pdfLayout';
import type { PageCode } from './pageCode';
import { CODE, CODE_AT, MARKS, MARK_SIZE, MAX_CODE_PAGE, PAGE, codeModules } from './pageCode';

// Draws the page marks and the page code (worker/pageCode.ts) onto a worksheet PDF the browser has made. The PDF is
// not made again and nothing in it is moved: each of the sheet's pages gets one more small drawing, put after the
// page's own (which is closed off between a "q" and a "Q", so whatever it left set does not reach the marks), and the
// file is extended with a second cross-reference table that points at the changed pages (a PDF
// "incremental update"). So the pages break exactly where they did, and a PDF this does not understand is handed
// back as it came.
//
// Only the sheet's own pages are marked (the answer key's are not), and only up to MAX_CODE_PAGE of them.

const number = (value: number): string => String(Math.round(value * 100) / 100);

// A filled rectangle given from the page's top left, written in the PDF's own direction (from the bottom left).
const rect = (x: number, y: number, width: number, height: number): string => `${number(x)} ${number(PAGE.height - y - height)} ${number(width)} ${number(height)} re`;

// One page's drawing: the six marks, then both copies of the code.
export function marksDrawing(code: PageCode): string {
  const black: string[] = [];
  const white: string[] = [];
  for (const [x, y] of MARKS) {
    black.push(rect(x, y, MARK_SIZE, MARK_SIZE));
    white.push(rect(x + 2, y + 2, MARK_SIZE - 4, MARK_SIZE - 4));
  }
  const centres = MARKS.map(([x, y]) => rect(x + 4, y + 4, MARK_SIZE - 8, MARK_SIZE - 8));
  const squares: string[] = [];
  CODE_AT.forEach(([left, top], copy) => {
    codeModules(code, copy).forEach((on, index) => {
      if (on) squares.push(rect(left + (index % CODE.cols) * CODE.module, top + Math.floor(index / CODE.cols) * CODE.module, CODE.module, CODE.module));
    });
  });
  return ['q', '0 g', ...black, 'f', '1 g', ...white, 'f', '0 g', ...centres, ...squares, 'f', 'Q', ''].join('\n');
}

function bytesOf(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i) & 0xff;
  return bytes;
}

// The PDF with the marks on its first `sheetPages` pages, each saying `sheet`, its own page number and `tag`. Null
// when the PDF cannot be read or a page is not as Chrome writes it; the caller then keeps the PDF unmarked.
// `opened`: the same PDF already opened, to save opening it again.
export function stampPdf(pdf: ArrayBuffer | Uint8Array, sheetPages: number, sheet: number, tag: number, opened?: OpenPdf | null): Uint8Array | null {
  const source = pdf instanceof Uint8Array ? pdf : new Uint8Array(pdf);
  const open = opened ?? openPdf(source);
  if (!open) return null;
  const count = Math.min(sheetPages, open.pages.length, MAX_CODE_PAGE);
  if (count < 1) return null;
  const root = /\/Root\s+\d+\s+0\s+R/.exec(open.trailer);
  if (!root) return null;
  const info = /\/Info\s+\d+\s+0\s+R/.exec(open.trailer);
  let next = open.size;
  const opener = next;
  next += 1;
  let added = source.length > 0 && source[source.length - 1] === 0x0a ? '' : '\n';
  const offsets: [number, number][] = [];
  const write = (n: number, body: string): void => {
    offsets.push([n, source.length + added.length]);
    added += `${n} 0 obj\n${body}\nendobj\n`;
  };
  write(opener, '<</Length 2>>\nstream\nq\nendstream');
  for (let index = 0; index < count; index += 1) {
    const page = open.pages[index];
    if (!page) return null;
    const start = page.body.indexOf('<<');
    const contents = /\/Contents\s*(\d+\s+0\s+R|\[[^\]]*\])/.exec(page.body);
    if (start === -1 || !contents || /\/Rotate\s+[1-9]/.test(page.body)) return null;
    const media = /\/MediaBox\s*\[\s*0\s+0\s+612\s+792\s*\]/.test(page.body);
    if (!media) return null;
    const drawing = `Q\n${marksDrawing({ sheet, page: index + 1, tag })}`;
    const stream = next;
    next += 1;
    write(stream, `<</Length ${drawing.length}>>\nstream\n${drawing}endstream`);
    const before = (contents[1] ?? '').replace(/^\[|\]$/g, '').trim();
    const dictionary = page.body.slice(start).trim();
    write(page.n, dictionary.replace(contents[0], `/Contents [${opener} 0 R ${before} ${stream} 0 R]`));
  }
  const table = source.length + added.length;
  offsets.sort((a, b) => a[0] - b[0]);
  added += 'xref\n';
  for (const [n, at] of offsets) added += `${n} 1\n${String(at).padStart(10, '0')} 00000 n \n`;
  added += `trailer\n<</Size ${next}\n${root[0]}\n${info ? `${info[0]}\n` : ''}/Prev ${open.startxref}>>\nstartxref\n${table}\n%%EOF\n`;
  const out = new Uint8Array(source.length + added.length);
  out.set(source, 0);
  out.set(bytesOf(added), source.length);
  return out;
}
