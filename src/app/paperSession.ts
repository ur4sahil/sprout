import type { PhotoPage, PrintedSheet } from '../storage/schema';
import { paperCodeOf } from './paperLayout';
import { countedItems } from './paperMarking';
import type { KnownSheet, PhotoResult } from './paperPhoto';
import { retakeReason, retakeWords } from './paperPhoto';
import type { AskWhy } from './paperReading';
import { pageAnswers } from './paperReading';
import type { PhotoJob } from './photoMarking';
import { SAID_RIGHT, SAID_WRONG, cropJobs, keyAnswer } from './photoMarking';
import { CROP_SLOT, PHONE_JOB, TAPS_JOB, TAPS_SLOT, cropSlot } from './photoPages';
import { toCheck } from './sheetNeeds';
import type { Sheet, SheetItem } from './worksheet';

// One photo of a worksheet page, from what the phone read to what the marking page does with it (the owner's design
// of Dec 4, 2026). All of it is worked out here, with nothing saved and nothing sent, so the page that takes the
// photos only has to carry it out:
//   - the photo says which sheet and page it is (any of the child's sheets, in any order);
//   - circled answers the phone is sure of are readings at once;
//   - handwriting goes to the vision model as small jobs of cut-outs;
//   - what could not be read is a card for a grown-up: the cut-out, the right answer beside it, Right or Wrong
//     (or, for a question left blank, take the photo again). It is never marked wrong by itself.

// The child's printed sheets a photo may be of: not marked yet, and printed with the page marks.
export function knownSheets(sheets: readonly PrintedSheet[]): KnownSheet[] {
  return sheets.flatMap((sheet) => (sheet.markedAt === null && sheet.paperLayout ? [{ sheetId: sheet.id, code: paperCodeOf(sheet.id), layout: sheet.paperLayout }] : []));
}

// A question for a grown-up to settle with one tap.
export interface CheckCard {
  number: number;
  why: AskWhy; // unclear: the reader could not say. blank: no pencil was found
  words: string; // the question's own words, as printed
  answer: string; // the key's answer, shown beside the cut-out
  cut: Blob | null; // the answer as photographed
}

export type PhotoPlan =
  | { kind: 'refused'; words: string; reason: string } // nothing was read: say why (and in a word or two), and offer to take it again
  | {
      kind: 'page';
      sheetId: string;
      page: number;
      readings: Record<string, string>; // final at once
      cards: CheckCard[];
      // Each job with its photos in order (the cut-out of each question it lists).
      jobs: { job: PhotoJob; cuts: Blob[] }[];
      // Handwriting whose cut-out could not be made: asked of a grown-up instead.
      missed: number[];
    };

// `built(sheetId)`: the sheet built again from its printed record, and the record itself.
export function planPhoto(result: PhotoResult, built: (sheetId: string) => { printed: PrintedSheet; sheet: Sheet } | null): PhotoPlan {
  const { read, cuts } = result;
  if (read.kind !== 'page') return { kind: 'refused', words: retakeWords(read), reason: retakeReason(read) };
  const found = built(read.sheetId);
  if (!found) return { kind: 'refused', words: retakeWords({ kind: 'unknown' }), reason: retakeReason({ kind: 'unknown' }) };
  const onPage = new Set(read.reading.questions.map((question) => question.number));
  const items = countedItems(found.sheet).filter((item) => onPage.has(item.number));
  const answers = pageAnswers(items, read.reading);
  const itemOf = (number: number): SheetItem | undefined => items.find((item) => item.number === number);
  const card = (number: number, why: AskWhy): CheckCard => {
    const item = itemOf(number);
    return { number, why, words: item?.prompt ?? '', answer: item ? keyAnswer(item) : '', cut: cuts[String(number)] ?? null };
  };
  const written = answers.written.flatMap((number) => {
    const item = itemOf(number);
    return item && cuts[String(number)] ? [item] : [];
  });
  const missed = answers.written.filter((number) => !written.some((item) => item.number === number));
  const pages = found.printed.pageLayout?.sheetPages ?? found.printed.paperLayout?.pages.length ?? null;
  const jobs = cropJobs(found.printed, written, read.page, pages).map((job) => ({ job, cuts: job.questions.flatMap((question) => cuts[String(question.number)] ?? []) }));
  return {
    kind: 'page',
    sheetId: read.sheetId,
    page: read.page,
    readings: answers.readings,
    cards: [...answers.ask.map((ask) => card(ask.number, ask.why)), ...missed.map((number) => card(number, 'unclear'))],
    jobs,
    missed,
  };
}

// What a card's tap means for the sheet: the grown-up's own verdict, which stands over any reading.
export type CardTap = 'right' | 'wrong';

// A reading that came back from the vision model for a cut-out: "unclear" (or nothing) makes it a card too.
export function cardsFromReadings(items: readonly SheetItem[], readings: Readonly<Record<string, string>>, cuts: Readonly<Record<string, Blob>>): CheckCard[] {
  return items.flatMap((item) => {
    const reading = readings[String(item.number)];
    if (reading === undefined || (reading.trim() !== '' && reading.trim().toLowerCase() !== 'unclear')) return [];
    return [{ number: item.number, why: 'unclear' as const, words: item.prompt, answer: keyAnswer(item), cut: cuts[String(item.number)] ?? null }];
  });
}

// ---- Keeping it on the printed sheet ----
// What the phone read, the cut-out jobs and the grown-up's taps are kept among the sheet's photo jobs (`photoPages`,
// see PHONE_JOB in photoPages.ts), so the one shared reader (sheetReading.ts) marks the sheet from them like any
// readings, they survive the page being left, and they reach the other devices.

// The sheet's photo jobs once a page has been read on the phone: anything kept for that page before (an earlier
// photo of it, its cut-out jobs) gives way to the new reading.
export function entriesForPage(all: readonly PhotoPage[], page: number, readings: Readonly<Record<string, string>>, sentAt: string): PhotoPage[] {
  const others = all.filter((entry) => entry.slot !== page && !(entry.slot >= CROP_SLOT && entry.slot < TAPS_SLOT && entry.page === page));
  return [...others, { slot: page, page, job: `${PHONE_JOB}${page}`, sentAt, readings: { ...readings }, failed: false, whole: false }].sort((a, b) => a.slot - b.slot);
}

// A cut-out job that was sent, being read by the vision model.
export function withCropJob(all: readonly PhotoPage[], page: number, n: number, job: string, sentAt: string): PhotoPage[] {
  const slot = cropSlot(page, n);
  return [...all.filter((entry) => entry.slot !== slot), { slot, page, job, sentAt, readings: null, failed: false, whole: false }].sort((a, b) => a.slot - b.slot);
}

// A grown-up's tap on a card: right or wrong, standing over any reading of that question.
export function withTap(all: readonly PhotoPage[], number: number, tap: CardTap, sentAt: string): PhotoPage[] {
  const taps = all.find((entry) => entry.job === TAPS_JOB);
  const readings = { ...(taps?.readings ?? {}), [String(number)]: tap === 'right' ? SAID_RIGHT : SAID_WRONG };
  return [...all.filter((entry) => entry.job !== TAPS_JOB), { slot: TAPS_SLOT, page: null, job: TAPS_JOB, sentAt: taps?.sentAt ?? sentAt, readings, failed: false, whole: false }].sort((a, b) => a.slot - b.slot);
}

// The questions a grown-up has settled by a tap.
export function tapped(all: readonly PhotoPage[]): Set<number> {
  return new Set(Object.keys(all.find((entry) => entry.job === TAPS_JOB)?.readings ?? {}).map(Number));
}

// A picture as the server takes it: base64.
export async function base64Of(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

// ---- The cards, after the page is left ----
// Which questions need a card is worked out from the printed sheet's record (`toCheck`), so the cards are there
// again whenever the marking page opens. The cut-outs themselves are too large for the record: they are kept here,
// in this device's memory, until the sheet is marked or the app closes (KEPT_CUTS a sheet at the most). A card whose
// cut-out is gone still shows the question, the right answer and its two buttons.
export const KEPT_CUTS = 80;
const kept = new Map<string, Map<number, { cut: Blob | null; why: AskWhy }>>();

export function keepForCards(plan: Extract<PhotoPlan, { kind: 'page' }>): void {
  const mine = kept.get(plan.sheetId) ?? new Map<number, { cut: Blob | null; why: AskWhy }>();
  kept.set(plan.sheetId, mine);
  for (const card of plan.cards) mine.set(card.number, { cut: card.cut, why: card.why });
  for (const each of plan.jobs) {
    each.job.questions.forEach((question, n) => {
      mine.set(question.number, { cut: each.cuts[n] ?? null, why: 'unclear' });
    });
  }
  // The oldest go first when there are too many.
  for (const number of [...mine.keys()].slice(0, Math.max(0, mine.size - KEPT_CUTS))) mine.delete(number);
}

export function cardsFor(sheet: PrintedSheet, items: readonly SheetItem[]): CheckCard[] {
  const mine = kept.get(sheet.id);
  return toCheck(sheet).flatMap((number) => {
    const item = items.find((each) => each.number === number);
    const had = mine?.get(number);
    return item ? [{ number, why: had?.why ?? 'unclear', words: item.prompt, answer: keyAnswer(item), cut: had?.cut ?? null }] : [];
  });
}

export function forgetCards(sheetId: string): void {
  kept.delete(sheetId);
}

export function resetPaperSession(): void {
  kept.clear();
}
