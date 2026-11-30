import type { Page } from '@playwright/test';
import { expect, signUp } from './fixtures';
import { addChild, holdHome, shoot } from './kid';
import { checkScreen } from './layout';

// Gives the one child on this device a saved score on each of these skills, so the hardest level is asked.
export async function saveScores(page: Page, ids: string[], score: number): Promise<void> {
  await page.evaluate(
    async ({ ids, value }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open('sprout');
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      const tx = db.transaction(['children', 'skillStates', 'dayPlans'], 'readwrite');
      const children = await new Promise<{ id: string }[]>((resolve) => {
        const all = tx.objectStore('children').getAll();
        all.onsuccess = () => resolve(all.result as { id: string }[]);
      });
      const childId = (children[0] as { id: string }).id;
      const at = new Date().toISOString();
      for (const skillId of ids) {
        tx.objectStore('skillStates').put(
          { childId, skillId, score: value, bestScore: value, streak: 3, attempts: 20, correct: 18, recent: Array.from({ length: 10 }, () => true), masteredAt: null, placedOut: false, reviewBox: 0, reviewDueAt: null, lastPracticedAt: at, updatedAt: at },
          `${childId}|${skillId}`,
        );
      }
      // The day's plan kept before these scores existed is forgotten, so it is first made from them.
      tx.objectStore('dayPlans').clear();
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    { ids, value: score },
  );
  await page.reload();
}

// Opens a skill from its tile on a subject's page. `tab` is the grade tab to switch to first, when it is not the child's own.
export async function openFromSubject(page: Page, subject: string, name: string, tab?: string): Promise<void> {
  await page.getByRole('button', { name: subject, exact: true }).click();
  if (tab) await page.getByRole('tab', { name: tab }).click();
  // Every character with a meaning in a pattern is escaped, so a name such as "Which operation?" matches itself.
  await page.locator(`[data-skill] >> role=button[name=/^${name.replace(/[.*+?^${}()|[\]\\/:,]/g, (c) => `\\${c}`)}\\. Score/]`).click();
  await expect(page.locator('[data-phase="asking"]')).toBeVisible();
  await screenSettled(page);
}

// Waits until the change from one screen to the next has finished. Measured mid-change, the old screen is still
// fading out over the new one, and a picture can look cut off when it is not (seen at the foldable's size).
export async function screenSettled(page: Page): Promise<void> {
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running' || animation.effect?.getComputedTiming().iterations === Infinity), undefined, { timeout: 5000 }).catch(() => undefined);
}

export const openFromMath = (page: Page, name: string, tab?: string): Promise<void> => openFromSubject(page, 'Math', name, tab);

export const submit = async (page: Page): Promise<void> => {
  const button = page.getByRole('button', { name: /Submit/ });
  await expect(button).toBeEnabled();
  await expect(async () => {
    if ((await button.isVisible()) && (await button.isEnabled())) await button.click({ timeout: 1000 });
    await expect(button).toBeHidden({ timeout: 300 });
  }).toPass();
};


// The layout check every content step runs: each skill, at its hardest level, at this screen size.
// `score` picks the level (85 the hardest, under 40 the first). `more.only`: every skill gets the score, but only these are opened. `more.hindi` leaves Hindi on for the child, as the app
// makes a new child; `more.also` is one more check on each skill's question, for what only that subject needs.
export async function sweepHardestLevels(page: Page, grade: string, skills: [string, string][], shotPrefix: string, subject = 'Math', score = 85, more: { hindi?: boolean; also?: (page: Page, id: string) => Promise<void>; only?: string[] } = {}): Promise<void> {
  await signUp(page);
  await addChild(page, 'Robin', grade, 'done', more.hindi ?? false);
  await saveScores(page, skills.map(([id]) => id), score);
  await page.getByRole('button', { name: 'Robin', exact: true }).click();
  // Scores that high earn stickers, and home shows them once. Tap past the card.
  const stickers = page.locator('[data-card="new-stickers"]');
  await stickers.waitFor({ state: 'visible', timeout: 4000 }).catch(() => undefined);
  if (await stickers.isVisible()) await page.getByRole('button', { name: /Yay/ }).click();
  for (const [id, name] of skills) {
    if (more.only && !more.only.includes(id)) continue;
    await openFromSubject(page, subject, name);
    await checkScreen(page, `${id} at ${score >= 70 ? 'its hardest level' : 'its first level'}`, 64);
    if (more.also) await more.also(page, id);
    // Nothing a child must see is cut off by its own box.
    const cut = await page.evaluate(() =>
      [...document.querySelectorAll('[aria-label="Question"] [data-visual]')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > window.innerWidth + 0.5)
        .map((el) => el.getAttribute('aria-label') ?? ''),
    );
    expect(cut, `${id}: a picture is cut off`).toEqual([]);
    await shoot(page, `${shotPrefix}-${id}`);
    await holdHome(page);
  }
}
