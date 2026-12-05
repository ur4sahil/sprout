import { readFileSync } from 'node:fs';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import KidMenu from '../../src/components/KidMenu';
import KidScreen from '../../src/components/KidScreen';
import NavButton from '../../src/components/NavButton';
import { menuIsBurger, setKidBandForTests, type KidBand } from '../../src/components/kidBand';
import { openApp, setUp } from '../app/practiceHelpers';

// Home's menu (the owner's choice, Dec 5, 2026): a column on an iPad, behind a Menu button everywhere else.
// Layout cannot be measured here: a test says which band the frame is in.

function home(band: KidBand | null, onMath = vi.fn()) {
  setKidBandForTests(band);
  render(
    <MemoryRouter>
      <KidScreen
        nav={
          <KidMenu headClassName="head" placesClassName="places" head={<h1>Robin</h1>}>
            <NavButton icon="math" label="Math" marker="math" onClick={onMath} />
            <NavButton icon="star" label="Stickers" onClick={() => undefined} />
            <NavButton icon="printer" label="Worksheets" data-worksheets="" onClick={() => undefined} />
          </KidMenu>
        }
      >
        <p>Today's plan</p>
      </KidScreen>
    </MemoryRouter>,
  );
  return { onMath, user: userEvent.setup() };
}

const menuButton = (): HTMLElement => screen.getByRole('button', { name: 'Menu' });
const panel = (): HTMLElement => screen.getByRole('dialog', { name: 'Menu' });

describe('the band rule', () => {
  it('the places are a column only on a frame that is wide and tall (an iPad)', () => {
    expect(menuIsBurger('narrow')).toBe(true);
    expect(menuIsBurger('medium')).toBe(true);
    expect(menuIsBurger('wide-short')).toBe(true);
    expect(menuIsBurger('wide')).toBe(false);
    // A frame whose band cannot be read keeps every place in view.
    expect(menuIsBurger(null)).toBe(false);
  });

  it('the styles agree: the menu column and its head only from 48em wide and 45em tall', () => {
    const strip = (path: string): string => readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const kid = strip('src/components/KidScreen.module.css');
    expect(kid).toMatch(/@container kid \(min-width: 48em\) and \(min-height: 45em\) \{\s*\.body\[data-menu\] \{\s*flex-direction: row;\s*\}\s*\.nav \{\s*order: -1;\s*display: flex;/);
    expect(kid).toMatch(/^\.nav \{\s*display: contents;/m);
    const homeCss = strip('src/screens/kid/Home.module.css');
    expect(homeCss).toMatch(/@container kid \(min-width: 48em\) and \(min-height: 45em\) \{\s*\.switch\.switch \{\s*width: 100%;/);
    // The panel keeps clear of every safe area, the closed Duo's strip on the right among them.
    const menu = strip('src/components/KidMenu.module.css');
    expect(menu).toContain('padding: var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left)');
    expect(menu).toMatch(/\.places \{[^}]*overflow-y: auto;[^}]*overscroll-behavior: contain;/);
    // Every control is a child's size.
    for (const block of ['.menuButton', '.close']) expect(menu).toMatch(new RegExp(`\\${block} \\{[^}]*min-width: var\\(--tap-min\\);[^}]*min-height: var\\(--tap-min\\);`));
  });
});

describe('the menu on an iPad', () => {
  it('shows the places as a group beside the page, with no Menu button', () => {
    home('wide');
    expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();
    const places = screen.getByRole('group', { name: 'Places to go' });
    expect(within(places).getAllByRole('button').map((b) => b.textContent)).toEqual(['Math', 'Stickers', 'Worksheets']);
  });
});

describe('the menu behind its button', () => {
  for (const band of ['narrow', 'medium', 'wide-short'] as const) {
    it(`${band}: the button shows the three lines and the word, and the places are behind it`, () => {
      home(band);
      const button = menuButton();
      expect(button.hasAttribute('data-menu-button')).toBe(true);
      expect(button.textContent).toBe('Menu');
      expect(button.querySelector('[data-icon="menu"]')).not.toBeNull();
      expect(button.getAttribute('aria-expanded')).toBe('false');
      expect(screen.queryByRole('group', { name: 'Places to go' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Math' })).toBeNull();
    });
  }

  it('opens a panel of the places, each with its icon and colour bar, focus inside it', async () => {
    const { user } = home('narrow');
    await user.click(menuButton());
    expect(menuButton().getAttribute('aria-expanded')).toBe('true');
    const dialog = panel();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const places = within(dialog).getByRole('group', { name: 'Places to go' });
    const math = within(places).getByRole('button', { name: 'Math' });
    expect(math.getAttribute('data-marker')).toBe('math');
    expect(math.querySelector('[data-icon="math"]')).not.toBeNull();
    expect(within(places).getByRole('button', { name: 'Worksheets' }).hasAttribute('data-worksheets')).toBe(true);
    // Focus is on the panel's first control, the ✕.
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close menu' }));
  });

  it('keeps focus inside: Tab from the last place goes to the ✕, Shift+Tab from the ✕ to the last place', async () => {
    const { user } = home('narrow');
    await user.click(menuButton());
    const close = screen.getByRole('button', { name: 'Close menu' });
    const last = screen.getByRole('button', { name: 'Worksheets' });
    last.focus();
    await user.tab();
    expect(document.activeElement).toBe(close);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(last);
  });

  it('closes with the ✕, Escape, a tap outside and the system Back, and gives focus back to the Menu button', async () => {
    const { user } = home('medium');
    await user.click(menuButton());
    await user.click(screen.getByRole('button', { name: 'Close menu' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(menuButton());

    await user.click(menuButton());
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(menuButton());

    await user.click(menuButton());
    // A tap on the panel itself keeps it open; a tap on the page around it closes it.
    await user.click(panel());
    expect(screen.queryByRole('dialog')).not.toBeNull();
    const layer = document.querySelector('[data-menu-layer]');
    if (!layer) throw new Error('no layer');
    await user.click(layer);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(menuButton());

    await user.click(menuButton());
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a place does what it always did', async () => {
    const { user, onMath } = home('narrow');
    await user.click(menuButton());
    await user.click(screen.getByRole('button', { name: 'Math' }));
    expect(onMath).toHaveBeenCalledTimes(1);
  });

  it('a frame that grows into the column closes the panel and shows the places beside the page', async () => {
    // A stand-in for the browser's size watcher, so the test can say when the frame changed size.
    const watchers: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly callback: () => void) {
          watchers.push(() => this.callback());
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    const { user } = home('narrow');
    await user.click(menuButton());
    expect(panel()).toBeTruthy();
    setKidBandForTests('wide');
    act(() => {
      for (const watcher of watchers) watcher();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Places to go' })).toBeTruthy();
  });
});

describe('home with the menu behind its button', () => {
  it('home shows the plan and no places; Menu then a place goes there', async () => {
    await setUp('K');
    setKidBandForTests('narrow');
    const user = openApp();
    await user.click(await screen.findByRole('button', { name: 'Robin' }));
    expect(await screen.findByRole('list', { name: "Today's plan" })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Places to go' })).toBeNull();
    expect(screen.getByRole('button', { name: /Switch child/ })).toBeTruthy();
    await user.click(menuButton());
    const places = within(panel()).getByRole('group', { name: 'Places to go' });
    for (const name of [/^Math$/, /^Language Arts$/, /^Reasoning$/, /^Garden$/, /^Stickers$/, /^Pairs$/, /^Worksheets$/]) expect(within(places).getByRole('button', { name })).toBeTruthy();
    await user.click(within(places).getByRole('button', { name: 'Stickers' }));
    expect(await screen.findByRole('heading', { name: /Stickers/ })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Menu' })).toBeNull();
  });
});
