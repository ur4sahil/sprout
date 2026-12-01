// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PAPER_WIDTH_PX, paperZoom } from '../../src/screens/parent/worksheet/usePaperFit';

// A printed sheet is the same US Letter page on every device (the owner's complaint, Dec 1, 2026). The browser test
// (e2e/paper.spec.ts) measures it; these keep the rules that make it so.
const noComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '');
const sheetCss = noComments(readFileSync('src/screens/parent/Worksheet.module.css', 'utf8'));

describe('the paper is the same on every device', () => {
  it('a sheet is drawn smaller to fit a narrow screen, never bigger, and full size before it is measured', () => {
    expect(PAPER_WIDTH_PX).toBe(816);
    expect(paperZoom(342)).toBe(0.419);
    expect(paperZoom(816)).toBe(1);
    expect(paperZoom(1232)).toBe(1);
    expect(paperZoom(0)).toBe(1);
    expect(paperZoom(Number.NaN)).toBe(1);
  });

  it('the page is US Letter with the margin the sheet is laid out for', () => {
    const page = /@page\s*\{([^}]*)\}/.exec(sheetCss)?.[1] ?? '';
    expect(page).toMatch(/size:\s*letter;/);
    const margin = /margin:\s*([^;]+);/.exec(page)?.[1]?.trim();
    expect(/--paper-margin:\s*([^;]+);/.exec(sheetCss)?.[1]?.trim()).toBe(margin);
    expect(/--paper-width:\s*([^;]+);/.exec(sheetCss)?.[1]?.trim()).toBe('8.5in');
  });

  it('nothing on a sheet is sized by the screen: no screen units, no width queries, no columns that come and go', () => {
    expect(sheetCss).not.toMatch(/\b\d*\.?\d+(vw|vh|dvh|svh|lvh|vmin|vmax|cqw|cqi)\b/);
    expect(sheetCss).not.toMatch(/@media[^{]*(width|height|orientation)/);
    expect(sheetCss).not.toMatch(/auto-fit|auto-fill/);
    // The key's columns are a count, not a width that a narrow screen fits fewer of.
    expect(/\.keyColumns\s*\{[^}]*columns:\s*3;/.test(sheetCss)).toBe(true);
  });

  it('on paper the sheet is the paper less its margins, and on the screen it is zoomed, never in print', () => {
    const print = /@media print\s*\{([\s\S]*?)\n\}/.exec(sheetCss)?.[1] ?? '';
    expect(/\.sheet\s*\{[^}]*width:\s*var\(--paper-content\);/.test(print)).toBe(true);
    expect(print).not.toMatch(/zoom/);
    // The controls above the sheet never print.
    expect(/\.screenOnly\.screenOnly\s*\{\s*display:\s*none;/.test(print)).toBe(true);
    const screen = /@media screen\s*\{([\s\S]*?)\n\}/.exec(sheetCss)?.[1] ?? '';
    expect(screen).toMatch(/zoom:\s*var\(--set-paper-zoom, 1\)/);
  });
});
