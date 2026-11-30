import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import HindiText from '../../src/components/HindiText';
import type { HindiTilesResponse } from '../../src/hindi/itemTypes';
import { HALANT, NUKTA, aksharas, canonical, sameWord, withMatra } from '../../src/hindi/text';
import AksharaTiles from '../../src/items/AksharaTiles';
import MatraBuilder from '../../src/items/MatraBuilder';

const tap = (user: ReturnType<typeof userEvent.setup>, selector: string) => user.click(document.querySelector(selector) as Element);
const noComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

describe('HindiText', () => {
  it('draws the text as one run, marked as Hindi', () => {
    const { container } = render(<HindiText text="नमस्ते किताब" size="xl" />);
    const root = container.querySelector('[data-hindi]') as HTMLElement;
    expect(root.getAttribute('lang')).toBe('hi');
    expect(root.textContent).toBe('नमस्ते किताब');
    // One text node and nothing else: no element may sit inside a word.
    expect(root.children).toHaveLength(0);
    expect(root.childNodes).toHaveLength(1);
  });

  it('with a highlight, wraps whole aksharas only and marks the ones asked for', () => {
    const text = 'नमस्ते किताब';
    const { container } = render(<HindiText text={text} highlight={[2, 3]} />);
    const root = container.querySelector('[data-hindi]') as HTMLElement;
    expect(root.textContent).toBe(text);
    const pieces = [...root.querySelectorAll('[data-akshara]')];
    expect(pieces.map((piece) => piece.textContent)).toEqual(['न', 'म', 'स्ते', 'कि', 'ता', 'ब']);
    expect(pieces.filter((piece) => piece.hasAttribute('data-on')).map((piece) => piece.textContent)).toEqual(['स्ते', 'कि']);
    // Nothing is nested inside an akshara, and the space is plain text between the words.
    for (const piece of pieces) expect(piece.children).toHaveLength(0);
    expect([...root.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent)).toEqual([' ']);
  });

  it('every wrapped piece is exactly one akshara of the text layer, for hard words too', () => {
    for (const word of ['स्त्री', 'राष्ट्र', 'धर्म', `ज${NUKTA}मीन`, 'माँ', 'दुःख', 'विद्यालय', 'हिंदी', `महान${HALANT}`]) {
      const { container, unmount } = render(<HindiText text={word} highlight={0} />);
      const pieces = [...container.querySelectorAll('[data-akshara]')].map((piece) => piece.textContent);
      expect(pieces).toEqual(aksharas(word));
      expect(container.querySelectorAll('[data-on]')).toHaveLength(1);
      unmount();
    }
  });

  it('an empty highlight list wraps the aksharas and marks none', () => {
    const { container } = render(<HindiText text="कमल" highlight={[]} />);
    expect(container.querySelectorAll('[data-akshara]')).toHaveLength(3);
    expect(container.querySelectorAll('[data-on]')).toHaveLength(0);
  });
});

// Spacing between letters pulls Devanagari conjuncts apart, and an outline cuts the headline (plan section 22).
describe('no style spaces or outlines Hindi text', () => {
  const SOURCES = files('src');
  const SPACING = /(letter-spacing|word-spacing|-webkit-text-stroke(?:-width)?|text-stroke)\s*:\s*([^;}]+)/g;
  const off = (value: string): boolean => ['normal', '0', 'initial'].includes(value.trim());
  // Any file that is part of the Hindi layer, by name or by what it draws.
  const isHindiFile = (path: string): boolean => /(^|\/)hindi\/|Hindi|Akshara|Matra/.test(path);
  const hindiSelector = /lang|hindi|akshara|matra|devanagari/i;

  it('HindiText switches letter spacing off itself, so spacing set on a parent never reaches Hindi', () => {
    const css = noComments(readFileSync('src/components/HindiText.module.css', 'utf8'));
    const rule = /\.hindi\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/letter-spacing:\s*normal/);
    expect(rule).toMatch(/word-spacing:\s*normal/);
    expect(rule).toMatch(/font-family:\s*var\(--font-hindi\)/);
  });

  it('no Hindi style file sets letter spacing, word spacing or a text outline to anything but off', () => {
    const found: string[] = [];
    for (const path of SOURCES.filter((name) => name.endsWith('.css') && isHindiFile(name))) {
      for (const match of noComments(readFileSync(path, 'utf8')).matchAll(SPACING)) if (!off(match[2] as string)) found.push(`${path}: ${match[0]}`);
    }
    expect(found).toEqual([]);
  });

  it('no rule anywhere that names Hindi, a language or an akshara sets them', () => {
    const found: string[] = [];
    for (const path of SOURCES.filter((name) => name.endsWith('.css'))) {
      for (const match of noComments(readFileSync(path, 'utf8')).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (!hindiSelector.test(match[1] as string)) continue;
        for (const rule of (match[2] as string).matchAll(SPACING)) if (!off(rule[2] as string)) found.push(`${path}: ${(match[1] as string).trim()} { ${rule[0]} }`);
      }
    }
    expect(found).toEqual([]);
  });

  it('no component that draws Hindi sets them in code', () => {
    const found: string[] = [];
    for (const path of SOURCES.filter((name) => /\.tsx?$/.test(name))) {
      const text = noComments(readFileSync(path, 'utf8'));
      if (!isHindiFile(path) && !/HindiText|hindi\/text/.test(text)) continue;
      for (const match of text.match(/letterSpacing|wordSpacing|WebkitTextStroke|textStroke|letter-spacing/g) ?? []) found.push(`${path}: ${match}`);
    }
    expect(found).toEqual([]);
  });

  it('the check catches a bad rule', () => {
    const bad = '.hindi { letter-spacing: 0.05em; }';
    expect([...bad.matchAll(SPACING)].some((match) => !off(match[2] as string))).toBe(true);
  });

  it('the Hindi typeface is bundled and named first, with Nunito next for English letters', () => {
    const tokens = readFileSync('src/styles/tokens.css', 'utf8');
    const family = /--font-hindi:\s*([^;]+);/.exec(tokens)?.[1] ?? '';
    const names = family.split(',').map((name) => name.trim().replace(/'/g, ''));
    expect(names[0]).toBe('Noto Sans Devanagari Variable');
    expect(names[1]).toBe('Nunito Variable');
    const face = readFileSync('src/hindi/font.css', 'utf8');
    expect(face).toContain("font-family: 'Noto Sans Devanagari Variable'");
    expect(face).toMatch(/noto-sans-devanagari-devanagari-wght-normal\.woff2/);
    // Devanagari only, with the joiners and the dotted circle: English letters are left to Nunito.
    const range = /unicode-range:\s*([^;]+);/.exec(face)?.[1] ?? '';
    expect(range).toContain('U+0900-097F');
    expect(range).toContain('U+200C-200D');
    expect(range).toContain('U+25CC');
    expect(range).not.toMatch(/U\+00[0-7]/);
    expect(readFileSync('src/main.tsx', 'utf8')).toContain("import './hindi/font.css'");
    // The service worker keeps font files on the device.
    expect(readFileSync('vite.config.ts', 'utf8')).toMatch(/globPatterns:[^\n]*woff2/);
  });
});

function tiles(bank: string[], slots: number, disabled = false) {
  const responses: (HindiTilesResponse | null)[] = [];
  const view = render(<AksharaTiles question={{ bank, slots }} disabled={disabled} onChange={(r) => responses.push(r)} />);
  return { user: userEvent.setup(), responses, last: () => responses[responses.length - 1] ?? null, view };
}

describe('AksharaTiles', () => {
  const bank = ['स्ते', 'म', 'न', 'कि'];

  it('each tile is one whole akshara drawn by HindiText', () => {
    tiles(bank, 3);
    const drawn = [...document.querySelectorAll('[data-tile]')];
    expect(drawn.map((tile) => tile.textContent)).toEqual(bank);
    for (const tile of drawn) {
      const text = tile.querySelector('[data-hindi]') as HTMLElement;
      expect(text.getAttribute('lang')).toBe('hi');
      expect(text.children).toHaveLength(0);
    }
  });

  it('reports nothing until every blank is filled, then the word, and nothing again when a tile goes back', async () => {
    const { user, last, responses } = tiles(bank, 3);
    await tap(user, '[data-tile="2"]');
    await tap(user, '[data-tile="1"]');
    expect(responses.every((response) => response === null)).toBe(true);
    await tap(user, '[data-tile="0"]');
    expect(last()).toEqual({ tiles: ['न', 'म', 'स्ते'] });
    expect(sameWord((last() as HindiTilesResponse).tiles.join(''), 'नमस्ते')).toBe(true);
    expect([...document.querySelectorAll('[data-slot]')].map((slot) => slot.textContent)).toEqual(['न', 'म', 'स्ते']);
    // A full word: the spare tile can no longer be tapped.
    expect((document.querySelector('[data-tile="3"]') as HTMLButtonElement).disabled).toBe(true);
    await tap(user, '[data-slot="1"]');
    expect(last()).toBeNull();
    expect((document.querySelector('[data-tile="1"]') as HTMLButtonElement).disabled).toBe(false);
    // The freed blank is filled next.
    await tap(user, '[data-tile="3"]');
    expect(last()).toEqual({ tiles: ['न', 'कि', 'स्ते'] });
    expect(sameWord((last() as HindiTilesResponse).tiles.join(''), 'नमस्ते')).toBe(false);
  });

  it('reports canonical spelling whatever way a tile was stored', async () => {
    const { user, last } = tiles(['\u095B\u093E', 'दा\u0947'], 2);
    await tap(user, '[data-tile="0"]');
    await tap(user, '[data-tile="1"]');
    expect(last()).toEqual({ tiles: [`ज${NUKTA}\u093E`, 'दो'] });
    expect(sameWord((last() as HindiTilesResponse).tiles.join(''), `ज${NUKTA}\u093Eदो`)).toBe(true);
  });

  it('the same akshara twice in the bank is two tiles', async () => {
    const { user, last } = tiles(['मा', 'मा'], 2);
    await tap(user, '[data-tile="0"]');
    expect((document.querySelector('[data-tile="1"]') as HTMLButtonElement).disabled).toBe(false);
    await tap(user, '[data-tile="1"]');
    expect(last()).toEqual({ tiles: ['मा', 'मा'] });
  });

  it('locks when disabled, and lights the word when right', () => {
    const { view } = tiles(bank, 3, true);
    for (const button of document.querySelectorAll('button')) expect(button.disabled).toBe(true);
    view.rerender(<AksharaTiles question={{ bank, slots: 3 }} disabled right onChange={() => undefined} />);
    expect(document.querySelectorAll('[data-light]')).toHaveLength(3);
  });
});

function builder(consonants: string[], matras: string[], disabled = false) {
  const responses: (HindiTilesResponse | null)[] = [];
  const view = render(<MatraBuilder question={{ consonants, matras }} disabled={disabled} onChange={(r) => responses.push(r)} />);
  const built = (): HTMLElement => document.querySelector('[data-built]') as HTMLElement;
  return { user: userEvent.setup(), responses, last: () => responses[responses.length - 1] ?? null, view, built };
}

describe('MatraBuilder', () => {
  const consonants = ['क', 'म', `ज${NUKTA}`];
  const matras = ['ा', 'ि', 'ी'];

  it('shows each sign on the dotted circle, and nothing made yet', () => {
    const { built } = builder(consonants, matras);
    expect([...document.querySelectorAll('[data-consonant]')].map((tile) => tile.textContent)).toEqual(consonants);
    expect([...document.querySelectorAll('[data-matra]')].map((tile) => tile.textContent)).toEqual(['\u25CC\u093E', '\u25CC\u093F', '\u25CC\u0940']);
    expect(built().textContent).toBe('');
    expect(built().getAttribute('data-built')).toBe('');
  });

  it('a consonant and a sign make one akshara, shown as one string: the letter and its sign are never two pieces', async () => {
    const { user, last, built, responses } = builder(consonants, matras);
    await tap(user, '[data-consonant="0"]');
    expect(last()).toBeNull();
    expect(built().textContent).toBe('क');
    await tap(user, '[data-matra="1"]');
    expect(last()).toEqual({ tiles: ['क', 'ि'] });
    expect(built().getAttribute('data-built')).toBe('कि');
    const text = built().querySelector('[data-hindi]') as HTMLElement;
    expect(text.getAttribute('lang')).toBe('hi');
    expect(text.children).toHaveLength(0);
    expect(text.childNodes).toHaveLength(1);
    expect(text.textContent).toBe('कि');
    expect(Array.from(text.textContent ?? '')).toEqual(['क', 'ि']);
    const response = last() as HindiTilesResponse;
    expect(sameWord(withMatra(response.tiles[0] as string, response.tiles[1] as string), 'कि')).toBe(true);
    expect(responses.filter((r) => r !== null)).toHaveLength(1);
  });

  it('either tile can be picked first, changed, or taken back', async () => {
    const { user, last, built } = builder(consonants, matras);
    await tap(user, '[data-matra="2"]');
    expect(last()).toBeNull();
    expect(built().textContent).toBe('\u25CC\u0940');
    await tap(user, '[data-consonant="1"]');
    expect(last()).toEqual({ tiles: ['म', 'ी'] });
    expect(built().textContent).toBe('मी');
    await tap(user, '[data-consonant="2"]');
    expect(last()).toEqual({ tiles: [canonical(`ज${NUKTA}`), 'ी']});
    expect(built().textContent).toBe(`ज${NUKTA}\u0940`);
    expect(document.querySelectorAll('[data-consonant][aria-pressed="true"]')).toHaveLength(1);
    await tap(user, '[data-matra="0"]');
    expect(built().textContent).toBe(`ज${NUKTA}\u093E`);
    await tap(user, '[data-matra="0"]');
    expect(last()).toBeNull();
    expect(built().textContent).toBe(`ज${NUKTA}`);
    expect(built().getAttribute('data-built')).toBe('');
  });

  it('a joined cluster takes a sign as a whole', async () => {
    const cluster = `क${HALANT}ष`;
    const { user, last, built } = builder([cluster], ['ि']);
    await tap(user, '[data-consonant="0"]');
    await tap(user, '[data-matra="0"]');
    expect(last()).toEqual({ tiles: [cluster, 'ि'] });
    expect(built().textContent).toBe(`${cluster}\u093F`);
    expect(aksharas(built().textContent ?? '')).toHaveLength(1);
  });

  it('locks when disabled', () => {
    builder(consonants, matras, true);
    for (const button of document.querySelectorAll('button')) expect(button.disabled).toBe(true);
  });
});

describe('tap targets', () => {
  it('every tile of both components carries the 64 pixel tile class', () => {
    const css = noComments(readFileSync('src/items/items.module.css', 'utf8'));
    const tokens = readFileSync('src/styles/tokens.css', 'utf8');
    expect(/--tap-min:\s*(\d+)px/.exec(tokens)?.[1]).toBe('64');
    expect(/\.small\s*\{[^}]*min-width:\s*var\(--tap-min\)[^}]*min-height:\s*var\(--tap-min\)/.test(css)).toBe(true);
    expect(/\.slot\s*\{[^}]*min-width:\s*var\(--tap-min\)[^}]*min-height:\s*var\(--tap-min\)/.test(css)).toBe(true);
    for (const file of ['src/items/AksharaTiles.tsx', 'src/items/MatraBuilder.tsx']) {
      const source = readFileSync(file, 'utf8');
      const buttons = source.match(/<button[\s\S]*?>/g) ?? [];
      expect(buttons.length).toBeGreaterThan(0);
      for (const button of buttons) expect(/styles\.small|styles\.slot/.test(button), `${file}: ${button.slice(0, 80)}`).toBe(true);
    }
  });
});
