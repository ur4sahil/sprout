import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures';

// Home's places to go (the owner's choice, Dec 5, 2026): a column beside the page on an iPad, behind the Menu
// button on every other screen (phones, the Duo closed, open upright and open on its side). These helpers work
// either way, so a test says where it goes and not how the screen is laid out.

const menuButton = (page: Page): Locator => page.locator('[data-menu-button]');
export const menuPanel = (page: Page): Locator => page.getByRole('dialog', { name: 'Menu' });
const placesGroup = (page: Page): Locator => page.getByRole('group', { name: 'Places to go' });

// Whether this screen keeps the places behind the Menu button. Call it on home.
export async function hasMenuButton(page: Page): Promise<boolean> {
  await expect(menuButton(page).or(placesGroup(page)).first()).toBeVisible();
  return menuButton(page).isVisible();
}

// The places to go, in view: opens the menu when there is one (and leaves an open one open).
export async function openMenu(page: Page): Promise<Locator> {
  if ((await hasMenuButton(page)) && !(await menuPanel(page).isVisible())) {
    await menuButton(page).click();
    await expect(menuPanel(page)).toBeVisible();
  }
  const places = placesGroup(page);
  await expect(places).toBeVisible();
  return places;
}

// Closes the menu when it is open (with its ✕); nothing to do on an iPad.
export async function closeMenu(page: Page): Promise<void> {
  if (!(await menuPanel(page).isVisible())) return;
  await menuPanel(page).getByRole('button', { name: 'Close menu' }).click();
  await expect(menuPanel(page)).toHaveCount(0);
}

// One place to go, found in the menu (opened first where it must be).
export async function place(page: Page, name: string | RegExp): Promise<Locator> {
  const places = await openMenu(page);
  return places.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name });
}

// Goes to a place from home.
export async function goPlace(page: Page, name: string | RegExp): Promise<void> {
  await (await place(page, name)).click();
}

// The menu has no such place; the menu is closed again after looking.
export async function expectNoPlace(page: Page, name: string | RegExp): Promise<void> {
  await expect(await place(page, name)).toHaveCount(0);
  await closeMenu(page);
}
