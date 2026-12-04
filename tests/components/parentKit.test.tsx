import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import ActionBar from '../../src/components/parent/ActionBar';
import ActionButton from '../../src/components/parent/ActionButton';
import Chip from '../../src/components/parent/Chip';
import FormRow from '../../src/components/parent/FormRow';
import ListRow from '../../src/components/parent/ListRow';
import PageHeader from '../../src/components/parent/PageHeader';
import PageShell from '../../src/components/parent/PageShell';
import SectionCard from '../../src/components/parent/SectionCard';
import Segmented from '../../src/components/parent/Segmented';
import SideItem from '../../src/components/parent/SideItem';
import ParentKit from '../../src/screens/dev/ParentKit';
import { routes } from '../../src/app/routes';

// The grown-ups layout kit (the redesign of Dec 4, 2026): page shell, header, section card, list row, form row
// and the pinned action bar, on five text sizes, with rows of 56 px and buttons and fields of 48.

const KIT = 'src/components/parent';
const styleFiles = readdirSync(KIT).filter((name) => name.endsWith('.module.css'));
const css = (name: string): string => readFileSync(`${KIT}/${name}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = readFileSync('src/styles/tokens.css', 'utf8');
const token = (name: string): string => new RegExp(`${name}:\\s*([^;]+);`).exec(tokens)?.[1]?.trim() ?? '';
const px = (value: string): number => (value.endsWith('rem') ? Number.parseFloat(value) * 16 : Number.parseFloat(value));

describe('the sizes', () => {
  it('five text sizes: 24, 17, 16, 14 and 12', () => {
    expect(['title', 'section', 'body', 'small', 'caption'].map((step) => px(token(`--pa-${step}`)))).toEqual([24, 17, 16, 14, 12]);
  });

  it('a row is 56 px, a button or field 48, and the smallest thing to tap 44', () => {
    expect(px(token('--pa-row'))).toBe(56);
    expect(px(token('--pa-tap'))).toBe(48);
    expect(px(token('--pa-tap-small'))).toBe(44);
    expect(px(token('--pa-side'))).toBe(248);
  });

  it('every text size in the kit is one of the five', () => {
    const others: string[] = [];
    for (const name of styleFiles) {
      for (const match of css(name).matchAll(/font-size:\s*([^;]+);/g)) {
        if (!/^var\(--pa-(title|section|body|small|caption)\)$/.test((match[1] as string).trim())) others.push(`${name}: ${match[1]}`);
      }
    }
    expect(others).toEqual([]);
  });

  it('every space in the kit comes from the spacing scale, and nothing to tap is sized under the smallest tap', () => {
    const odd: string[] = [];
    for (const name of styleFiles) {
      for (const match of css(name).matchAll(/(?:gap|padding[a-z-]*|margin[a-z-]*):\s*([^;]+);/g)) {
        const left = (match[1] as string).replace(/var\(--space-[1-7]\)|env\(safe-area-inset-(top|right|bottom|left)\)|var\(--pa-label\)|calc|auto|[\s()+*-]|\b[01]\b/g, '');
        if (left !== '') odd.push(`${name}: ${match[0]}`);
      }
    }
    expect(odd).toEqual([]);
    expect(css('ActionButton.module.css')).toMatch(/min-height:\s*var\(--pa-tap\)/);
    expect(css('ListRow.module.css')).toMatch(/min-height:\s*var\(--pa-row\)/);
    expect(css('FormRow.module.css')).toMatch(/min-height:\s*var\(--pa-tap\)/);
    expect(css('Segmented.module.css')).toMatch(/min-height:\s*var\(--pa-tap-small\)/);
  });
});

describe('the page shell', () => {
  it('the page never scrolls: one inner column does, and a swipe in it never chains on to the frame', () => {
    const shell = css('PageShell.module.css');
    const scroll = /\.scroll\s*\{([^}]+)\}/.exec(shell)?.[1] ?? '';
    expect(scroll).toMatch(/overflow-y:\s*auto/);
    expect(scroll).toMatch(/overflow-x:\s*hidden/);
    expect(scroll).toMatch(/overscroll-behavior-y:\s*contain/);
    expect(shell).not.toMatch(/\d(vh|vw)\b/);
    // The sidebar is 248 px, and the second column comes at landscape-iPad width.
    expect(shell).toMatch(/\.shell\[data-side\]\s*\{\s*grid-template-columns:\s*var\(--pa-side\) minmax\(0, 1fr\)/);
    expect(shell).toMatch(/@media \(min-width: 64em\)\s*\{\s*\.content\[data-columns='two'\]\s*\{\s*grid-template-columns:/);
  });

  it('the top bar, the action bar and the sidebar carry the safe-area insets', () => {
    expect(css('PageHeader.module.css')).toMatch(/padding:\s*calc\(env\(safe-area-inset-top\) \+/);
    expect(css('ActionBar.module.css')).toMatch(/calc\(env\(safe-area-inset-bottom\) \+ var\(--space-3\)\)/);
    expect(css('PageShell.module.css')).toMatch(/calc\(env\(safe-area-inset-left\) \+/);
  });

  it('draws the header, the scrolling column and the bar inside one main, and a sidebar only when given one', () => {
    const { rerender } = render(
      <PageShell page="demo" header={<PageHeader title="Home" />} bar={<ActionBar summary="2 of 3">{null}</ActionBar>}>
        <p>Inside</p>
      </PageShell>,
    );
    const main = screen.getByRole('main');
    expect(main.getAttribute('data-parent-page')).toBe('demo');
    expect(within(main).getByRole('heading', { level: 1, name: 'Home' })).toBeTruthy();
    expect(main.querySelector('[data-page-scroll]')?.textContent).toBe('Inside');
    expect(within(main).getByRole('status').textContent).toBe('2 of 3');
    expect(screen.queryByRole('navigation')).toBeNull();
    rerender(
      <PageShell side={<SideItem icon="home" label="Home" current onClick={() => undefined} />} header={<PageHeader title="Home" />}>
        <p>Inside</p>
      </PageShell>,
    );
    const side = screen.getByRole('navigation', { name: 'Grown-ups' });
    expect(within(side).getByRole('button', { name: 'Home' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('main').contains(side)).toBe(false);
  });
});

describe('the pieces', () => {
  it('a header has one title, an eyebrow, a way back and at most one button', async () => {
    const back = vi.fn();
    render(<PageHeader eyebrow="Robin" title="Worksheets" back={{ label: 'Back to Home', onClick: back }} action={<ActionButton size="small">Done</ActionButton>} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Worksheets');
    expect(screen.getByText('Robin')).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Back to Home' }));
    expect(back).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('button')).toHaveLength(2);
    // A page's name is never cut short: a long one takes a second line (the browser tests' layout check fails on a clipped h1).
    const title = /\.title\s*\{([^}]+)\}/.exec(css('PageHeader.module.css'))?.[1] ?? '';
    expect(title).not.toMatch(/nowrap|ellipsis/);
  });

  it('a section card is a named region with a heading that shows, and its rows are a list', () => {
    render(
      <SectionCard title="To do for Robin" label="To do" tone="todo" kind="rows" aside={<Chip tone="count">2</Chip>} data-todo="">
        <ListRow title="1 sheet to mark" detail="Today's plan" />
        <ListRow title="1 trouble spot" />
      </SectionCard>,
    );
    const card = screen.getByRole('region', { name: 'To do' });
    expect(card.getAttribute('data-tone')).toBe('todo');
    expect(card.hasAttribute('data-todo')).toBe(true);
    expect(within(card).getByRole('heading', { level: 2 }).textContent).toBe('To do for Robin');
    expect(within(within(card).getByRole('list')).getAllByRole('listitem')).toHaveLength(2);
  });

  it('a row that leads somewhere is one button; a row with its own button is not', async () => {
    const open = vi.fn();
    const mark = vi.fn();
    render(
      <ul>
        <ListRow name="trouble" icon="warn" iconTone="warn" title="1 trouble spot" detail="B.1 Compare groups" onOpen={open} />
        <ListRow name="mark" title="2 sheets to mark" end={<ActionButton onClick={mark}>Mark</ActionButton>} />
      </ul>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /1 trouble spot/ }));
    expect(open).toHaveBeenCalledTimes(1);
    const row = document.querySelector('[data-row="mark"]') as HTMLElement;
    expect(within(row).getAllByRole('button')).toHaveLength(1);
    await user.click(within(row).getByRole('button', { name: 'Mark' }));
    expect(mark).toHaveBeenCalledTimes(1);
    // A row's words are cut short, never wrapped under its button.
    const words = /\.words b,\s*\.words small\s*\{([^}]+)\}/.exec(css('ListRow.module.css'))?.[1] ?? '';
    expect(words).toMatch(/text-overflow:\s*ellipsis/);
    expect(words).toMatch(/white-space:\s*nowrap/);
  });

  it('a form row names its field by the label alone, describes it by the hint, and never lets it be wider than the row', () => {
    render(
      <FormRow label="What to practise" hint="Today's picks and trouble spots.">
        <select value="a" onChange={() => undefined}>
          <option value="a">This week's pack</option>
        </select>
      </FormRow>,
    );
    const field = screen.getByRole('combobox', { name: 'What to practise' });
    expect(document.getElementById(field.getAttribute('aria-describedby') ?? '')?.textContent).toBe("Today's picks and trouble spots.");
    const control = /\.control select,\s*\.control input\s*\{([^}]+)\}/.exec(css('FormRow.module.css'))?.[1] ?? '';
    expect(control).toMatch(/width:\s*100%/);
    expect(control).toMatch(/min-width:\s*0/);
    expect(control).toMatch(/max-width:\s*100%/);
    // Beside the field from tablet width, in a fixed label column.
    expect(css('FormRow.module.css')).toMatch(/@media \(min-width: 48em\)\s*\{\s*\.field\s*\{\s*grid-template-columns:\s*minmax\(0, var\(--pa-label\)\) minmax\(0, 1fr\)/);
  });

  it('a button is quiet unless it is told to be the main one', () => {
    render(
      <>
        <ActionButton>Print again</ActionButton>
        <ActionButton tone="main">Save marks</ActionButton>
      </>,
    );
    expect(screen.getByRole('button', { name: 'Print again' }).getAttribute('data-tone')).toBe('quiet');
    expect(screen.getByRole('button', { name: 'Save marks' }).getAttribute('data-tone')).toBe('main');
  });

  it('a two-way choice shows which side is chosen and reports a tap on the other', async () => {
    const onPick = vi.fn();
    render(<Segmented label="Show" options={[{ id: 'questions', label: 'Questions' }, { id: 'minutes', label: 'Minutes' }]} value="questions" onPick={onPick} />);
    const group = screen.getByRole('group', { name: 'Show' });
    expect(within(group).getByRole('button', { name: 'Questions' }).getAttribute('aria-pressed')).toBe('true');
    await userEvent.setup().click(within(group).getByRole('button', { name: 'Minutes' }));
    expect(onPick).toHaveBeenCalledWith('minutes');
  });
});

describe('the gallery', () => {
  it('draws every piece once, with one filled button on the page', () => {
    render(<ParentKit />);
    expect(screen.getByRole('main').getAttribute('data-parent-page')).toBe('kit');
    for (const name of ['rows', 'form', 'choice', 'type', 'buttons']) expect(document.querySelector(`[data-kit="${name}"]`)).toBeTruthy();
    expect(document.querySelectorAll('button[data-tone="main"]')).toHaveLength(1);
    expect(document.querySelector('[data-action-bar] button[data-tone="main"]')).toBeTruthy();
  });

  it('is a route in a development build only', () => {
    expect(routes.some((route) => route.path === '/dev/parent-kit')).toBe(import.meta.env.DEV);
    const source = readFileSync('src/app/routes.tsx', 'utf8');
    const devOnly = /import\.meta\.env\.DEV\s*\?\s*\[([\s\S]*?)\]\s*:\s*\[\]/.exec(source)?.[1] ?? '';
    expect(devOnly).toContain("'/dev/parent-kit'");
    expect(source.split("'/dev/parent-kit'")).toHaveLength(2);
  });
});
