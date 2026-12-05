import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { readPdfBoxes, readPdfLayout } from '../worker/pdfLayout';
import { stampPdf } from '../worker/pdfMarks';
import { sheetBoxes, sheetDocument, sheetLayout } from '../worker/sheetPdf';
import { expect, signUp, test } from './support/fixtures';
import { addChild } from './support/kid';
import { BASE_URL, DIR } from './support/paths';
import { openHome, openWorksheets } from './support/sheets';

// The page marks and the layout the reader works from (the owner's design of Dec 4, 2026: circled answers read on the
// phone). The local test server has no PDF maker, so this test is one: it answers `/api/sheet-pdf` by drawing the
// sheet the app sent in this browser's own print engine (Chromium, the engine Cloudflare's browser runs), with the
// Worker's own page, then reads the boxes back and draws the marks with the Worker's own code. What it checks:
// the box links move nothing (the pages break where they did without them), every counted question's boxes come
// back, and the app keeps the layout on the printed sheet. The PDFs and layouts are left in .e2e/paper to look at.

const OUT = path.join(DIR, 'paper');

interface Sent {
  html: string;
  styles: string[];
  title: string;
  mark?: { sheet: number };
}

async function toPdf(page: Page, sheet: Sent, html: string): Promise<Buffer> {
  const draw = await page.context().newPage();
  try {
    await draw.emulateMedia({ media: 'print' });
    await draw.setContent(sheetDocument(BASE_URL, html, sheet.styles, sheet.title), { waitUntil: 'networkidle' });
    return await draw.pdf({ format: 'Letter', printBackground: true, preferCSSPageSize: true });
  } finally {
    await draw.close();
  }
}

// The sheet as it would be sent with no box links: the links taken out and the frames they were given.
const withoutBoxes = (html: string): string => html.replace(/<a [^>]*data-pdf-box-link="[^"]*"[^>]*><\/a>/g, '').replace(/ style="position:relative"/g, '');

async function printedSheets(page: Page): Promise<{ id: string; paperLayout: unknown; pageLayout: unknown }[]> {
  return await page.evaluate(
    () =>
      new Promise<{ id: string; paperLayout: unknown; pageLayout: unknown }[]>((resolve, reject) => {
        const open = indexedDB.open('sprout');
        open.onerror = () => reject(new Error('no database'));
        open.onsuccess = () => {
          const all = open.result.transaction('printedSheets').objectStore('printedSheets').getAll();
          all.onsuccess = () => resolve(all.result as { id: string; paperLayout: unknown; pageLayout: unknown }[]);
          all.onerror = () => reject(new Error('no sheets'));
        };
      }),
  );
}

for (const grade of ['Kindergarten', 'Grade 2'] as const) {
  test(`a ${grade} plan sheet: marks on every page, every box read back, nothing moved`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium' || test.info().project.name !== 'laptop-chromium', 'only Chromium makes a PDF');
    test.setTimeout(300_000);
    fs.mkdirSync(OUT, { recursive: true });
    const name = grade.replace(' ', '').toLowerCase();
    await signUp(page);
    await addChild(page, 'Robin', grade);
    await openHome(page, 'Robin');
    await openWorksheets(page, 'Robin');
    await page.getByRole('button', { name: /Print today's plan/ }).click();
    const article = page.getByRole('article', { name: 'Worksheet' });
    await expect(article.locator('li[data-question]').first()).toBeVisible();

    const id = 'f'.repeat(32);
    let made: Buffer | null = null;
    let plainPlaces: unknown = null;
    let markedPlaces: unknown = null;
    await page.route('**/api/sheet-pdf', async (route) => {
      const sheet = route.request().postDataJSON() as Sent;
      expect(sheet.mark?.sheet).toBeGreaterThanOrEqual(0);
      const plain = await toPdf(page, sheet, withoutBoxes(sheet.html));
      const first = await toPdf(page, sheet, sheet.html);
      plainPlaces = readPdfLayout(plain);
      markedPlaces = readPdfLayout(first);
      const layout = sheetLayout(readPdfLayout(first));
      const read = readPdfBoxes(first);
      if (!layout || !read || !sheet.mark) throw new Error('the PDF was not read');
      const { boxes, tag } = sheetBoxes(read, layout.sheetPages);
      const stamped = stampPdf(first, layout.sheetPages, sheet.mark.sheet, tag);
      if (!stamped) throw new Error('the PDF was not marked');
      made = Buffer.from(stamped);
      fs.writeFileSync(path.join(OUT, `${name}-plain.pdf`), plain);
      fs.writeFileSync(path.join(OUT, `${name}.pdf`), made);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id, url: `/api/sheet-pdf/${id}`, layout: { ...layout, boxes, mark: { sheet: sheet.mark.sheet, tag } } }) });
    });
    await page.route(`**/api/sheet-pdf/${id}`, (route) => route.fulfill({ status: 200, contentType: 'application/pdf', body: made ?? '%PDF-1.7\n%%EOF\n' }));
    await page.getByRole('button', { name: 'Print', exact: true }).click();
    await expect(page.getByRole('link', { name: /Open PDF/ })).toBeVisible({ timeout: 120_000 });

    // The box links moved nothing: the same pages, and every question on the page it was on without them.
    expect(markedPlaces).toEqual(plainPlaces);

    // The app kept where everything is, for every counted question.
    const forms = await article.locator('li[data-question]').evaluateAll((all) =>
      all.map((li) => ({ number: Number(li.getAttribute('data-question')), together: li.closest('[data-together]') !== null, form: li.querySelector('[data-paper-form]')?.getAttribute('data-paper-form') ?? '', type: li.querySelector('[data-paper-type]')?.getAttribute('data-paper-type') ?? '' })),
    );
    await expect.poll(async () => (await printedSheets(page)).some((sheet) => sheet.paperLayout !== null), { timeout: 20_000 }).toBe(true);
    const kept = (await printedSheets(page)).find((sheet) => sheet.paperLayout !== null);
    const layout = kept?.paperLayout as { tag: number; pages: { page: number; questions: { number: number; kind: string; badge: unknown; choices: { letter: unknown }[]; writes: unknown[] }[] }[] };
    const questions = layout.pages.flatMap((each) => each.questions);
    const counted = forms.filter((each) => !each.together);
    expect(questions.map((each) => each.number).sort((a, b) => a - b)).toEqual(counted.map((each) => each.number).sort((a, b) => a - b));
    for (const question of questions) {
      const form = counted.find((each) => each.number === question.number);
      expect(question.badge, `badge of ${question.number}`).not.toBeNull();
      if (form?.form === 'circle' || form?.form === 'circleRow') {
        expect(question.kind, `kind of ${question.number} (${form.type})`).toMatch(/^pick/);
        expect(question.choices.length).toBeGreaterThanOrEqual(2);
        for (const choice of question.choices) expect(choice.letter).not.toBeNull();
      }
    }
    fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify({ sheet: kept?.id, layout, forms }));
  });
}

// The fixture of tests/worker/pdfLayout.test.ts: tests/worker/fixtures/sheet-boxes.html as this print engine draws
// it, left in .e2e/paper/sheet-boxes.pdf. Copy it to tests/worker/fixtures when the page or the engine changes.
test('the box fixture', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium' || test.info().project.name !== 'laptop-chromium', 'only Chromium makes a PDF');
  fs.mkdirSync(OUT, { recursive: true });
  await page.emulateMedia({ media: 'print' });
  await page.setContent(fs.readFileSync('tests/worker/fixtures/sheet-boxes.html', 'utf8'));
  const pdf = await page.pdf({ format: 'Letter', printBackground: true, preferCSSPageSize: true });
  fs.writeFileSync(path.join(OUT, 'sheet-boxes.pdf'), pdf);
  const boxes = readPdfBoxes(pdf);
  expect(Object.keys(boxes ?? {})).toContain('q1o2l');
  expect(boxes?.q7).toBeUndefined();
  expect(boxes?.q8).toBeUndefined();
});
