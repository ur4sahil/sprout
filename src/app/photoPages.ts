import type { PageLayout, PhotoPage, PrintedSheet } from '../storage/schema';
import { countedItems } from './paperMarking';
import type { PhotoJob } from './photoMarking';
import { UNCLEAR, isVerdict, pageJob } from './photoMarking';
import type { SheetLayout } from './sheetPdf';
import type { Sheet, SheetItem } from './worksheet';

// Photo marking page by page (the owner's choices of Dec 4, 2026). A sheet takes up to MAX_SHEET_PHOTOS photos, one
// a page. Each photo goes up as soon as it is taken, as a job of its own, so a page that fails loses only that page
// and the marking computer at home reads one small photo at a time. When the app knows where the PDF put each
// question (`PageLayout`, read back from the PDF when it was made), a photo is a page: its job lists only the
// questions on that page, its tile says "Page 3", and the sheet is marked once every page with questions has been
// read. When it does not (a sheet printed before, or printed from the device), each photo's job lists every counted
// question, and the sheet marks itself too (`autoMark`, the owner's choice of Dec 4, 2026: "Too many clicks!"): at
// once when the photos read give every counted question a clear reading, else after a short wait for another photo.
//
// Which page a photo is: the order they are taken in. The next photo goes to the first page after the last one
// added that has no photo yet. A grown-up who shoots out of order taps a tile and moves it to its page, or takes
// that page again. Reading the printed "Page N" off the photo was not chosen: the small vision model misreads small
// print, and a wrong page would mark every question on two pages wrong.

export const MAX_SHEET_PHOTOS = 30;

// Answers read on the phone (Dec 5, 2026) are kept among the photos' jobs like any reading, under made-up job names
// nobody asks the server about (they have their readings from the start): `phone-<page>` for a page the phone read,
// in that page's slot; the cut-out jobs of its handwriting in slots from CROP_SLOT (real jobs, read by the vision
// model); and `taps`, in TAPS_SLOT, for what a grown-up settled on the "Check these" cards.
export const PHONE_JOB = 'phone-';
export const TAPS_JOB = 'taps';
export const TAPS_SLOT = 9000;
export const CROP_SLOT = 1000;
export const cropSlot = (page: number, n: number): number => CROP_SLOT + page * 10 + n;
// The photos a grown-up took, as the grid counts them: not the cut-out jobs, nor the taps.
export const isPhoto = (entry: PhotoPage): boolean => entry.slot < CROP_SLOT;

// The record's layout from what the server read back. Every counted question must be on one of the sheet's pages,
// or the layout is not used at all.
export function pageLayoutFor(sheet: Sheet, layout: SheetLayout | null): PageLayout | null {
  if (!layout) return null;
  const questionPage: Record<string, number> = {};
  for (const item of countedItems(sheet)) {
    const page = layout.places[`q${item.number}`];
    if (page === undefined || page > layout.sheetPages) return null;
    questionPage[String(item.number)] = page;
  }
  return { sheetPages: layout.sheetPages, questionPage };
}

// How many tiles the grid has: the sheet's pages (at most MAX_SHEET_PHOTOS), or null when the pages are not known.
export const pageCount = (layout: PageLayout | null): number | null => (layout ? Math.min(layout.sheetPages, MAX_SHEET_PHOTOS) : null);

// The counted questions printed on a page.
export const itemsOnPage = (sheet: Sheet, layout: PageLayout, page: number): SheetItem[] => countedItems(sheet).filter((item) => layout.questionPage[String(item.number)] === page);

// The pages a photo is needed for: those holding a counted question.
export function pagesToRead(sheet: Sheet, layout: PageLayout): number[] {
  return [...new Set(countedItems(sheet).map((item) => layout.questionPage[String(item.number)] ?? 0))].filter((page) => page > 0).sort((a, b) => a - b);
}

// The job for a photo in a slot: the page's questions, or every counted question when the pages are not known. Null
// for a page with nothing to mark (nothing is sent for it).
export function jobForSlot(printed: PrintedSheet, sheet: Sheet, layout: PageLayout | null, slot: number): PhotoJob | null {
  if (!layout) return pageJob(printed, countedItems(sheet), null, null);
  const items = itemsOnPage(sheet, layout, slot);
  return items.length === 0 ? null : pageJob(printed, items, slot, layout.sheetPages);
}

// Where the next photo goes: the first free slot after the last one added, else the first free slot. Null when every
// slot has a photo.
export function nextSlot(taken: ReadonlySet<number>, last: number | null, total: number | null): number | null {
  const count = total ?? MAX_SHEET_PHOTOS;
  const from = last === null ? 1 : last + 1;
  for (let slot = from; slot <= count; slot += 1) if (!taken.has(slot)) return slot;
  for (let slot = 1; slot < from && slot <= count; slot += 1) if (!taken.has(slot)) return slot;
  return null;
}

// Every photo's readings put together. A question read clearly on one photo takes that reading; read differently
// on two, or only "unclear", it is "unclear"; read on none, it is left out. Both of the last count as wrong.
export function mergedReadings(entries: readonly PhotoPage[]): Record<string, string> {
  const said = new Map<string, string[]>();
  for (const entry of entries) {
    for (const [number, value] of Object.entries(entry.readings ?? {})) said.set(number, [...(said.get(number) ?? []), value]);
  }
  const out: Record<string, string> = {};
  for (const [number, values] of said) {
    const clear = [...new Set(values.filter((value) => value.trim().toLowerCase() !== UNCLEAR && value.trim() !== ''))];
    // A grown-up's own verdict stands over any reading.
    const verdict = values.filter(isVerdict).pop();
    out[number] = verdict ?? (clear.length === 1 ? (clear[0] ?? UNCLEAR) : UNCLEAR);
  }
  return out;
}

// A photo whose reading has not come back yet.
export const isPending = (entry: PhotoPage): boolean => entry.readings === null && !entry.failed;

// The photos still being read, oldest first: the marking computer takes the oldest job first, so they come back in
// this order and the page asks about only the first few.
export const pendingEntries = (entries: readonly PhotoPage[]): PhotoPage[] => entries.filter(isPending).sort((a, b) => a.sentAt.localeCompare(b.sentAt));

// Whether every page that needs reading has been read, so the sheet can be marked: with the pages known, every page
// holding a counted question has a read photo; a whole-sheet job from before Dec 4, 2026 covers every page. Without
// the pages known this never says so: `autoMark` decides for those sheets.
export function readEnough(entries: readonly PhotoPage[], sheet: Sheet, layout: PageLayout | null): boolean {
  if (entries.some((entry) => entry.whole && entry.readings !== null)) return true;
  if (!layout) return false;
  // A page read on the phone may have handwriting out with the vision model: the sheet waits for it.
  if (entries.some((entry) => entry.job.startsWith(PHONE_JOB)) && entries.some(isPending)) return false;
  const pages = pagesToRead(sheet, layout);
  return pages.length > 0 && pages.every((page) => entries.some((entry) => entry.page === page && entry.readings !== null));
}

// Whether a sheet with no page layout should mark itself from its photos. `unsettled` is whether any photo on the
// page is still being got ready or sent, or could not be sent. 'no' while any photo is unsettled, being read or
// could not be read, when none is read yet, and for a sheet `readEnough` decides (pages known, or a whole-sheet job).
// 'now' when every counted question has a clear reading. 'wait' when some have none (a question that is not on a
// photo comes back "unclear"): there may be another page to photograph, so the page waits before it marks.
export type AutoMark = 'no' | 'wait' | 'now';
export function autoMark(entries: readonly PhotoPage[], sheet: Sheet, layout: PageLayout | null, unsettled: boolean): AutoMark {
  if (layout || unsettled || entries.some((entry) => entry.whole)) return 'no';
  if (entries.length === 0 || entries.some((entry) => entry.readings === null)) return 'no';
  const merged = mergedReadings(entries);
  const clear = (value: string | undefined): boolean => value !== undefined && value !== UNCLEAR;
  return countedItems(sheet).every((item) => clear(merged[String(item.number)])) ? 'now' : 'wait';
}

// The photos with one slot's photo taken out, or replaced by `entry`.
export function withEntry(entries: readonly PhotoPage[], slot: number, entry: PhotoPage | null): PhotoPage[] {
  const others = entries.filter((each) => each.slot !== slot);
  return entry ? [...others, entry].sort((a, b) => a.slot - b.slot) : others;
}

// A job sent before Dec 4, 2026 (all the photos of a sheet as one job) as a photo entry, so it is followed like any.
export function legacyEntry(record: PrintedSheet): PhotoPage | null {
  return record.photoJob === null ? null : { slot: 1, page: null, job: record.photoJob, sentAt: record.updatedAt, readings: null, failed: false, whole: true };
}

// The sheets still to mark, newest first (the owner's choice of Dec 4, 2026: "Mark a finished sheet" at the top of the
// worksheets page opens the first of them). `sheets` is any order.
export function unmarkedSheets(sheets: readonly PrintedSheet[]): PrintedSheet[] {
  return sheets.filter((sheet) => sheet.markedAt === null).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

// Readings that cannot be believed (the owner's choice of Dec 5, 2026, after the marking computer returned answers
// for all 68 questions of a sheet on every photo). A photo sent without its page known lists every counted question
// of the sheet, and one page holds only some of them. So such a photo is not believed when it gives a clear answer
// for most of a long sheet (over INVENTED_SHARE of a sheet of more than LONG_SHEET questions), or when it and another
// photo of the sheet both answer many of the same questions and differ on many of them (a question is on one page).
// Gives the slots of the photos not to believe; the reader then shows each as "Could not read".
export const LONG_SHEET = 12;
export const INVENTED_SHARE = 0.6;
export const CLASHES = 4;

export function implausible(entries: readonly PhotoPage[], sheet: Sheet): Set<number> {
  const counted = countedItems(sheet).length;
  const clear = (value: string | undefined): value is string => value !== undefined && value.trim() !== '' && value.trim().toLowerCase() !== UNCLEAR;
  const open = entries.filter((entry) => isPhoto(entry) && entry.page === null && !entry.whole && entry.readings !== null);
  const out = new Set<number>();
  for (const entry of open) {
    const answered = Object.values(entry.readings ?? {}).filter(clear).length;
    if (counted > LONG_SHEET && answered > counted * INVENTED_SHARE) out.add(entry.slot);
  }
  for (const [n, one] of open.entries()) {
    for (const two of open.slice(n + 1)) {
      let shared = 0;
      let differ = 0;
      for (const [number, value] of Object.entries(one.readings ?? {})) {
        const other = two.readings?.[number];
        if (!clear(value) || !clear(other)) continue;
        shared += 1;
        if (value.trim().toLowerCase() !== other.trim().toLowerCase()) differ += 1;
      }
      if (differ >= CLASHES && differ * 2.5 >= shared) {
        out.add(one.slot);
        out.add(two.slot);
      }
    }
  }
  return out;
}

// A sheet printed without page marks (an old print, or one printed from the device) is never marked by its photos
// (the owner's choice of Dec 5, 2026): what the marking computer read only sets the switches on the marking page,
// for the grown-up to check and save. True when such a sheet has photos, all of them read or given up on.
export function checkAndSave(sheet: PrintedSheet): boolean {
  const photos = sheet.photoPages.filter(isPhoto);
  return sheet.markedAt === null && sheet.paperLayout === null && photos.some((photo) => photo.readings !== null) && !photos.some(isPending);
}
