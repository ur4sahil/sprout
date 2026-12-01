import type { Question } from '../engine/types';
import type { SheetItem } from './worksheet';

// How a sheet's Your turn questions sit on the page (plan section 21, "Fewer pages"). Only where a question is
// drawn: never which questions a sheet holds, their order or their numbers.

// Question types that need the whole width of the page; the rest sit two to a row.
const WIDE = new Set<Question['type']>(['match', 'sort', 'buildBar', 'order', 'numberLineTap', 'tiles', 'dragWord', 'aksharaTiles', 'matraBuilder', 'trace']);

// The characters of one row of numbers that fit half the page ("3,230 3,322 3,414" does).
const ROW_FITS_HALF = 20;

// Up to three short numbers or letters to put in order ("2 5 1") fit half the page with their boxes.
function shortOrder(question: Question): boolean {
  return question.type === 'order' && question.items.length <= 3 && question.items.every((each) => each.kind === 'text' && each.value.length <= 2);
}

// A question that takes a whole row to itself: a wide type, or circle-then-trace with the alphabet under it
// (the row of ten digits fits half the page).
export function isWide(item: Pick<SheetItem, 'question' | 'form' | 'answer'>): boolean {
  // Circle the right row: three short rows of numbers fit half the page unless a row is long.
  if (item.form === 'circleRow') return item.question.type === 'order' && item.question.items.reduce((length, each) => length + (each.kind === 'text' ? each.value.length + 1 : 4), 0) > ROW_FITS_HALF;
  if (shortOrder(item.question)) return false;
  return WIDE.has(item.question.type) || (item.form === 'circleTrace' && !/^\d$/.test(item.answer));
}
