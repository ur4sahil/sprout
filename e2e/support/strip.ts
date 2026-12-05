import type { BrowserContext, Page } from '@playwright/test';

// The iPhone Duo's side strip (the island, the clock and the battery down one side of the closed phone). On the
// device the system reports it as a safe area, which the app reads through the token `--safe-right` (tokens.css).
// A test browser has no safe areas, so a project that sets `strip` gets the token set on every page instead: the
// app then lays itself out exactly as it does beside the real strip.
export interface StripOptions {
  // How wide the strip on the right is, in CSS pixels. 0: no strip.
  strip: number;
}

export const DUO_STRIP = 84; // the closed Duo's strip: 84 points in the developer guides, 83 in the owner's screenshots

function setStrip(width: number): void {
  const apply = (): boolean => {
    const root = document.documentElement;
    if (!root) return false;
    root.style.setProperty('--safe-right', `${width}px`);
    root.setAttribute('data-test-strip', String(width));
    return true;
  };
  if (apply()) return;
  // The page's first element is not there yet: set it the moment it is.
  const waiting = new MutationObserver(() => {
    if (apply()) waiting.disconnect();
  });
  waiting.observe(document, { childList: true });
}

// Every page of this context is laid out beside a strip this wide.
export async function standInStrip(context: BrowserContext, width: number): Promise<void> {
  await context.addInitScript(setStrip, width);
}

// How wide the strip is on this page: what the project set, or 0. (The token's own value, "env(...)", is not a
// number a test can read, so the stand-in also leaves the width as an attribute.)
export async function stripOf(page: Page): Promise<number> {
  return page.evaluate(() => Number(document.documentElement.getAttribute('data-test-strip') ?? 0) || 0);
}
