import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { countedItems } from '../../src/app/paperMarking';
import { CROPS_A_JOB, cropJobs, jobQuestion } from '../../src/app/photoMarking';
import { buildPrompt } from '../../scripts/marker/read.mjs';
import { findPage, paperCodeOf, paperKind, paperLayoutFor } from '../../src/app/paperLayout';
import type { SheetLayout } from '../../src/app/sheetPdf';
import { boxHref, sheetForPdf } from '../../src/app/sheetPdf';
import { buildSheet } from '../../src/app/worksheet';
import { skillById } from '../../src/content/catalogue';
import type { PrintedSheet } from '../../src/storage/schema';
import { paperLayoutSchema, printedSheetSchema } from '../../src/storage/schema';
import { openApp, setUp } from './practiceHelpers';

// What the app sends and keeps so a photo of a printed page can be read on the phone (the owner's design of Dec 4,
// 2026): a box link over every thing whose place it needs, a box for each digit of a number answer, and the layout
// built from what the print engine answers.

const skills = (...ids: string[]) => ids.map((id) => skillById(id)!);
const linked = (html: string): string[] => [...html.matchAll(/data-pdf-box-link="([^"]+)"/g)].map((found) => found[1] ?? '');

async function openSheet(grade: 'K' | '1' | '2', skill: string, n = 6): Promise<HTMLElement> {
  await setUp(grade);
  openApp(`/parent/worksheet?child=kid-1&skills=${skill}&n=${n}&shift=0&seed=4242`);
  const article = await screen.findByRole('article', { name: 'Worksheet' });
  await waitFor(() => expect(article.querySelectorAll('li[data-question]').length).toBeGreaterThan(n));
  const main = article.closest('main');
  if (!main) throw new Error('no page');
  return main;
}

describe('the sheet sent for a PDF with page marks', () => {
  it('lays a box link over each question, its badge and every choice and letter; none without a sheet number', async () => {
    const main = await openSheet('2', 'M-2-A5');
    const plain = sheetForPdf(main, 'Sprout worksheet');
    expect(plain.mark).toBeUndefined();
    expect(linked(plain.html)).toEqual([]);
    const sheet = sheetForPdf(main, 'Sprout worksheet', document, { sheet: 77 });
    expect(sheet.mark).toEqual({ sheet: 77 });
    const names = linked(sheet.html);
    expect(new Set(names).size).toBe(names.length);
    for (const li of main.querySelectorAll('li[data-question]')) {
      const q = `q${li.getAttribute('data-question') ?? ''}`;
      expect(names).toContain(q);
      expect(names).toContain(`${q}b`);
      const form = li.querySelector('[data-paper-form]')?.getAttribute('data-paper-form');
      if (form === 'circle' || form === 'circleRow') {
        expect(names).toContain(`${q}o0`);
        expect(names).toContain(`${q}o0l`);
        expect(names).toContain(`${q}o1`);
      }
    }
    // A link is as large as its thing, which is made its frame; the place links are still there.
    expect(sheet.html).toContain(`<a href="${boxHref('q1b')}" aria-hidden="true" tabindex="-1" style="position:absolute;inset:0;overflow:hidden" data-pdf-box-link="q1b"></a>`);
    expect(sheet.html).toMatch(/data-pdf-box="b" style="position:relative"/);
    expect(sheet.html).toContain('data-pdf-link="q1"');
    // The page itself is not touched: the links are in the copy only.
    expect(main.querySelector('[data-pdf-box-link]')).toBeNull();
    expect(main.querySelector('[style*="position"]')).toBeNull();
  });

  it('a number answer has a box for each digit the question takes, which says nothing of the answer', async () => {
    const main = await openSheet('2', 'M-2-B1');
    const sheet = buildSheet(skills('M-2-B1'), [], { skillIds: ['M-2-B1'], count: 6, shift: 0, seed: 4242, grade: '2' });
    const names = linked(sheetForPdf(main, 'Sprout worksheet', document, { sheet: 1 }).html);
    let written = 0;
    for (const item of countedItems(sheet)) {
      const li = main.querySelector(`li[data-question="${item.number}"]`);
      const boxes = li?.querySelector('[data-digit-boxes]');
      const question = item.question;
      if (item.form !== 'write' || (question.type !== 'numberPad' && question.type !== 'choice')) continue;
      written += 1;
      // As many as the number pad takes, or as the longest number the app offers: never the answer's own length.
      const room = question.type === 'numberPad' ? question.maxDigits : Math.max(...question.options.map((option) => (option.kind === 'text' ? option.value.length : 1)));
      expect(boxes?.querySelectorAll('[data-digit-box]').length).toBe(room);
      // Empty for the child, and one place to write in the question.
      expect(boxes?.textContent).toBe('');
      expect(li?.querySelectorAll('[data-write-here]').length).toBe(1);
      for (let n = 0; n < room; n += 1) expect(names).toContain(`q${item.number}w${n}`);
    }
    expect(written).toBeGreaterThan(0);
    // Try with me shows its answer dotted, a digit a box, written from the right.
    const together = main.querySelector('[data-together] [data-digit-boxes]');
    const first = sheet.items[0]?.question;
    const answer = first?.type === 'choice' ? first.options[first.answerIndex] : undefined;
    const digits = [...(together?.querySelectorAll('[data-digit-box]') ?? [])].map((box) => box.querySelector('[data-trace]')?.getAttribute('data-trace') ?? '');
    expect(answer?.kind === 'text' && digits.join('') === answer.value).toBe(true);
  });
});

describe('the layout kept with a printed sheet', () => {
  const request = { skillIds: ['M-2-A5', 'M-2-B1'], count: 8, shift: 0 as const, seed: 4242, grade: '2' as const };
  const sheet = buildSheet(skills('M-2-A5', 'M-2-B1'), [], request);
  // The print engine's answer, made up: each question 100 points high, four to a page.
  const answered = (): SheetLayout => {
    const boxes: NonNullable<SheetLayout['boxes']> = {};
    sheet.items.forEach((item, index) => {
      const page = Math.floor(index / 4) + 1;
      const top = 40 + (index % 4) * 110;
      const q = `q${item.number}`;
      boxes[q] = [page, 30, top, 260, 100];
      boxes[`${q}b`] = [page, 30, top, 26, 26];
      if (item.form === 'circle' && item.question.type === 'choice') {
        item.question.options.forEach((_, n) => {
          boxes[`${q}o${n}`] = [page, 66 + n * 60, top + 60, 50, 20];
          boxes[`${q}o${n}l`] = [page, 66 + n * 60, top + 62, 10, 16];
        });
      }
      if (item.form === 'write') boxes[`${q}w0`] = [page, 66, top + 50, 33, 39];
    });
    return { pages: 5, sheetPages: 4, places: {}, boxes, mark: { sheet: 9, tag: 41 } };
  };

  it('holds every counted question on its page with its choices, and Try with me only as print', () => {
    const layout = paperLayoutFor(sheet, answered());
    expect(layout).not.toBeNull();
    if (!layout) return;
    expect(layout.tag).toBe(41);
    expect(paperLayoutSchema.parse(JSON.parse(JSON.stringify(layout)))).toEqual(layout);
    const questions = layout.pages.flatMap((page) => page.questions);
    expect(questions.map((each) => each.number)).toEqual(countedItems(sheet).map((item) => item.number));
    expect(layout.pages.flatMap((page) => page.other).length).toBe(sheet.items.filter((item) => item.together).length);
    for (const item of countedItems(sheet)) {
      const found = questions.find((each) => each.number === item.number);
      expect(found?.kind).toBe(paperKind(item));
      expect(found?.badge).toEqual([30, found?.box[1], 26, 26]);
      if (item.form === 'circle' && item.question.type === 'choice') {
        expect(found?.choices.length).toBe(item.question.options.length);
        expect(found?.choices[0]?.letter).not.toBeNull();
        // Its words and picture, above the choices, are known print.
        expect(found?.ink[0]).toEqual([30, found?.box[1], 260, 58]);
      } else expect(found?.writes.length).toBe(item.form === 'write' ? 1 : 0);
    }
  });

  it('is not kept when the PDF was not marked, or a counted question did not come back', () => {
    const full = answered();
    expect(paperLayoutFor(sheet, null)).toBeNull();
    expect(paperLayoutFor(sheet, { pages: 5, sheetPages: 4, places: {} })).toBeNull();
    const counted = countedItems(sheet)[2];
    const boxes = { ...full.boxes };
    delete boxes[`q${counted?.number ?? 0}`];
    expect(paperLayoutFor(sheet, { ...full, boxes })).toBeNull();
    // A circled question whose choices did not come back is handed on as written, never read by guess.
    const circled = countedItems(sheet).find((item) => item.form === 'circle');
    if (circled) {
      const fewer = { ...full.boxes };
      delete fewer[`q${circled.number}o0`];
      const question = paperLayoutFor(sheet, { ...full, boxes: fewer })?.pages.flatMap((page) => page.questions).find((each) => each.number === circled.number);
      expect(question?.kind).toBe('written');
    }
  });

  it('a photo’s code finds its sheet and page, and knows an older print', () => {
    const layout = paperLayoutFor(sheet, answered());
    const printed = (id: string, paperLayout: PrintedSheet['paperLayout']): PrintedSheet => printedSheetSchema.parse({ id, childId: 'kid-1', day: '2026-12-04', request, createdAt: '2026-12-04T10:00:00.000Z', updatedAt: '2026-12-04T10:00:00.000Z', paperLayout });
    const sheets = [printed('sheet-a', null), printed('sheet-b', layout)];
    expect(paperCodeOf('sheet-a')).not.toBe(paperCodeOf('sheet-b'));
    expect(paperCodeOf('sheet-b')).toBe(paperCodeOf('sheet-b'));
    expect(paperCodeOf('sheet-b')).toBeLessThanOrEqual(0xffffffff);
    const found = findPage(sheets, { sheet: paperCodeOf('sheet-b'), page: 2, tag: 41 });
    expect(found.found === 'page' && found.sheet.id === 'sheet-b' && found.page.page === 2).toBe(true);
    expect(findPage(sheets, { sheet: paperCodeOf('sheet-b'), page: 2, tag: 40 })).toMatchObject({ found: 'older' });
    expect(findPage(sheets, { sheet: paperCodeOf('sheet-a'), page: 1, tag: 41 })).toMatchObject({ found: 'older' });
    expect(findPage(sheets, { sheet: 12345, page: 1, tag: 41 })).toEqual({ found: 'none' });
  });
});

describe('handwriting sent as small jobs', () => {
  const request = { skillIds: ['M-2-B1'], count: 14, shift: 0 as const, seed: 7, grade: '2' as const };
  const sheet = buildSheet(skills('M-2-B1'), [], request);
  const printed: PrintedSheet = printedSheetSchema.parse({ id: 'sheet-c', childId: 'kid-1', day: '2026-12-04', request, createdAt: '2026-12-04T10:00:00.000Z', updatedAt: '2026-12-04T10:00:00.000Z' });

  it('six pictures a job at the most, each question naming its picture, and never an answer', () => {
    const written = countedItems(sheet);
    const jobs = cropJobs(printed, written, 2, 5);
    expect(jobs.map((job) => job.photos)).toEqual([CROPS_A_JOB, CROPS_A_JOB, written.length - CROPS_A_JOB * 2]);
    expect(jobs.flatMap((job) => job.questions.map((question) => question.number))).toEqual(written.map((item) => item.number));
    for (const job of jobs) {
      expect(job).toMatchObject({ kind: 'sprout-sheet', version: 1, sheetId: 'sheet-c', crops: true, sheetPage: 2, sheetPages: 5 });
      expect(job.questions.map((question) => question.page)).toEqual(job.questions.map((_, index) => index + 1));
    }
    // The same job whatever the answers are.
    const other = buildSheet(skills('M-2-B1'), [], { ...request, seed: 8 });
    const strip = (all: ReturnType<typeof cropJobs>): unknown => all.map((job) => job.questions.map((question) => ({ ...question, number: 0 })));
    expect(strip(cropJobs(printed, countedItems(other), 2, 5))).toEqual(strip(jobs));
    expect(cropJobs(printed, [], 1, 1)).toEqual([]);
  });

  it('a written number is described as a row of boxes, and the marking computer is told it is looking at a cut-out', () => {
    const item = countedItems(sheet)[0];
    if (!item) throw new Error('no item');
    expect(jobQuestion(item).how).toBe('A number written in a row of boxes, one digit in each box. Report the digits written, in order.');
    const job = cropJobs(printed, countedItems(sheet).slice(0, 2), 1, 3)[0];
    if (!job) throw new Error('no job');
    const first = buildPrompt(job, 1, 2);
    expect(first).toContain('a small piece cut out of a photo');
    expect(first).toContain(`Question ${job.questions[0]?.number}:`);
    expect(first).not.toContain(`Question ${job.questions[1]?.number}:`);
    expect(first).toContain('If nothing is written, or you are not sure what it says, report "unclear".');
    expect(buildPrompt(job, 2, 2)).toContain(`Question ${job.questions[1]?.number}:`);
    // A whole-page job reads as it always has.
    expect(buildPrompt({ ...job, crops: false }, 1, 1)).toContain('This is a photo of page 1 of 3');
  });
});

describe('a row to trace', () => {
  it('each letter of the row gets a link of the drawing’s own kind, and the layout holds the letters and the row’s lines', async () => {
    await setUp('1', { hindi: true });
    openApp('/parent/worksheet?child=kid-1&skills=H-2L4&n=3&shift=0&seed=4242');
    const article = await screen.findByRole('article', { name: 'Worksheet' });
    await waitFor(() => expect(article.querySelectorAll('li[data-question]').length).toBeGreaterThan(1));
    const main = article.closest('main');
    if (!main) throw new Error('no page');
    const html = sheetForPdf(main, 'Sprout worksheet', document, { sheet: 3 }).html;
    const li = main.querySelector('li[data-question]:not([data-together] li)') ?? main.querySelector('li[data-question]');
    const q = `q${li?.getAttribute('data-question') ?? ''}`;
    expect(html).toMatch(new RegExp(`<a href="/\\?sheet-box=${q}t0" data-pdf-box-link="${q}t0"><rect [^>]*data-pdf-box="t0"[^>]*></rect></a>`));
    // Only the row to trace has them: the model row and the row to write on do not.
    const rows = main.querySelectorAll(`li[data-question="${q.slice(1)}"] [data-writing-row]`);
    expect([...rows].map((row) => row.querySelectorAll('[data-pdf-box]').length > 0)).toEqual([...rows].map((row) => row.getAttribute('data-writing-row') === 'trace'));
    expect(main.querySelector('a[data-pdf-box-link]')).toBeNull();
  });
});
