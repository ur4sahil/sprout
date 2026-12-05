import { canonicalJson } from '../engine/canonical';
import { addDays, localDayOf } from '../lib/clock';
import type { PrintedSheet } from '../storage/schema';
import { PLAN_SHEET_TITLE } from './planSheet';

// Which printed sheets a grown-up is shown (the owner's choice of Dec 4, 2026, "One per day, old ones hidden", after
// ten "Today's plan" sheets of one day stood in a list: every press of Print today's plan had kept a new one).
//
// Nothing here removes a record. A printed sheet's record is the only way to mark the paper with its number on it, so
// a sheet is only ever left off the lists, by rules every device works out the same way from the same records:
// there is nothing to send, nothing that can come back from another device, and nothing lost if a rule was wrong.

// A sheet not marked is shown for this many days after the day it was printed for. A marked one stays.
export const UNMARKED_SHOWN_DAYS = 7;

// Whether there is any sign the sheet became paper, or was worked on: it is marked or was (an undo), photos of it
// were sent, or a PDF of it was made (its page layout is kept when one is). A plan sheet with none of these was
// opened and left: Print today's plan keeps the record before anything is printed.
export function hasBeenUsed(sheet: PrintedSheet): boolean {
  return sheet.markedAt !== null || sheet.round > 0 || sheet.photoJob !== null || sheet.photoPages.length > 0 || sheet.pageLayout !== null;
}

const newestFirst = (a: PrintedSheet, b: PrintedSheet): number => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);

// The sheets to show, newest first. Left off: a sheet not marked whose day is more than UNMARKED_SHOWN_DAYS ago; and
// a "Today's plan" sheet with no sign of use when a newer plan sheet was made for the same child and day (the newer
// one took its place). A plan sheet that was used is never left off for a newer one: both are shown.
export function shownSheets(sheets: readonly PrintedSheet[], nowIso: string): PrintedSheet[] {
  const from = localDayOf(addDays(nowIso, -UNMARKED_SHOWN_DAYS));
  const plans = sheets.filter((sheet) => sheet.title === PLAN_SHEET_TITLE);
  const replaced = (sheet: PrintedSheet): boolean => sheet.title === PLAN_SHEET_TITLE && !hasBeenUsed(sheet) && plans.some((other) => other.childId === sheet.childId && other.day === sheet.day && newestFirst(other, sheet) < 0);
  return sheets.filter((sheet) => (sheet.markedAt !== null || sheet.day >= from) && !replaced(sheet)).sort(newestFirst);
}

// The plan sheet already kept for this child and day that is the very sheet `make` would print: not marked, and its
// request the same as the one made now with its seed (so the same questions, and the same number on the paper).
// Null when there is none: the plan has changed since (parts done in the app, other levels), or none was printed.
export function samePlanSheet(sheets: readonly PrintedSheet[], childId: string, day: string, make: (seed: number) => PrintedSheet | null): PrintedSheet | null {
  for (const sheet of [...sheets].sort(newestFirst)) {
    if (sheet.childId !== childId || sheet.day !== day || sheet.title !== PLAN_SHEET_TITLE || sheet.markedAt !== null) continue;
    const now = make(sheet.request.seed);
    if (now && canonicalJson(now.request) === canonicalJson(sheet.request)) return sheet;
  }
  return null;
}

// The same for a worksheet made from the worksheets page: one already kept today, not marked, with this very request.
export function sameSheet(sheets: readonly PrintedSheet[], made: PrintedSheet): PrintedSheet | null {
  return [...sheets].sort(newestFirst).find((sheet) => sheet.childId === made.childId && sheet.day === made.day && sheet.title === made.title && sheet.markedAt === null && canonicalJson(sheet.request) === canonicalJson(made.request)) ?? null;
}
