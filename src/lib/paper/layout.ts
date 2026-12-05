// Where things are on a printed worksheet page, as the reader needs them (the owner's design of Dec 4, 2026). The
// print engine's own answer, read back from the PDF when it is made (worker/pdfLayout.ts `readPdfBoxes`), never a
// guess from the screen. Every box is [x, y, width, height] in points from the page's top left corner.

export type Box = [x: number, y: number, width: number, height: number];

export interface PaperChoice {
  box: Box; // the whole choice: its letter and what it offers
  letter: Box | null; // the printed letter (A, B, C), when it has one
}

// How a question is answered on paper, as far as reading it goes.
// pickOne: one choice is circled. pickMany: every choice that fits is circled. tracePick: every choice is printed in
// dotted lines and one is traced over. traced: dotted letters to trace, all of them. written: something is written
// by hand, and only a person or the vision model can read it.
export type PaperKind = 'pickOne' | 'pickMany' | 'tracePick' | 'traced' | 'written';

export interface PaperQuestion {
  number: number;
  kind: PaperKind;
  box: Box; // the whole question
  badge: Box | null; // its number in the round badge: found again in the photo to pin the question down
  choices: PaperChoice[]; // pickOne, pickMany, tracePick: in order. traced: each dotted letter
  writes: Box[]; // written: each box or line the child writes in (empty: the whole question is the answer)
  ink: Box[]; // everything else printed in the question (its words, its picture): never mistaken for pencil
  // traced: where the row's printed lines cross each letter's box, as shares of the box's height (they are not the
  // child's, and not the letter).
  lines?: number[];
}

export interface PaperPage {
  page: number;
  questions: PaperQuestion[]; // the questions that count
  other?: Box[]; // anything else printed that is known (a Try with me question): never mistaken for pencil
}

export const right = (box: Box): number => box[0] + box[2];
export const bottom = (box: Box): number => box[1] + box[3];
export const grown = (box: Box, by: number): Box => [box[0] - by, box[1] - by, box[2] + by * 2, box[3] + by * 2];
export const touches = (a: Box, b: Box): boolean => a[0] < right(b) && b[0] < right(a) && a[1] < bottom(b) && b[1] < bottom(a);
export function around(boxes: readonly Box[]): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const box of boxes) {
    x0 = Math.min(x0, box[0]);
    y0 = Math.min(y0, box[1]);
    x1 = Math.max(x1, right(box));
    y1 = Math.max(y1, bottom(box));
  }
  return [x0, y0, x1 - x0, y1 - y0];
}

// A choice's printed parts: its letter, and what it offers (the rest of the choice, after the letter).
export function printedParts(choice: PaperChoice): Box[] {
  if (!choice.letter) return [choice.box];
  const from = right(choice.letter) + 1.5;
  const rest: Box = [from, choice.box[1], Math.max(0, right(choice.box) - from), choice.box[3]];
  return rest[2] > 1 ? [choice.letter, rest] : [choice.letter];
}

// Everything printed on a page that pencil must not be mistaken for.
export function printedOn(page: PaperPage): Box[] {
  const out: Box[] = [...(page.other ?? [])];
  for (const question of page.questions) {
    if (question.badge) out.push(question.badge);
    out.push(...question.ink, ...question.writes);
    for (const choice of question.choices) out.push(...printedParts(choice));
  }
  return out;
}
