// The marks printed in the margin of every worksheet page, as the app knows them (the owner's design of Dec 4, 2026:
// circled answers are read on the phone). This is the app's copy of worker/pageCode.ts, which draws them: the same
// numbers, the same squares. tests/lib/paper/pageCode.test.ts fails when the two differ. Reading a code back from a
// photo is here only.
//
// Everything is in PDF points on US Letter, measured from the page's top left corner.

export const PAGE = { width: 612, height: 792 };
export const MARK_SIZE = 12;
// The top left corner of each mark: top left, top right, bottom right, bottom left, middle left, middle right.
export const MARKS: readonly (readonly [number, number])[] = [
  [14, 14],
  [586, 14],
  [586, 753],
  [14, 753],
  [14, 390],
  [586, 390],
];
export const CODE = { cols: 22, rows: 3, module: 4 };
export const CODE_AT: readonly (readonly [number, number])[] = [
  [34, 14],
  [490, 753],
];
export const CODE_VERSION = 1;
export const MAX_CODE_PAGE = 63;
export const CODE_MODULES = CODE.cols * CODE.rows;

export interface PageCode {
  sheet: number; // the printed sheet's own number, 0 to 2^32 - 1
  page: number; // 1 to 63
  tag: number; // 0 to 255: changes when the page layout does
}

export function crc16(bytes: readonly number[]): number {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= (byte & 0xff) << 8;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

export function codeBytes(code: PageCode): number[] {
  const sheet = code.sheet >>> 0;
  const data = [((CODE_VERSION & 3) << 6) | (code.page & 63), code.tag & 255, (sheet >>> 24) & 255, (sheet >>> 16) & 255, (sheet >>> 8) & 255, sheet & 255];
  const check = crc16(data);
  return [...data, check >> 8, check & 255];
}

export function maskBit(copy: number, index: number): number {
  const scramble = ((index * 37 + 11) ^ (index >> 2)) & 1;
  return copy === 0 ? scramble : scramble ^ 1;
}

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

export function layoutTag(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i) & 0xff;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash ^ (hash >>> 8) ^ (hash >>> 16) ^ (hash >>> 24)) & 255;
}

// The centre of a mark, and of one square of a copy of the code.
export const markCentre = (index: number): [number, number] => {
  const at = MARKS[index] ?? [0, 0];
  return [at[0] + MARK_SIZE / 2, at[1] + MARK_SIZE / 2];
};
export const moduleCentre = (copy: number, index: number): [number, number] => {
  const at = CODE_AT[copy] ?? [0, 0];
  return [at[0] + ((index % CODE.cols) + 0.5) * CODE.module, at[1] + (Math.floor(index / CODE.cols) + 0.5) * CODE.module];
};

// ---- Reading a code back ----

function bytesToCode(bytes: readonly number[]): PageCode | null {
  const data = bytes.slice(0, 6);
  if (crc16(data) !== (((bytes[6] ?? 0) << 8) | (bytes[7] ?? 0))) return null;
  const first = data[0] ?? 0;
  if (first >> 6 !== CODE_VERSION) return null;
  const page = first & 63;
  if (page < 1) return null;
  const sheet = (((data[2] ?? 0) << 24) | ((data[3] ?? 0) << 16) | ((data[4] ?? 0) << 8) | (data[5] ?? 0)) >>> 0;
  return { sheet, page, tag: data[1] ?? 0 };
}

// How many of the least sure squares are doubted when the check fails: every one of them alone, then every pair.
const DOUBTED = 6;

// The code said by 64 bits, each given as how sure it is: above zero for a 1, below for a 0, and the further from
// zero the surer. When the check does not pass as read, the least sure bits are turned over, one and then two at a
// time, until it does (this mends a square or two lost to glare, a crease or a pencil mark). Null when nothing passes.
export function decodeBits(sure: readonly number[]): PageCode | null {
  return decodeMended(sure)?.code ?? null;
}

// The same, saying how many squares had to be turned over (0 when the code read as it stood).
export function decodeMended(sure: readonly number[]): { code: PageCode; mended: number } | null {
  if (sure.length !== 64) return null;
  const hard: number[] = sure.map((value) => (value > 0 ? 1 : 0));
  const toBytes = (bits: readonly number[]): number[] => {
    const bytes = new Array<number>(8).fill(0);
    bits.forEach((bit, index) => {
      if (bit === 1) bytes[index >> 3] = (bytes[index >> 3] ?? 0) | (1 << (7 - (index & 7)));
    });
    return bytes;
  };
  const straight = bytesToCode(toBytes(hard));
  if (straight) return { code: straight, mended: 0 };
  const doubt = sure
    .map((value, index) => ({ index, sure: Math.abs(value) }))
    .sort((a, b) => a.sure - b.sure)
    .slice(0, DOUBTED)
    .map((each) => each.index);
  const flipped = (indexes: readonly number[]): PageCode | null => {
    const bits = hard.slice();
    for (const index of indexes) bits[index] = 1 - (bits[index] ?? 0);
    return bytesToCode(toBytes(bits));
  };
  for (const one of doubt) {
    const found = flipped([one]);
    if (found) return { code: found, mended: 1 };
  }
  for (let a = 0; a < doubt.length; a += 1) {
    for (let b = a + 1; b < doubt.length; b += 1) {
      const found = flipped([doubt[a] ?? 0, doubt[b] ?? 0]);
      if (found) return { code: found, mended: 2 };
    }
  }
  return null;
}

// One copy's 66 squares as read off a photo (how dark each is: any scale, darker is larger) turned into the 64 bits'
// sureness. The cut between black and white is half way between the copy's darkest and lightest squares; a copy
// with no real difference between them (it is not there, or it is covered) gives null.
export function copySureness(dark: readonly number[], copy: number): number[] | null {
  if (dark.length !== CODE_MODULES) return null;
  const sorted = [...dark].sort((a, b) => a - b);
  const low = sorted[Math.floor(sorted.length * 0.1)] ?? 0;
  const high = sorted[Math.floor(sorted.length * 0.9)] ?? 0;
  const range = high - low;
  if (!(range > 0)) return null;
  const cut = (high + low) / 2;
  const out: number[] = [];
  for (let index = 0; index < 64; index += 1) {
    const value = ((dark[index + 1] ?? cut) - cut) / range;
    out.push(maskBit(copy, index) === 1 ? -value : value);
  }
  return out;
}
