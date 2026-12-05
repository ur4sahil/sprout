import { paperAttemptId, paperNumber } from '../engine/undo';
import type { Attempt, PrintedSheet } from '../storage/schema';
import { countedItems } from './paperMarking';
import { requestSkills } from './planSheet';
import { buildSheet } from './worksheet';

// Which questions of a marked sheet are not marked (the owner's choice, Dec 5, 2026). Nothing is stored for it, so
// every device says the same from the same records, and a sheet marked before this was built shows rightly as it is:
//   how many   the counted questions the sheet holds (it is built again from its request, which never changes) less
//              the ones marked so far (`counted` on the record);
//   which      the counted questions with no paper answer of the sheet's round in the answer log.

const totals = new Map<string, number>();

// The counted questions a printed sheet holds. Worked out once for a sheet: building it is not free.
export function sheetTotal(sheet: PrintedSheet): number {
  const key = `${sheet.id}|${JSON.stringify(sheet.request)}`;
  const known = totals.get(key);
  if (known !== undefined) return known;
  const total = countedItems(buildSheet(requestSkills(sheet.request), [], sheet.request)).length;
  totals.set(key, total);
  return total;
}

// How many counted questions of a marked sheet are not marked. 0 for a sheet not marked at all.
export function notMarkedCount(sheet: PrintedSheet): number {
  return sheet.markedAt === null ? 0 : Math.max(0, sheetTotal(sheet) - sheet.counted);
}

// "Marked: 47 of 51 · 17 not marked", the one line every screen shows for a marked sheet.
// `how` is a word or two said straight after the score ("from photos").
export function scoreLine(sheet: PrintedSheet, how = ''): string {
  const left = notMarkedCount(sheet);
  return `Marked: ${sheet.right} of ${sheet.counted}${how === '' ? '' : ` ${how}`}${left > 0 ? ` · ${left} not marked` : ''}`;
}

// The paper answers a sheet's marking has so far: those of its round, from the child's answer log.
export function sheetAnswers(sheet: PrintedSheet, attempts: readonly Attempt[]): Attempt[] {
  return attempts.filter((attempt) => {
    const number = paperNumber(sheet.id, attempt.id);
    return number !== null && attempt.id === paperAttemptId(sheet.id, number, sheet.round);
  });
}

// The question numbers that are marked.
export function markedNumbers(sheet: PrintedSheet, attempts: readonly Attempt[]): Set<number> {
  return new Set(sheetAnswers(sheet, attempts).flatMap((attempt) => paperNumber(sheet.id, attempt.id) ?? []));
}
