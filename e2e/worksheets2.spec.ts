import { expect, signUp, test, typePin } from './support/fixtures';
import { addChild } from './support/kid';
import { checkScreen } from './support/layout';
import { hasSidebar, openParentPage, openPlace, sidebar } from './support/parent';
import { countPrints, earlierSheets, giveHistory, openHome, openWorksheets, pastStickers, printClipping, printOnDevice, printsSoFar } from './support/sheets';
import { openMenu } from './support/menu';

// Worksheets as overhauled in plan section 21: W2 (they live in each child's own menu, Print today's plan, printed
// sheets), W1 and W4 (what a sheet holds, read-aloud scripts), W3 (marking) and W5 (paper practice).

test.describe('worksheets, overhauled', () => {
  test('Worksheets is in the child\'s own menu behind the PIN, in both home views', async ({ page }) => {
    test.setTimeout(180_000);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    // A fresh launch: the pass a grown-up had from choosing the PIN is gone.
    await page.reload();
    await openHome(page, 'Robin');
    await expect(page.locator('[data-home-view="cards"]')).toBeVisible();
    const item = (await openMenu(page)).getByRole('button', { name: 'Worksheets' });
    await expect(item).toBeVisible();
    await item.click();
    // The PIN first. A wrong one opens nothing, and Cancel goes back to this child's home.
    await expect(page.getByRole('heading', { name: 'Grown-ups only' })).toBeVisible();
    await expect(page.getByRole('button', { name: '1', exact: true })).toBeVisible();
    await typePin(page, '9999');
    await expect(page.getByRole('alert')).toHaveText('That PIN is not right.');
    await expect(page.locator('[data-parent-page]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('list', { name: "Today's plan" })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Robin' })).toBeVisible();

    expect(await openWorksheets(page, 'Robin')).toBe(true);
    // This child's page only: no tabs for the other grown-up pages, none for other children.
    await expect(page.getByRole('tab')).toHaveCount(0);
    await expect(page.getByRole('region', { name: "Today's plan on paper" }).getByRole('button', { name: /Print today's plan/ })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Paper practice' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Printed sheets' })).toContainText('No sheets printed yet.');
    await expect(page.getByRole('region', { name: 'Mark a sheet' }).locator('[data-nothing-to-mark]')).toBeVisible();
    await checkScreen(page, 'worksheets for a child', 44);
    // Done goes back to the child's home, not to the start screen.
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('list', { name: "Today's plan" })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Robin' })).toBeVisible();

    // Home as a list has the same item.
    await page.getByRole('button', { name: /Switch child/ }).click();
    await page.getByRole('button', { name: 'Grown-ups' }).click();
    await openParentPage(page, 'Settings');
    await page.getByLabel('Home shows').selectOption('list');
    await expect(page.getByRole('status')).toHaveText('Saved.');
    // Worksheets is also one of the grown-ups' jobs (the redesign, plan section 23), never a tab. Through that door
    // the page keeps the grown-ups' menu, and Done leaves Grown-ups for the start screen, not a child's home.
    await expect(page.getByRole('tab', { name: 'Worksheets' })).toHaveCount(0);
    await openPlace(page, 'Worksheets');
    await expect(page.getByRole('heading', { name: 'Worksheets for Robin' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Make a worksheet' })).toBeVisible();
    if (hasSidebar(page)) await expect(sidebar(page).getByRole('button', { name: /^Worksheets/ })).toHaveAttribute('aria-current', 'page');
    else await expect(page.getByRole('button', { name: 'Back to Home' })).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('button', { name: 'Robin', exact: true })).toBeVisible();
    await expect(page.getByRole('list', { name: "Today's plan" })).toHaveCount(0);
    await openHome(page, 'Robin');
    await expect(page.locator('[data-home-view="list"]')).toBeVisible();
    // Done closed the gate (Dec 30, 2026), so a child handed the iPad is asked for the PIN.
    expect(await openWorksheets(page, 'Robin')).toBe(true);
  });

  test("Print today's plan makes one sheet with a heading for each part, kept in Printed sheets; marking it counts and ticks the plan", async ({ page }) => {
    test.setTimeout(300_000);
    await countPrints(page);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    // A child who has used the app before today: a skill in progress in each of four topics.
    await giveHistory(page, ['M-K-C1', 'M-K-B1', 'E-K-B4', 'R-A1']);
    await openHome(page, 'Robin');
    // What today's plan holds: every part that can be done today goes on the sheet (a locked Mixed bag cannot).
    const plan = page.getByRole('list', { name: "Today's plan" });
    const parts = await plan.locator('[data-plan-part]:not([data-locked])').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-plan-part') ?? ''));
    expect(parts).toEqual(['keepGoing', 'keepGoing', 'keepGoing', 'new', 'mixed']);
    await expect(plan.locator('[data-plan-part][data-done]')).toHaveCount(0);

    await openWorksheets(page, 'Robin');
    await page.getByRole('button', { name: /Print today's plan/ }).click();
    const sheet = page.getByRole('article', { name: 'Worksheet' });
    await expect(sheet.locator('li[data-question]').first()).toBeVisible();
    // One heading where each part starts, in plan order. The practice parts share one heading kind each.
    const headings = await sheet.locator('h2[data-sheet-part]').evaluateAll((all) => all.map((each) => ({ kind: each.getAttribute('data-sheet-part') ?? '', words: each.textContent ?? '' })));
    expect(headings.length).toBe(parts.length);
    expect(headings.map((each) => each.kind)).toEqual(parts.map((kind) => (kind === 'keepGoing' ? 'practice' : kind)));
    for (const heading of headings) expect(heading.words.trim().length).toBeGreaterThan(0);
    expect(new Set(headings.map((each) => each.words)).size).toBe(headings.length);
    // A part is one skill's section, or several (the Mixed bag is dealt over its topics).
    const sections = await sheet.locator('[data-sheet-section]').count();
    expect(sections).toBeGreaterThanOrEqual(parts.length);
    // Nothing has been printed, and the sheet is already kept.
    expect(await printsSoFar(page)).toBe(0);
    const seed = await sheet.getAttribute('data-sheet-seed');
    await page.getByRole('button', { name: /Back/ }).click();
    // The sheet waits to be marked: the page's first button opens it. The list of sheets is closed until asked for.
    await expect(page.getByRole('region', { name: 'Mark a sheet' }).getByRole('button', { name: /Mark a finished sheet/ })).toBeVisible();
    const row = await earlierSheets(page);
    await expect(row).toHaveCount(1);
    // One plan sheet a day: pressed again while the plan is the same, Print today's plan opens the sheet already
    // kept, with the same number on it, and keeps no second one.
    await page.getByRole('button', { name: /Print today's plan/ }).click();
    await expect(sheet.locator('li[data-question]').first()).toBeVisible();
    expect(await sheet.getAttribute('data-sheet-seed')).toBe(seed);
    await page.getByRole('button', { name: /Back/ }).click();
    await earlierSheets(page);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Today's plan");
    await expect(row).toContainText(`sheet ${seed}`);
    await expect(row.locator('[data-sheet-score]')).toContainText('Not marked yet');

    // Marking: every counted question starts as right. Two are switched to wrong.
    await row.getByRole('button', { name: 'Mark', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Mark a sheet' })).toBeVisible();
    const marking = page.getByRole('region', { name: 'Marking' });
    await expect(marking.getByRole('switch').first()).toBeVisible();
    const counted = await marking.locator('[data-mark-question]:not([data-together])').count();
    const together = await marking.locator('[data-mark-question][data-together]').count();
    expect(together).toBe(sections);
    expect(counted).toBeGreaterThanOrEqual(20);
    await expect(marking.locator('[data-mark-question][data-together]').first()).toContainText('Done together: not counted.');
    // Each counted question has two switches: it was wrong, and it is not marked (left out, to mark later).
    await expect(marking.getByRole('switch', { name: /was wrong$/ })).toHaveCount(counted);
    await expect(marking.getByRole('switch', { name: /not marked$/ })).toHaveCount(counted);
    const numbers = await marking.locator('[data-mark-question]:not([data-together])').evaluateAll((rows) => rows.map((each) => Number(each.getAttribute('data-mark-question'))));
    const wrong = [numbers[1] as number, numbers[numbers.length - 1] as number];
    for (const n of wrong) await marking.getByRole('switch', { name: `${n} was wrong`, exact: true }).click();
    await page.getByRole('button', { name: /Save marks/ }).click();
    await expect(marking.getByRole('status')).toContainText(`Marked: ${counted - 2} of ${counted} right.`);
    // Marked once: the switches are locked and there is no Save.
    await expect(page.getByRole('button', { name: /Save marks/ })).toHaveCount(0);
    for (const toggle of await marking.getByRole('switch').all()) await expect(toggle).toBeDisabled();
    await expect(page.locator('[data-photo-marking]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Done' }).click();
    await earlierSheets(page);
    await expect(row.locator('[data-sheet-score]')).toContainText(`Marked: ${counted - 2} of ${counted}`);
    await expect(row).toHaveAttribute('data-marked', '');
    // Its link says Marked, and opens the same locked page.
    await expect(row.getByRole('button', { name: 'Mark', exact: true })).toHaveCount(0);
    await row.getByRole('button', { name: 'Marked', exact: true }).click();
    await expect(marking.getByRole('status')).toContainText(`Marked: ${counted - 2} of ${counted} right.`);
    await expect(page.getByRole('button', { name: /Save marks/ })).toHaveCount(0);
    await expect(marking.getByRole('switch', { name: `${wrong[0]} was wrong`, exact: true })).toBeChecked();
    await expect(marking.getByRole('switch', { name: `${wrong[0]} was wrong`, exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Done' }).click();

    // The child's home: every part that was on the sheet is ticked.
    await page.getByRole('button', { name: 'Done' }).click();
    // The paper answers earned stickers, as answers in the app do.
    await pastStickers(page);
    const after = page.getByRole('list', { name: "Today's plan" });
    await expect(after).toBeVisible();
    await expect(after.locator('[data-plan-part]:not([data-locked])[data-done]')).toHaveCount(parts.length);
    await expect(after.locator('[data-plan-part]:not([data-locked]):not([data-done])')).toHaveCount(0);

    // The question log says where each answer came from, and the scores have moved.
    await page.getByRole('button', { name: /Switch child/ }).click();
    await page.getByRole('button', { name: 'Grown-ups' }).click();
    await openParentPage(page, 'Question log');
    const answers = page.getByRole('region', { name: 'Answers' });
    await expect(answers.locator('[data-log-row]').first()).toBeVisible();
    const rows = await answers.locator('[data-log-row]').count();
    expect(rows).toBeGreaterThan(0);
    await expect(answers.locator('[data-log-row] [data-paper]')).toHaveCount(rows);
    await expect(answers.locator('[data-paper]').first()).toHaveText(/on paper/);
    // Every paper answer, and the four answers the child had from before today.
    await expect(answers.locator('[data-log-count]')).toHaveText(`${counted + 4} answers`);
    await openParentPage(page, 'Scores');
    await expect(page.locator('[data-skill-row] [data-cell="score"]').filter({ hasText: /^[1-9]\d*$/ }).first()).toBeVisible();
    const practised = await page.locator('[data-skill-row] [data-cell="score"]').filter({ hasText: /^[1-9]\d*$/ }).count();
    expect(practised).toBeGreaterThanOrEqual(parts.length - 1);
  });

  test("a brand-new kindergartner's whole plan, printed and marked on the first day: every part is ticked, none has moved, the goal is full and the bag reads its printed size", async ({ page }) => {
    test.setTimeout(300_000);
    await countPrints(page);
    await signUp(page);
    // No history: every skill on the sheet is first answered today, by the marks.
    await addChild(page, 'Robin', 'Kindergarten');
    await openHome(page, 'Robin');
    const plan = page.getByRole('list', { name: "Today's plan" });
    const rows = (list: typeof plan) => list.locator('[data-plan-part]').evaluateAll((all) => all.map((row) => `${row.getAttribute('data-plan-part') ?? ''}:${row.getAttribute('data-skill') ?? ''}`));
    const before = await rows(plan);
    expect(before.map((row) => row.split(':')[0])).toEqual(['keepGoing', 'keepGoing', 'keepGoing', 'new', 'mixed']);
    await expect(plan.locator('[data-plan-part][data-done]')).toHaveCount(0);
    await expect(plan.locator('[data-plan-part][data-locked]')).toHaveCount(0);

    await openWorksheets(page, 'Robin');
    await page.getByRole('button', { name: /Print today's plan/ }).click();
    const sheet = page.getByRole('article', { name: 'Worksheet' });
    await expect(sheet.locator('li[data-question]').first()).toBeVisible();
    await page.getByRole('button', { name: /Back/ }).click();
    const row = await earlierSheets(page);
    await expect(row).toHaveCount(1);

    // Printed and not yet marked: nothing is ticked and nothing has moved.
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(plan).toBeVisible();
    expect(await rows(plan)).toEqual(before);
    await expect(plan.locator('[data-plan-part][data-done]')).toHaveCount(0);
    const bagBefore = (await plan.locator('[data-plan-part="mixed"] button[aria-label^="Mixed bag"]').getAttribute('aria-label')) ?? '';
    const size = Number(/ 0 of (\d+)/.exec(bagBefore)?.[1] ?? '0');
    expect(size).toBeGreaterThanOrEqual(2);

    // Every question marked; one is wrong, and a wrong answer is still an answer.
    await openWorksheets(page, 'Robin');
    await earlierSheets(page);
    await row.getByRole('button', { name: 'Mark', exact: true }).click();
    const marking = page.getByRole('region', { name: 'Marking' });
    await expect(marking.getByRole('switch').first()).toBeVisible();
    const counted = await marking.locator('[data-mark-question]:not([data-together])').count();
    // A sheet never repeats a question, so a skill with few different questions prints fewer than its part asks
    // for: this plan is 10 + 10 + 10 + 5 and the bag, and the sheet holds fewer.
    expect(counted).toBeLessThan(35 + size);
    await marking.getByRole('switch', { name: /was wrong$/ }).nth(1).click();
    await page.getByRole('button', { name: /Save marks/ }).click();
    await expect(marking.getByRole('status')).toContainText(`Marked: ${counted - 1} of ${counted} right.`);
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'Done' }).click();
    await pastStickers(page);

    // The child's home: the same parts on the same skills, every one ticked, the day's goal full.
    const after = page.getByRole('list', { name: "Today's plan" });
    await expect(after).toBeVisible();
    await expect(after.locator('[data-plan-part][data-done]')).toHaveCount(before.length);
    expect(await rows(after)).toEqual(before);
    await expect(page.getByRole('button', { name: /^Your garden\. Open it\. 35 of 35 questions today\.$/ })).toBeVisible();
    // The Mixed bag is still the size it was printed at, though the marks put more topics in progress.
    await expect(after.locator('[data-plan-part="mixed"] button[aria-label^="Mixed bag"]')).toHaveAttribute('aria-label', new RegExp(` ${size} of ${size}\\. Done$`));
  });

  test('a made sheet has Watch me, Try with me and Your turn, a number by every question, one grown-up note and a read-aloud script; on paper nothing is cut off', async ({ page }) => {
    test.setTimeout(240_000);
    await countPrints(page);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    await openHome(page, 'Robin');
    await openWorksheets(page, 'Robin');
    const form = page.getByRole('region', { name: 'Make a worksheet' });
    await form.getByLabel('What to practise').selectOption('choose');
    await form.getByRole('switch', { name: 'C.4 Add to 10' }).click();
    // A skill answered by listening: its words are for the grown-up to read aloud.
    await form.getByLabel('Subject and grade').selectOption({ label: 'Language Arts, Kindergarten' });
    await form.getByRole('switch', { name: 'B.1 First letter of a word' }).click();
    await expect(form.locator('[data-sheet-skills]')).toHaveAttribute('data-sheet-skills', '2');
    await form.getByRole('button', { name: /Make the worksheet/ }).click();

    const sheet = page.getByRole('article', { name: 'Worksheet' });
    await expect(sheet.locator('li[data-question]').first()).toBeVisible();
    await expect(sheet.locator('[data-sheet-section]')).toHaveCount(2);
    // Each skill: Watch me (never a question), Try with me (the first numbered question), then Your turn.
    for (const id of ['M-K-C4', 'E-K-B1']) {
      const section = sheet.locator(`[data-sheet-section="${id}"]`);
      await expect(section.locator('[data-watch-me]')).toHaveCount(1);
      await expect(section.locator('[data-watch-me] li[data-question]')).toHaveCount(0);
      await expect(section.locator('[data-together]')).toContainText('Try with me');
      await expect(section.locator('[data-together] li[data-question]')).toHaveCount(1);
      await expect(section.getByText('Your turn', { exact: true })).toBeVisible();
      await expect(section.locator('li[data-question]')).toHaveCount(6);
    }
    // 10 to answer and one to do together for each skill, numbered 1 to 12 with the number printed beside each.
    const numbered = await sheet.locator('li[data-question]').evaluateAll((all) => all.map((each) => ({ number: each.getAttribute('data-question') ?? '', beside: each.querySelector(':scope > span[aria-hidden="true"]')?.textContent?.trim() ?? '', shown: (each.querySelector(':scope > span[aria-hidden="true"]')?.getBoundingClientRect().width ?? 0) > 0 })));
    expect(numbered.map((each) => each.number)).toEqual(Array.from({ length: 12 }, (_, i) => String(i + 1)));
    for (const each of numbered) {
      expect(each.beside, `question ${each.number} has its number beside it`).toBe(each.number);
      expect(each.shown, `question ${each.number}'s number is drawn`).toBe(true);
    }
    // One note for the grown-up on a kindergarten sheet, which also says where the read-aloud words are.
    await expect(sheet.locator('[data-grown-up]')).toHaveCount(1);
    await expect(sheet.locator('[data-grown-up]')).toContainText('Grown-up: read each question aloud.');
    await expect(sheet.locator('[data-read-aloud-note]')).toContainText('say the words written with it');
    // A listening question shows the ear, with the grown-up's words printed beside it.
    const listening = sheet.locator('[data-sheet-section="E-K-B1"] li[data-question]');
    await expect(listening.locator('[data-read-aloud]')).toHaveCount(6);
    await expect(listening.locator('[data-how="listen"]').first()).toBeVisible();
    const key = page.getByRole('article', { name: 'Answer key' });
    const scripts = listening.locator('[data-script]');
    await expect(scripts).toHaveCount(6);
    for (const script of await scripts.all()) await expect(script).toHaveText(/^Grown-up, say: “.{8,}”$/);
    await expect(key.locator('[data-script]')).toHaveCount(0);
    await expect(key.locator('[data-answer]')).toHaveCount(12);
    await checkScreen(page, 'a made worksheet', 44);

    // Print keeps the sheet; with no PDF maker, the device prints it.
    await printOnDevice(page);
    await expect.poll(() => printsSoFar(page)).toBe(1);

    // On paper: no buttons, and the whole sheet, however many pages it runs to.
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeHidden();
    await expect(page.getByRole('button', { name: /Back/ })).toBeHidden();
    await expect(sheet).toBeVisible();
    const size = page.viewportSize();
    const box = await sheet.boundingBox();
    expect(box?.height ?? 0, 'the sheet is longer than one screen').toBeGreaterThan(size?.height ?? 0);
    expect(await printClipping(page, 'article[aria-label="Worksheet"]')).toEqual([]);
    expect(await printClipping(page, 'article[aria-label="Answer key"]')).toEqual([]);
    // The last question can be reached: scrolled to, it is on the page.
    const last = sheet.locator('li[data-question]').last();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    await page.emulateMedia({ media: 'screen' });

    // Back on the worksheets page the printed sheet is kept, not marked yet.
    await page.getByRole('button', { name: /Back/ }).click();
    const row = await earlierSheets(page);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Worksheet');
    await expect(row.locator('[data-sheet-score]')).toContainText('Not marked yet');
    // Print again opens the very same sheet.
    await row.getByRole('button', { name: 'Print again' }).click();
    await expect(page.getByRole('article', { name: 'Worksheet' }).locator('li[data-question]')).toHaveCount(12);
    await page.getByRole('button', { name: /Back/ }).click();
    await earlierSheets(page);
    // Its marking page fits, with a switch for each counted question.
    await row.getByRole('button', { name: 'Mark', exact: true }).click();
    const marking = page.getByRole('region', { name: 'Marking' });
    await expect(marking.getByRole('switch', { name: /was wrong$/ })).toHaveCount(10);
    await expect(marking.getByRole('button', { name: /Mark from a photo/ })).toBeVisible();
    await checkScreen(page, 'marking a sheet', 44);
  });

  test('the print choices: switched off, the answer key and the Watch me boxes stay off the paper, the read-aloud scripts stay, no question changes, and the choice is remembered', async ({ page }) => {
    test.setTimeout(240_000);
    await countPrints(page);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    await openHome(page, 'Robin');
    await openWorksheets(page, 'Robin');
    const form = page.getByRole('region', { name: 'Make a worksheet' });
    const make = async (listening: boolean): Promise<void> => {
      await form.getByLabel('What to practise').selectOption('choose');
      await form.getByRole('switch', { name: 'C.4 Add to 10' }).click();
      if (listening) {
        await form.getByLabel('Subject and grade').selectOption({ label: 'Language Arts, Kindergarten' });
        await form.getByRole('switch', { name: 'B.1 First letter of a word' }).click();
      }
      await form.getByRole('button', { name: /Make the worksheet/ }).click();
      await expect(page.getByRole('article', { name: 'Worksheet' }).locator('li[data-question]').first()).toBeVisible();
    };
    await make(true);
    const sheet = page.getByRole('article', { name: 'Worksheet' });
    const key = page.getByRole('article', { name: 'Answer key' });
    const keySwitch = page.getByRole('switch', { name: 'Answer key' });
    const examplesSwitch = page.getByRole('switch', { name: /Worked examples/ });
    // What the sheet holds, whatever is printed: every question as drawn, and every line of the key.
    const held = async () => ({
      questions: await sheet.locator('li[data-question]').evaluateAll((all) => all.map((each) => `${each.getAttribute('data-question') ?? ''}|${each.textContent ?? ''}|${each.querySelectorAll('[data-visual], svg').length}`)),
      // By its attribute: a role locator skips an article hidden on paper.
      answers: await page.locator('[data-answer-key] li[data-answer]').evaluateAll((all) => all.map((each) => each.textContent ?? '')),
    });
    const shown = (selector: string): Promise<number> => page.locator(selector).evaluateAll((all) => all.filter((each) => (each as HTMLElement).getClientRects().length > 0).length);

    // Both are on to begin with, and on paper everything prints: the key's answers in three columns.
    await expect(keySwitch).toBeChecked();
    await expect(examplesSwitch).toBeChecked();
    const before = await held();
    expect(before.questions).toHaveLength(12);
    expect(before.answers).toHaveLength(12);
    await checkScreen(page, 'a made worksheet with its print choices', 44);
    await page.emulateMedia({ media: 'print' });
    await expect(keySwitch).toBeHidden();
    expect(await shown('[data-watch-me]')).toBe(2);
    expect(await shown('[data-answer-key] li[data-answer]')).toBe(12);
    expect(await shown('article[aria-label="Worksheet"] li[data-question] [data-script]')).toBe(6);
    await expect(key.getByRole('heading', { name: 'Answer key' })).toBeVisible();
    const columns = await key.locator('li[data-answer]').evaluateAll((all) => new Set(all.map((each) => Math.round(each.getBoundingClientRect().left))).size);
    // Three columns on paper from every device: the sheet is laid out at the paper's width, not the screen's.
    expect(columns, 'the answers are in three columns').toBe(3);
    await page.emulateMedia({ media: 'screen' });

    // Switched off: on the screen nothing goes, on paper the Watch me boxes and the answers do.
    await keySwitch.click();
    await examplesSwitch.click();
    await expect(keySwitch).not.toBeChecked();
    await expect(examplesSwitch).not.toBeChecked();
    expect(await shown('[data-watch-me]')).toBe(2);
    expect(await shown('[data-answer-key] li[data-answer]')).toBe(12);
    await expect(sheet.locator('[data-read-aloud-note]')).toContainText('say the words written with it');
    await page.emulateMedia({ media: 'print' });
    expect(await shown('[data-watch-me]')).toBe(0);
    expect(await shown('[data-together]')).toBe(2);
    expect(await shown('article[aria-label="Worksheet"] li[data-question]')).toBe(12);
    expect(await shown('[data-answer-key] li[data-answer]')).toBe(0);
    await expect(key.getByRole('heading', { name: 'Answer key' })).toBeHidden();
    // The words a grown-up must read aloud are with their questions, so they still print.
    expect(await shown('article[aria-label="Worksheet"] li[data-question] [data-script]')).toBe(6);
    expect(await printClipping(page, 'article[aria-label="Worksheet"]')).toEqual([]);
    // The sheet itself is the same: the same questions with the same numbers, and the same key behind it.
    expect(await held()).toEqual(before);
    await page.emulateMedia({ media: 'screen' });

    // Print keeps the sheet as always; opened again, the same sheet comes back and the choice is remembered.
    await printOnDevice(page);
    await expect.poll(() => printsSoFar(page)).toBe(1);
    await page.getByRole('button', { name: /Back/ }).click();
    const row = await earlierSheets(page);
    await expect(row).toHaveCount(1);
    await row.getByRole('button', { name: 'Print again' }).click();
    await expect(sheet.locator('li[data-question]')).toHaveCount(12);
    await expect(keySwitch).not.toBeChecked();
    await expect(examplesSwitch).not.toBeChecked();
    expect(await held()).toEqual(before);
    await page.getByRole('button', { name: /Back/ }).click();
    await earlierSheets(page);
    // Marking is the same: a switch for each counted question.
    await row.getByRole('button', { name: 'Mark', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Marking' }).getByRole('switch', { name: /was wrong$/ })).toHaveCount(10);
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(form).toBeVisible();

    // A sheet with nothing to read aloud: with the key off its key page does not print at all.
    await make(false);
    await expect(keySwitch).not.toBeChecked();
    await expect(key.locator('li[data-answer]')).toHaveCount(11);
    await page.emulateMedia({ media: 'print' });
    await expect(key).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
    await expect(key).toBeVisible();
    // Switched back on, both print again.
    await keySwitch.click();
    await examplesSwitch.click();
    await page.emulateMedia({ media: 'print' });
    expect(await shown('[data-watch-me]')).toBe(1);
    expect(await shown('[data-answer-key] li[data-answer]')).toBe(11);
  });

  // Every kind of paper practice offered for a kindergartner (kindsFor('K') in src/app/paperPractice.ts), in order.
  const KINDS: [string, string][] = [
    ['traceLetters', 'Trace letters'],
    ['traceNumbers', 'Trace numbers'],
    ['writeNumbers', 'Write numbers'],
    ['sightWords', 'Sight words'],
    ['colourByNumber', 'Colour by number'],
    ['cutAndGlue', 'Cut and glue'],
    ['traceHindiLetters', 'Trace Hindi letters'],
    ['traceHindiNumbers', 'Trace Hindi numbers'],
  ];

  test('paper practice: every kind offered for a kindergartner opens its sheet, and each fits', async ({ page }) => {
    test.setTimeout(300_000);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    await openHome(page, 'Robin');
    await openWorksheets(page, 'Robin');
    const chooser = page.getByRole('region', { name: 'Paper practice' });
    const offered = await chooser.getByLabel('Kind of sheet').locator('option').evaluateAll((all) => all.map((each) => [(each as HTMLOptionElement).value, each.textContent ?? '']));
    expect(offered).toEqual(KINDS);
    for (const [kind, name] of KINDS) {
      await chooser.getByLabel('Kind of sheet').selectOption(kind);
      await chooser.getByRole('button', { name: /Make the practice sheet/ }).click();
      const sheet = page.getByRole('article', { name: 'Practice sheet' });
      await expect(sheet).toHaveAttribute('data-practice-kind', kind);
      await expect(sheet.getByRole('heading', { level: 1 })).toHaveText(name);
      await expect(sheet).toContainText('Robin');
      await expect(sheet.locator('[data-grown-up]')).toHaveCount(1);
      // Something to do is drawn on it: the app's own strokes, pictures or boxes, never an empty page.
      expect(await sheet.locator('svg, img').count(), `${name} draws something`).toBeGreaterThan(0);
      await checkScreen(page, `paper practice: ${name}`, 44);
      const spill = await sheet.evaluate((el) => [...el.querySelectorAll('svg, img')].filter((each) => each.getBoundingClientRect().right > el.getBoundingClientRect().right + 1 || each.getBoundingClientRect().left < el.getBoundingClientRect().left - 1).length);
      expect(spill, `${name}: a drawing runs off the sheet`).toBe(0);
      if (kind.startsWith('traceHindi')) {
        // Hindi tracing: a headline and a base line, and the note about the line on top for a letter.
        if (kind === 'traceHindiLetters') await expect(sheet).toContainText('The line on top comes last.');
      }
      await page.emulateMedia({ media: 'print' });
      await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeHidden();
      expect(await printClipping(page, 'article[aria-label="Practice sheet"]')).toEqual([]);
      await page.emulateMedia({ media: 'screen' });
      await page.getByRole('button', { name: /Back/ }).click();
      await expect(page.getByRole('heading', { name: 'Worksheets for Robin' })).toBeVisible();
      await expect(chooser).toBeVisible();
    }
  });

  test('Undo marking: a marked sheet asks first, then goes back to not marked with its answers gone from the child\'s record, and can be marked again', async ({ page }) => {
    test.setTimeout(300_000);
    await countPrints(page);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten');
    // Through the grown-ups' own Worksheets, so the record can be read on the pages beside it.
    await page.getByRole('button', { name: 'Grown-ups' }).click();
    await openPlace(page, 'Worksheets');
    await expect(page.getByRole('heading', { name: 'Worksheets for Robin' })).toBeVisible();
    const form = page.getByRole('region', { name: 'Make a worksheet' });
    await form.getByLabel('What to practise').selectOption('choose');
    await form.getByRole('switch', { name: 'C.4 Add to 10' }).click();
    await form.getByRole('button', { name: /Make the worksheet/ }).click();
    await expect(page.getByRole('article', { name: 'Worksheet' }).locator('li[data-question]')).toHaveCount(11);
    await printOnDevice(page);
    await page.getByRole('button', { name: /Back/ }).click();
    const row = await earlierSheets(page);
    await expect(row).toHaveCount(1);
    // A sheet not marked has nothing to undo.
    await expect(row.getByRole('button', { name: 'Undo marking' })).toHaveCount(0);
    await row.getByRole('button', { name: 'Mark', exact: true }).click();
    const marking = page.getByRole('region', { name: 'Marking' });
    await expect(marking.getByRole('switch', { name: /was wrong$/ })).toHaveCount(10);
    await expect(page.getByRole('button', { name: /Undo marking/ })).toHaveCount(0);

    // Marked by tapping, two wrong: 8 of 10.
    const numbers = await marking.locator('[data-mark-question]:not([data-together])').evaluateAll((rows) => rows.map((each) => Number(each.getAttribute('data-mark-question'))));
    for (const n of [numbers[0] as number, numbers[4] as number]) await marking.getByRole('switch', { name: `${n} was wrong`, exact: true }).click();
    await page.getByRole('button', { name: /Save marks/ }).click();
    const marked = page.locator('[data-sheet-marked]');
    await expect(marked.getByRole('status')).toContainText('Marked: 8 of 10 right.');
    await expect(page.getByRole('button', { name: /Save marks/ })).toHaveCount(0);

    // Its ten answers are in the child's record: the question log has them, and the skill has a score.
    const seeRecord = async (answers: number): Promise<string> => {
      await openParentPage(page, 'Question log');
      const log = page.getByRole('region', { name: 'Answers' });
      if (answers === 0) await expect(log.getByRole('status')).toHaveText('No answers to show.');
      else await expect(log.locator('[data-log-count]')).toHaveText(`${answers} answers`);
      await expect(log.locator('[data-log-row]')).toHaveCount(answers);
      await expect(log.locator('[data-log-row] [data-paper]')).toHaveCount(answers);
      await openParentPage(page, 'Scores');
      const score = (await page.locator('[data-skill-row="M-K-C4"] [data-cell="score"]').textContent()) ?? '';
      // Back to the sheet's marking page.
      await openPlace(page, 'Worksheets');
      await (await earlierSheets(page)).getByRole('button', { name: answers === 0 ? 'Mark' : 'Marked', exact: true }).click();
      await expect(marking.getByRole('switch', { name: /was wrong$/ })).toHaveCount(10);
      return score.trim();
    };
    const scoreMarked = await seeRecord(10);
    expect(Number(scoreMarked)).toBeGreaterThan(0);

    // Undo marking asks first, saying what will happen. "Keep the marks" changes nothing.
    await marked.getByRole('button', { name: /Undo marking/ }).click();
    const asking = page.getByRole('group', { name: 'Undo marking' });
    await expect(asking).toContainText('Remove this sheet’s marks from Robin’s record? Its 10 answers will not count any more, and the sheet can be marked again.');
    await checkScreen(page, 'undo marking asks first', 44);
    await asking.getByRole('button', { name: /Keep the marks/ }).click();
    await expect(asking).toHaveCount(0);
    await expect(marked.getByRole('status')).toContainText('Marked: 8 of 10 right.');
    for (const toggle of await marking.getByRole('switch').all()) await expect(toggle).toBeDisabled();

    // Yes: the sheet is not marked. Nothing is switched on, Save and photo marking are back.
    await marked.getByRole('button', { name: /Undo marking/ }).click();
    await asking.getByRole('button', { name: /Yes, undo marking/ }).click();
    await expect(marked).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Undo marking/ })).toHaveCount(0);
    await expect(marking.getByRole('button', { name: /Save marks/ })).toBeEnabled();
    await expect(page.locator('[data-photo-marking]')).toBeVisible();
    await expect(marking.getByRole('switch', { name: /not marked$/ })).toHaveCount(10);
    for (const toggle of await marking.getByRole('switch').all()) {
      await expect(toggle).toBeEnabled();
      await expect(toggle).not.toBeChecked();
    }
    await checkScreen(page, 'a sheet after its marking was undone', 44);
    // The child's record is as if it had never been marked: no answers, no score; the sheet waits again.
    expect(await seeRecord(0)).toBe('0');
    await openPlace(page, 'Worksheets');
    await expect(page.getByRole('region', { name: 'Mark a sheet' }).getByRole('button', { name: /Mark a finished sheet/ })).toBeVisible();
    await expect((await earlierSheets(page)).locator('[data-sheet-score]')).toContainText('Not marked yet');
    await expect(row).not.toHaveAttribute('data-marked', '');

    // Marked again, all right this time: 10 of 10, and only the new answers are in the record.
    await row.getByRole('button', { name: 'Mark', exact: true }).click();
    await expect(marking.getByRole('switch', { name: /was wrong$/ })).toHaveCount(10);
    await page.getByRole('button', { name: /Save marks/ }).click();
    await expect(marked.getByRole('status')).toContainText('Marked: 10 of 10 right.');
    const scoreAgain = await seeRecord(10);
    expect(Number(scoreAgain)).toBeGreaterThan(Number(scoreMarked));

    // The list of sheets has Undo marking too, with the same question; undone there, the row says so at once.
    await openPlace(page, 'Worksheets');
    await earlierSheets(page);
    await expect(row.locator('[data-sheet-score]')).toContainText('Marked: 10 of 10');
    await row.getByRole('button', { name: 'Undo marking' }).click();
    await expect(asking).toContainText('Its 10 answers will not count any more');
    await asking.getByRole('button', { name: /Yes, undo marking/ }).click();
    await expect(asking).toHaveCount(0);
    await expect(row.locator('[data-sheet-score]')).toContainText('Not marked yet');
    await expect(row.getByRole('button', { name: 'Undo marking' })).toHaveCount(0);
    await expect(row.getByRole('button', { name: 'Mark', exact: true })).toBeVisible();
    expect(await seeRecord(0)).toBe('0');
  });
});
