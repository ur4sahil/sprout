import { cleanup, render, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { sheetForPdf } from '../../src/app/sheetPdf';
import { buildSheet } from '../../src/app/worksheet';
import { CATALOGUE } from '../../src/content/catalogue';
import PaperSection from '../../src/screens/parent/worksheet/PaperSection';
import { cleanSheetHtml } from '../../worker/sheetPdf';
import { openApp, setUp } from './practiceHelpers';

// The server's cleaner (worker/sheetPdf.ts) must leave every real sheet as it is: a dropped style or link would
// change the paper, or lose the places the marking reads. Each skill of the catalogue is drawn as it is on a sheet.

function body(html: string): HTMLElement {
  return new DOMParser().parseFromString(html, 'text/html').body;
}

// Every element with its attributes, and the words, in order.
function everything(html: string): string[] {
  const out: string[] = [];
  const walk = (node: Node): void => {
    if (node instanceof Element) out.push(`${node.tagName} ${[...node.attributes].map((each) => `${each.name}=${each.value}`).join('|')}`);
    else if (node.nodeType === Node.TEXT_NODE) out.push(node.textContent ?? '');
    for (const child of node.childNodes) walk(child);
  };
  walk(body(html));
  return out;
}

describe('the server’s cleaner on real sheets', () => {
  it('changes nothing on a sheet of any skill, with its place and box links', () => {
    const styles = new Set<string>();
    for (const skill of CATALOGUE) {
      const request = { skillIds: [skill.id], count: 3, shift: 0 as const, seed: 4242, grade: skill.grade === 'all' ? ('2' as const) : skill.grade };
      const drawn = render(
        <main>
          {buildSheet([skill], [], request).sections.map((section) => (
            <PaperSection key={section.skill.id} section={section} startsPart />
          ))}
        </main>,
      );
      const main = drawn.container.querySelector('main');
      if (!main) throw new Error('not drawn');
      const { html } = sheetForPdf(main, 'Sprout worksheet', document, { sheet: 77 });
      expect(html, skill.id).toContain('/?sheet-box=q1');
      for (const found of main.querySelectorAll('[style]')) styles.add(found.getAttribute('style') ?? '');
      const [was, now] = [everything(html), everything(cleanSheetHtml(html))];
      expect(now, skill.id).toEqual(was);
      drawn.unmount();
    }
    // The drawings do carry styles of their own, so this has something to lose.
    expect(styles.size).toBeGreaterThan(3);
  }, 120_000);

  it('changes nothing on the pages of letters, numbers and Hindi to trace, and of a picture to colour', async () => {
    for (const [grade, kind, items] of [['PK', 'traceLetters', 'a,b'], ['1', 'traceHindiLetters', 'क,ि'], ['1', 'traceHindiNumbers', '०,१'], ['1', 'colourByNumber', 'fish']] as const) {
      await setUp(grade);
      openApp(`/parent/practice-sheet?child=kid-1&kind=${kind}&items=${encodeURIComponent(items)}&seed=5`);
      const main = await waitFor(() => {
        const found = document.querySelector<HTMLElement>('main[data-parent-page]');
        if (!found?.querySelector('article svg')) throw new Error('not drawn yet');
        return found;
      });
      const { html } = sheetForPdf(main, 'Sprout worksheet');
      expect(everything(cleanSheetHtml(html)), kind).toEqual(everything(html));
      cleanup();
    }
  });
});
