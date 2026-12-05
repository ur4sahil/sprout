import type { Gray } from '../lib/paper/image';
import { grayOf } from '../lib/paper/image';
import type { PageReading, Retake } from '../lib/paper/readPage';
import { CORNER_NAMES, readPhoto } from '../lib/paper/readPage';
import type { PaperLayout } from '../storage/schema';

// Reading a photo of a worksheet page on the device (the owner's design of Dec 4, 2026). The reading itself is the
// pure library in src/lib/paper; this is what stands round it: which of the child's printed sheets a photo may be
// of, the photo made into grey numbers, and the cut-outs made into small JPEGs. In the real app the work is done on
// a worker thread (paperPhoto.worker.ts) so the page never stops; where that cannot be (an old browser, a test) it
// is done here. Tests swap the whole thing for a stand-in with setPaperPhotoApiForTests.

// A printed sheet a photo may show: its own number (paperCodeOf) and its kept layout.
export interface KnownSheet {
  sheetId: string;
  code: number;
  layout: PaperLayout;
}

export type PhotoRead =
  | { kind: 'retake'; why: Retake; corner?: number } // the photo cannot be trusted: take it again
  | { kind: 'unknown' } // marks and a code, but of no sheet given
  | { kind: 'older'; sheetId: string } // a sheet given, but an earlier print of it, laid out another way
  | { kind: 'page'; sheetId: string; page: number; reading: PageReading };

// The pure part: a grey photo against the sheets it may be of.
export function readKnown(gray: Gray, sheets: readonly KnownSheet[], withCuts = true): PhotoRead {
  let seen: KnownSheet | null = null;
  const reading = readPhoto(
    gray,
    (code) => {
      seen = sheets.find((sheet) => sheet.code === code.sheet) ?? null;
      return seen && seen.layout.tag === code.tag ? (seen.layout.pages.find((page) => page.page === code.page) ?? null) : null;
    },
    withCuts,
  );
  const sheet = seen as KnownSheet | null;
  if (reading.ok) return sheet ? { kind: 'page', sheetId: sheet.sheetId, page: reading.page.code.page, reading: reading.page } : { kind: 'unknown' };
  if ('retake' in reading) return { kind: 'retake', why: reading.retake, ...(reading.corner === undefined ? {} : { corner: reading.corner }) };
  return sheet ? { kind: 'older', sheetId: sheet.sheetId } : { kind: 'unknown' };
}

// What to tell the grown-up when a photo is refused: what is wrong and what to do about it.
export function retakeWords(read: Exclude<PhotoRead, { kind: 'page' }>): string {
  if (read.kind === 'unknown') return 'This page is not one of this child’s printed sheets.';
  if (read.kind === 'older') return 'This page is from an earlier print of the sheet. Mark it by hand, or print the sheet again.';
  switch (read.why) {
    case 'noMarks':
      return 'The page’s corner marks cannot be seen. Take it again with the whole page in the photo, in good light.';
    case 'fewMarks':
    case 'corner':
      return read.corner === undefined ? 'Part of the page is outside the photo or covered. Take it again with all four corners showing.' : `The ${CORNER_NAMES[read.corner] ?? ''} corner of the page is outside the photo or covered. Take it again with all four corners showing.`;
    case 'noCode':
      return 'The small code at the top of the page cannot be read. Take it again, flat and in good light.';
    case 'blurred':
      return 'The photo is blurred. Hold still and take it again.';
    case 'small':
      return 'The page is too small in the photo. Move closer and take it again.';
  }
}

// The same in a word or two, for a line that lists what needs doing ("1 photo to retake: blurred").
export function retakeReason(read: Exclude<PhotoRead, { kind: 'page' }>): string {
  if (read.kind === 'unknown') return 'not one of this child’s sheets';
  if (read.kind === 'older') return 'an earlier print';
  return { noMarks: 'the corner marks not seen', fewMarks: 'a corner missing', corner: 'a corner missing', noCode: 'the page code not read', blurred: 'blurred', small: 'too small' }[read.why];
}

// How large a photo is read at: its long side at most this. A Letter page then has about 3 pixels to a point,
// plenty for a pencil line, and the reading stays near a second on a phone.
export const READ_LONG_SIDE = 2400;
export const CUT_QUALITY = 0.85;

export interface PhotoResult {
  read: PhotoRead;
  cuts: Record<string, Blob>; // question number → a small JPEG of what was not read
}

export interface PaperPhotoApi {
  read(file: Blob, sheets: readonly KnownSheet[]): Promise<PhotoResult>;
}

interface Canvasy {
  width: number;
  height: number;
  getContext(kind: '2d'): { drawImage(image: ImageBitmap, x: number, y: number, w: number, h: number): void; getImageData(x: number, y: number, w: number, h: number): ImageData; putImageData(data: ImageData, x: number, y: number): void } | null;
}

function newCanvas(width: number, height: number): Canvasy & { toJpeg(): Promise<Blob> } {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    return Object.assign(canvas as unknown as Canvasy, { toJpeg: () => canvas.convertToBlob({ type: 'image/jpeg', quality: CUT_QUALITY }) });
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return Object.assign(canvas as unknown as Canvasy, {
    toJpeg: () => new Promise<Blob>((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('This device cannot make the picture'))), 'image/jpeg', CUT_QUALITY)),
  });
}

// The size a photo is read at: its long side at most READ_LONG_SIDE, never made bigger.
export function readSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, READ_LONG_SIDE / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function grayOfPhoto(file: Blob): Promise<Gray> {
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const size = readSize(picture.width, picture.height);
  const canvas = newCanvas(size.width, size.height);
  const pen = canvas.getContext('2d');
  if (!pen) throw new Error('This device cannot read the photo');
  pen.drawImage(picture, 0, 0, size.width, size.height);
  picture.close();
  return grayOf(pen.getImageData(0, 0, size.width, size.height).data, size.width, size.height);
}

async function jpegOf(gray: Gray): Promise<Blob> {
  const canvas = newCanvas(gray.width, gray.height);
  const pen = canvas.getContext('2d');
  if (!pen) throw new Error('This device cannot make the picture');
  const rgba = new Uint8ClampedArray(gray.width * gray.height * 4);
  for (let i = 0, p = 0; i < gray.data.length; i += 1, p += 4) {
    const value = gray.data[i] ?? 255;
    rgba[p] = value;
    rgba[p + 1] = value;
    rgba[p + 2] = value;
    rgba[p + 3] = 255;
  }
  pen.putImageData(new ImageData(rgba, gray.width, gray.height), 0, 0);
  return await canvas.toJpeg();
}

// The whole of it where it is called: used inside the worker thread, and on the page itself when there is none.
export async function readHere(file: Blob, sheets: readonly KnownSheet[]): Promise<PhotoResult> {
  const read = readKnown(await grayOfPhoto(file), sheets);
  const cuts: Record<string, Blob> = {};
  if (read.kind === 'page') {
    for (const [number, picture] of Object.entries(read.reading.cuts ?? {})) cuts[number] = await jpegOf(picture);
    delete read.reading.cuts;
  }
  return { read, cuts };
}

// On a worker thread, one photo at a time; if the thread cannot be started or fails, here on the page.
function deviceApi(): PaperPhotoApi {
  let worker: Worker | null | undefined;
  let asked = 0;
  const waiting = new Map<number, { done: (result: PhotoResult) => void; fail: (error: Error) => void }>();
  const start = (): Worker | null => {
    if (worker !== undefined) return worker;
    try {
      if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') throw new Error('no worker');
      const made = new Worker(new URL('./paperPhoto.worker.ts', import.meta.url), { type: 'module' });
      made.addEventListener('message', (event: MessageEvent<{ id: number; result?: PhotoResult; error?: string }>) => {
        const wait = waiting.get(event.data.id);
        waiting.delete(event.data.id);
        if (event.data.result) wait?.done(event.data.result);
        else wait?.fail(new Error(event.data.error ?? 'The photo could not be read'));
      });
      made.addEventListener('error', () => {
        worker = null;
        for (const wait of waiting.values()) wait.fail(new Error('The reader stopped'));
        waiting.clear();
      });
      worker = made;
    } catch {
      worker = null;
    }
    return worker;
  };
  return {
    async read(file, sheets) {
      const thread = start();
      if (thread) {
        try {
          return await new Promise<PhotoResult>((done, fail) => {
            asked += 1;
            waiting.set(asked, { done, fail });
            thread.postMessage({ id: asked, file, sheets });
          });
        } catch {
          // The thread failed: read it here instead.
        }
      }
      return await readHere(file, sheets);
    },
  };
}

let current: PaperPhotoApi | null = null;

export function paperPhotoApi(): PaperPhotoApi {
  current ??= deviceApi();
  return current;
}

export function setPaperPhotoApiForTests(api: PaperPhotoApi | null): void {
  current = api;
}
