import type { Page } from '@playwright/test';
import { expect, signUp, test } from './support/fixtures';
import { addChild } from './support/kid';
import { checkScreen } from './support/layout';
import { countPrints, openHome, openWorksheets, printAsPdf } from './support/sheets';

// The owner's complaint (Dec 1, 2026): "The printed worksheets change based on mobile view. They should always be
// 8.5x11. Also the print option and other options should be at the top of the page." A printed sheet is laid out
// at the paper's width whatever the screen, so on paper it is the same on a phone, an iPad either way up and a
// laptop. Run on phone, narrow-360, ipad-portrait, ipad-landscape and laptop-chromium.

// The screens a sheet may be printed from: the five test devices' screens.
const SCREENS = [
  { width: 390, height: 844 },
  { width: 360, height: 640 },
  { width: 820, height: 1180 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
];

// Letter less 0.4 inch margins, in CSS pixels (96 an inch).
const PAPER_CONTENT = 7.7 * 96;

// Where everything on the printed sheets sits, relative to its own sheet, to the half pixel.
async function printedLayout(page: Page): Promise<{ sheets: number[]; boxes: string[]; keyColumns: number }> {
  return page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const half = (n: number): number => Math.round(n * 2) / 2;
    const sheets = [...document.querySelectorAll('article')].filter((each) => each.getClientRects().length > 0);
    const boxes: string[] = [];
    for (const sheet of sheets) {
      const origin = sheet.getBoundingClientRect();
      const parts = sheet.querySelectorAll('li[data-question], li[data-answer], [data-watch-me], [data-together], [data-sheet-section], h1, h2, [data-visual], svg');
      for (const part of parts) {
        const box = part.getBoundingClientRect();
        if (box.width === 0) continue;
        const name = part.getAttribute('data-question') ?? part.getAttribute('data-answer') ?? part.getAttribute('data-sheet-section') ?? part.tagName.toLowerCase();
        boxes.push(`${sheet.getAttribute('aria-label') ?? ''} ${name} ${half(box.left - origin.left)},${half(box.top - origin.top)} ${half(box.width)}x${half(box.height)}`);
      }
    }
    const key = document.querySelectorAll('[data-answer-key] li[data-answer]');
    const keyColumns = new Set([...key].map((each) => Math.round(each.getBoundingClientRect().left))).size;
    return { sheets: sheets.map((each) => half(each.getBoundingClientRect().width)), boxes, keyColumns };
  });
}

// The same printed layout at every screen size, starting from this device's own screen.
async function expectSamePaperEverywhere(page: Page, what: string): Promise<{ sheets: number[]; keyColumns: number }> {
  const own = page.viewportSize();
  await page.emulateMedia({ media: 'print' });
  // Nothing but the sheets on paper: no button, no choice.
  await expect(page.locator('[data-print-controls]')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeHidden();
  const first = await printedLayout(page);
  expect(first.boxes.length, `${what}: something is measured`).toBeGreaterThan(5);
  for (const width of first.sheets) expect(width, `${what}: each sheet is the paper's width less its margins`).toBeCloseTo(PAPER_CONTENT, 0);
  for (const size of SCREENS) {
    await page.setViewportSize(size);
    const there = await printedLayout(page);
    expect(there, `${what}: printed from a ${size.width} by ${size.height} screen, the sheet is the same`).toEqual(first);
  }
  await page.emulateMedia({ media: 'screen' });
  if (own) await page.setViewportSize(own);
  return first;
}

// On the screen: the Print button and every option above the sheet, the sheet a whole page that fits the screen.
async function expectControlsOnTop(page: Page, sheetName: string): Promise<void> {
  const sheet = page.getByRole('article', { name: sheetName });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('main').evaluate((el) => el.scrollTo(0, 0));
  const top = (await sheet.boundingBox())?.y ?? 0;
  const controls = page.locator('[data-print-controls]');
  for (const control of await controls.locator('button, [role="switch"], [role="group"]').all()) {
    const box = await control.boundingBox();
    expect(box, 'a control is drawn').not.toBeNull();
    expect((box?.y ?? 0) + (box?.height ?? 0), `${(await control.textContent()) ?? ''} is above the sheet`).toBeLessThanOrEqual(top + 0.5);
  }
  await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeInViewport();
  const size = page.viewportSize();
  const box = await sheet.boundingBox();
  expect(box?.width ?? 0, 'the page fits the screen').toBeLessThanOrEqual((size?.width ?? 0) + 0.5);
  // A whole sheet of Letter, 8.5 inches by its margins, shrunk only where the screen is narrower.
  expect(box?.width ?? 0, 'the page is full size where it fits').toBeCloseTo(Math.min(8.5 * 96, (size?.width ?? 0) - 48), -1);
}

test.describe('a printed sheet is the same on every device', () => {
  test('a made worksheet and its answer key print the same from every screen, with Print and the print choices at the top', async ({ page }) => {
    test.setTimeout(240_000);
    await countPrints(page);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    await openHome(page, 'Robin');
    await openWorksheets(page, 'Robin');
    const form = page.getByRole('region', { name: 'Make a worksheet' });
    await form.getByLabel('What to practise').selectOption('choose');
    await form.getByRole('switch', { name: 'C.4 Add to 10' }).click();
    await form.getByLabel('Subject and grade').selectOption({ label: 'Language Arts, Kindergarten' });
    await form.getByRole('switch', { name: 'B.1 First letter of a word' }).click();
    await form.getByRole('button', { name: /Make the worksheet/ }).click();
    const sheet = page.getByRole('article', { name: 'Worksheet' });
    await expect(sheet.locator('li[data-question]')).toHaveCount(12);

    await expectControlsOnTop(page, 'Worksheet');
    await expect(page.getByRole('group', { name: 'What to print' })).toBeVisible();
    await checkScreen(page, 'a worksheet drawn as a page', 44);

    // The key's answers are in three columns on paper, from every screen.
    const printed = await expectSamePaperEverywhere(page, 'the worksheet');
    expect(printed.sheets).toHaveLength(2);
    expect(printed.keyColumns, 'the answers are in three columns').toBe(3);
    // Print sends the sheet for a PDF (here a stand-in maker): the page with its key, its stylesheets, no buttons.
    const sent = await printAsPdf(page);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.html).toContain('aria-label="Answer key"');
    expect(sent[0]?.html).not.toContain('data-print-controls');
    expect(sent[0]?.styles.length).toBeGreaterThan(0);
    await expect(page.getByRole('link', { name: /Open PDF/ })).toHaveAttribute('target', '_blank');
  });

  test('a paper practice sheet and its key print the same from every screen, with Print at the top', async ({ page }) => {
    test.setTimeout(240_000);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    await openHome(page, 'Robin');
    await openWorksheets(page, 'Robin');
    const chooser = page.getByRole('region', { name: 'Paper practice' });
    for (const kind of ['traceLetters', 'colourByNumber']) {
      await chooser.getByLabel('Kind of sheet').selectOption(kind);
      await chooser.getByRole('button', { name: /Make the practice sheet/ }).click();
      await expect(page.getByRole('article', { name: 'Practice sheet' })).toHaveAttribute('data-practice-kind', kind);
      await expectControlsOnTop(page, 'Practice sheet');
      await checkScreen(page, `${kind} drawn as a page`, 44);
      await expectSamePaperEverywhere(page, kind);
      await page.getByRole('button', { name: /Back/ }).click();
      await expect(chooser).toBeVisible();
    }
  });
});
