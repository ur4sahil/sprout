import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import SelectField from '../../src/components/SelectField';

// A choice on a grown-ups page (the overflow fix, Dec 4, 2026): the field is as wide as its card and no wider, an
// option's words are short, and what explains the chosen option is a line under the field.

const OPTIONS = [
  { value: 'pack', label: "This week's pack", hint: "Today's picks and trouble spots." },
  { value: 'picks', label: "Today's picks" },
];

describe('SelectField', () => {
  it('the field is named by its label alone, and the chosen option\'s hint describes it', () => {
    render(<SelectField label="What to practise" value="pack" options={OPTIONS} onValue={() => undefined} />);
    const field = screen.getByRole('combobox', { name: 'What to practise' });
    expect(screen.getByLabelText('What to practise')).toBe(field);
    const hint = document.querySelector('[data-select-hint]');
    expect(hint?.textContent).toBe("Today's picks and trouble spots.");
    expect(field.getAttribute('aria-describedby')).toBe(hint?.id);
    // The hint is not inside the label: it would become part of the field's name.
    expect(hint?.closest('label')).toBeNull();
  });

  it('an option with no hint shows none, unless the field has one of its own', () => {
    const { rerender } = render(<SelectField label="What to practise" value="picks" options={OPTIONS} onValue={() => undefined} />);
    expect(document.querySelector('[data-select-hint]')).toBeNull();
    expect(screen.getByRole('combobox').hasAttribute('aria-describedby')).toBe(false);
    rerender(<SelectField label="What to practise" value="picks" hint="For this sheet only." options={OPTIONS} onValue={() => undefined} />);
    expect(document.querySelector('[data-select-hint]')?.textContent).toBe('For this sheet only.');
  });

  it('options that name a group sit under it, in the order given, and choosing one reports its value', async () => {
    const onValue = vi.fn();
    const options = [
      { value: '', label: 'Choose a skill' },
      { value: 'a', label: 'A.1 Count to 3', group: 'Math Pre-K' },
      { value: 'b', label: 'A.1 Count to 20', group: 'Math Kindergarten' },
      { value: 'c', label: 'A.2 Count to 5', group: 'Math Pre-K' },
    ];
    render(<SelectField label="Add a skill" value="" options={options} onValue={onValue} />);
    const field = screen.getByLabelText('Add a skill');
    expect([...field.children].map((each) => `${each.tagName}:${each.getAttribute('label') ?? each.textContent ?? ''}`)).toEqual(['OPTION:Choose a skill', 'OPTGROUP:Math Pre-K', 'OPTGROUP:Math Kindergarten']);
    expect(within(screen.getByRole('group', { name: 'Math Pre-K' })).getAllByRole('option').map((each) => each.textContent)).toEqual(['A.1 Count to 3', 'A.2 Count to 5']);
    await userEvent.setup().selectOptions(field, 'c');
    expect(onValue).toHaveBeenCalledWith('c');
  });

  it('the field can never be wider than its card', () => {
    const css = readFileSync('src/components/SelectField.module.css', 'utf8');
    const select = /\.field select\s*\{([^}]+)\}/.exec(css)?.[1] ?? '';
    expect(select).toMatch(/width:\s*100%/);
    expect(select).toMatch(/min-width:\s*0/);
    expect(select).toMatch(/max-width:\s*100%/);
  });
});
