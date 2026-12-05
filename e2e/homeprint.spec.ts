import type { Locator } from '@playwright/test';
import { expect, signUp, test, typePin } from './support/fixtures';
import { addChild, shoot } from './support/kid';
import { checkScreen } from './support/layout';
import { openHome } from './support/sheets';

// "Print today's plan" beside Start on the child's home (the owner's choice, Dec 5, 2026), on every screen size:
// one row with Start, through the grown-ups' PIN, straight to the PDF, and back to the child's home.

async function boxOf(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('nothing to measure');
  return box;
}

test("Print today's plan stands beside Start, asks for the PIN, makes the PDF by itself and comes back home", async ({ page }) => {
  await signUp(page);
  await addChild(page, 'Robin', 'Kindergarten');
  // A fresh launch: the pass a grown-up had from choosing the PIN is gone.
  await page.reload();
  await openHome(page, 'Robin');
  const start = page.locator('[data-start-plan]');
  const print = page.getByRole('button', { name: "Print today's plan" });
  await expect(print).toHaveAttribute('data-print-plan', '');
  const [startBox, printBox] = await Promise.all([boxOf(start), boxOf(print)]);
  expect(printBox.width, 'Print is a child-sized square').toBeGreaterThanOrEqual(64);
  expect(printBox.height).toBeGreaterThanOrEqual(64);
  expect(Math.abs(printBox.y - startBox.y), 'Print is in the row with Start').toBeLessThan(1);
  expect(printBox.x, 'Print comes after Start').toBeGreaterThan(startBox.x + startBox.width - 1);
  expect(startBox.width, 'Start keeps most of the width').toBeGreaterThan(printBox.width * 2);
  await checkScreen(page, 'home with Print', 64);
  await shoot(page, 'home-print');

  // The server's PDF maker is answered here (the local test server has none).
  const id = 'f'.repeat(32);
  let made = 0;
  await page.route('**/api/sheet-pdf', async (route) => {
    made += 1;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id, url: `/api/sheet-pdf/${id}` }) });
  });
  await page.route(`**/api/sheet-pdf/${id}`, (route) => route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.7\n%%EOF\n' }));

  await print.click();
  await expect(page.getByRole('heading', { name: 'Grown-ups only' })).toBeVisible();
  await typePin(page);
  await expect(page.getByRole('link', { name: /Open PDF/ })).toBeVisible();
  expect(made, 'the PDF was made with no tap on Print').toBe(1);
  // It is today's plan: the sheet is headed part by part.
  await expect(page.locator('[data-sheet-part]').first()).toBeVisible();
  await shoot(page, 'home-print-pdf');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('list', { name: "Today's plan" })).toBeVisible();
  // Again in the same visit: no PIN, straight to the PDF.
  await print.click();
  await expect(page.getByRole('link', { name: /Open PDF/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Grown-ups only' })).toHaveCount(0);
  expect(made).toBe(2);
});
