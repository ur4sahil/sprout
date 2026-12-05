import { expect, signUp, test, typePin } from './support/fixtures';
import { addChild } from './support/kid';
import { checkScreen } from './support/layout';
import { openParentPage } from './support/parent';
import { openMenu } from './support/menu';

// The grown-ups pages added by plan section 15: levels by topic, fast facts and worksheets.
test.describe('grown-ups: levels, fast facts and worksheets', () => {
  test('the dashboard lists a level for each topic, and the fast facts page fits', async ({ page }) => {
    await signUp(page);
    await addChild(page, 'Robin', 'Grade 1');
    await page.getByRole('button', { name: 'Grown-ups' }).click();
    await openParentPage(page, 'Dashboard');
    const topics = page.getByRole('region', { name: 'Levels by topic' });
    await expect(topics.locator('[data-topic="add-subtract"]')).toBeVisible();
    await expect(topics.locator('[data-topic="phonics"]')).toContainText(/not tried yet|about/);
    await checkScreen(page, 'dashboard with levels', 44);
    await openParentPage(page, 'Fast facts');
    await expect(page.getByRole('region', { name: 'Adding within 10' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Division facts' }).getByRole('button', { name: 'Open early' })).toBeVisible();
    await checkScreen(page, 'grown-ups fast facts', 44);
  });

  test('a worksheet is made from chosen skills, fits the screen, and prints without its buttons', async ({ page }) => {
    await signUp(page);
    await addChild(page, 'Robin', 'Grade 1');
    // Worksheets live in each child's own home menu, behind the PIN (plan section 21, W2).
    await page.getByRole('button', { name: 'Robin', exact: true }).click();
    await (await openMenu(page)).getByRole('button', { name: 'Worksheets' }).click();
    const form = page.getByRole('region', { name: 'Make a worksheet' });
    const pad = page.getByRole('button', { name: '1', exact: true });
    await expect(form.or(pad).first()).toBeVisible();
    if (await pad.isVisible()) await typePin(page);
    await expect(page.getByRole('region', { name: "Today's plan on paper" }).getByRole('button', { name: /Print today's plan/ })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Robin' })).toHaveCount(0);
    await form.getByLabel('What to practise').selectOption('choose');
    await form.getByRole('switch', { name: 'B.1 Add within 20' }).click();
    await form.getByRole('switch', { name: 'A.1 Count to 120' }).click({ timeout: 3000 }).catch(() => undefined);
    await form.getByRole('button', { name: /Make the worksheet/ }).click();
    const sheet = page.getByRole('article', { name: 'Worksheet' });
    // 10 to answer and one to do together for each skill chosen (plan section 21).
    // Counted once the sheet has drawn its questions.
    await expect(sheet.locator('li[data-question]').first()).toBeVisible();
    const sections = await sheet.locator('[data-sheet-section]').count();
    await expect(sheet.locator('li[data-question]')).toHaveCount(10 + sections);
    await expect(sheet.locator('[data-watch-me]')).toHaveCount(sections);
    await expect(page.getByRole('article', { name: 'Answer key' }).locator('[data-answer]')).toHaveCount(10 + sections);
    await checkScreen(page, 'worksheet', 44);
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByRole('button', { name: /Print/ })).toBeHidden();
    await expect(sheet).toBeVisible();
  });
});
