import type { Page } from '@playwright/test';
import { expect, signUp, test } from './support/fixtures';
import { addChild, shoot } from './support/kid';
import { checkScreen } from './support/layout';
import { expectParentHome, hasSidebar, jobTiles, openParentPage, openPlace, pageScroll, passGate, sidebar } from './support/parent';
import { countPrints, earlierSheets } from './support/sheets';

// The grown-ups' Home and the frame round every grown-ups page (the redesign of Dec 4, 2026, plan section 23,
// navigation A): the To do card, the jobs as tiles on a phone and as a sidebar from tablet width, Worksheets inside
// Grown-ups, and a frame that never moves sideways, never lets the page itself scroll, and is safe to tap.

const JOBS = [/^Worksheets/, /^Progress/, /^Plans/, /^Settings/];

// The frame at the size the page has now. Gives nothing: it fails with what is wrong.
async function checkFrame(page: Page, label: string): Promise<void> {
  await expect(page.locator('[data-parent-page]')).toBeVisible();
  await expect(pageScroll(page)).toBeVisible();
  const facts = await page.evaluate(() => {
    const scroller = document.querySelector('[data-page-scroll]') as HTMLElement;
    const top = document.querySelector('main > header') as HTMLElement;
    const frame = document.querySelector('#root > div') as HTMLElement;
    // Try to scroll the page itself, as a swipe on the top bar would.
    window.scrollTo(0, 400);
    document.documentElement.scrollTop = 400;
    document.body.scrollTop = 400;
    const topBefore = top.getBoundingClientRect().top;
    scroller.scrollTop = scroller.scrollHeight;
    const topAfter = top.getBoundingClientRect().top;
    const scrolled = scroller.scrollTop;
    scroller.scrollTop = 0;
    const style = getComputedStyle(scroller);
    return {
      inner: { width: window.innerWidth, height: window.innerHeight },
      doc: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight, top: document.documentElement.scrollTop },
      body: { width: document.body.scrollWidth, top: document.body.scrollTop, overscroll: getComputedStyle(document.body).overscrollBehaviorY },
      windowTop: window.scrollY,
      frameHeight: frame.getBoundingClientRect().height,
      scroller: { spill: scroller.scrollWidth - scroller.clientWidth, overflowY: style.overflowY, overflowX: style.overflowX, overscroll: style.overscrollBehaviorY, canScroll: scroller.scrollHeight > scroller.clientHeight + 1, scrolled },
      topBefore,
      topAfter,
      topBottom: top.getBoundingClientRect().bottom,
      scrollerTop: scroller.getBoundingClientRect().top,
      mains: document.querySelectorAll('main').length,
      h1s: [...document.querySelectorAll('h1')].map((each) => each.textContent ?? ''),
      // A card sets the width: nothing inside it runs past its edge.
      wideCards: [...scroller.querySelectorAll('section')].filter((card) => card.scrollWidth > card.clientWidth + 1).map((card) => card.getAttribute('aria-label') ?? ''),
      pastTheEdge: [...scroller.querySelectorAll('section')].filter((card) => card.getBoundingClientRect().right > window.innerWidth + 0.5 || card.getBoundingClientRect().left < -0.5).map((card) => card.getAttribute('aria-label') ?? ''),
    };
  });
  // Never sideways.
  expect(facts.doc.width, `${label}: the page is wider than the screen`).toBeLessThanOrEqual(facts.inner.width);
  expect(facts.body.width, `${label}: the body is wider than the screen`).toBeLessThanOrEqual(facts.inner.width);
  expect(facts.scroller.spill, `${label}: the page's column holds something wider than itself`).toBeLessThanOrEqual(0);
  expect(facts.scroller.overflowX, `${label}: the column moves sideways`).toBe('hidden');
  expect(facts.wideCards, `${label}: a card holds something wider than itself`).toEqual([]);
  expect(facts.pastTheEdge, `${label}: a card runs past the screen's edge`).toEqual([]);
  // The page itself never scrolls: only the one column does.
  expect(facts.doc.height, `${label}: the page is taller than the screen`).toBeLessThanOrEqual(facts.inner.height + 1);
  expect([facts.windowTop, facts.doc.top, facts.body.top], `${label}: the page itself scrolled`).toEqual([0, 0, 0]);
  expect(Math.round(facts.frameHeight), `${label}: the app's frame is not the screen's height`).toBe(facts.inner.height);
  expect(facts.body.overscroll, `${label}: the page bounces`).toBe('none');
  expect(facts.scroller.overflowY, `${label}: the column does not scroll`).toBe('auto');
  expect(facts.scroller.overscroll, `${label}: a swipe in the column chains on to the page`).toBe('contain');
  if (facts.scroller.canScroll) expect(facts.scroller.scrolled, `${label}: the column has more than fits and did not scroll`).toBeGreaterThan(0);
  // The top bar stays put while the column scrolls under it, and nothing sits over it.
  expect(facts.topBefore, `${label}: the top bar is not at the top`).toBe(0);
  expect(facts.topAfter, `${label}: the top bar moved with the page`).toBe(0);
  expect(facts.scrollerTop, `${label}: the column starts under the top bar`).toBeGreaterThanOrEqual(facts.topBottom - 0.5);
  // One page, one name: never a second header.
  expect(facts.mains, `${label}: main`).toBe(1);
  expect(facts.h1s.length, `${label}: page names ${facts.h1s.join(' | ')}`).toBe(1);
}

// Every button a finger can reach is at least 44 px both ways (checkScreen checks the height of every control).
async function checkTapWidths(page: Page, label: string): Promise<void> {
  const narrow = await page.locator('button').evaluateAll((all) =>
    all
      .filter((each) => each.getClientRects().length > 0)
      .map((each) => ({ name: each.getAttribute('aria-label') ?? each.textContent ?? '', width: each.getBoundingClientRect().width }))
      .filter((each) => each.width < 44)
      .map((each) => `${each.name} (${Math.round(each.width)} wide)`),
  );
  expect(narrow, `${label}: too narrow to tap`).toEqual([]);
}

// Which menu the frame has drawn: a sidebar from tablet width, the tiles on Home below it. Never both, and never
// two Done buttons or a way back beside a sidebar.
async function expectMenu(page: Page, wide: boolean, onHome: boolean): Promise<void> {
  if (wide) {
    await expect(sidebar(page)).toBeVisible();
    await expect(jobTiles(page)).toHaveCount(0);
    for (const job of [/^Home/, ...JOBS]) await expect(sidebar(page).getByRole('button', { name: job })).toBeVisible();
    await expect(sidebar(page).getByRole('button', { name: 'Done' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Back to/ })).toHaveCount(0);
  } else {
    await expect(sidebar(page)).toHaveCount(0);
    if (onHome) {
      await expect(jobTiles(page).getByRole('button')).toHaveText(JOBS);
      await expect(page.getByRole('button', { name: /^Back to/ })).toHaveCount(0);
    } else {
      await expect(jobTiles(page)).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Back to Home' })).toBeVisible();
    }
  }
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toHaveCount(1);
}

test.describe('the grown-ups Home and its frame', () => {
  test('Grown-ups opens on Home: the To do card holds only what is real, the jobs are tiles on a phone and a sidebar on an iPad, and the frame fits', async ({ page }) => {
    test.setTimeout(180_000);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    await page.getByRole('button', { name: 'Grown-ups' }).click();
    await passGate(page); // adding a child closes the gate
    await expectParentHome(page);
    await expect(page).toHaveURL(/\/parent\/home$/);
    const wide = hasSidebar(page);
    await expectMenu(page, wide, true);
    if (wide) await expect(sidebar(page).getByRole('button', { name: /^Home/ })).toHaveAttribute('aria-current', 'page');

    // A child who has not started: the one thing waiting is today's plan to print. No sheets to mark, no trouble.
    const todo = page.getByRole('region', { name: 'To do' });
    await expect(todo).toHaveAttribute('data-todo', '1');
    await expect(todo.getByRole('heading', { name: 'To do for Robin' })).toBeVisible();
    await expect(todo.locator('[data-row]')).toHaveCount(1);
    await expect(todo.locator('[data-row="print"]')).toContainText("Today's plan on paper");
    await expect(todo.locator('[data-row="print"]')).toContainText(/\d+ questions left/);
    await expect(todo.getByRole('button', { name: 'Print', exact: true })).toBeVisible();
    // Today, with nothing answered yet.
    const today = page.locator('[data-home-today]');
    await expect(today.locator('[data-home-goal]')).toHaveText(/^0 of \d+$/);
    await expect(today.locator('[data-home-stat="questions"]')).toHaveText(/^0\s*questions$/);
    await expect(page.locator('[data-home-days="questions"]')).toBeVisible();
    // Nothing started: no row that says "not tried yet".
    await expect(page.locator('[data-home-levels]')).toHaveCount(0);
    // A phone with one child has no child switch; a sidebar always names the child.
    if (wide) await expect(sidebar(page).getByRole('group', { name: 'Child' }).getByRole('button', { name: /^Robin/ })).toHaveAttribute('aria-pressed', 'true');
    else await expect(page.getByRole('group', { name: 'Child' })).toHaveCount(0);

    await checkFrame(page, 'home');
    await checkScreen(page, 'home', 44);
    await checkTapWidths(page, 'home');
    await shoot(page, 'parent-home');

    // The 14 days can be shown in minutes: a two-way choice that stays inside its card.
    await page.getByRole('button', { name: 'Minutes', exact: true }).click();
    await expect(page.locator('[data-home-days="minutes"]')).toBeVisible();
    await checkFrame(page, 'home in minutes');

    // Done leaves Grown-ups for the start screen.
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Robin', exact: true })).toBeVisible();
    await expect(page.locator('[data-parent-page]')).toHaveCount(0);
  });

  test("Print on the To do card makes today's sheet, which then waits to be marked: on the card, on the Worksheets job, and Mark opens it", async ({ page }) => {
    test.setTimeout(240_000);
    await countPrints(page);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    await page.getByRole('button', { name: 'Grown-ups' }).click();
    await passGate(page); // adding a child closes the gate
    await expectParentHome(page);
    const wide = hasSidebar(page);
    const todo = page.getByRole('region', { name: 'To do' });
    await todo.getByRole('button', { name: 'Print', exact: true }).click();
    // The sheet itself, kept as a printed sheet at once.
    await expect(page).toHaveURL(/\/parent\/worksheet\?child=[^&]+&sheet=[^&]+$/);
    await expect(page.getByRole('article', { name: 'Worksheet' }).locator('li[data-question]').first()).toBeVisible();
    // Back from a sheet is Worksheets, still inside Grown-ups: its menu is there.
    await page.getByRole('button', { name: /Back/ }).click();
    await expect(page.getByRole('heading', { name: 'Worksheets for Robin' })).toBeVisible();
    await expect(await earlierSheets(page)).toHaveCount(1);
    await expectMenu(page, wide, false);
    if (wide) {
      await expect(sidebar(page).getByRole('button', { name: /^Worksheets/ })).toHaveAttribute('aria-current', 'page');
      await expect(sidebar(page).locator('[data-waiting]')).toHaveAttribute('data-waiting', '1');
    }
    await checkFrame(page, 'worksheets inside grown-ups');
    await checkScreen(page, 'worksheets inside grown-ups', 44);
    await shoot(page, 'parent-worksheets');

    // Home: the plan is on paper now, so Print is gone; the sheet waits to be marked.
    await openPlace(page, 'Home');
    await expect(todo).toHaveAttribute('data-todo', '1');
    await expect(todo.locator('[data-row="print"]')).toHaveCount(0);
    await expect(todo.locator('[data-row="mark"]')).toContainText('1 sheet to mark');
    await expect(todo.locator('[data-todo-mark]')).toHaveAttribute('data-todo-mark', '1');
    if (wide) await expect(sidebar(page).locator('[data-waiting]')).toHaveText('1');
    else await expect(jobTiles(page).getByRole('button', { name: /^Worksheets/ })).toContainText('1');
    await checkFrame(page, 'home with a sheet to mark');
    await checkScreen(page, 'home with a sheet to mark', 44);
    await checkTapWidths(page, 'home with a sheet to mark');
    await shoot(page, 'parent-home-to-mark');

    // Mark, with one sheet waiting, opens that sheet's marking page; its way back is Worksheets.
    await todo.getByRole('button', { name: 'Mark', exact: true }).click();
    await expect(page).toHaveURL(/\/parent\/worksheets\/[^/]+\/mark\/[^/]+$/);
    await expect(page.getByRole('heading', { name: 'Mark a sheet', level: 1 })).toBeVisible();
    const marking = page.getByRole('region', { name: 'Marking' });
    await expect(marking.getByRole('switch').first()).toBeVisible();
    if (wide) {
      await expect(sidebar(page).getByRole('button', { name: /^Worksheets/ })).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('button', { name: /^Back to/ })).toHaveCount(0);
    } else {
      await expect(sidebar(page)).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Back to Worksheets' })).toBeVisible();
    }
    await checkFrame(page, 'mark a sheet');
    await checkScreen(page, 'mark a sheet', 44);
    await shoot(page, 'parent-mark');
    // Saved with nothing switched on: every answer right. Nothing waits any more, and the card is gone with it.
    await marking.getByRole('button', { name: /Save marks/ }).click();
    await expect(marking.getByRole('status')).toContainText(/Marked: \d+ of \d+ right\./);
    if (wide) await sidebar(page).getByRole('button', { name: /^Home/ }).click();
    else {
      await page.getByRole('button', { name: 'Back to Worksheets' }).click();
      await expect(page.getByRole('heading', { name: 'Worksheets for Robin' })).toBeVisible();
      await page.getByRole('button', { name: 'Back to Home' }).click();
    }
    await expectParentHome(page);
    await expect(page.locator('[data-home-today]')).toBeVisible();
    await expect(todo.locator('[data-row="mark"]')).toHaveCount(0);
    await expect(todo.locator('[data-row="print"]')).toHaveCount(0);
    if (wide) await expect(sidebar(page).locator('[data-waiting]')).toHaveCount(0);
    // The paper answers are today's answers.
    await expect(page.locator('[data-home-stat="questions"] dd')).not.toHaveText('0');
  });

  test('every place is reached from Home and comes back to it, with one frame, one page name and one Done on each', async ({ page }) => {
    test.setTimeout(300_000);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    await page.getByRole('button', { name: 'Grown-ups' }).click();
    await passGate(page); // adding a child closes the gate
    await expectParentHome(page);
    const wide = hasSidebar(page);
    for (const name of ['Dashboard', 'Scores', 'Trouble spots', 'Fast facts', 'Question log', 'Plans', 'Settings', 'Data'] as const) {
      await openParentPage(page, name);
      await expectMenu(page, wide, false);
      const place = name === 'Plans' ? 'Plans' : name === 'Settings' || name === 'Data' ? 'Settings' : 'Progress';
      if (wide) await expect(sidebar(page).locator('[aria-current="page"]')).toHaveText(new RegExp(`^${place}`));
      // A place with several pages says where the page is, above its name.
      if (place !== name) await expect(page.locator('main > header')).toContainText(place);
      await checkFrame(page, name);
      await checkTapWidths(page, name);
    }
    await shoot(page, 'parent-data-in-frame');
    await openPlace(page, 'Worksheets');
    await expect(page.getByRole('heading', { name: 'Worksheets for Robin' })).toBeVisible();
    await expect(page.getByRole('region', { name: "Today's plan on paper" }).getByRole('button', { name: /Print today's plan/ })).toBeVisible();
    await expectMenu(page, wide, false);
    await checkFrame(page, 'worksheets');
    await openPlace(page, 'Home');
    await expectParentHome(page);
    await expectMenu(page, wide, true);
  });

  test('the child picked on Home is the child on the next page, and the frame follows the screen as it is turned and resized', async ({ page }) => {
    test.setTimeout(300_000);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    await addChild(page, 'Ada', 'Grade 1');
    await page.getByRole('button', { name: 'Grown-ups' }).click();
    await passGate(page); // adding a child closes the gate
    await expectParentHome(page);
    const todo = page.getByRole('region', { name: 'To do' });
    await expect(todo.getByRole('heading', { name: 'To do for Robin' })).toBeVisible();
    // Two children: the switch is on Home on a phone and in the sidebar on an iPad. Never both.
    const kids = page.getByRole('group', { name: 'Child' });
    await expect(kids).toHaveCount(1);
    await kids.getByRole('button', { name: /^Ada/ }).click();
    await expect(kids.getByRole('button', { name: /^Ada/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(todo.getByRole('heading', { name: 'To do for Ada' })).toBeVisible();
    await checkFrame(page, 'home with two children');
    await checkScreen(page, 'home with two children', 44);
    await checkTapWidths(page, 'home with two children');
    // Ada is the child on Worksheets, and on Home again afterwards.
    await openPlace(page, 'Worksheets');
    await expect(page.getByRole('heading', { name: 'Worksheets for Ada' })).toBeVisible();
    await openPlace(page, 'Home');
    await expect(todo.getByRole('heading', { name: 'To do for Ada' })).toBeVisible();

    // The four sizes the family uses, one after another on the same page: phone, small phone, iPad upright, iPad on
    // its side. The menu is drawn once for the size it has.
    const sizes = [
      { name: 'iPad on its side', width: 1180, height: 820 },
      { name: 'iPad upright', width: 820, height: 1180 },
      { name: 'phone', width: 390, height: 844 },
      { name: 'small phone', width: 360, height: 640 },
    ];
    for (const size of sizes) {
      await page.setViewportSize({ width: size.width, height: size.height });
      const wide = size.width >= 768;
      await expectParentHome(page);
      await expectMenu(page, wide, true);
      await expect(kids).toHaveCount(1);
      await expect(kids.getByRole('button', { name: /^Ada/ })).toHaveAttribute('aria-pressed', 'true');
      await expect(todo.getByRole('heading', { name: 'To do for Ada' })).toBeVisible();
      await checkFrame(page, `home, ${size.name}`);
      await checkScreen(page, `home, ${size.name}`, 44);
      await checkTapWidths(page, `home, ${size.name}`);
      // Two columns only on an iPad on its side: Today beside To do. Everywhere else Today is under it.
      const first = await todo.boundingBox();
      const second = await page.locator('[data-home-today]').boundingBox();
      if (!first || !second) throw new Error(`${size.name}: no cards`);
      if (size.width >= 1024) expect(second.x, `${size.name}: Today is not beside To do`).toBeGreaterThan(first.x + first.width - 1);
      else expect(second.y, `${size.name}: Today is not under To do`).toBeGreaterThan(first.y + first.height - 1);
      // The sidebar is its own width, and the page beside it keeps the rest.
      if (wide) {
        const side = await sidebar(page).boundingBox();
        expect(side?.x).toBe(0);
        expect(side?.width).toBe(248);
        expect(side?.height).toBe(size.height);
      }
    }
  });
});
