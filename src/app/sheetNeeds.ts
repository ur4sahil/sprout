import type { PrintedSheet } from '../storage/schema';
import { isRead } from './photoMarking';
import { CROP_SLOT, PHONE_JOB, TAPS_SLOT, checkAndSave, isPending, isPhoto, mergedReadings } from './photoPages';

// What a printed sheet with photos still needs from a grown-up before it is marked (the owner's ask of Dec 5, 2026:
// the progress row "should show the errors to be fixed as well"). Worked out from the sheet's record alone, so the
// worksheets page, Home and the marking page all say the same, plus the photos refused on this device since the app
// opened (a refused photo is kept nowhere, so that part is this device's memory only).
//   check    answers the phone could not read on the pages photographed: a card each, one tap
//   retake   photos that were refused, with why
//   failed   photos the marking computer could not read
//   missing  pages with questions on them and no photo yet (a sheet whose pages are known, once one is photographed)
//   save     a sheet printed without page marks, all its photos read: check the switches and save

export type NeedKind = 'check' | 'retake' | 'failed' | 'missing' | 'save';
export interface SheetNeed {
  kind: NeedKind;
  count: number;
  words: string; // "2 answers to check"
}

const some = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

// The counted questions on the pages read by the phone that are neither read, nor settled by a tap, nor handwriting
// still out with the vision model.
export function toCheck(sheet: PrintedSheet): number[] {
  if (sheet.markedAt !== null || !sheet.paperLayout) return [];
  const readings = mergedReadings(sheet.photoPages);
  const out: number[] = [];
  for (const page of sheet.paperLayout.pages) {
    if (!sheet.photoPages.some((entry) => entry.job === `${PHONE_JOB}${page.page}`)) continue;
    const writingOut = sheet.photoPages.some((entry) => entry.slot >= CROP_SLOT && entry.slot < TAPS_SLOT && entry.page === page.page && isPending(entry));
    for (const question of page.questions) {
      if (isRead(readings[String(question.number)])) continue;
      if (question.kind === 'written' && writingOut) continue;
      out.push(question.number);
    }
  }
  return out.sort((a, b) => a - b);
}

// The pages with counted questions that have no photo yet.
export function pagesMissing(sheet: PrintedSheet): number[] {
  if (sheet.markedAt !== null || !sheet.pageLayout) return [];
  const photos = sheet.photoPages.filter(isPhoto);
  if (photos.length === 0) return [];
  const wanted = new Set(Object.values(sheet.pageLayout.questionPage));
  return [...wanted].filter((page) => !photos.some((photo) => (photo.page ?? photo.slot) === page)).sort((a, b) => a - b);
}

// Photos refused on this device, by sheet: why each was refused, in a word or two. Forgotten when the sheet is read
// right again page by page (one refusal a good photo), marked, or the app is closed.
const refused = new Map<string, string[]>();
export function noteRefused(sheetId: string, why: string): void {
  refused.set(sheetId, [...(refused.get(sheetId) ?? []), why]);
}
export function noteReadWell(sheetId: string): void {
  const left = (refused.get(sheetId) ?? []).slice(1);
  if (left.length > 0) refused.set(sheetId, left);
  else refused.delete(sheetId);
}
export const refusedFor = (sheetId: string): string[] => refused.get(sheetId) ?? [];
export function resetSheetNeeds(): void {
  refused.clear();
}

export function sheetNeeds(sheet: PrintedSheet): SheetNeed[] {
  if (sheet.markedAt !== null) return [];
  const needs: SheetNeed[] = [];
  const check = toCheck(sheet).length;
  if (check > 0) needs.push({ kind: 'check', count: check, words: some(check, 'answer to check', 'answers to check') });
  const again = refusedFor(sheet.id);
  if (again.length > 0) needs.push({ kind: 'retake', count: again.length, words: `${some(again.length, 'photo to retake', 'photos to retake')}: ${[...new Set(again)].join(', ')}` });
  const failed = sheet.photoPages.filter((photo) => isPhoto(photo) && photo.failed).length;
  if (failed > 0) needs.push({ kind: 'failed', count: failed, words: `${failed} could not be read` });
  const missing = pagesMissing(sheet);
  if (missing.length > 0) needs.push({ kind: 'missing', count: missing.length, words: some(missing.length, 'page not photographed yet', 'pages not photographed yet') });
  if (checkAndSave(sheet)) needs.push({ kind: 'save', count: 1, words: 'Read: check and save' });
  return needs;
}

// One line for several sheets ("2 answers to check · 1 photo to retake: blurred"), or null when nothing needs fixing.
export function needsLine(sheets: readonly PrintedSheet[]): string | null {
  const totals = new Map<NeedKind, SheetNeed>();
  for (const sheet of sheets) {
    for (const need of sheetNeeds(sheet)) {
      const have = totals.get(need.kind);
      totals.set(need.kind, have ? { ...need, count: have.count + need.count } : need);
    }
  }
  if (totals.size === 0) return null;
  const words = (need: SheetNeed): string => {
    if (need.kind === 'check') return some(need.count, 'answer to check', 'answers to check');
    if (need.kind === 'retake') return some(need.count, 'photo to retake', 'photos to retake');
    if (need.kind === 'failed') return `${some(need.count, 'photo', 'photos')} could not be read`;
    if (need.kind === 'missing') return some(need.count, 'page not photographed yet', 'pages not photographed yet');
    return some(need.count, 'sheet to check and save', 'sheets to check and save');
  };
  return [...totals.values()].map(words).join(' · ');
}
