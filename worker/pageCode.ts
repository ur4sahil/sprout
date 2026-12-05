// The marks printed in the margin of every worksheet page (the owner's design of Dec 4, 2026: circled answers are
// read on the phone, with no vision model). Six square marks (the four corners and the middle of the two long
// sides) let the phone straighten a photo of the page, and a small block of black and white squares beside the
// top left mark, printed again beside the bottom right one, says which sheet this is and which page.
//
// Everything is in PDF points on US Letter, measured from the page's top left corner. The marks sit inside the
// page's 0.4 inch margin and at least 14 points from the paper's edge, so they change no page break and stay inside
// what a home printer can print.
//
// The Worker imports nothing from `src`, so the app keeps its own copy of these numbers and of `codeModules`
// (src/lib/paper/pageCode.ts). tests/lib/paper/pageCode.test.ts fails when the two differ.

export const PAGE = { width: 612, height: 792 };
export const MARK_SIZE = 12; // a mark: a black square, a white square of 8 inside it, a black square of 4 in the middle
// The top left corner of each mark: top left, top right, bottom right, bottom left, middle left, middle right.
export const MARKS: readonly (readonly [number, number])[] = [
  [14, 14],
  [586, 14],
  [586, 753],
  [14, 753],
  [14, 390],
  [586, 390],
];
export const CODE = { cols: 22, rows: 3, module: 4 }; // 66 squares of 4 points: 88 by 12
// The top left corner of each copy of the code: beside the top left mark, and beside the bottom right one.
export const CODE_AT: readonly (readonly [number, number])[] = [
  [34, 14],
  [490, 753],
];
export const CODE_VERSION = 1;
export const MAX_CODE_PAGE = 63;

export interface PageCode {
  sheet: number; // the printed sheet's own number, 0 to 2^32 - 1
  page: number; // 1 to 63
  tag: number; // 0 to 255: changes when the page layout does, so an older print of the sheet is told apart
}

// CRC-16/CCITT-FALSE over the bytes.
export function crc16(bytes: readonly number[]): number {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= (byte & 0xff) << 8;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

// The eight bytes a code says: version and page, the tag, the sheet's number, then the check.
export function codeBytes(code: PageCode): number[] {
  const sheet = code.sheet >>> 0;
  const data = [((CODE_VERSION & 3) << 6) | (code.page & 63), code.tag & 255, (sheet >>> 24) & 255, (sheet >>> 16) & 255, (sheet >>> 8) & 255, sheet & 255];
  const check = crc16(data);
  return [...data, check >> 8, check & 255];
}

// What is flipped before printing, so a code is never one flat colour: a fixed scramble, turned over for the second
// copy (a page held upside down then never reads as the other copy).
export function maskBit(copy: number, index: number): number {
  const scramble = ((index * 37 + 11) ^ (index >> 2)) & 1;
  return copy === 0 ? scramble : scramble ^ 1;
}

// One copy's 66 squares, row by row from its top left: true is black. The first is always black and the last always
// white; the 64 between them are the bytes, first bit first, each flipped by the mask.
export function codeModules(code: PageCode, copy: number): boolean[] {
  const bytes = codeBytes(code);
  const out: boolean[] = [true];
  for (let index = 0; index < 64; index += 1) {
    const bit = ((bytes[index >> 3] ?? 0) >> (7 - (index & 7))) & 1;
    out.push((bit ^ maskBit(copy, index)) === 1);
  }
  out.push(false);
  return out;
}

// A layout's tag: a small number worked out from where everything is, the same for two prints that lay out alike.
export function layoutTag(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i) & 0xff;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash ^ (hash >>> 8) ^ (hash >>> 16) ^ (hash >>> 24)) & 255;
}
