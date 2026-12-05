import type { Page } from '@playwright/test';
import { CATALOGUE } from '../src/content/catalogue';
import { HINDI_WORDS } from '../src/content/data/hindi/words';
import { expect, signUp, test } from './support/fixtures';
import { addChild, answerAnything, holdHome } from './support/kid';
import { checkScreen } from './support/layout';
import { pickHelp } from './support/lesson';
import { openParentPage } from './support/parent';
import { DEVANAGARI, expectHindiFits, expectShapedHindi, hearHindi, spell, traceLetter } from './support/hindi';
import { giveHistory, openHome, openWorksheets } from './support/sheets';
import { openFromSubject, saveScores, submit, sweepHardestLevels } from './support/sweep';
import { closeMenu, openMenu } from './support/menu';

// Hindi, the fourth subject (plan section 22): on for a new child (the owner's choice, Nov 30, 2026), gone without a
// trace when a grown-up turns it off, its page with both tracks, the check-in, speaking, the three answer types of
// the letters track, and Devanagari drawn whole.

const HINDI = CATALOGUE.filter((skill) => skill.subject === 'hindi' && !skill.retired);
const EAR: [string, string][] = HINDI.filter((skill) => skill.hindi?.track === 'ear').map((skill) => [skill.id, skill.name]);
const LETTERS: [string, string][] = HINDI.filter((skill) => skill.hindi?.track === 'letters').map((skill) => [skill.id, skill.name]);
const CATEGORIES = [...new Set(HINDI.map((skill) => skill.category))];
const FOOD = HINDI.find((skill) => skill.id === 'H-1E5') ?? (HINDI[0] as (typeof HINDI)[number]);

// The places to go, in view (behind the Menu button everywhere but an iPad).
const places = (page: Page) => openMenu(page);
const plan = (page: Page) => page.getByRole('list', { name: "Today's plan" });
const hindiSwitch = (page: Page) => page.getByRole('switch', { name: /^Hindi(?! practice)/ });

// From a child's home to Grown-ups → Home → Settings.
async function openSettings(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Switch child/ }).click();
  await page.getByRole('button', { name: 'Grown-ups' }).click();
  await openParentPage(page, 'Settings');
}

// No trace of Hindi for this child: home, its menu, today's plan, the Hindi page's own address.
async function expectNoHindi(page: Page): Promise<void> {
  await expect(plan(page)).toBeVisible();
  await expect((await places(page)).getByRole('button', { name: 'Math', exact: true })).toBeVisible();
  await expect((await places(page)).getByRole('button', { name: 'Hindi', exact: true })).toHaveCount(0);
  await closeMenu(page);
  await expect(plan(page).locator('[data-plan-part]').first()).toBeVisible();
  await expect(plan(page).locator('[data-subject="hindi"]')).toHaveCount(0);
  await expect(plan(page).locator('[data-skill^="H-"]')).toHaveCount(0);
  await expect(page.locator('[data-daily-phrase]')).toHaveCount(0);
  await expect(page.locator('[data-hindi]')).toHaveCount(0);
  expect(await page.locator('body').innerText()).not.toMatch(/Hindi|Mithu/);
  expect(await page.locator('body').innerText()).not.toMatch(DEVANAGARI);
}

async function expectHindiOnHome(page: Page): Promise<void> {
  await expect((await places(page)).getByRole('button', { name: 'Hindi', exact: true })).toBeVisible();
  await closeMenu(page);
  // A child with no Hindi started begins with a lesson: the first Hindi skill is the plan's new Hindi skill, and Hindi
  // practice (the mix of skills in progress) starts the day after (the owner's choice, Dec 5, 2026).
  await expect(plan(page).locator('[data-plan-part="new"][data-subject="hindi"]')).toHaveCount(1);
  await expect(plan(page).locator('[data-subject="hindi"]').getByRole('button', { name: /^New Hindi skill\. / })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Say this to someone today' })).toBeVisible();
}

test.describe('Hindi', () => {
  test('a child added on the real setup screen has Hindi on: home, the Hindi page with both tracks, the plan, the phrase, Say it with Mithu, and the grown-ups pages', async ({ page }) => {
    test.setTimeout(300_000);
    await signUp(page);
    // The setup screen as it opens: the Hindi switch is on, and nothing is changed (addChild checks it is on).
    await addChild(page, 'Robin', 'Kindergarten', 'done', true);
    await openHome(page, 'Robin');
    await expectHindiOnHome(page);
    // Today's phrase: Devanagari and a speaker, never English letters on a child's screen.
    const phrase = page.getByRole('region', { name: 'Say this to someone today' });
    await expect(phrase.getByRole('button', { name: "Hear today's phrase" })).toBeVisible();
    expect(await phrase.innerText()).not.toMatch(/[A-Za-z]/);
    await expectShapedHindi(page, 'the phrase on home', '[data-daily-phrase]');
    await checkScreen(page, 'home with Hindi', 64);

    // The Hindi page: one page, no grade tabs, a group for each level and track.
    await (await places(page)).getByRole('button', { name: 'Hindi', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: /Hindi/ })).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(0);
    expect(CATEGORIES.some((name) => /Ear and talk/.test(name)) && CATEGORIES.some((name) => /Letters$/.test(name))).toBe(true);
    for (const category of CATEGORIES) await expect(page.getByRole('region', { name: category, exact: true }).getByRole('heading', { level: 2 })).toHaveText(category);
    await expect(page.locator('[data-skill^="H-"]')).toHaveCount(HINDI.length);
    for (const [id] of [EAR[0], LETTERS[0]] as [string, string][]) await expect(page.locator(`[data-skill="${id}"]`)).toBeVisible();
    // A check-in is offered once, the same phrase is here, and Say it with Mithu, with Mithu drawn.
    const offer = page.getByRole('region', { name: 'Hindi check-in' });
    await expect(offer).toHaveAttribute('data-hindi-check-in', 'new');
    await expect(offer.getByRole('button', { name: /Start the check-in/ })).toBeVisible();
    await expect(offer.getByRole('button', { name: /Start from the beginning/ })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Say this to someone today' })).toBeVisible();
    const sayIt = page.getByRole('region', { name: 'Say it with Mithu' });
    await expect(sayIt.locator('[data-character="mithu"]')).toBeVisible();
    await expect(sayIt.getByRole('button', { name: /Say it/ })).toBeEnabled();
    await checkScreen(page, 'the Hindi page', 64);
    await page.getByRole('button', { name: 'Back to home' }).click();

    // Grown-ups: the phrase with how it is said and what it means, the switch, the plan part and the recording page.
    await page.getByRole('button', { name: /Switch child/ }).click();
    await page.getByRole('button', { name: 'Grown-ups' }).click();
    await openParentPage(page, 'Dashboard');
    const today = page.getByRole('region', { name: 'Hindi phrase of the day' });
    await expect(today.locator('[data-phrase-say]')).toHaveText(/^Said: [A-Za-z~' -]+/);
    await expect(today.locator('[data-phrase-means]')).toHaveText(/^Means: .+/);
    await openParentPage(page, 'Settings');
    await expect(hindiSwitch(page)).toBeChecked();
    await expect(page.getByRole('switch', { name: /^Hindi practice/ })).toBeChecked();
    await expect(page.getByRole('button', { name: 'Record Hindi in your voice' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Restart Hindi check-in' })).toBeVisible();
    await openParentPage(page, 'Scores');
    await expect(page.locator(`[data-skill-row="${EAR[0]?.[0]}"]`)).toHaveCount(1);
  });

  test('a child with Hindi off sees no trace of it; turning it on in Settings brings all of it, and off again takes it away', async ({ page }) => {
    test.setTimeout(300_000);
    await signUp(page);
    // Turned off on the setup screen.
    await addChild(page, 'Robin', 'Kindergarten');
    await openHome(page, 'Robin');
    await expectNoHindi(page);
    // Worksheets list no Hindi skills (Hindi tracing on paper is there for every child).
    await openWorksheets(page, 'Robin');
    const form = page.getByRole('region', { name: 'Make a worksheet' });
    await form.getByLabel('What to practise').selectOption('choose');
    const groups = await form.getByLabel('Subject and grade').locator('option').allTextContents();
    expect(groups.length).toBeGreaterThan(2);
    expect(groups.filter((name) => /Hindi/.test(name))).toEqual([]);
    await page.getByRole('button', { name: 'Done' }).click();

    // Grown-ups: off in Settings, with no plan part, no check-in restart and no recording page; no Hindi scores.
    await openSettings(page);
    await expect(hindiSwitch(page)).not.toBeChecked();
    await expect(page.getByRole('switch', { name: /^Hindi practice/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Record Hindi in your voice' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Restart Hindi check-in' })).toHaveCount(0);
    await openParentPage(page, 'Scores');
    await expect(page.locator('[data-skill-row]').first()).toBeVisible();
    await expect(page.locator('[data-skill-row^="H-"]')).toHaveCount(0);
    await openParentPage(page, 'Dashboard');
    await expect(page.getByRole('region', { name: 'Practice' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Hindi phrase of the day' })).toHaveCount(0);

    // On: the switch, and with it the plan part and the recording page's link.
    await openParentPage(page, 'Settings');
    await hindiSwitch(page).click();
    await expect(page.getByRole('status')).toHaveText('Saved.');
    await expect(hindiSwitch(page)).toBeChecked();
    await expect(page.getByRole('switch', { name: /^Hindi practice/ })).toBeChecked();
    await expect(page.getByRole('button', { name: 'Record Hindi in your voice' })).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await openHome(page, 'Robin');
    await expectHindiOnHome(page);
    await (await places(page)).getByRole('button', { name: 'Hindi', exact: true }).click();
    await expect(page.locator('[data-skill^="H-"]')).toHaveCount(HINDI.length);
    await expect(page.getByRole('region', { name: 'Say it with Mithu' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to home' }).click();

    // Off again: gone again, and it stays off after the app is opened afresh (nothing turns it back on).
    await openSettings(page);
    await hindiSwitch(page).click();
    await expect(hindiSwitch(page)).not.toBeChecked();
    await expect(page.getByRole('switch', { name: /^Hindi practice/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Done' }).click();
    await openHome(page, 'Robin');
    await expectNoHindi(page);
    await page.reload();
    await openHome(page, 'Robin');
    await expectNoHindi(page);
  });

  test('the check-in is offered once on the Hindi page: "Start from the beginning" ends the offer, and the check-in asks by ear', async ({ page }) => {
    test.setTimeout(300_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const heard = await hearHindi(page);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten', 'done', true);
    await addChild(page, 'Asha', 'Kindergarten', 'done', true);

    // Robin starts from the beginning: no walk, and the offer does not come back.
    await openHome(page, 'Robin');
    await (await places(page)).getByRole('button', { name: 'Hindi', exact: true }).click();
    const offer = page.getByRole('region', { name: 'Hindi check-in' });
    await expect(offer).toHaveAttribute('data-hindi-check-in', 'new');
    await offer.getByRole('button', { name: /Start from the beginning/ }).click();
    await expect(offer).toHaveCount(0);
    await expect(page.locator('[data-skill^="H-"]')).toHaveCount(HINDI.length);
    await page.getByRole('button', { name: 'Back to home' }).click();
    await (await places(page)).getByRole('button', { name: 'Hindi', exact: true }).click();
    await expect(page.locator('[data-skill^="H-"]').first()).toBeVisible();
    await expect(offer).toHaveCount(0);
    // The first skill opens at its first level, nothing placed past.
    await expect(page.locator(`[data-skill="${EAR[0]?.[0]}"]`).getByRole('button', { name: /\. Score 0$/ })).toBeVisible();
    await page.getByRole('button', { name: 'Back to home' }).click();
    await page.getByRole('button', { name: /Switch child/ }).click();

    // Asha takes the check-in: questions said in Hindi, answered by a picture, never marked right or wrong.
    await openHome(page, 'Asha');
    await (await places(page)).getByRole('button', { name: 'Hindi', exact: true }).click();
    await expect(offer).toHaveAttribute('data-hindi-check-in', 'new');
    await offer.getByRole('button', { name: /Start the check-in/ }).click();
    await expect(page.getByRole('heading', { name: /Check-in: Hindi/ })).toBeVisible();
    await expect(page.locator('[data-phase="asking"]')).toBeVisible();
    await expect(page.locator('[data-check-in-count]')).toHaveText('0');
    await expect(page.getByRole('region', { name: 'Question' })).toHaveAttribute('data-mode', 'listen');
    await expect.poll(() => heard.length).toBeGreaterThan(0);
    await checkScreen(page, 'the Hindi check-in', 64);
    await page.locator('[data-option]').first().click();
    const send = page.getByRole('button', { name: /Submit/ });
    await expect(async () => {
      if ((await send.isVisible()) && (await send.isEnabled())) await send.click({ timeout: 1000 });
      await expect(page.locator('[data-check-in-count]')).toHaveText('1', { timeout: 1500 });
    }).toPass();
    await expect(page.locator('[data-phase="correct"], [data-explanation]')).toHaveCount(0);
    await holdHome(page);
    // Begun today: it is not offered as new again.
    await (await places(page)).getByRole('button', { name: 'Hindi', exact: true }).click();
    await expect(page.locator('[data-skill^="H-"]').first()).toBeVisible();
    await expect(page.locator('[data-hindi-check-in="new"]')).toHaveCount(0);
  });

  test('an ear question is answered by touch: the word is heard, never shown, and the pictures are silent', async ({ page }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const heard = await hearHindi(page);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten', 'done', true);
    // Started already, so there is no skip test on the way in.
    // A skill whose pictures are the word list's own (the first skill draws two animals as faces of its own).
    await saveScores(page, [FOOD.id], 20);
    await openHome(page, 'Robin');
    await openFromSubject(page, 'Hindi', FOOD.name);
    const question = page.getByRole('region', { name: 'Question' });
    await expect(question).toHaveAttribute('data-mode', 'listen');
    await expect(question).toHaveAttribute('data-type', 'choice');
    // Mithu is the friend on the question screen.
    await expect(page.locator('[data-friend-stage] [data-character="mithu"]').first()).toBeVisible();
    // The word asked for is in what was said, and one of the three pictures shows it. A picture is found by its
    // drawing: the word list says which word each drawing shows (a face drawn for this skill alone is in no list).
    const drawings = await page.locator('[data-option]').evaluateAll((all) => all.map((each) => each.querySelector('img[data-emoji]')?.getAttribute('data-emoji') ?? ''));
    expect(drawings).toHaveLength(3);
    for (const drawing of drawings) expect(drawing).not.toBe('');
    const shows = drawings.map((drawing) => HINDI_WORDS.filter((each) => each.emoji === drawing).map((each) => each.hi.normalize('NFC')));
    let asked = -1;
    let word = '';
    await expect
      .poll(() => {
        const tokens = (line: string): string[] => line.split(/[\s।?,]+/).filter((each) => each !== '');
        const unlisted = shows.flatMap((names, index) => (names.length === 0 ? [index] : []));
        asked = -1;
        for (const line of heard) {
          const named = shows.findIndex((names) => names.some((name) => tokens(line).includes(name)));
          if (named < 0) continue;
          asked = named;
          word = (shows[named] ?? []).find((name) => tokens(line).includes(name)) ?? '';
          break;
        }
        // No listed drawing is named: the word asked for is the one drawn for this skill alone.
        if (asked < 0 && heard.length > 0 && unlisted.length === 1) {
          asked = unlisted[0] as number;
          word = tokens(heard[0] as string)[0] ?? '';
        }
        return asked;
      })
      .toBeGreaterThanOrEqual(0);
    expect(word).toMatch(DEVANAGARI);
    const labels = [word, ...shows.flat()];
    // The line on screen says only "listen and choose": the word is nowhere to be read.
    const shown = (await question.innerText()).normalize('NFC');
    expect(shown).toMatch(DEVANAGARI);
    expect(shown).not.toContain(word);
    for (const label of labels) expect(shown).not.toContain(label);
    expect(shown).not.toMatch(/[A-Za-z]/);
    await expectShapedHindi(page, 'the ear question', '[aria-label="Question"]');
    await checkScreen(page, 'an ear question', 64);
    // A picture says nothing when tapped.
    const said = heard.length;
    await page.locator('[data-option]').nth(asked).click();
    const send = page.getByRole('button', { name: /Submit/ });
    await expect(send.or(page.locator('[data-phase="correct"]')).first()).toBeVisible();
    expect(heard.slice(said).filter((line) => line.includes(word))).toEqual([]);
    if (await send.isVisible()) await submit(page);
    await expect(page.locator('[data-phase="correct"]')).toBeVisible();
    await expect(page.locator('[data-answered]')).toHaveText('1');
  });

  test('Hindi practice is a mix: two skills in progress share the 10 in one run, taking turns, and the next skill has its lesson (Dec 5, 2026)', async ({ page }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await hearHindi(page);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten', 'done', true);
    await giveHistory(page, ['H-1E1', 'H-1E2']);
    await openHome(page, 'Robin');
    const mix = plan(page).locator('[data-plan-part="keepGoing"][data-subject="hindi"]');
    await expect(mix.getByRole('button', { name: /^Hindi practice\. Find the animal and Find the colour · 0 of 10/ })).toBeVisible();
    await expect(plan(page).locator('[data-plan-part="new"][data-subject="hindi"][data-skill="H-1E3"]')).toHaveCount(1);
    await mix.getByRole('button', { name: /^Hindi practice\./ }).click();
    await expect(page).toHaveURL(/\/hindi-practice$/);
    const titles: string[] = [];
    for (let turn = 0; turn < 10; turn += 1) {
      await expect(page.locator('[data-phase="asking"]')).toBeVisible();
      titles.push((await page.locator('h1').first().innerText()).trim());
      await answerAnything(page);
    }
    await expect(page.getByText('Hindi practice done')).toBeVisible();
    expect(titles.filter((title) => title.endsWith('Find the animal'))).toHaveLength(5);
    expect(titles.filter((title) => title.endsWith('Find the colour'))).toHaveLength(5);
    for (let i = 1; i < titles.length; i += 1) expect(titles[i]).not.toBe(titles[i - 1]);
    await checkScreen(page, 'Hindi practice done', 64);
    await page.getByRole('button', { name: /All done|Next one/ }).click();
    await expect(mix.getByRole('button', { name: /^Hindi practice\..*Done$/ })).toBeVisible();
  });

  test('the three letters answer types by touch: trace a letter, build a word from tiles, build a syllable with its sign', async ({ page }) => {
    test.setTimeout(300_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const heard = await hearHindi(page);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten', 'done', true);
    // Scores that ask the level with each type, and every ear skill well on, so the words have been heard.
    await saveScores(page, [...EAR.map(([id]) => id), 'H-2L4', 'H-2L5', 'H-2L7'], 85);
    await page.getByRole('button', { name: 'Robin', exact: true }).click();
    const stickers = page.locator('[data-card="new-stickers"]');
    await stickers.waitFor({ state: 'visible', timeout: 4000 }).catch(() => undefined);
    if (await stickers.isVisible()) await page.getByRole('button', { name: /Yay/ }).click();
    const question = page.getByRole('region', { name: 'Question' });
    const send = page.getByRole('button', { name: /Submit/ });

    // Trace: each stroke in order, the line on top last. Submit is there only once the letter is written.
    await openFromSubject(page, 'Hindi', 'Trace the letters');
    await expect(question).toHaveAttribute('data-type', 'trace');
    await expect(send).toHaveCount(0);
    await checkScreen(page, 'trace', 64);
    const pad = page.locator('[data-trace-pad]');
    // A finger that goes down away from the start dot draws nothing.
    const frame = (await pad.boundingBox())!;
    await page.mouse.move(frame.x + 4, frame.y + frame.height - 4);
    await page.mouse.down();
    await page.mouse.move(frame.x + 40, frame.y + frame.height - 4);
    await page.mouse.up();
    await expect(pad).toHaveAttribute('data-done', '0');
    await expect(pad.locator('[data-finger], [data-finger-gone]')).toHaveCount(0);
    const strokes = await traceLetter(page);
    expect(strokes).toBeGreaterThanOrEqual(1);
    await expect(pad.locator('[data-state="done"]')).toHaveCount(strokes);
    await expect(send).toBeVisible();
    await submit(page);
    await expect(page.locator('[data-phase="correct"]')).toBeVisible();
    await holdHome(page);

    // Tiles: the word is heard; its aksharas are tapped in order.
    heard.length = 0;
    await openFromSubject(page, 'Hindi', 'Build the word');
    await expect(question).toHaveAttribute('data-type', 'aksharaTiles');
    await checkScreen(page, 'aksharaTiles', 64);
    await expectHindiFits(page, 'aksharaTiles');
    let word = '';
    await expect
      .poll(() => {
        // Said as one piece ("X। यह शब्द बनाओ।") or as two, the word first.
        const whole = heard.map((line) => /^(\S+)।\s*यह शब्द बनाओ।?$/.exec(line)?.[1]).find((each) => each !== undefined);
        const alone = heard.some((line) => /^यह शब्द बनाओ।?$/.test(line)) ? heard.map((line) => /^(\S+)।$/.exec(line)?.[1]).find((each) => each !== undefined) : undefined;
        word = whole ?? alone ?? '';
        return word;
      })
      .toMatch(DEVANAGARI);
    const tiles = await page.locator('[data-tile]').evaluateAll((all) => all.map((each) => (each.textContent ?? '').normalize('NFC')));
    const order = spell(word, tiles);
    expect(order, `"${word}" can be built from ${tiles.join(' ')}`).not.toBeNull();
    expect((await question.innerText()).normalize('NFC')).not.toContain(word);
    await expect(send).toBeDisabled();
    for (const index of order ?? []) await page.locator(`[data-tile="${index}"]`).click();
    expect((await page.locator('[data-slot]').allTextContents()).join('').normalize('NFC')).toBe(word);
    // A tile in a blank goes back with a tap, and the word is unfinished again.
    await page.locator('[data-slot="0"]').click();
    await expect(send).toBeDisabled();
    await page.locator(`[data-tile="${(order ?? [])[0]}"]`).click();
    expect((await page.locator('[data-slot]').allTextContents()).join('').normalize('NFC')).toBe(word);
    await expectShapedHindi(page, 'aksharaTiles', '[aria-label="Question"]', 3);
    await submit(page);
    await expect(page.locator('[data-phase="correct"]')).toBeVisible();
    await holdHome(page);

    // A letter and its sign: the result is one shaped syllable, never two pieces side by side.
    heard.length = 0;
    await openFromSubject(page, 'Hindi', 'The long aa sign');
    await expect(question).toHaveAttribute('data-type', 'matraBuilder');
    await checkScreen(page, 'matraBuilder', 64);
    await expectHindiFits(page, 'matraBuilder');
    let target = '';
    await expect
      .poll(() => {
        target = heard.map((line) => /^(\S+)\s+बनाओ।?$/.exec(line)?.[1] ?? '').find((each) => each !== '') ?? '';
        return target;
      })
      .toMatch(DEVANAGARI);
    const consonants = await page.locator('[data-consonant]').evaluateAll((all) => all.map((each) => (each.getAttribute('aria-label') ?? '').replace(/^Letter /, '').normalize('NFC')));
    const signs = await page.locator('[data-matra]').evaluateAll((all) => all.map((each) => (each.getAttribute('aria-label') ?? '').replace(/^Sign /, '').normalize('NFC')));
    const pair = consonants.flatMap((letter, c) => signs.map((sign, m) => ({ c, m, made: letter + sign }))).filter((each) => each.made === target);
    expect(pair, `one letter and one sign make "${target}" (${consonants.join(' ')} with ${signs.join(' ')})`).toHaveLength(1);
    const built = page.locator('[data-built]');
    await expect(built).toHaveAttribute('data-built', '');
    await expect(send).toBeDisabled();
    await page.locator(`[data-consonant="${pair[0]?.c}"]`).click();
    await expect(send).toBeDisabled();
    await page.locator(`[data-matra="${pair[0]?.m}"]`).click();
    await expect(built).toHaveAttribute('data-built', target);
    // One element, one text node, holding the letter and its sign together.
    const shape = await built.evaluate((el) => ({ spans: el.querySelectorAll('[data-hindi]').length, nodes: [...(el.querySelector('[data-hindi]')?.childNodes ?? [])].map((node) => ({ type: node.nodeType, text: node.textContent ?? '' })) }));
    expect(shape.spans).toBe(1);
    expect(shape.nodes).toEqual([{ type: 3, text: target }]);
    // Drawn as one syllable it is narrower than the two tiles' glyphs side by side would be, with the dotted circle gone.
    expect(await built.innerText()).not.toContain('◌');
    await expectShapedHindi(page, 'matraBuilder', '[data-built]');
    await submit(page);
    await expect(page.locator('[data-phase="correct"]')).toBeVisible();
  });

  test('a Hindi lesson opens with Mithu on the stage, its words in Devanagari', async ({ page }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await hearHindi(page);
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten', 'done', true);
    await saveScores(page, ['H-1E1'], 20);
    await openHome(page, 'Robin');
    await openFromSubject(page, 'Hindi', 'Find the animal');
    await page.getByRole('button', { name: 'Learn this skill' }).click();
    await pickHelp(page, 'Lesson');
    const lesson = page.getByRole('region', { name: 'Lesson' });
    await expect(lesson).toBeVisible();
    await expect(lesson.locator('[data-character="mithu"]').first()).toBeVisible();
    await expect(lesson.locator('[data-character="sprout"], [data-character="pip"], [data-character="olive"], [data-character="finn"]')).toHaveCount(0);
    await expect(lesson.locator('[data-moment-text] [data-hindi]').first()).toBeVisible();
    await expectShapedHindi(page, 'a Hindi lesson', '[aria-label="Lesson"]');
    await checkScreen(page, 'a Hindi lesson', 64);
  });

  test('Devanagari is drawn whole wherever it shows: the phrase, a prompt, letter tiles and a text picture', async ({ page }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await hearHindi(page);
    await signUp(page);
    await addChild(page, 'Robin', 'Grade 1', 'done', true);
    await saveScores(page, [...EAR.map(([id]) => id), 'H-2L1', 'H-2L8', 'H-2L9'], 20);
    await openHome(page, 'Robin');
    await expectShapedHindi(page, 'home', 'body');
    for (const name of ['Hear it, find the letter', 'Read the word', 'Read the line']) {
      await openFromSubject(page, 'Hindi', name);
      const drawn = await expectShapedHindi(page, name, '[aria-label="Question"]', 2);
      // A word of more than one letter is still one string: its signs are never apart from their letters.
      expect(drawn.every((each) => each.text === each.text.normalize('NFC'))).toBe(true);
      await expectHindiFits(page, name);
      await holdHome(page);
    }
  });

  // Every Hindi skill, at this screen size: the question fits, every control is big enough, and Devanagari fits its tiles.
  for (const [label, score] of [['its hardest level', 85], ['its first level', 20]] as const) {
    test(`layout: every ear skill at ${label}`, async ({ page }) => {
      test.skip(test.info().project.name !== 'ipad-landscape', 'the Hindi sweep runs on the main device');
      test.setTimeout(900_000);
      await hearHindi(page);
      await sweepHardestLevels(page, 'Kindergarten', EAR, `hindi-ear-${score}`, 'Hindi', score, { hindi: true, also: expectHindiFits });
    });

    test(`layout: every letters skill at ${label}`, async ({ page }) => {
      test.skip(test.info().project.name !== 'ipad-landscape', 'the Hindi sweep runs on the main device');
      test.setTimeout(600_000);
      await hearHindi(page);
      // The ear skills are well on, so a letters question may use any word (the listening gate).
      await sweepHardestLevels(page, 'Kindergarten', [...EAR, ...LETTERS], `hindi-letters-${score}`, 'Hindi', score, { hindi: true, also: expectHindiFits, only: LETTERS.map(([id]) => id) });
    });
  }
});
