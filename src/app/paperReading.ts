import { describeVisual } from '../engine/describe';
import type { PageReading } from '../lib/paper/readPage';
import { TRACED, readingIsRight } from './photoMarking';
import type { SheetItem } from './worksheet';
import { LETTERS } from './worksheet';

// Answers read on the phone (the owner's design of Dec 4, 2026), turned into what the marking page already works
// with. A circled answer the reader is sure of becomes a reading in the marking computer's own words (the letter
// circled, "B", or "A, C"), so it is compared with the key by the same code (`readingIsRight`) and is final at
// once. Everything else is sorted by who settles it:
//   ask:     the reader could not say (unclear), found no pencil (blank) or did not find the question on the
//            photo. A grown-up looks at the cut-out and settles it with one tap. It is never marked wrong by itself.
//   written: handwriting. Its cut-out goes to the vision model as a small job; an answer that comes back
//            "unclear" joins `ask`.

export type AskWhy = 'unclear' | 'blank';

export interface PageAnswers {
  readings: Record<string, string>; // question number → what was circled, as the marking computer would say it
  ask: { number: number; why: AskWhy; note: string }[];
  written: number[];
}

// `items`: the counted questions on the page that was read.
export function pageAnswers(items: readonly SheetItem[], page: PageReading): PageAnswers {
  const out: PageAnswers = { readings: {}, ask: [], written: [] };
  for (const item of items) {
    const read = page.questions.find((each) => each.number === item.number);
    if (!read) {
      out.ask.push({ number: item.number, why: 'unclear', note: 'not in the page layout' });
      continue;
    }
    if (read.status === 'written') out.written.push(item.number);
    // A row traced over is done: there is no right or wrong to it.
    else if (item.question.type === 'trace' && read.status === 'read') out.readings[String(item.number)] = TRACED;
    else if (read.status === 'read' && read.picked.length > 0 && read.picked.every((place) => LETTERS[place] !== undefined)) {
      const lettered = item.form === 'circle' || item.form === 'circleRow' || item.question.type === 'dragWord';
      const question = item.question;
      out.readings[String(item.number)] = [...read.picked]
        .sort((a, b) => a - b)
        // A choice printed with a letter is named by it; one printed bare (to trace, or to circle and trace) by what it is.
        .map((place) => (!lettered && question.type === 'choice' ? describeVisual(question.options[place] ?? { kind: 'text', value: '?', size: 'm' }) : (LETTERS[place] ?? '?')))
        .join(', ');
    } else out.ask.push({ number: item.number, why: read.status === 'blank' ? 'blank' : 'unclear', note: read.why });
  }
  return out;
}

// Where a sheet stands once some of its pages are read: each counted question is right or wrong (read, or settled
// by a grown-up's tap), or still open. The sheet marks itself only when none is open.
export type Verdict = 'right' | 'wrong';

export interface SheetStanding {
  verdicts: Record<string, Verdict>;
  open: number[]; // counted questions not settled yet: not photographed, waiting to be read, or waiting for a grown-up
  right: number;
  counted: number;
}

// `readings`: every reading so far, the phone's and the vision model's ("unclear" or none: not settled).
// `settled`: what a grown-up tapped, which stands over any reading.
export function sheetStanding(items: readonly SheetItem[], readings: Readonly<Record<string, string>>, settled: Readonly<Record<string, Verdict>>): SheetStanding {
  const verdicts: Record<string, Verdict> = {};
  const open: number[] = [];
  for (const item of items) {
    const key = String(item.number);
    const tapped = settled[key];
    const reading = readings[key];
    if (tapped) verdicts[key] = tapped;
    else if (reading !== undefined && reading.trim() !== '' && reading.trim().toLowerCase() !== 'unclear') verdicts[key] = readingIsRight(item, reading) ? 'right' : 'wrong';
    else open.push(item.number);
  }
  return { verdicts, open, right: Object.values(verdicts).filter((verdict) => verdict === 'right').length, counted: items.length };
}
