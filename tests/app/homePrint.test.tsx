import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { KEEP_GOING_QUESTIONS } from '../../src/app/todaysPlan';
import { PASS_MS, hasPass, hasPrintPass } from '../../src/app/pin';
import { setKidBandForTests } from '../../src/components/kidBand';
import { advanceClock, localDay } from '../../src/lib/clock';
import { recentErrors } from '../../src/lib/errorLog';
import { openRepo } from '../../src/storage/index';
import { newSkillState } from '../../src/storage/schema';
import { standInPdf } from '../helpers/sheetPdf';
import { NOW, PIN, openApp, setUp } from './practiceHelpers';

// "Print today's plan" beside Start on the child's home (the owner's choice, Dec 5, 2026): through the grown-ups'
// PIN, straight to the PDF of what is left of today's plan, and back to the child's home.

const repo = async () => (await openRepo()).repo;
type User = ReturnType<typeof userEvent.setup>;

async function toHome(user: User): Promise<void> {
  await user.click(await screen.findByRole('button', { name: 'Robin' }));
  await screen.findByRole('list', { name: "Today's plan" });
}

const printButton = (): HTMLElement => screen.getByRole('button', { name: "Print today's plan" });

async function typePin(user: User): Promise<void> {
  for (const digit of PIN) {
    await waitFor(() => expect((screen.getByRole('button', { name: digit }) as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByRole('button', { name: digit }));
  }
}

describe("Print today's plan on the child's home", () => {
  for (const band of [null, 'narrow'] as const) {
    it(`stands beside Start in one row (${band ?? 'column'} menu)`, async () => {
      await setUp('K');
      setKidBandForTests(band);
      const user = openApp();
      await toHome(user);
      const start = document.querySelector('[data-start-plan]');
      const print = printButton();
      expect(print.hasAttribute('data-print-plan')).toBe(true);
      expect(print.querySelector('[data-icon="printer"]')).not.toBeNull();
      expect(print.parentElement).toBe(start?.parentElement);
    });
  }

  it('is in the list view too, and not shown once the plan is done', async () => {
    const child = await setUp('K', { planPractice: ['math'], planNew: false, planMixed: false, homeView: 'list' });
    let user = openApp();
    await toHome(user);
    expect(printButton()).toBeTruthy();
    const store = await repo();
    const at = NOW.toISOString();
    await store.saveSkillState({ ...newSkillState(child.id, 'M-K-C4', at), attempts: KEEP_GOING_QUESTIONS, correct: KEEP_GOING_QUESTIONS, score: 60, lastPracticedAt: at });
    for (let i = 0; i < KEEP_GOING_QUESTIONS; i += 1) {
      await store.addAttempt({ id: `t-${i}`, childId: child.id, skillId: 'M-K-C4', sessionId: 's-1', level: 1, seed: i, itemType: 'choice', response: { index: 0 }, source: 'app', contentVersion: 1, snapshot: { prompt: 'p', correct: 'c', given: 'g' }, correct: true, hinted: false, ms: 1000, scoreBefore: 0, scoreAfter: 10, kind: 'practice', day: localDay(NOW), createdAt: at });
    }
    cleanup();
    user = openApp();
    await toHome(user);
    expect(await screen.findByText('Plan done!')).toBeTruthy();
    expect(screen.queryByRole('button', { name: "Print today's plan" })).toBeNull();
  });

  it('asks for the PIN first, then makes the PDF of today’s plan by itself; Back goes to the child’s home', async () => {
    const pdf = standInPdf();
    const child = await setUp('K', {}, { gate: 'closed' });
    const user = openApp();
    await toHome(user);
    await user.click(printButton());
    expect(await screen.findByRole('heading', { name: 'Grown-ups only' })).toBeTruthy();
    await typePin(user);
    // Today's plan sheet, kept once, and its PDF made with no tap on Print.
    expect(await screen.findByRole('link', { name: /Open PDF/ })).toBeTruthy();
    expect(pdf.sent).toHaveLength(1);
    const sheets = await (await repo()).listPrintedSheets(child.id);
    expect(sheets).toHaveLength(1);
    expect(sheets[0]?.request.sections?.length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('list', { name: "Today's plan" })).toBeTruthy();
    // Pressed again in the same visit: no PIN, the same sheet (one plan sheet a day), a PDF straight away.
    await user.click(printButton());
    expect(await screen.findByRole('link', { name: /Open PDF/ })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Grown-ups only' })).toBeNull();
    expect(pdf.sent).toHaveLength(2);
    expect(await (await repo()).listPrintedSheets(child.id)).toHaveLength(1);
    expect(recentErrors()).toEqual([]);
    // Printing again is all that is left open: the child holding the iPad now is asked for the PIN everywhere else.
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await screen.findByRole('list', { name: "Today's plan" });
    expect(hasPass()).toBe(false);
    expect(hasPrintPass()).toBe(true);
    // And that ends when the ten minutes would have.
    advanceClock(PASS_MS + 1);
    await user.click(printButton());
    expect(await screen.findByRole('heading', { name: 'Grown-ups only' })).toBeTruthy();
  });

  it('Cancel on the PIN goes back to the child’s home, and a PDF that fails can be tried again', async () => {
    standInPdf('busy', '/api/sheet-pdf/' + 'b'.repeat(32));
    await setUp('K', {}, { gate: 'closed' });
    const user = openApp();
    await toHome(user);
    await user.click(printButton());
    await screen.findByRole('heading', { name: 'Grown-ups only' });
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('list', { name: "Today's plan" })).toBeTruthy();
    await user.click(printButton());
    await typePin(user);
    await user.click(await screen.findByRole('button', { name: /Try again/ }));
    expect(await screen.findByRole('link', { name: /Open PDF/ })).toBeTruthy();
  });
});
