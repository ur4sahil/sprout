import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { paperCodeOf } from '../../src/app/paperLayout';
import { dayBars, scoreRows } from '../../src/app/parentData';
import { skillById } from '../../src/content/catalogue';
import { localDay } from '../../src/lib/clock';
import { openRepo } from '../../src/storage/index';
import type { Attempt } from '../../src/storage/schema';
import { newSkillState } from '../../src/storage/schema';
import { standInPdf } from '../helpers/sheetPdf';
import { NOW, openApp, setUp } from './practiceHelpers';

// Small things on the grown-ups' pages that said or did something not quite true (audit, Dec 30, 2026).

const repo = async () => (await openRepo()).repo;
const at = NOW.toISOString();
const answer = (id: string, source: Attempt['source'], ms: number): Attempt => ({ id, childId: 'kid-1', skillId: 'M-K-C4', sessionId: 's-1', level: 1, seed: 1, itemType: 'choice', response: null, source, contentVersion: 1, snapshot: { prompt: 'p', correct: 'c', given: 'g' }, correct: true, hinted: false, ms, scoreBefore: 0, scoreAfter: 10, kind: 'practice', day: localDay(NOW), createdAt: at });

describe('a day with paper on it', () => {
  it('counts the paper questions apart, and its minutes are the ones on screen', async () => {
    const attempts = [answer('a', 'app', 60_000), answer('b', 'paper', 0), answer('c', 'paper', 0)];
    expect(dayBars(attempts, at).at(-1)).toEqual({ day: localDay(NOW), questions: 3, paper: 2, minutes: 1 });
    await setUp('K');
    for (const each of attempts) await (await repo()).addAttempt(each);
    openApp('/parent/dashboard');
    const practice = await screen.findByRole('region', { name: 'Practice' });
    expect(within(practice).getByRole('heading', { name: 'Minutes on screen' })).toBeTruthy();
    expect(practice.querySelector('[data-on-paper]')?.textContent).toBe('1 on screen, 2 on paper.');
    document.body.innerHTML = '';
    const user = openApp('/parent/home');
    await waitFor(() => expect(document.querySelector('[data-home-stat="minutes"]')?.textContent).toBe('1minute on screen'));
    expect(document.querySelector('[data-home-total]')?.textContent).toBe('3 questions, 2 on paper');
    await user.click(screen.getByRole('button', { name: 'Minutes' }));
    expect(document.querySelector('[data-home-total]')?.textContent).toBe('1 minute on screen');
  });
});

describe('a skill the check-in placed the child past', () => {
  it('says so on Scores, until it is answered', async () => {
    const skills = ['M-K-A1', 'M-K-A2'].map((id) => skillById(id)!);
    const placed = { ...newSkillState('kid-1', 'M-K-A1', at), score: 80, bestScore: 80, placedOut: true };
    const answered = { ...placed, skillId: 'M-K-A2', attempts: 3, correct: 3, lastPracticedAt: at };
    expect(scoreRows(skills, [placed, answered], []).map((row) => row.placedPast)).toEqual([true, false]);
    await setUp('K');
    for (const state of [placed, answered]) await (await repo()).saveSkillState(state);
    openApp('/parent/scores');
    const row = (id: string) => document.querySelector(`[data-skill-row="${id}"] [data-stage]`)?.textContent;
    await waitFor(() => expect(row('M-K-A1')).toBe('Placed past (check-in)'));
    expect(row('M-K-A2')).toBe('Proficient');
  });
});

describe('printing', () => {
  it('a sheet that could not be kept is kept again as the same sheet, so photos of the paper made still fit it', async () => {
    const pdf = standInPdf();
    await setUp('1');
    const store = await repo();
    const save = vi.spyOn(store, 'savePrintedSheet').mockRejectedValue(new Error('storage is down'));
    const user = openApp('/parent/worksheet?child=kid-1&skills=M-1-B1&n=4&shift=0&seed=4242');
    await user.click(await screen.findByRole('button', { name: 'Print' }));
    await screen.findByRole('link', { name: /Open PDF/ });
    expect(await screen.findByText(/could not be kept in Printed sheets/)).toBeTruthy();
    expect(await store.listPrintedSheets('kid-1')).toEqual([]);
    save.mockRestore();
    await user.click(screen.getByRole('button', { name: 'Keep it in Printed sheets' }));
    await waitFor(async () => expect(await store.listPrintedSheets('kid-1')).toHaveLength(1));
    const [kept] = await store.listPrintedSheets('kid-1');
    expect(paperCodeOf(kept?.id ?? '')).toBe(pdf.sent[0]?.mark?.sheet);
    await waitFor(() => expect(screen.queryByText(/could not be kept in Printed sheets/)).toBeNull());
  });

  it('a PDF whose link has run out can be made again on the same page, as the same sheet', async () => {
    const pdf = standInPdf(`/api/sheet-pdf/${'a'.repeat(32)}`, `/api/sheet-pdf/${'b'.repeat(32)}`);
    await setUp('1');
    const user = openApp('/parent/worksheet?child=kid-1&skills=M-1-B1&n=4&shift=0&seed=4242');
    await user.click(await screen.findByRole('button', { name: 'Print' }));
    expect((await screen.findByRole('link', { name: /Open PDF/ })).getAttribute('href')).toContain('aaaa');
    await user.click(screen.getByRole('button', { name: 'Make it again' }));
    await waitFor(() => expect(screen.getByRole('link', { name: /Open PDF/ }).getAttribute('href')).toContain('bbbb'));
    expect(pdf.sent[1]).toEqual(pdf.sent[0]);
    expect(await (await repo()).listPrintedSheets('kid-1')).toHaveLength(1);
  });
});

describe('the credits', () => {
  it('name the pictures and the Hindi strokes as their licences ask', async () => {
    await setUp('K');
    openApp('/parent/data');
    const credits = (await screen.findByRole('region', { name: 'Credits' })).textContent ?? '';
    expect(credits).toContain('Fluent Emoji by Microsoft, used under the MIT licence');
    expect(credits).toContain('CC BY-SA 4.0');
    expect(credits).toContain('Khan Academy');
    expect(credits).not.toContain('come with this device');
  });
});
