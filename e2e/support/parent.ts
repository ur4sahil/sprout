import type { Locator, Page } from '@playwright/test';
import { expect, typePin } from './fixtures';

// The grown-ups area since the redesign of Dec 4, 2026 (plan section 23): it opens on Home, and the jobs
// (Worksheets, Progress, Plans, Hindi voice, Settings) are tiles on Home on a phone and a sidebar from tablet
// width. Progress and Settings hold several pages, shown as tabs in the top bar.

export type ParentPlace = 'Home' | 'Worksheets' | 'Progress' | 'Plans' | 'Hindi voice' | 'Settings';
export type ParentPage = 'Home' | 'Dashboard' | 'Scores' | 'Trouble spots' | 'Fast facts' | 'Question log' | 'Plans' | 'Settings' | 'Data';

const PLACE_OF: Record<ParentPage, ParentPlace> = {
  Home: 'Home',
  Dashboard: 'Progress',
  Scores: 'Progress',
  'Trouble spots': 'Progress',
  'Fast facts': 'Progress',
  'Question log': 'Progress',
  Plans: 'Plans',
  Settings: 'Settings',
  Data: 'Settings',
};
export const PROGRESS_PAGES = ['Dashboard', 'Scores', 'Trouble spots', 'Fast facts', 'Question log'];
export const SETTINGS_PAGES = ['Settings', 'Data'];

export const sidebar = (page: Page): Locator => page.getByRole('navigation', { name: 'Grown-ups' });
export const jobTiles = (page: Page): Locator => page.getByRole('group', { name: 'Jobs' });
// The one column of a grown-ups page that scrolls.
export const pageScroll = (page: Page): Locator => page.locator('[data-page-scroll]');

// Whether this screen is wide enough for the sidebar (48em, 768 px at the usual text size).
export function hasSidebar(page: Page): boolean {
  return (page.viewportSize()?.width ?? 0) >= 768;
}

// On the way into a grown-ups page: Done closes the gate, so a second visit is asked for the PIN again. Types it when
// asked, and carries on when not.
export async function passGate(page: Page): Promise<void> {
  const gate = page.getByRole('heading', { name: 'Grown-ups only' });
  const inside = page.locator('[data-parent-page]');
  // A PIN typed just before this may still be being checked: the number pad is off while it is. Typing again then would
  // wait for a pad that is about to go, so wait until we are in, or the pad is ready for a PIN.
  await expect(async () => {
    const ready = (await gate.isVisible()) && (await page.getByRole('button', { name: '1', exact: true }).isEnabled({ timeout: 500 }));
    expect(ready || (await inside.isVisible())).toBe(true);
  }).toPass();
  if (await inside.isVisible()) return;
  await typePin(page);
  await expect(inside).toBeVisible();
}

// Grown-ups has opened (the gate is passed): it opens on Home.
export async function expectParentHome(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await expect(page.locator('[data-parent-page="home"]')).toBeVisible();
}

// From any grown-ups page: opens one of the places, by the sidebar where there is one, and on a phone by the way
// back to Home and the job's tile there.
export async function openPlace(page: Page, place: ParentPlace): Promise<void> {
  await passGate(page);
  await expect(page.locator('[data-parent-page]')).toBeVisible();
  const name = new RegExp(`^${place}`);
  if (hasSidebar(page)) {
    await sidebar(page).getByRole('button', { name }).click();
    return;
  }
  // A phone has no sidebar, ever: the menu is Home's tiles.
  await expect(sidebar(page)).toHaveCount(0);
  // A page inside Worksheets (marking one sheet) goes back to Worksheets first.
  const inner = page.getByRole('button', { name: 'Back to Worksheets' });
  if (await inner.isVisible()) await inner.click();
  if ((await page.locator('[data-parent-page="home"]').count()) === 0) await page.getByRole('button', { name: 'Back to Home' }).click();
  await expectParentHome(page);
  if (place !== 'Home') await jobTiles(page).getByRole('button', { name }).click();
}

// From any grown-ups page: opens a page by its name, through its place and then the place's own tabs.
export async function openParentPage(page: Page, name: ParentPage): Promise<void> {
  await passGate(page);
  await expect(page.locator('[data-parent-page]')).toBeVisible();
  const tab = page.getByRole('tab', { name, exact: true });
  if (!(await tab.isVisible())) await openPlace(page, PLACE_OF[name]);
  if (PLACE_OF[name] === 'Progress' || PLACE_OF[name] === 'Settings') {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
  }
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
}
