import { readFileSync } from 'node:fs';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { nameFit } from '../../src/components/nameFit';
import ProfileCard from '../../src/components/ProfileCard';

afterEach(cleanup);

const css = (path: string): string => readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
// The declarations of the first rule whose selector is exactly this one, outside any @media block or inside one.
function rule(text: string, selector: string): string {
  const at = text.split('\n').findIndex((line) => line.trim() === `${selector} {`);
  if (at < 0) return '';
  const rest = text.split('\n').slice(at + 1);
  return rest.slice(0, rest.findIndex((line) => line.trim() === '}')).join('\n');
}

// The child screens on a narrow screen (the closed iPhone Duo, an iPhone): the faults found in the audit of
// Dec 4, 2026 stay fixed. Layout cannot be measured here, so these read the rules that caused each fault; the
// browser tests in e2e/kidDuo.spec.ts measure the screens themselves.
describe('a child\'s name is never broken inside a word', () => {
  it('a long name is written smaller in two steps, and a short one is left alone', () => {
    expect(nameFit('Robin')).toBeUndefined();
    expect(nameFit('Madeline')).toBeUndefined(); // eight letters fit at full size
    expect(nameFit('Annapurna')).toBe('long');
    expect(nameFit('Bartholomew')).toBe('long');
    expect(nameFit('Chrysanthemum')).toBe('longer');
    // Letters as a reader sees them, not bytes: spaces at the ends do not count.
    expect(nameFit('  Robin  ')).toBeUndefined();
  });

  it('the name at the head of home is one line, and its box cannot be squeezed by the Switch child button', () => {
    const home = css('src/screens/kid/Home.module.css');
    expect(rule(home, '.name')).toContain('white-space: nowrap');
    expect(home).not.toContain('overflow-wrap: anywhere');
    expect(rule(home, '.grade')).toContain('white-space: nowrap');
    // The button's own rule is named twice, so BigButton's 200 px minimum width on the same element cannot win.
    expect(rule(home, '.switch.switch')).toContain('min-width: 0');
    expect(home).not.toMatch(/^\s*\.switch \{/m);
    expect(css('src/components/BigButton.module.css')).toContain('min-width: var(--size-button-min-width)');
  });

  it('a profile card writes a long name smaller, and a short one at full size', () => {
    const { rerender } = render(<ProfileCard name="Chrysanthemum" avatar="🐢" grade="Pre-K" done={0} goal={10} onClick={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Chrysanthemum' }).querySelector('[data-fit]')?.getAttribute('data-fit')).toBe('longer');
    rerender(<ProfileCard name="Robin" avatar="🐢" grade="Pre-K" done={0} goal={10} onClick={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Robin' }).querySelector('[data-fit]')).toBeNull();
  });
});

describe('the profile page, a match question and the full-screen cards on a narrow screen', () => {
  it('profile cards share a row instead of standing in one fixed-width column', () => {
    const picker = css('src/screens/kid/ProfilePicker.module.css');
    expect(picker).not.toContain('repeat(auto-fit, var(--profile-card))');
    expect(rule(picker, '.children > *')).toContain('calc(50% - var(--space-4) / 2)');
    const card = rule(css('src/components/ProfileCard.module.css'), '.card');
    expect(card).not.toContain('min-height');
    expect(card).toContain('max-width: 100%');
  });

  it('the two columns of a match question can give way, so a wide group stays inside the card', () => {
    const items = css('src/items/items.module.css');
    expect(rule(items, '.pairs')).toContain('grid-template-columns: minmax(0, 1fr) minmax(0, 1fr)');
    expect(rule(items, '.pairs')).toContain('max-width: 100%');
    expect(items).not.toMatch(/grid-template-columns:\s*1fr 1fr/);
  });

  it('a full-screen cover keeps its words clear of all four safe areas', () => {
    const cover = rule(css('src/components/Celebration.module.css'), '.cover');
    const padding = /padding:([^;]+);/.exec(cover)?.[1] ?? '';
    for (const side of ['top', 'right', 'bottom', 'left']) expect(padding).toMatch(new RegExp(`safe(-area-inset)?-${side}`));
  });
});
