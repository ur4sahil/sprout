import type { Locator, Page } from '@playwright/test';
import { expect, typePin } from './fixtures';
import { openMenu } from './menu';

// Shared by the worksheet specs (plan section 21).

// Printing opens the system's print dialog, which a test browser cannot answer. The page's print call is counted
// instead: everything the app does before it (keeping the sheet in Printed sheets) still runs.
export async function countPrints(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { printed: number; print: () => void };
    w.printed = 0;
    w.print = () => {
      w.printed += 1;
    };
  });
}

// Print on a sheet (plan section 21): the local test server has no Cloudflare browser, so the PDF maker answers that
// it is not there, and "Print from this device" opens the device's own print box, which `countPrints` counts.
export async function printOnDevice(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Print', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'The PDF maker is not available right now.' })).toBeVisible();
  await page.getByRole('button', { name: /Print from this device/ }).click();
}

// Print with a stand-in PDF maker: `/api/sheet-pdf` answers with a made-up address, whose PDF is a tiny file. Gives
// the sheets the page sent.
export async function printAsPdf(page: Page): Promise<{ html: string; styles: string[] }[]> {
  const sent: { html: string; styles: string[] }[] = [];
  const id = 'e'.repeat(32);
  await page.route('**/api/sheet-pdf', async (route) => {
    sent.push(route.request().postDataJSON() as { html: string; styles: string[] });
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id, url: `/api/sheet-pdf/${id}` }) });
  });
  await page.route(`**/api/sheet-pdf/${id}`, (route) => route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.7\n%%EOF\n' }));
  await page.getByRole('button', { name: 'Print', exact: true }).click();
  await expect(page.getByRole('link', { name: /Open PDF/ })).toBeVisible();
  return sent;
}

export const printsSoFar =(page: Page): Promise<number> => page.evaluate(() => (window as unknown as { printed: number }).printed);

// From home: opens a child's own picture and waits for home, tapping past a "New sticker" card.
export async function openHome(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name, exact: true }).click();
  await pastStickers(page);
  await expect(page.getByRole('list', { name: "Today's plan" })).toBeVisible();
}

// Home shows stickers just earned once, on a card over the page. Tap past it when it is there.
export async function pastStickers(page: Page): Promise<void> {
  const stickers = page.locator('[data-card="new-stickers"]');
  await stickers.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  if (await stickers.isVisible()) await page.getByRole('button', { name: /Yay/ }).click();
  await expect(stickers).toHaveCount(0);
}

// From the child's home: the Worksheets item in the menu, through the PIN when it is asked for.
// Gives true when the PIN was asked for.
export async function openWorksheets(page: Page, name: string): Promise<boolean> {
  await (await openMenu(page)).getByRole('button', { name: 'Worksheets' }).click();
  const title = page.getByRole('heading', { name: `Worksheets for ${name}` });
  const gate = page.getByRole('heading', { name: 'Grown-ups only' });
  await expect(title.or(gate)).toBeVisible();
  const asked = await gate.isVisible();
  if (asked) {
    await expect(page.getByRole('button', { name: '1', exact: true })).toBeVisible();
    await typePin(page);
  }
  await expect(title).toBeVisible();
  await expect(page.getByRole('region', { name: 'Make a worksheet' })).toBeVisible();
  return asked;
}

// On the worksheets page: opens "Earlier sheets" (every printed sheet shown, newest first, closed each time the page
// opens: the owner's choice of Dec 4, 2026) and gives its rows.
export async function earlierSheets(page: Page): Promise<Locator> {
  const printed = page.getByRole('region', { name: 'Printed sheets' });
  const toggle = printed.getByRole('button', { name: /^Earlier sheets \(\d+\)$/ });
  await expect(toggle).toBeVisible();
  if ((await printed.getAttribute('data-earlier-sheets')) === 'closed') {
    // Closed, it shows no sheet at all.
    await expect(printed.locator('[data-printed-sheet]')).toHaveCount(0);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
  }
  await expect(printed).toHaveAttribute('data-earlier-sheets', 'open');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  return printed.locator('[data-printed-sheet]');
}

// On paper nothing may cut the sheet to one screen: no box round it that hides or scrolls what does not fit, and the
// page as tall as the sheet. Gives what is wrong, or an empty list.
export async function printClipping(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((sel) => {
    const wrong: string[] = [];
    const sheet = document.querySelector(sel);
    if (!sheet) return ['no sheet'];
    for (let box = sheet.parentElement; box; box = box.parentElement) {
      const style = getComputedStyle(box);
      const name = box.id ? `#${box.id}` : box.tagName.toLowerCase();
      if (style.overflowY !== 'visible' && box !== document.documentElement && box !== document.body) wrong.push(`${name} has overflow-y ${style.overflowY}`);
      if (box.scrollHeight > box.clientHeight + 1 && style.overflowY !== 'visible' && box !== document.documentElement) wrong.push(`${name} is ${box.clientHeight} high and holds ${box.scrollHeight}`);
    }
    const page = document.scrollingElement;
    const last = [...sheet.querySelectorAll('li[data-question], [data-sheet-end]')].at(-1) ?? sheet.lastElementChild;
    if (page && last) {
      const bottom = last.getBoundingClientRect().bottom + page.scrollTop;
      if (bottom > page.scrollHeight + 1) wrong.push(`the last question ends at ${Math.round(bottom)} and the page is ${page.scrollHeight} long`);
    }
    return wrong;
  }, selector);
}

// Gives the one child on this device skills in progress since yesterday: a saved score and one answer from the day
// before, as a child who has used the app has. (A skill first answered today is "today's new skill" to the plan.)
// Written straight into the device's storage, each record with its outbox note, so it is sent like any change.
// With `as` 'masteredAndDue' each skill was mastered ten days ago and its review came due yesterday.
export async function giveHistory(page: Page, skillIds: string[], score = 40, as: 'inProgress' | 'masteredAndDue' = 'inProgress'): Promise<void> {
  await page.evaluate(
    async ({ ids, value, due }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open('sprout');
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      const tx = db.transaction(['children', 'skillStates', 'attempts', 'dayPlans', 'outbox'], 'readwrite');
      const children = await new Promise<{ id: string }[]>((resolve) => {
        const all = tx.objectStore('children').getAll();
        all.onsuccess = () => resolve(all.result as { id: string }[]);
      });
      const childId = (children[0] as { id: string }).id;
      const then = new Date(Date.now() - (due ? 10 : 1) * 86_400_000);
      const yesterday = new Date(Date.now() - 86_400_000).toISOString();
      const at = then.toISOString();
      const day = `${then.getFullYear()}-${String(then.getMonth() + 1).padStart(2, '0')}-${String(then.getDate()).padStart(2, '0')}`;
      let mark = Date.now() + 2_000_000;
      const note = (store: string, key: string): void => {
        mark += 1;
        tx.objectStore('outbox').put({ store, key, removed: false, mark }, `${store}\n${key}`);
      };
      for (const skillId of ids) {
        const attemptId = `history-${skillId}`;
        tx.objectStore('attempts').put(
          { id: attemptId, childId, skillId, sessionId: `history-session-${skillId}`, level: 1, seed: 1, itemType: 'choice', response: { index: 0 }, contentVersion: 1, snapshot: { prompt: 'An earlier question', correct: '1', given: '1' }, correct: true, hinted: false, ms: 3000, scoreBefore: 0, scoreAfter: value, kind: 'practice', day, createdAt: at, source: 'app' },
          attemptId,
        );
        note('attempts', attemptId);
        tx.objectStore('skillStates').put(
          { childId, skillId, score: value, bestScore: value, streak: 1, attempts: 1, correct: 1, hintedRight: 0, recent: [true], masteredAt: due ? at : null, placedOut: false, reviewBox: due ? 1 : 0, reviewDueAt: due ? yesterday : null, lastPracticedAt: at, updatedAt: at },
          `${childId}|${skillId}`,
        );
        note('skillStates', `${childId}|${skillId}`);
      }
      // The day's plan was kept when the picker first showed this child, before this history existed. It is forgotten,
      // so the plan is first made from the history, as it would be for a child who really had it.
      tx.objectStore('dayPlans').clear();
      mark += 1;
      tx.objectStore('outbox').put({ store: 'dayPlans', key: childId, removed: true, mark }, `dayPlans\n${childId}`);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    { ids: skillIds, value: score, due: as === 'masteredAndDue' },
  );
  await page.reload();
}
