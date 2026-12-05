import type { Locator, Page } from '@playwright/test';
import { expect, signUp, test } from './support/fixtures';
import { addChild, shoot } from './support/kid';
import { checkScreen } from './support/layout';
import { screenSettled } from './support/sweep';
import { stripOf } from './support/strip';

// Home's menu (the owner's choice, Dec 5, 2026): a column beside the page on an iPad (the frame wide and tall),
// behind the Menu button on every other screen: phones, the closed Duo beside its strip, the Duo open upright and on
// its side. Measured on the screen itself, at this project's size.

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('nothing to measure');
  return box;
}

const band = (page: Page): Promise<string> => page.evaluate(() => getComputedStyle(document.querySelector('main') as Element).getPropertyValue('--kid-band').trim());
const menuButton = (page: Page): Locator => page.locator('[data-menu-button]');
const panel = (page: Page): Locator => page.getByRole('dialog', { name: 'Menu' });
const places = (page: Page): Locator => page.getByRole('group', { name: 'Places to go' });
const pageScrolls = (page: Page): Promise<boolean> => page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 1 || document.documentElement.scrollWidth > window.innerWidth);

async function home(page: Page): Promise<void> {
  await signUp(page);
  await addChild(page, 'Annapurna', 'Kindergarten');
  await page.getByRole('button', { name: 'Annapurna', exact: true }).click();
  await expect(page.getByRole('list', { name: "Today's plan" })).toBeVisible();
  await screenSettled(page);
}

// The menu behind its button on this screen, as it is laid out now: the button in the bar, the panel inside the
// safe areas, every place a child's size, the page never scrolling; then every way of closing it.
async function checkBurger(page: Page, label: string): Promise<void> {
  const size = page.viewportSize();
  if (!size) throw new Error('no viewport');
  const strip = await stripOf(page);
  const edge = size.width - strip;
  // Home holds only the plan: no place to go is on the page.
  await expect(places(page)).toHaveCount(0);
  const button = menuButton(page);
  await expect(button).toBeVisible();
  await expect(button).toHaveAccessibleName('Menu');
  await expect(button).toContainText('Menu');
  await expect(button.locator('[data-icon="menu"]')).toBeVisible();
  const buttonBox = await boxOf(button);
  expect(buttonBox.width, `${label}: the Menu button is a child's size`).toBeGreaterThanOrEqual(64);
  expect(buttonBox.height, `${label}: the Menu button is a child's size`).toBeGreaterThanOrEqual(64);
  expect(buttonBox.x + buttonBox.width, `${label}: the Menu button is clear of the strip`).toBeLessThanOrEqual(edge + 0.5);
  // Beside Switch child, in the same bar.
  const switchBox = await boxOf(page.getByRole('button', { name: /Switch child/ }));
  expect(Math.abs(switchBox.y + switchBox.height / 2 - (buttonBox.y + buttonBox.height / 2)), `${label}: Menu stands beside Switch child`).toBeLessThan(2);
  // The name in the bar is whole.
  const name = page.getByRole('heading', { level: 1, name: 'Annapurna' });
  expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${label}: the name is not cut`).toBe(true);
  await checkScreen(page, `${label}, menu closed`, 64);
  expect(await pageScrolls(page), `${label}: the page never scrolls`).toBe(false);
  await shoot(page, `menu-${label}-closed`);

  // Open: the panel, inside the safe areas, its places each 64 tall, scrolling inside itself.
  await button.click();
  await expect(panel(page)).toBeVisible();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await page.waitForTimeout(400); // the slide in
  const panelBox = await boxOf(panel(page));
  expect(panelBox.x + panelBox.width, `${label}: the panel stops where the strip begins`).toBeLessThanOrEqual(edge + 0.5);
  expect(panelBox.x, `${label}: the panel leaves room to tap outside it`).toBeGreaterThanOrEqual(63.5);
  expect(panelBox.y).toBeGreaterThanOrEqual(-0.5);
  expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(size.height + 0.5);
  const items = panel(page).getByRole('group', { name: 'Places to go' }).getByRole('button');
  const count = await items.count();
  expect(count).toBeGreaterThanOrEqual(6);
  for (let i = 0; i < count; i += 1) {
    const box = await boxOf(items.nth(i));
    expect(box.height, `${label}: place ${i + 1} is a child's size`).toBeGreaterThanOrEqual(64);
    expect(await items.nth(i).locator('[data-icon]').count(), `${label}: place ${i + 1} keeps its icon`).toBe(1);
  }
  await expect(items.filter({ hasText: 'Math' })).toHaveAttribute('data-marker', 'math');
  await expect(panel(page).getByRole('button', { name: 'Worksheets' })).toHaveAttribute('data-worksheets', '');
  // The list scrolls inside the panel (when it is longer than the panel) and the page never moves.
  const list = panel(page).getByRole('group', { name: 'Places to go' });
  expect(await list.evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');
  await list.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await items.nth(count - 1).scrollIntoViewIfNeeded();
  expect(await pageScrolls(page), `${label}: the page never scrolls with the menu open`).toBe(false);
  await list.evaluate((el) => el.scrollTo(0, 0));
  await checkScreen(page, `${label}, menu open`, 64);
  // Focus is in the panel.
  expect(await panel(page).evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await shoot(page, `menu-${label}-open`);

  // Escape closes it and gives focus back to the button.
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  expect(await button.evaluate((el) => el === document.activeElement)).toBe(true);
  // The ✕ closes it.
  await button.click();
  await panel(page).getByRole('button', { name: 'Close menu' }).click();
  await expect(panel(page)).toHaveCount(0);
  // A tap on the page beside the panel closes it.
  await button.click();
  await expect(panel(page)).toBeVisible();
  await page.mouse.click(16, size.height / 2);
  await expect(panel(page)).toHaveCount(0);
  // The system's Back (Android's button) closes it, and home stays.
  await button.click();
  await expect(panel(page)).toBeVisible();
  await page.goBack();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByRole('list', { name: "Today's plan" })).toBeVisible();
  await expect(button).toBeVisible();
}

test.describe("home's menu", () => {
  test('on an iPad the places are a column beside the page; everywhere else they are behind the Menu button', async ({ page }) => {
    await home(page);
    const where = await band(page);
    if (where === 'wide') {
      await expect(menuButton(page)).toHaveCount(0);
      await expect(places(page)).toBeVisible();
      await expect(places(page).getByRole('button', { name: 'Math', exact: true })).toBeVisible();
      await checkScreen(page, 'home with its menu column', 64);
      await shoot(page, 'menu-column');
      return;
    }
    await checkBurger(page, where);
    // A place goes where it always did.
    await menuButton(page).click();
    await panel(page).getByRole('button', { name: 'Stickers' }).click();
    await expect(page.getByRole('heading', { name: /Stickers/ })).toBeVisible();
  });

  test('the Duo open on its side has the Menu button too, and opening the Duo flat to an iPad size brings the column back', async ({ page }) => {
    test.skip(test.info().project.name !== 'duo-open', 'the open Duo turns on its side');
    await home(page);
    await page.setViewportSize({ width: 951, height: 669 });
    await screenSettled(page);
    expect(await band(page)).toBe('wide-short');
    await checkBurger(page, 'wide-short');
    // An open panel gives way to the column when the frame grows into it.
    await menuButton(page).click();
    await expect(panel(page)).toBeVisible();
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(panel(page)).toHaveCount(0);
    await expect(menuButton(page)).toHaveCount(0);
    await expect(places(page)).toBeVisible();
  });
});
