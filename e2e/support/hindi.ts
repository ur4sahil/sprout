import type { Page } from '@playwright/test';
import { expect } from './fixtures';

// Shared by the Hindi specs (plan section 22).

export const DEVANAGARI = /[ऀ-ॿ]/;

// What the app asks the Hindi voice to say. The test server has no Hindi voice, so each sentence is answered with
// "not this time" (the app then falls back to the device's voice, which in a test is the silent stand-in): the
// sentence asked for is all a test needs, to know which word a listening question is asking.
export async function hearHindi(page: Page): Promise<string[]> {
  const heard: string[] = [];
  await page.route('**/api/voice', async (route) => {
    let body: { text?: unknown; lang?: unknown } = {};
    try {
      body = JSON.parse(route.request().postData() ?? '{}') as typeof body;
    } catch {
      // Not the app's JSON: let the server answer it.
    }
    if (body.lang !== 'hi' || typeof body.text !== 'string') return route.fallback();
    heard.push(body.text.normalize('NFC'));
    return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"no_voice_in_tests"}' });
  });
  return heard;
}

// Every piece of Hindi on the screen (inside `scope`), as the browser drew it.
export interface DrawnHindi {
  text: string;
  lang: string;
  font: string;
  spacing: string;
  wordSpacing: string;
  pieces: number; // text nodes directly inside the element
  elements: number; // elements inside it (0 unless aksharas are marked)
}

export async function drawnHindi(page: Page, scope = 'body'): Promise<DrawnHindi[]> {
  return page.evaluate((sel) => {
    const root = document.querySelector(sel) ?? document.body;
    return [...root.querySelectorAll('[data-hindi]')]
      .filter((el) => (el as HTMLElement).getBoundingClientRect().width > 0)
      .map((el) => {
        const style = getComputedStyle(el);
        return {
          text: el.textContent ?? '',
          lang: el.closest('[lang]')?.getAttribute('lang') ?? '',
          font: style.fontFamily,
          spacing: style.letterSpacing,
          wordSpacing: style.wordSpacing,
          pieces: [...el.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).length,
          elements: el.children.length,
        };
      });
  }, scope);
}

// Hindi is drawn as one unbroken string inside a lang="hi" element, in the Hindi typeface, with no spacing between
// letters: anything else pulls a sign away from its letter.
export async function expectShapedHindi(page: Page, label: string, scope = 'body', atLeast = 1): Promise<DrawnHindi[]> {
  const drawn = await drawnHindi(page, scope);
  expect(drawn.length, `${label}: Hindi on the screen`).toBeGreaterThanOrEqual(atLeast);
  for (const each of drawn) {
    const where = `${label}: "${each.text}"`;
    expect(each.text, where).toMatch(DEVANAGARI);
    expect(each.lang, `${where} is marked as Hindi`).toBe('hi');
    expect(each.font.replace(/["']/g, ''), `${where} uses the Hindi typeface first`).toMatch(/^Noto Sans Devanagari Variable/);
    expect(each.spacing, `${where} has no letter spacing`).toBe('normal');
    expect(['normal', '0px'], `${where} has no word spacing`).toContain(each.wordSpacing);
    expect(each.elements, `${where} is not cut into elements`).toBe(0);
    expect(each.pieces, `${where} is one string`).toBe(1);
  }
  // The typeface itself has arrived: the words are not drawn in a stand-in font.
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].some((face) => face.family.replace(/["']/g, '') === 'Noto Sans Devanagari Variable' && face.status === 'loaded');
  });
  expect(loaded, `${label}: the Hindi typeface is loaded`).toBe(true);
  return drawn;
}

// Hindi on a tile or a button must fit it: nothing cut off by the tile's own box, sideways or up and down (the
// signs above and below the line need the room).
export async function expectHindiFits(page: Page, label: string): Promise<void> {
  const cut = await page.evaluate(() =>
    [...document.querySelectorAll('[aria-label="Question"] [data-hindi]')].flatMap((el) => {
      const box = el.closest('button, [data-option], [data-built], [data-visual]');
      if (!box) return [];
      const inner = el.getBoundingClientRect();
      const outer = box.getBoundingClientRect();
      if (inner.width === 0) return [];
      const out = inner.left < outer.left - 1 || inner.right > outer.right + 1 || inner.top < outer.top - 1 || inner.bottom > outer.bottom + 1;
      const spills = box.scrollWidth > box.clientWidth + 1 || (getComputedStyle(box).overflowY !== 'visible' && box.scrollHeight > box.clientHeight + 1);
      const offScreen = inner.right > window.innerWidth + 0.5 || inner.left < -0.5;
      return out || spills || offScreen ? [`${el.textContent ?? ''} (${Math.round(inner.width)}x${Math.round(inner.height)} in ${Math.round(outer.width)}x${Math.round(outer.height)})`] : [];
    }),
  );
  expect(cut, `${label}: Hindi is cut off by its tile`).toEqual([]);
}

// Traces the letter on the pad with one finger: each stroke in turn, from its start dot along its line.
export async function traceLetter(page: Page): Promise<number> {
  const pad = page.locator('[data-trace-pad]');
  await expect(pad).toBeVisible();
  const total = Number(await pad.getAttribute('data-strokes'));
  for (let stroke = 0; stroke < total; stroke += 1) {
    await expect(pad).toHaveAttribute('data-done', String(stroke));
    // On a short screen the pad starts below the fold: bring the whole letter on screen, as a child would by scrolling.
    await pad.evaluate((el) => el.scrollIntoView({ block: 'end' }));
    // Where the stroke to write now runs on the screen, read from the drawing itself.
    const points = await pad.locator('[data-state="now"]').evaluate((el) => {
      const shape = el as SVGGeometryElement;
      const matrix = shape.getScreenCTM();
      if (!matrix) return [];
      const at = (x: number, y: number): [number, number] => [matrix.a * x + matrix.c * y + matrix.e, matrix.b * x + matrix.d * y + matrix.f];
      if (shape.tagName.toLowerCase() === 'circle') {
        const circle = shape as unknown as SVGCircleElement;
        return [at(circle.cx.baseVal.value, circle.cy.baseVal.value)];
      }
      const length = shape.getTotalLength();
      const steps = Math.max(8, Math.ceil(length / 3));
      return Array.from({ length: steps + 1 }, (_, i) => {
        const point = shape.getPointAtLength((length * i) / steps);
        return at(point.x, point.y);
      });
    });
    const [first, ...rest] = points;
    if (!first) throw new Error(`Stroke ${stroke + 1} has no line to follow`);
    await page.mouse.move(first[0], first[1]);
    await page.mouse.down();
    for (const [x, y] of rest) await page.mouse.move(x, y);
    await page.mouse.up();
    await expect(pad, `stroke ${stroke + 1} of ${total} is taken`).toHaveAttribute('data-done', String(stroke + 1));
  }
  await expect(pad).toHaveAttribute('data-finished', '');
  return total;
}

// The tiles that spell `word`, in order, from the tiles on offer (each used once at most). Longest first, so का is
// taken before क when both are there; stepping back when a choice leaves the rest unspellable.
export function spell(word: string, tiles: readonly string[]): number[] | null {
  const walk = (rest: string, used: readonly number[]): number[] | null => {
    if (rest === '') return [...used];
    const fits = tiles.map((tile, index) => ({ tile, index })).filter(({ tile, index }) => !used.includes(index) && tile !== '' && rest.startsWith(tile));
    for (const { tile, index } of fits.sort((a, b) => b.tile.length - a.tile.length)) {
      const found = walk(rest.slice(tile.length), [...used, index]);
      if (found) return found;
    }
    return null;
  };
  return walk(word.normalize('NFC'), []);
}
