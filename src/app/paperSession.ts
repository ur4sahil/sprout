import type { PrintedSheet } from '../storage/schema';
import { paperCodeOf } from './paperLayout';
import { countedItems } from './paperMarking';
import type { KnownSheet, PhotoResult } from './paperPhoto';
import { retakeWords } from './paperPhoto';
import type { AskWhy } from './paperReading';
import { pageAnswers } from './paperReading';
import type { PhotoJob } from './photoMarking';
import { cropJobs, keyAnswer } from './photoMarking';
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
  | { kind: 'refused'; words: string } // nothing was read: say why, and offer to take it again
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
  if (read.kind !== 'page') return { kind: 'refused', words: retakeWords(read) };
  const found = built(read.sheetId);
  if (!found) return { kind: 'refused', words: retakeWords({ kind: 'unknown' }) };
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
