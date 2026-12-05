import type { Page } from '@playwright/test';
import { expect, signUp, test, typePin } from './support/fixtures';
import { addChild, answerRight, holdHome, openSkill } from './support/kid';
import { openParentPage } from './support/parent';
import { checkScreen } from './support/layout';
import { giveHistory, openHome } from './support/sheets';
import { saveScores, screenSettled } from './support/sweep';
import { openMenu } from './support/menu';

// Voice speed (Nov 30, 2026): five steps in Grown-ups → Settings, and the child's own turtle and rabbit button on
// practice, review and the Mixed bag. The bar that holds it fits every width: two rows on a phone, one from 30em.

interface Said {
  text: string;
  rate: number;
}

// What the device's voice is asked to say, and how fast. The test server has no recorded voice, so every line goes
// to the device's voice, which in a test is the silent stand-in: it is watched here, not replaced.
async function watchVoice(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { said: { text: string; rate: number }[] };
    w.said = [];
    const synth = window.speechSynthesis as unknown as { speak: (utterance: SpeechSynthesisUtterance) => void };
    const real = synth.speak.bind(synth);
    synth.speak = (utterance) => {
      if (utterance.text.trim().length > 0) w.said.push({ text: utterance.text, rate: utterance.rate });
      real(utterance);
    };
  });
}
const said = (page: Page): Promise<Said[]> => page.evaluate(() => (window as unknown as { said: Said[] }).said.slice());

// The child's saved settings, straight from the device's storage.
const savedRate = (page: Page): Promise<number[]> =>
  page.evaluate(
    () =>
      new Promise<number[]>((resolve, reject) => {
        const open = indexedDB.open('sprout');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction('children').objectStore('children').getAll();
          all.onsuccess = () => {
            open.result.close();
            resolve((all.result as { settings: { speechRate: number } }[]).map((child) => child.settings.speechRate));
          };
        };
      }),
  );

const turtle = (page: Page) => page.getByRole('button', { name: 'Slower voice' });
const rabbit = (page: Page) => page.getByRole('button', { name: 'Usual voice' });

// The bar: under 30em wide it is two rows (home and the title, then the buttons); from 30em up, one row.
async function expectBarFits(page: Page, label: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 0;
  const bar = await page.evaluate(() => {
    const header = document.querySelector('header[data-tools]');
    if (!header) return null;
    const box = (el: Element): { top: number; bottom: number; left: number; right: number; height: number; width: number } => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height, width: r.width };
    };
    const home = header.querySelector('button');
    const tools = header.lastElementChild;
    return {
      header: box(header),
      home: home ? box(home) : null,
      title: header.querySelector('h1') ? box(header.querySelector('h1') as Element) : null,
      buttons: [...(tools?.querySelectorAll('button') ?? [])].map((button) => ({ name: button.getAttribute('aria-label') ?? '', ...box(button) })),
      scrolls: header.scrollWidth > header.clientWidth + 1,
    };
  });
  if (!bar || !bar.home || !bar.title) throw new Error(`${label}: no bar with tools`);
  expect(bar.scrolls, `${label}: the bar runs off the side`).toBe(false);
  expect(bar.buttons.length, `${label}: buttons at the end of the bar`).toBeGreaterThanOrEqual(2);
  for (const button of [...bar.buttons, { name: 'home', ...bar.home }]) {
    expect(button.left, `${label}: ${button.name} is cut off on the left`).toBeGreaterThanOrEqual(0);
    expect(button.right, `${label}: ${button.name} is cut off on the right`).toBeLessThanOrEqual(width + 0.5);
    expect(button.height, `${label}: ${button.name} is too short to tap`).toBeGreaterThanOrEqual(64);
    expect(button.width, `${label}: ${button.name} is too narrow to tap`).toBeGreaterThanOrEqual(64);
  }
  // No two buttons sit on top of each other.
  const sorted = [...bar.buttons].sort((a, b) => a.left - b.left);
  for (let i = 1; i < sorted.length; i += 1) expect((sorted[i]?.left ?? 0) + 0.5, `${label}: ${sorted[i]?.name} overlaps ${sorted[i - 1]?.name}`).toBeGreaterThanOrEqual(sorted[i - 1]?.right ?? 0);
  expect(bar.title.width, `${label}: the title has room`).toBeGreaterThan(60);
  const firstTool = sorted[0] as (typeof sorted)[number];
  if (width < 480) {
    // Two rows: every button is under the home button and the title.
    expect(firstTool.top + 0.5, `${label}: the buttons are on a row of their own`).toBeGreaterThanOrEqual(Math.max(bar.home.bottom, bar.title.bottom) - 1);
  } else {
    // One row: the buttons are beside the title, after it.
    expect(firstTool.top, `${label}: the buttons are on the title's row`).toBeLessThan(bar.home.bottom);
    expect(firstTool.left + 0.5, `${label}: the buttons come after the title`).toBeGreaterThanOrEqual(bar.title.right - 1);
  }
}

// The turtle turns the slower voice on and becomes a rabbit; the rabbit goes back. Ends on the usual voice.
async function turtleAndBack(page: Page, label: string, usual: number, slow: number): Promise<void> {
  await expect(page.locator('[data-phase="asking"]')).toBeVisible();
  await screenSettled(page);
  await expect(turtle(page)).toBeVisible();
  await expect(rabbit(page)).toHaveCount(0);
  await checkScreen(page, `${label}, usual voice`, 64);
  await expectBarFits(page, `${label}, usual voice`);
  // The question has been said at the child's own speed.
  await expect.poll(async () => (await said(page)).length).toBeGreaterThan(0);
  for (const line of await said(page)) expect(line.rate, `${label}: "${line.text}" at the usual speed`).toBeCloseTo(usual, 5);

  const before = (await said(page)).length;
  await turtle(page).click();
  await expect(rabbit(page)).toBeVisible();
  await expect(turtle(page)).toHaveCount(0);
  // The question is said again at once, two steps slower.
  await expect.poll(async () => (await said(page)).length).toBeGreaterThan(before);
  const again = (await said(page)).slice(before);
  for (const line of again) expect(line.rate, `${label}: "${line.text}" said slower`).toBeCloseTo(slow, 5);
  await checkScreen(page, `${label}, slower voice`, 64);
  await expectBarFits(page, `${label}, slower voice`);

  // The rabbit goes back, and says nothing.
  const quiet = (await said(page)).length;
  await rabbit(page).click();
  await expect(turtle(page)).toBeVisible();
  await expect(rabbit(page)).toHaveCount(0);
  await page.waitForTimeout(600);
  expect((await said(page)).length, `${label}: the rabbit says nothing`).toBe(quiet);
}

test.describe('voice speed', () => {
  test('Settings lists five voice speeds and saves the one chosen', async ({ page }) => {
    test.setTimeout(180_000);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    await page.getByRole('button', { name: 'Grown-ups' }).click();
    await openParentPage(page, 'Settings');
    const speed = page.getByLabel('Voice speed');
    await expect(speed).toHaveValue('0.85');
    expect(await speed.locator('option').evaluateAll((all) => all.map((each) => [(each as HTMLOptionElement).value, each.textContent ?? '']))).toEqual([
      ['0.6', 'Very slow'],
      ['0.7', 'Slow'],
      ['0.85', 'Normal'],
      ['1', 'Fast'],
      ['1.15', 'Very fast'],
    ]);
    expect(await savedRate(page)).toEqual([0.85]);
    await speed.selectOption({ label: 'Very slow' });
    await expect(page.getByRole('status')).toHaveText('Saved.');
    await expect(speed).toHaveValue('0.6');
    await expect.poll(() => savedRate(page)).toEqual([0.6]);
    await speed.selectOption({ label: 'Very fast' });
    await expect.poll(() => savedRate(page)).toEqual([1.15]);
    await checkScreen(page, 'settings with the voice speeds', 44);
    // Still chosen after the app is opened again.
    // (The page's own address stays, so a fresh launch opens on its PIN gate.)
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Grown-ups only' })).toBeVisible();
    await expect(page.getByRole('button', { name: '1', exact: true })).toBeVisible();
    await typePin(page);
    await expect(page.getByLabel('Voice speed')).toHaveValue('1.15');
  });

  test('practice: the turtle is in the bar, a tap makes it a rabbit and back, the voice slows by two steps, and the saved setting never changes', async ({ page }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await watchVoice(page);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    // Started already, so there is no skip test on the way in.
    await saveScores(page, ['M-K-C4'], 20);
    await openSkill(page, 'Robin', 'Add to 10');
    await turtleAndBack(page, 'practice', 0.85, 0.6);
    // The child's own button is for this screen only: nothing is written to the child's settings.
    expect(await savedRate(page)).toEqual([0.85]);

    // Slow mode stays on for the next question, which is said slower from the start.
    await turtle(page).click();
    await expect(rabbit(page)).toBeVisible();
    const before = (await said(page)).length;
    await answerRight(page);
    await expect(rabbit(page)).toBeVisible();
    await expect.poll(async () => (await said(page)).length).toBeGreaterThan(before);
    await expect.poll(async () => (await said(page)).at(-1)?.rate).toBeCloseTo(0.6, 5);
    expect(await savedRate(page)).toEqual([0.85]);
    // Home has no speed button: it is for the question screens.
    await holdHome(page);
    await expect(turtle(page)).toHaveCount(0);
    await expect(rabbit(page)).toHaveCount(0);
    expect(await savedRate(page)).toEqual([0.85]);
  });

  test('practice with a child set to Slow: the turtle goes to the slowest step and no further', async ({ page }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await watchVoice(page);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    await page.getByRole('button', { name: 'Grown-ups' }).click();
    await openParentPage(page, 'Settings');
    await page.getByLabel('Voice speed').selectOption({ label: 'Slow' });
    await expect.poll(() => savedRate(page)).toEqual([0.7]);
    await page.getByRole('button', { name: 'Done' }).click();
    await saveScores(page, ['M-K-C4'], 20);
    await openSkill(page, 'Robin', 'Add to 10');
    await turtleAndBack(page, 'practice at Slow', 0.7, 0.6);
    expect(await savedRate(page)).toEqual([0.7]);
  });

  test('review: the turtle and the rabbit are in the bar, and the bar fits', async ({ page }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await watchVoice(page);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    await giveHistory(page, ['M-K-C4'], 100, 'masteredAndDue');
    await openHome(page, 'Robin');
    await (await openMenu(page)).getByRole('button', { name: /Review \(1\)/ }).click();
    await expect(page.getByRole('heading', { name: /Review: Add to 10/ })).toBeVisible();
    await turtleAndBack(page, 'review', 0.85, 0.6);
    expect(await savedRate(page)).toEqual([0.85]);
  });

  test('the Mixed bag: the turtle and the rabbit are in the bar, and the bar fits', async ({ page }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await watchVoice(page);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    // Two kindergarten skills in progress, from two topics: adding and comparing.
    await giveHistory(page, ['M-K-C1', 'M-K-B1']);
    await openHome(page, 'Robin');
    await page.locator('[data-plan-part="mixed"]').getByRole('button', { name: /^Mixed bag\./ }).click();
    await expect(page.getByRole('region', { name: 'Question' })).toBeVisible();
    await turtleAndBack(page, 'the Mixed bag', 0.85, 0.6);
    expect(await savedRate(page)).toEqual([0.85]);
  });
});
