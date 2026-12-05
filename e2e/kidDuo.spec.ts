import type { Locator, Page } from '@playwright/test';
import { expect, signUp, test } from './support/fixtures';
import { addChild, shoot } from './support/kid';
import { checkScreen } from './support/layout';
import { openFromMath, saveScores, screenSettled } from './support/sweep';
import { stripOf } from './support/strip';

// The child screens on a narrow screen (the closed iPhone Duo, an iPhone, the narrow menu column of a tablet held
// upright): the faults found in the audit of Dec 4, 2026. Each is measured on the screen itself, at this project's size.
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

const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;
const inside = (inner: Box, outer: Box): boolean => inner.x >= outer.x - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5;

// How many lines the words of this element take: one box per line.
const lines = (locator: Locator): Promise<number> =>
  locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
  });

// A family with a long name first, then two short ones.
async function family(page: Page): Promise<void> {
  await signUp(page);
  await addChild(page, 'Annapurna', 'Pre-K');
  await addChild(page, 'Robin', 'Kindergarten');
  await addChild(page, 'Maya', 'Grade 1');
}

test.describe('child screens on a narrow screen', () => {
  test('profile cards share the row, and no card is a fixed column with the width standing empty', async ({ page }) => {
    await family(page);
    const group = page.getByRole('group', { name: 'Who is playing?' });
    const cards = group.locator('[data-profile]');
    await expect(cards).toHaveCount(3);
    const frame = await boxOf(group);
    const boxes = await Promise.all([0, 1, 2].map((i) => boxOf(cards.nth(i))));
    const [first, second] = boxes as [Box, Box, Box];
    // Two cards fit side by side from 300 px of room (each is at least 140 wide): the second stands beside the first.
    if (frame.width >= 300) expect(Math.abs(first.y - second.y), 'the second card is on the first row').toBeLessThan(1);
    for (const box of boxes) {
      expect(inside(box, frame), 'a card stays inside the row').toBe(true);
      expect(box.width, 'cards are the same width').toBeCloseTo(first.width, 0);
    }
    // Where only two fit, they fill the row: no bare third of the width on each side.
    if (frame.width < 580) expect(first.width + second.width, 'two cards fill the row').toBeGreaterThan(frame.width * 0.9);
    // A long name stays whole on its card.
    expect(await lines(cards.first().getByText('Annapurna', { exact: true })), 'the long name is one line on its card').toBe(1);
    // This week's seven suns stand side by side on every card, each with a width of its own (18 px where there is
    // room, smaller together on a narrow card), inside the card, with the count clear of them.
    for (let i = 0; i < 3; i += 1) {
      const card = cards.nth(i);
      const week = card.locator('[data-sunny-week]');
      await expect(week.locator('[data-sun-day]')).toHaveCount(7);
      const cardBox = await boxOf(card);
      const suns = await Promise.all(Array.from({ length: 7 }, (_, day) => boxOf(week.locator(`[data-sun-day="${day}"]`))));
      for (const [day, sun] of suns.entries()) {
        expect(sun.width, `card ${i + 1}: sun ${day + 1} has a width`).toBeGreaterThanOrEqual(10);
        expect(sun.width, `card ${i + 1}: sun ${day + 1} is no larger than its size`).toBeLessThanOrEqual(18.5);
        expect(Math.abs(sun.height - sun.width), `card ${i + 1}: sun ${day + 1} is round`).toBeLessThan(1);
        expect(inside(sun, cardBox), `card ${i + 1}: sun ${day + 1} is inside the card`).toBe(true);
        expect(sun.y + sun.height, `card ${i + 1}: sun ${day + 1} is above the card's foot`).toBeLessThanOrEqual(cardBox.y + cardBox.height + 0.5);
        const next = suns[day + 1];
        if (next) expect(next.x, `card ${i + 1}: sun ${day + 2} stands after sun ${day + 1}`).toBeGreaterThanOrEqual(sun.x + sun.width - 0.5);
      }
      const total = await boxOf(week.locator('[data-sunny-total]'));
      for (const [day, sun] of suns.entries()) expect(overlap(sun, total), `card ${i + 1}: the count does not lie over sun ${day + 1}`).toBe(false);
      expect(total.y + total.height, `card ${i + 1}: the count is inside the card`).toBeLessThanOrEqual(cardBox.y + cardBox.height + 0.5);
    }
    // The page is the children's, and its foot is the grown-ups' (Grown-ups, Sign out: 56 px, as the grown-ups' own
    // pages have). Every child's card is a full 64.
    for (const box of boxes) expect(box.height, 'a card is big enough for a child to tap').toBeGreaterThanOrEqual(64);
    await checkScreen(page, 'who is learning today', 44);
    await shoot(page, 'kidduo-picker');
  });

  test("the child's name is one line, the grade is never covered, and Switch child stays inside its column", async ({ page }) => {
    await family(page);
    await page.getByRole('button', { name: 'Annapurna', exact: true }).click();
    await expect(page.getByRole('list', { name: "Today's plan" })).toBeVisible();
    const name = page.getByRole('heading', { level: 1, name: 'Annapurna' });
    const switcher = page.getByRole('button', { name: /Switch child/ });
    const grade = page.locator('h1 + span');
    expect(await lines(name), 'the name is on one line').toBe(1);
    expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'the name is not cut').toBe(true);
    const [nameBox, gradeBox, switchBox] = await Promise.all([boxOf(name), boxOf(grade), boxOf(switcher)]);
    expect(overlap(nameBox, switchBox), 'the button does not cover the name').toBe(false);
    expect(overlap(gradeBox, switchBox), 'the button does not cover the grade').toBe(false);
    expect(switchBox.height).toBeGreaterThanOrEqual(64);
    expect(switchBox.width).toBeGreaterThanOrEqual(64);
    // The button stays inside the box it stands in: the row across a phone, or the menu column of a tablet.
    // On a phone the menu is not a box of its own (it is laid out with the page), and measures as nothing.
    const column = await page
      .getByRole('navigation')
      .first()
      .evaluate((el): Box => {
        const rect = el.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      });
    const size = page.viewportSize();
    if (!size) throw new Error('no viewport');
    const within = column.width > 0 && column.width < size.width ? column : { x: 0, y: 0, width: size.width, height: size.height };
    expect(inside(switchBox, within), 'Switch child stays inside its column').toBe(true);
    await checkScreen(page, 'home with a long name', 64);
    await shoot(page, 'kidduo-home');
    // It still goes back to the profile page.
    await switcher.click();
    await expect(page.getByRole('group', { name: 'Who is playing?' })).toBeVisible();
  });

  test('a match question keeps every number and every group inside its card', async ({ page }) => {
    // The hardest level: groups of up to ten, five across. The score is saved while this child is the only one on the
    // device: saved scores go to the first child the device lists, which is not always the first one added.
    await signUp(page);
    await addChild(page, 'Annapurna', 'Pre-K');
    await saveScores(page, ['M-PK-A7'], 85);
    await addChild(page, 'Robin', 'Kindergarten');
    await page.getByRole('button', { name: 'Annapurna', exact: true }).click();
    await openFromMath(page, 'Match numbers to groups');
    // It is the hardest level that is on screen: the Skill Score saved for it shows.
    await expect(page.getByText('85', { exact: true })).toBeVisible();
    const card = await boxOf(page.getByRole('region', { name: 'Question' }));
    const tiles = page.getByRole('group', { name: 'Match the pairs' }).getByRole('button');
    await expect(tiles).toHaveCount(6);
    for (let i = 0; i < 6; i += 1) {
      const tile = tiles.nth(i);
      expect(inside(await boxOf(tile), card), `tile ${i + 1} stays inside the card`).toBe(true);
      // The pictures stay inside their tile too.
      expect(await tile.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `tile ${i + 1} holds its picture`).toBe(true);
    }
    // No two tiles lie over one another.
    const boxes = await Promise.all(Array.from({ length: 6 }, (_, i) => boxOf(tiles.nth(i))));
    for (let a = 0; a < boxes.length; a += 1) for (let b = a + 1; b < boxes.length; b += 1) expect(overlap(boxes[a] as Box, boxes[b] as Box), `tiles ${a + 1} and ${b + 1} do not overlap`).toBe(false);
    await checkScreen(page, 'match numbers to groups', 64);
    await shoot(page, 'kidduo-match');
  });
});

// The frame of a child screen is the box its layout asks about (KidScreen.module.css): its width is what the side
// strip leaves, and its band is worked out from that, not from the glass.
interface Frame {
  band: string;
  width: number;
  height: number;
  pageScrolls: boolean;
}

// Measured once the screen has arrived: a child screen settles in from a little larger or smaller, and measured in
// the middle of that its box is not yet its own size (669 read as 655 on the open Duo).
const frameOf = async (page: Page): Promise<Frame> => {
  await screenSettled(page);
  return page.evaluate(() => {
    const main = document.querySelector('main');
    const frame = main?.parentElement?.parentElement;
    if (!main || !frame) throw new Error('no child screen');
    const rect = frame.getBoundingClientRect();
    return {
      band: getComputedStyle(main).getPropertyValue('--kid-band').trim(),
      width: rect.width,
      height: rect.height,
      pageScrolls: document.documentElement.scrollHeight > window.innerHeight + 1 || document.documentElement.scrollWidth > window.innerWidth,
    };
  });
};

function bandFor(width: number, height: number): string {
  if (width < 600) return 'narrow';
  if (width < 768) return 'medium';
  return height < 720 ? 'wide-short' : 'wide';
}

test.describe("the child screens' frame and the side strip", () => {
  test('the frame is the glass less the safe areas, its band follows its own size, and the page never scrolls', async ({ page }) => {
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    await page.getByRole('button', { name: 'Robin', exact: true }).click();
    await expect(page.getByRole('list', { name: "Today's plan" })).toBeVisible();
    const size = page.viewportSize();
    if (!size) throw new Error('no viewport');
    const strip = await stripOf(page);
    const frame = await frameOf(page);
    expect(Math.round(frame.width), 'the frame stops where the strip begins').toBe(size.width - strip);
    expect(Math.round(frame.height)).toBe(size.height);
    expect(frame.band).toBe(bandFor(size.width - strip, size.height));
    expect(frame.pageScrolls, 'the page itself never scrolls').toBe(false);
    await checkScreen(page, 'home in its band', 64);

    // Turned on its side, the same screen is in the band of its new size.
    await page.setViewportSize({ width: size.height, height: size.width });
    const turned = await frameOf(page);
    expect(Math.round(turned.width)).toBe(size.height - strip);
    expect(turned.band).toBe(bandFor(size.height - strip, size.width));
    expect(turned.pageScrolls, 'the page itself never scrolls, turned').toBe(false);
    await checkScreen(page, 'home in its band, turned', 64);
    await shoot(page, 'kidduo-home-turned');
  });

  test('the Duo is in the bands the plan names: closed narrow, open medium, open on its side wide and short', async ({ page }) => {
    const project = test.info().project.name;
    test.skip(!['duo-closed', 'duo-open'].includes(project), 'the two Duo projects');
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    await page.getByRole('button', { name: 'Robin', exact: true }).click();
    await expect(page.getByRole('list', { name: "Today's plan" })).toBeVisible();
    if (project === 'duo-closed') {
      // 466 of glass, 84 of strip: 382 to lay out in, though a media rule would still read 466.
      expect(await stripOf(page)).toBe(84);
      const frame = await frameOf(page);
      expect(Math.round(frame.width)).toBe(382);
      expect(frame.band).toBe('narrow');
      // With no strip (the phone held so the strip is elsewhere) the same screen uses the whole width.
      await page.evaluate(() => document.documentElement.style.setProperty('--safe-right', '0px'));
      expect(Math.round((await frameOf(page)).width)).toBe(466);
      await checkScreen(page, 'home, closed, no strip', 64, 0);
      return;
    }
    expect((await frameOf(page)).band).toBe('medium');
    await page.setViewportSize({ width: 951, height: 669 });
    expect((await frameOf(page)).band).toBe('wide-short');
    await checkScreen(page, 'home, open on its side', 64);
    // An iPad is never "short": at its own size the same screen is plain wide.
    await page.setViewportSize({ width: 1024, height: 768 });
    expect((await frameOf(page)).band).toBe('wide');
    await page.setViewportSize({ width: 669, height: 951 });
    expect((await frameOf(page)).band).toBe('medium');
  });
});
