import { HINDI_BASE, HINDI_GLYPH_HEIGHT, HINDI_HEADLINE } from '../content/data/hindi/strokes';
import type { Box, PaperChoice, PaperKind, PaperPage, PaperQuestion } from '../lib/paper/layout';
import { around, bottom } from '../lib/paper/layout';
import type { PaperLayout, PrintedSheet } from '../storage/schema';
import { countedItems } from './paperMarking';
import type { SheetLayout } from './sheetPdf';
import type { Sheet, SheetItem } from './worksheet';

// Reading answers on the phone (the owner's design of Dec 4, 2026): what the app keeps about a printed sheet so a
// photo of any of its pages can be read. The page marks carry a number for the sheet and the page; the layout says
// where on that page each counted question's choices and answer boxes are.

// A printed sheet's own number, the one its page codes say: worked out from its id (FNV-1a, 32 bits), so nothing new
// is kept and every device agrees. Two sheets of one family sharing a number is a 1 in 4 billion chance a pair.
export function paperCodeOf(sheetId: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < sheetId.length; i += 1) {
    hash ^= sheetId.charCodeAt(i) & 0xff;
    hash = Math.imul(hash, 0x01000193) >>> 0;
    hash ^= sheetId.charCodeAt(i) >>> 8;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

// How a question is read off the paper. Circled answers are read on the phone; so is a traced pick and a traced row;
// anything written is cut out for the vision model or a grown-up.
export function paperKind(item: SheetItem): PaperKind {
  const { question, form } = item;
  if (question.type === 'trace') return 'traced';
  if (form === 'tracePick' && question.type === 'choice') return 'tracePick';
  // Circle the answer, then trace it in the row: the circle is what is read.
  if ((form === 'circle' || form === 'circleTrace') && question.type === 'choice') return 'pickOne';
  if (form === 'circle' && question.type === 'multiSelect') return 'pickMany';
  if (form === 'circleRow' && question.type === 'order') return 'pickOne';
  // A sentence with a gap: the word that goes in it is circled among lettered choices.
  if (question.type === 'dragWord') return 'pickOne';
  return 'written';
}

// A trace question is a Hindi letter (plan section 22): its row's headline and base line cross every letter's box.
const HINDI_ROW_LINES = [HINDI_HEADLINE / HINDI_GLYPH_HEIGHT, HINDI_BASE / HINDI_GLYPH_HEIGHT];

type Boxes = NonNullable<SheetLayout['boxes']>;
const boxOf = (boxes: Boxes, name: string, page: number): Box | null => {
  const found = boxes[name];
  return found && found[0] === page ? [found[1], found[2], found[3], found[4]] : null;
};

// One question's layout from the boxes the print engine answered, or null when its own box is not there.
function questionLayout(item: SheetItem, boxes: Boxes): { page: number; question: PaperQuestion } | null {
  const name = `q${item.number}`;
  const whole = boxes[name];
  if (!whole) return null;
  const page = whole[0];
  const box: Box = [whole[1], whole[2], whole[3], whole[4]];
  const choices: PaperChoice[] = [];
  for (let n = 0; n < 12; n += 1) {
    const choice = boxOf(boxes, `${name}o${n}`, page);
    if (!choice) break;
    choices.push({ box: choice, letter: boxOf(boxes, `${name}o${n}l`, page) });
  }
  // A row to trace: each letter of it stands where a choice would.
  if (item.question.type === 'trace') {
    for (let n = 0; n < 40; n += 1) {
      const letter = boxOf(boxes, `${name}t${n}`, page);
      if (!letter) break;
      choices.push({ box: letter, letter: null });
    }
  }
  const writes: Box[] = [];
  for (let n = 0; n < 12; n += 1) {
    const write = boxOf(boxes, `${name}w${n}`, page);
    if (!write) break;
    writes.push(write);
  }
  let kind = paperKind(item);
  // A circled question whose choices did not come back cannot be read by its circles: it is handed on as written.
  if ((kind === 'pickOne' || kind === 'pickMany' || kind === 'tracePick') && choices.length < 2) kind = 'written';
  if (kind === 'traced' && choices.length === 0) kind = 'written';
  if (kind === 'traced') return { page, question: { number: item.number, kind, box, badge: boxOf(boxes, `${name}b`, page), choices, writes: [], ink: [], lines: HINDI_ROW_LINES } };
  // What else is printed in the question: everything above its choices (its words and picture), and anything
  // printed under them (a row to trace).
  const ink: Box[] = [];
  if (choices.length > 0) {
    const area = around(choices.map((choice) => choice.box));
    if (area[1] - box[1] > 3) ink.push([box[0], box[1], box[2], area[1] - box[1] - 2]);
    if (bottom(box) - bottom(area) > 14) ink.push([box[0], bottom(area) + 2, box[2], bottom(box) - bottom(area) - 2]);
  }
  return { page, question: { number: item.number, kind, box, badge: boxOf(boxes, `${name}b`, page), choices, writes, ink, lines: [] } };
}

// The layout to keep with a printed sheet, from what the server answered for its PDF. Null when the PDF was not
// marked, or when any counted question's box is missing (then no photo of it can be trusted).
export function paperLayoutFor(sheet: Sheet, layout: SheetLayout | null): PaperLayout | null {
  if (!layout?.boxes || !layout.mark) return null;
  const pages = new Map<number, PaperPage & { other: Box[] }>();
  const pageOf = (page: number): PaperPage & { other: Box[] } => {
    const found = pages.get(page) ?? { page, questions: [], other: [] };
    pages.set(page, found);
    return found;
  };
  const counted = new Set(countedItems(sheet).map((item) => item.number));
  for (const section of sheet.sections) {
    for (const item of section.items) {
      const made = questionLayout(item, layout.boxes);
      if (!made) {
        if (counted.has(item.number)) return null;
        continue;
      }
      if (counted.has(item.number)) pageOf(made.page).questions.push(made.question);
      else pageOf(made.page).other.push(made.question.box);
    }
  }
  return { tag: layout.mark.tag, pages: [...pages.values()].sort((a, b) => a.page - b.page) };
}

// The page a photo shows, from the code read off it: the sheet among `sheets` with that number, and its page's layout
// when the code's tag is the kept layout's. `older`: the sheet is known but the paper is an earlier print of it
// (laid out another way), so the photo cannot be read by its layout.
export type PageFound = { found: 'page'; sheet: PrintedSheet; page: PaperPage } | { found: 'older'; sheet: PrintedSheet } | { found: 'none' };

export function findPage(sheets: readonly PrintedSheet[], code: { sheet: number; page: number; tag: number }): PageFound {
  const sheet = sheets.find((each) => paperCodeOf(each.id) === code.sheet);
  if (!sheet) return { found: 'none' };
  const page = sheet.paperLayout?.tag === code.tag ? sheet.paperLayout.pages.find((each) => each.page === code.page) : undefined;
  return page ? { found: 'page', sheet, page } : { found: 'older', sheet };
}
