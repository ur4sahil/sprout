import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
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

  it('the seven suns on a profile card each keep a width: a row of seven columns a sun wide at the most', () => {
    // The fault (found in the browser on Dec 5, 2026, on every device): each sun was a flexible item with
    // "width: auto", and a drawing has no width of its own, so all seven had no width and lay on top of one another.
    const week = css('src/components/SunnyWeek.module.css');
    const suns = rule(week, '.small .suns');
    expect(suns).toContain('display: grid');
    expect(suns).toContain('grid-template-columns: repeat(7, minmax(0, var(--sun-size)))');
    expect(suns).toContain('max-width: 100%');
    const sun = rule(week, '.small .sun');
    expect(sun).toContain('width: 100%');
    expect(sun).toContain('aspect-ratio: 1');
    expect(sun).not.toContain('width: auto');
    expect(sun).not.toMatch(/flex:/);
    // Everywhere else a sun has its own fixed size.
    expect(rule(week, '.sun')).toContain('width: var(--sun-size)');
    // The card draws seven of them.
    render(<ProfileCard name="Robin" avatar="🐢" grade="Pre-K" done={0} goal={10} sunny={{ week: [true, false, false, false, false, false, false], today: 0, thisWeek: 1, total: 1 }} onClick={() => undefined} />);
    expect(document.querySelectorAll('[data-sunny-week] [data-sun-day]')).toHaveLength(7);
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

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

// The plumbing under the child screens (K1): the safe areas are read in one place, and a child screen's layout
// asks its own frame how much room there is, not the glass.
describe('safe areas and the child screens\' frame', () => {
  const tokens = readFileSync('src/styles/tokens.css', 'utf8');
  const styleFiles = files('src').filter((path) => path.endsWith('.css'));

  it('the four safe areas are tokens, each read from the system once', () => {
    for (const side of ['top', 'right', 'bottom', 'left']) expect(tokens).toContain(`--safe-${side}: env(safe-area-inset-${side}, 0px);`);
  });

  // The grown-ups kit (src/components/parent) still reads the system's own values, which its own test pins; they
  // are the same numbers on a device. It moves to the tokens with that test.
  it('no style file of the child area reads a safe area from the system: only tokens.css does', () => {
    const found = styleFiles.filter((path) => path !== 'src/styles/tokens.css' && !path.startsWith('src/components/parent/') && css(path).includes('env('));
    expect(found).toEqual([]);
  });

  it("the app's frame and every layer over the whole glass keep clear of the safe areas", () => {
    const shell = rule(css('src/app/App.module.css'), '.shell');
    expect(shell).toContain('padding: var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left)');
    // Every position: fixed layer that fills the glass is outside that padded frame.
    for (const path of styleFiles) {
      const text = css(path);
      for (const block of text.matchAll(/\{([^{}]*position:\s*fixed[^{}]*inset:\s*0[^{}]*)\}/g)) {
        const body = block[1] as string;
        const own = /--safe-(top|right|bottom|left)/.test(body);
        // The scratchpad's layer is a sheet to draw on with nothing of its own to read; its buttons keep clear instead.
        const viaTools = path.endsWith('Scratchpad.module.css') && /\.tools \{[^{}]*--safe-top[^{}]*--safe-right/.test(text);
        expect(own || viaTools, `${path}: a layer over the whole glass ignores the safe areas`).toBe(true);
      }
    }
  });

  it('a child screen is a size container named kid, counting its widths in the root text size', () => {
    const frame = rule(css('src/components/KidScreen.module.css'), '.screen');
    expect(frame).toContain('container: kid / size');
    expect(frame).toContain('font-size: var(--text-root)');
    expect(tokens).toContain('--text-root: 1rem;');
  });

  it('the four bands are told apart at 600 and 768 wide and 720 tall', () => {
    const kid = css('src/components/KidScreen.module.css');
    expect(kid).toMatch(/--kid-band: narrow;/);
    expect(kid).toMatch(/@container kid \(min-width: 37\.5em\) \{\s*\.body \{\s*--kid-band: medium;/);
    expect(kid).toMatch(/@container kid \(min-width: 48em\) \{\s*\.body \{\s*--kid-band: wide;/);
    expect(kid).toMatch(/@container kid \(min-width: 48em\) and \(max-height: 44\.99em\) \{\s*\.body \{\s*--kid-band: wide-short;/);
  });

  // A media rule reads the glass: on the closed Duo it would lay a 382 px box out as if it were 466.
  it("what lives inside a child screen asks the frame, never the glass, for its width", () => {
    const inside = ['src/components/KidScreen.module.css', 'src/screens/kid/Home.module.css', 'src/components/TodayPlan.module.css', 'src/components/QuestionStage.module.css', 'src/components/PracticeFriend.module.css', 'src/components/StatusPanel.module.css'];
    for (const path of inside) {
      const text = css(path);
      expect(text, path).not.toMatch(/@media[^{]*(min|max)-(width|height)/);
      expect(text, path).toMatch(/@container kid \(/);
      // Lengths in a container rule are em: the style test allows no px or rem in a component's style file.
      for (const query of text.matchAll(/@container kid ([^{]+)\{/g)) expect(query[1], path).toMatch(/^(\((min|max)-(width|height): [\d.]+em\)( and )?)+\s*$/);
    }
  });
});
