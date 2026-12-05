import { loadChildDay } from './childDay';
import { heardFor } from './hindiGate';
import { newSheetSeed, planSheetRequest, printedPlanFor, requestSkills } from './planSheet';
import { samePlanSheet } from './sheetLists';
import { localDay } from '../lib/clock';
import { openRepo } from '../storage/index';
import type { Child, PrintedSheet } from '../storage/schema';

// "Print today's plan" (plan section 21, W2), for the grown-ups' Home and the Worksheets page: everything left of the
// child's plan for today on one sheet, kept as a printed sheet at once. Null when nothing is left to print. The
// sheet's page is /parent/worksheet?child=&sheet=<id>.
// One plan sheet a day (the owner's choice, Dec 4, 2026): pressed again while the plan is the same, it gives the sheet
// already kept (the same questions and the same number as the paper), and keeps a new one only when the plan has
// changed. The earlier one is then left off the lists if it was never used (`shownSheets`), never removed.
export async function printTodaysPlan(child: Child): Promise<PrintedSheet | null> {
  const { repo } = await openRepo();
  const [day, states, sheets] = await Promise.all([loadChildDay(child), repo.getSkillStates(child.id), repo.listPrintedSheets(child.id)]);
  // Hindi letters skills keep to the words the child has heard by ear (the listening gate).
  const heard = await heardFor(repo, child.id, requestSkills(planSheetRequest(child, day.plan, states, 1)));
  const make = (seed: number): PrintedSheet | null => {
    const planned = planSheetRequest(child, day.plan, states, seed);
    const request = heard ? { ...planned, heard: [...heard].sort() } : planned;
    return (request.sections ?? []).length === 0 ? null : printedPlanFor(child, day.plan, request, states);
  };
  const kept = samePlanSheet(sheets, child.id, localDay(), make);
  if (kept) return kept;
  const record = make(newSheetSeed());
  if (!record) return null;
  await repo.savePrintedSheet(record);
  return record;
}

// The child's own Print button on home: the worksheet page makes today's plan sheet once the PIN is passed, starts
// its PDF and goes back to the child's home (`back=home`).
export function planPrintPath(childId: string): string {
  return `/parent/worksheet?child=${encodeURIComponent(childId)}&plan=today&back=home`;
}

export function sheetPath(sheet: Pick<PrintedSheet, 'id' | 'childId'>): string {
  return `/parent/worksheet?child=${encodeURIComponent(sheet.childId)}&sheet=${encodeURIComponent(sheet.id)}`;
}

export function markPath(sheet: Pick<PrintedSheet, 'id' | 'childId'>): string {
  return `/parent/worksheets/${encodeURIComponent(sheet.childId)}/mark/${encodeURIComponent(sheet.id)}`;
}
