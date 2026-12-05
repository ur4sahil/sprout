import type { ChoiceReading } from './choices';
import { choiceArea, readChoices } from './choices';
import { cutPicture, writingArea } from './crop';
import type { Nudge, PageMap, Point } from './geometry';
import { apply, scaleAt, toPhoto } from './geometry';
import type { Gray } from './image';
import type { Box, PaperPage, PaperQuestion } from './layout';
import { grown, printedOn, touches } from './layout';
import type { Located } from './locate';
import { locate } from './locate';
import type { PageCode } from './pageCode';
import { MARKS, markCentre } from './pageCode';
import type { Patch } from './patch';
import { cutPatch } from './patch';
import { findPencil } from './pencil';
import { readTracedPick, readTracedRow } from './traces';
import type { Scan } from './scan';
import { findBlobNear, findMarks, scan } from './scan';

// Reads one photo of a worksheet page on the device, with no vision model (the owner's design of Dec 4, 2026):
// find the page marks, read the page code (which sheet, which page), straighten, then for each question on that
// page say which choice is circled, or cut out what was written by hand for someone else to read.
//
// A photo that cannot be trusted is refused with the reason (`Retake`), so the grown-up can take it again. A
// question that cannot be read is "unclear", never guessed.

export type Retake =
  | 'noMarks' // no page mark seen: not a sheet with marks, or far too blurred or dark
  | 'fewMarks' // some marks, not enough: part of the page is outside the photo or covered
  | 'noCode' // marks, but the page code does not read
  | 'corner' // a corner of the page is outside the photo or covered
  | 'blurred' // not sharp enough to see a pencil line
  | 'small'; // the page is too small in the photo

export const CORNER_NAMES = ['top left', 'top right', 'bottom right', 'bottom left'] as const;

export interface PageFix {
  code: PageCode;
  map: PageMap;
  scale: number; // photo pixels to a point at the middle of the page
  crisp: number; // 0 to 1, from the marks
  missingCorner: number | null; // 0 to 3 (CORNER_NAMES) when one corner mark is not seen
  scan: Scan;
}

export type Fix = { ok: true; fix: PageFix } | { ok: false; retake: Retake; corner?: number };

export const MIN_SCALE = 1.15; // a pencil line is half a point wide: under this many pixels a point it is not seen
export const MIN_CRISP = 0.35;

// Step one: the page, its code and how it lies in the photo.
export function fixPage(gray: Gray): Fix {
  const found = scan(gray);
  const marks = findMarks(found, gray);
  const located = locate(gray, marks);
  if (typeof located === 'string') return { ok: false, retake: located };
  const seen = located.marks.filter((mark) => mark !== null);
  const missing = [0, 1, 2, 3].filter((index) => located.marks[index] === null);
  // One corner out of sight is allowed when the five other marks are seen: the page is still pinned down, and each
  // question is then read only when its own number badge is found where it should be.
  if (missing.length > 1 || (missing.length === 1 && seen.length < 5)) return { ok: false, retake: 'corner', corner: missing[0] ?? 0 };
  const map: PageMap = { flat: located.flat, nudges: markNudges(located) };
  const scale = scaleAt(map, 306, 396);
  if (scale < MIN_SCALE) return { ok: false, retake: 'small' };
  const crisps = seen.map((mark) => mark?.crisp ?? 0).sort((a, b) => a - b);
  const crisp = crisps[Math.floor(crisps.length / 2)] ?? 0;
  if (crisp < MIN_CRISP) return { ok: false, retake: 'blurred' };
  return { ok: true, fix: { code: located.code, map, scale, crisp, missingCorner: missing[0] ?? null, scan: found } };
}

// How far each mark seen is from where the flat fit puts it: nothing at the corners the fit goes through, the page's
// bow at the middle marks.
function markNudges(located: Located): Nudge[] {
  const out: Nudge[] = [];
  MARKS.forEach((_, index) => {
    const mark = located.marks[index];
    if (!mark) return;
    const at = markCentre(index);
    const [u, v] = apply(located.flat, at[0], at[1]);
    out.push({ at, push: [mark.x - u, mark.y - v] });
  });
  return out;
}

// Step two: each question's number badge, found again near where the fit so far puts it, pins its question down
// (a curled page is off by a few points in the middle). Gives the finished map and the questions pinned.
export function pinQuestions(fix: PageFix, page: PaperPage): { map: PageMap; pinned: Set<number> } {
  const nudges = [...fix.map.nudges];
  const pinned = new Set<number>();
  for (const question of page.questions) {
    const badge = question.badge;
    if (!badge) continue;
    const at: Point = [badge[0] + badge[2] / 2, badge[1] + badge[3] / 2];
    const [u, v] = toPhoto(fix.map, at[0], at[1]);
    const size = scaleAt(fix.map, at[0], at[1]);
    const blob = findBlobNear(fix.scan, u, v, badge[2] * size, badge[3] * size, 9 * size);
    if (!blob) continue;
    const [fu, fv] = apply(fix.map.flat, at[0], at[1]);
    nudges.push({ at, push: [(blob.x0 + blob.x1 + 1) / 2 - fu, (blob.y0 + blob.y1 + 1) / 2 - fv] });
    pinned.add(question.number);
  }
  return { map: { flat: fix.map.flat, nudges }, pinned };
}

export type QuestionStatus = 'read' | 'unclear' | 'blank' | 'written';

export interface QuestionReading {
  number: number;
  status: QuestionStatus;
  picked: number[]; // read: the choices circled, by place
  crossed: number[];
  why: string;
  area: Box; // the part of the page looked at: what a grown-up is shown to settle an unclear one, or the crop to be read
  detail?: ChoiceReading;
}

// The part of the page a question's answer is in.
export function answerArea(question: PaperQuestion): Box {
  if (question.kind !== 'written' && question.choices.length > 0) return choiceArea(question.choices);
  return grown(question.box, 4);
}

export function readQuestion(gray: Gray, map: PageMap, page: PaperPage, question: PaperQuestion, pinned: boolean): QuestionReading & { patch: Patch | null } {
  const area = answerArea(question);
  const base = { number: question.number, picked: [], crossed: [], area };
  if (question.kind === 'written') return { ...base, status: 'written', why: 'written by hand', patch: null };
  if (question.choices.length === 0) return { ...base, status: 'unclear', why: 'no choices in the layout', patch: null };
  const patch = cutPatch(gray, map, area);
  if (!pinned) return { ...base, status: 'unclear', why: 'the question was not found on the photo', patch };
  if (question.kind === 'traced') {
    const row = readTracedRow(patch, question.choices, question.lines ?? []);
    return { ...base, status: row.status, picked: row.picked, crossed: [], why: row.why, detail: row, patch };
  }
  const printed = printedOn(page).filter((box) => touches(box, area));
  const pencil = findPencil(patch, printed, question.choices.map((choice) => choice.box));
  // A dotted choice is traced; a child who circles one instead is read by the circle.
  const traced = question.kind === 'tracePick' ? readTracedPick(patch, question.choices) : null;
  const detail = traced && traced.status !== 'blank' ? traced : readChoices(patch, pencil, question.choices, question.kind === 'pickMany');
  return { ...base, status: detail.status, picked: detail.picked, crossed: detail.crossed, why: detail.why, detail, patch };
}

export interface PageReading {
  // A picture of each question that was not read here, by its number: the handwriting of a written one (for the
  // vision model), the answer area of an unclear or blank one (for a grown-up to look at). Only when asked for.
  cuts?: Record<string, Gray>;
  code: PageCode;
  scale: number;
  crisp: number;
  missingCorner: number | null;
  questions: QuestionReading[];
}

// The whole of it for one photo. `layoutFor` is asked for the page the code names; null (a sheet this device does
// not know, or an older print of it) gives `unknown` with the code read.
export type PhotoReading = { ok: true; page: PageReading } | { ok: false; retake: Retake; corner?: number } | { ok: false; unknown: PageCode };

export function readPhoto(gray: Gray, layoutFor: (code: PageCode) => PaperPage | null, withCuts = false): PhotoReading {
  const fixed = fixPage(gray);
  if (!fixed.ok) return fixed;
  const page = layoutFor(fixed.fix.code);
  if (!page) return { ok: false, unknown: fixed.fix.code };
  const { map, pinned } = pinQuestions(fixed.fix, page);
  const questions = page.questions.map((question) => {
    const { number, status, picked, crossed, why, area, detail } = readQuestion(gray, map, page, question, pinned.has(question.number) || question.badge === null);
    return { number, status, picked, crossed, why, area, ...(detail ? { detail } : {}) };
  });
  const reading: PageReading = { code: fixed.fix.code, scale: fixed.fix.scale, crisp: fixed.fix.crisp, missingCorner: fixed.fix.missingCorner, questions };
  if (withCuts) {
    reading.cuts = {};
    for (const read of questions) {
      const question = page.questions.find((each) => each.number === read.number);
      if (read.status === 'read' || !question) continue;
      reading.cuts[String(read.number)] = cutPicture(gray, map, read.status === 'written' ? writingArea(question) : read.area);
    }
  }
  return { ok: true, page: reading };
}
