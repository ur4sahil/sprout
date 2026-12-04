import { loadChildDay } from './childDay';
import { heardFor } from './hindiGate';
import { newSheetSeed, planSheetRequest, printedPlanFor, requestSkills } from './planSheet';
import { openRepo } from '../storage/index';
import type { Child, PrintedSheet } from '../storage/schema';

// "Print today's plan" (plan section 21, W2), for the grown-ups' Home: everything left of the child's plan for
// today on one sheet, kept as a printed sheet at once. Null when nothing is left to print. The sheet's page is
// /parent/worksheet?child=&sheet=<id>. The Worksheets page does the same steps in its own button.
export async function printTodaysPlan(child: Child): Promise<PrintedSheet | null> {
  const { repo } = await openRepo();
  const [day, states] = await Promise.all([loadChildDay(child), repo.getSkillStates(child.id)]);
  const planned = planSheetRequest(child, day.plan, states, newSheetSeed());
  // Hindi letters skills keep to the words the child has heard by ear (the listening gate).
  const heard = await heardFor(repo, child.id, requestSkills(planned));
  const request = heard ? { ...planned, heard: [...heard].sort() } : planned;
  if ((request.sections ?? []).length === 0) return null;
  const record = printedPlanFor(child, day.plan, request, states);
  await repo.savePrintedSheet(record);
  return record;
}

export function sheetPath(sheet: Pick<PrintedSheet, 'id' | 'childId'>): string {
  return `/parent/worksheet?child=${encodeURIComponent(sheet.childId)}&sheet=${encodeURIComponent(sheet.id)}`;
}

export function markPath(sheet: Pick<PrintedSheet, 'id' | 'childId'>): string {
  return `/parent/worksheets/${encodeURIComponent(sheet.childId)}/mark/${encodeURIComponent(sheet.id)}`;
}
