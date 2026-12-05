import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { stripOf } from './strip';

// Checks one screen at the current size: nothing spills sideways, every
// control is big enough to tap and can be brought on screen.
// Beside the iPhone Duo's side strip (a project that sets `strip`, or a width passed here) the screen ends where
// the strip begins: nothing a child taps or reads may reach into it.
export async function checkScreen(page: Page, label: string, minTap = 44, strip?: number): Promise<void> {
  const size = page.viewportSize();
  if (!size) throw new Error('no viewport');
  const beside = strip ?? (await stripOf(page));
  const edge = size.width - beside;

  const widths = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    inner: window.innerWidth,
  }));
  expect(widths.doc, `${label}: page scrolls sideways`).toBeLessThanOrEqual(widths.inner);
  expect(widths.body, `${label}: body scrolls sideways`).toBeLessThanOrEqual(widths.inner);

  // Each control is held by its own handle, not by its place in the list: bringing one into view can slide the
  // garden, which draws only the beds near the screen, so beds far off are taken away and others put in. A control
  // that has been taken away is no longer on the page and is passed over; every control still there is checked.
  const controls = await page.locator('button, input:not([aria-hidden="true"])').elementHandles();
  expect(controls.length).toBeGreaterThan(0);
  for (const [i, control] of controls.entries()) {
    if (!(await control.evaluate((el) => el.isConnected))) continue;
    await control.scrollIntoViewIfNeeded();
    const box = await control.boundingBox();
    const name = (await control.textContent()) || (await control.getAttribute('name')) || `#${i}`;
    if (!box) throw new Error(`${label}: ${name} has no box`);
    expect(box.height, `${label}: ${name} is too short to tap`).toBeGreaterThanOrEqual(minTap);
    expect(box.x, `${label}: ${name} is cut off on the left`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${label}: ${name} is cut off on the right${beside > 0 ? ' (under the side strip)' : ''}`).toBeLessThanOrEqual(edge + 0.5);
    expect(box.y, `${label}: ${name} cannot be scrolled into view`).toBeGreaterThanOrEqual(-0.5);
    expect(box.y + box.height, `${label}: ${name} cannot be scrolled into view`).toBeLessThanOrEqual(size.height + 0.5);
  }

  // Text is not cut off inside its box.
  const clipped = await page.evaluate(() =>
    [...document.querySelectorAll('h1, p, label span, button')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.textContent ?? ''),
  );
  expect(clipped, `${label}: text is cut off`).toEqual([]);

  // Beside the strip, words stop where it begins. What a scrolling box hides is not on the glass and is not counted.
  if (beside > 0) {
    const under = await page.evaluate((limit) => {
      const found: string[] = [];
      for (const el of document.querySelectorAll('h1, h2, p, label span, button')) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0 || rect.bottom <= 0 || rect.top >= window.innerHeight) continue;
        let right = rect.right;
        for (let box = el.parentElement; box; box = box.parentElement) {
          if (getComputedStyle(box).overflowX !== 'visible') right = Math.min(right, box.getBoundingClientRect().right);
        }
        if (right > limit + 0.5) found.push((el.textContent ?? '').trim().slice(0, 40));
      }
      return found;
    }, edge);
    expect(under, `${label}: words under the side strip`).toEqual([]);
  }

  // Typing on an iPad or iPhone must not zoom the page: inputs need 16px text or more.
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('input:not([aria-hidden="true"])')]
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => el.getAttribute('name') ?? ''),
  );
  expect(small, `${label}: input text under 16px makes iOS zoom`).toEqual([]);
}
