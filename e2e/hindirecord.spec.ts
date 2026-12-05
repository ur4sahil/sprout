import type { Locator, Page } from '@playwright/test';
import { expect, signUp, test, typePin } from './support/fixtures';
import { DEVANAGARI, expectShapedHindi, hearHindi } from './support/hindi';
import { addChild } from './support/kid';
import { checkScreen } from './support/layout';
import { fakeMic, refuseMic } from './support/mic';
import { expectParentHome, hasSidebar, jobTiles, openParentPage, sidebar } from './support/parent';
import { openHome } from './support/sheets';
import { openMenu } from './support/menu';

// Recording and speaking (plan section 22): the grown-ups' page where a parent records the Hindi words no computer
// voice says well (the owner's decision, Dec 5, 2026: only those, मुँह and ऊँट), and the child's "Say it with Mithu".

const MOUTH = 'hi:word:मुँह';
const CAMEL = 'hi:word:ऊँट';
const NOTHING_LEFT = 'Nothing to record. Sprout uses your recordings for these words.';

// A new family with a child who has Hindi on, a fresh launch, then Grown-ups behind the PIN: it opens on Home.
async function openGrownUps(page: Page): Promise<void> {
  await signUp(page);
  await addChild(page, 'Robin', 'Kindergarten', 'done', true);
  await page.reload();
  await page.getByRole('button', { name: 'Grown-ups' }).click();
  await expect(page.getByRole('heading', { name: 'Grown-ups only' })).toBeVisible();
  await expect(page.getByRole('button', { name: '1', exact: true })).toBeVisible();
  await typePin(page);
  await expectParentHome(page);
}

// The Hindi voice job: a tile on Home on a phone, an item in the sidebar from tablet width.
const hindiJob = (page: Page): Locator => (hasSidebar(page) ? sidebar(page) : jobTiles(page)).getByRole('button', { name: /^Hindi voice/ });
const todoRow = (page: Page): Locator => page.locator('[data-row="hindi-voice"]');

async function pageReady(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Hindi recordings' })).toBeVisible();
  // The list of what is already recorded has been read.
  await expect(page.getByText('Checking what has been recorded…')).toHaveCount(0);
  await expect(page.locator('[data-voice-left]')).toBeVisible();
}

async function openRecorder(page: Page): Promise<void> {
  await hindiJob(page).click();
  await pageReady(page);
}

const word = (page: Page, key: string): Locator => page.locator(`[data-recording-key="${key}"]`);
const shownKeys = (page: Page): Promise<(string | null)[]> => page.locator('[data-recording-key]').evaluateAll((all) => all.map((each) => each.getAttribute('data-recording-key')));

async function recordAndKeep(page: Page, key: string): Promise<void> {
  await word(page, key).getByRole('button', { name: /^Record( again)?$/ }).click();
  await expect(word(page, key)).toHaveAttribute('data-recording-step', 'recording');
  await word(page, key).getByRole('button', { name: /Stop/ }).click();
  await expect(word(page, key)).toHaveAttribute('data-recording-step', 'review');
  const upload = page.waitForRequest((request) => request.method() === 'PUT' && request.url().includes('/api/recording/'));
  await word(page, key).getByRole('button', { name: /Keep/ }).click();
  const sent = await upload;
  expect(decodeURIComponent(new URL(sent.url()).pathname)).toBe(`/api/recording/${key}`);
  expect((await sent.response())?.status()).toBe(200);
}

test.describe('recording Hindi in a parent\'s voice', () => {
  test('Home asks for the two words; the page shows only them, behind the PIN', async ({ page }) => {
    test.setTimeout(180_000);
    await refuseMic(page);
    await hearHindi(page);
    await openGrownUps(page);
    await expect(hindiJob(page)).toBeVisible();
    if (!hasSidebar(page)) await expect(hindiJob(page)).toContainText('2 words to record');
    await expect(todoRow(page)).toContainText('2 Hindi words to record');
    await todoRow(page).getByRole('button').click();
    await pageReady(page);
    await expect(page).toHaveURL(/\/parent\/hindi-record$/);

    await expect(page.getByRole('heading', { name: 'Words to record (2)' })).toBeVisible();
    await expect(page.getByText('No computer voice says these well. Record each once; Sprout then uses your voice.')).toBeVisible();
    expect(await shownKeys(page)).toEqual([MOUTH, CAMEL]);
    for (const key of [MOUTH, CAMEL]) {
      const hindi = (await word(page, key).locator('[data-hindi]').textContent()) ?? '';
      expect(hindi).toMatch(DEVANAGARI);
      expect(hindi).not.toMatch(/[A-Za-z]/);
      await expect(word(page, key).locator('[data-recording-say]')).toHaveText(/^[A-Za-z~' -]+$/);
      await expect(word(page, key).locator('[data-recording-means]')).toHaveText(/[A-Za-z]{2,}/);
      await expect(word(page, key).getByRole('button', { name: 'Record', exact: true })).toBeEnabled();
    }
    await expectShapedHindi(page, 'a word to record', `[data-recording-key="${MOUTH}"]`);
    // None of the old page: no sittings, no counts, no browsing, no computer voice to compare.
    await expect(page.getByLabel('Sitting')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Skip|Back$|computer voice/ })).toHaveCount(0);
    await checkScreen(page, 'the Hindi recording page, two words to record', 44);

    // Its own address asks for the PIN too.
    await page.goto('/parent/hindi-record');
    await expect(page.getByRole('heading', { name: 'Grown-ups only' })).toBeVisible();
    await expect(page.locator('[data-recording-key]')).toHaveCount(0);
  });

  test('with the microphone refused, Record says clearly how to allow it, and nothing is recorded', async ({ page }) => {
    test.setTimeout(180_000);
    await refuseMic(page);
    await hearHindi(page);
    const uploads: string[] = [];
    page.on('request', (request) => {
      if (/\/api\/recording\//.test(request.url()) && request.method() !== 'GET') uploads.push(`${request.method()} ${request.url()}`);
    });
    await openGrownUps(page);
    await openRecorder(page);
    await word(page, MOUTH).getByRole('button', { name: 'Record', exact: true }).click();
    await expect(word(page, MOUTH).getByRole('alert')).toHaveText(
      'Sprout is not allowed to use the microphone. On an iPad: open the Settings app, tap Apps, then Safari, then Microphone, and choose Ask or Allow. Come back here, tap Record, and tap Allow when the iPad asks.',
    );
    // Back where it was: Record can be tapped again, and there is no take to keep.
    await expect(word(page, MOUTH)).toHaveAttribute('data-recording-step', 'idle');
    await expect(word(page, MOUTH).getByRole('button', { name: 'Record', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: /Keep/ })).toHaveCount(0);
    await expect(page.locator('[data-voice-left]')).toHaveAttribute('data-voice-left', '2');
    await checkScreen(page, 'the recording page with the microphone refused', 44);
    expect(uploads).toEqual([]);
  });

  test('with a microphone: one word kept, the other still asked for; then both, and Hindi voice leaves Home', async ({ page }) => {
    test.setTimeout(240_000);
    await fakeMic(page);
    await hearHindi(page);
    await openGrownUps(page);
    await openRecorder(page);
    const said = (await word(page, MOUTH).locator('[data-recording-say]').textContent()) ?? '';

    await word(page, MOUTH).getByRole('button', { name: 'Record', exact: true }).click();
    await expect(word(page, MOUTH)).toHaveAttribute('data-recording-step', 'recording');
    await expect(word(page, MOUTH).getByRole('status')).toHaveText('Recording… say it once, clearly, then tap Stop.');
    // One word at a time has the microphone.
    await expect(word(page, CAMEL).getByRole('button', { name: 'Record', exact: true })).toBeDisabled();
    await word(page, MOUTH).getByRole('button', { name: /Stop/ }).click();
    // The take is tidied and waits: Keep, Again or Play the take. Nothing is saved yet.
    await expect(word(page, MOUTH)).toHaveAttribute('data-recording-step', 'review');
    await expect(word(page, MOUTH).getByRole('button', { name: /Keep/ })).toBeVisible();
    await expect(word(page, MOUTH).getByRole('button', { name: /Again/ })).toBeVisible();
    await expect(word(page, MOUTH).getByRole('button', { name: /Play the take/ })).toBeVisible();
    await checkScreen(page, 'a take waiting for Keep', 44);

    // Keep sends it: a WAV, to this word's own key.
    const upload = page.waitForRequest((request) => request.method() === 'PUT' && request.url().includes('/api/recording/'));
    await word(page, MOUTH).getByRole('button', { name: /Keep/ }).click();
    const sent = await upload;
    expect(decodeURIComponent(new URL(sent.url()).pathname)).toBe(`/api/recording/${MOUTH}`);
    const body = sent.postDataJSON() as { audio: string; type: string; seconds: number };
    expect(body.type).toBe('audio/wav');
    expect(Buffer.from(body.audio, 'base64').subarray(0, 4).toString('latin1')).toBe('RIFF');
    // The silence at both ends is trimmed off: about the 0.8 s of sound, not the 1.2 s recorded.
    expect(body.seconds).toBeGreaterThan(0.7);
    expect(body.seconds).toBeLessThan(1.05);
    expect((await sent.response())?.status()).toBe(200);

    // The kept word leaves the list; the other remains.
    await expect(page.getByRole('heading', { name: 'Words to record (1)' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Hindi recordings' }).getByRole('status')).toHaveText(`Kept: ${said}.`);
    expect(await shownKeys(page)).toEqual([CAMEL]);

    // The app opened again: the server remembers it, and Home asks for the one left.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Grown-ups only' })).toBeVisible();
    await expect(page.getByRole('button', { name: '1', exact: true })).toBeVisible();
    await typePin(page);
    await pageReady(page);
    expect(await shownKeys(page)).toEqual([CAMEL]);
    await openParentPage(page, 'Home');
    if (!hasSidebar(page)) await expect(hindiJob(page)).toContainText('1 word to record');
    await expect(todoRow(page)).toContainText('1 Hindi word to record');
    await openRecorder(page);

    // The last word: nothing is left, and both can be heard and recorded again.
    await recordAndKeep(page, CAMEL);
    await expect(page.getByText(NOTHING_LEFT)).toBeVisible();
    await expect(page.getByRole('heading', { name: /Words to record/ })).toHaveCount(0);
    expect(await shownKeys(page)).toEqual([MOUTH, CAMEL]);
    for (const key of [MOUTH, CAMEL]) {
      await expect(word(page, key)).toHaveAttribute('data-recorded-here', '');
      await expect(word(page, key)).toContainText('Recorded. The app says this word in your voice.');
      await expect(word(page, key).getByRole('button', { name: /Record again/ })).toBeVisible();
      await expect(word(page, key).getByRole('button', { name: /Play our recording/ })).toBeVisible();
    }
    await checkScreen(page, 'nothing left to record', 44);
    // Recorded again: the new take replaces the old one, and nothing is asked for.
    await recordAndKeep(page, MOUTH);
    await expect(page.getByText(NOTHING_LEFT)).toBeVisible();

    // Home and the sidebar have no Hindi voice job now, and no To do row; the page keeps its address.
    await openParentPage(page, 'Home');
    await expect(page.locator('[data-parent-page="home"]')).toBeVisible();
    await expect((hasSidebar(page) ? sidebar(page) : jobTiles(page)).getByRole('button', { name: /^Settings/ })).toBeVisible();
    await expect(hindiJob(page)).toHaveCount(0);
    await expect(todoRow(page)).toHaveCount(0);
    await page.goto('/parent/hindi-record');
    await expect(page.getByRole('heading', { name: 'Grown-ups only' })).toBeVisible();
    await expect(page.getByRole('button', { name: '1', exact: true })).toBeVisible();
    await typePin(page);
    await pageReady(page);
    await expect(page.getByText(NOTHING_LEFT)).toBeVisible();
  });

  test('a take with nothing kept: Again records afresh, and leaving the page saves nothing', async ({ page }) => {
    test.setTimeout(180_000);
    await fakeMic(page);
    await hearHindi(page);
    const uploads: string[] = [];
    page.on('request', (request) => {
      if (/\/api\/recording\//.test(request.url()) && request.method() !== 'GET') uploads.push(request.method());
    });
    await openGrownUps(page);
    await openRecorder(page);
    await word(page, CAMEL).getByRole('button', { name: 'Record', exact: true }).click();
    await word(page, CAMEL).getByRole('button', { name: /Stop/ }).click();
    await expect(word(page, CAMEL)).toHaveAttribute('data-recording-step', 'review');
    await word(page, CAMEL).getByRole('button', { name: /Again/ }).click();
    await expect(word(page, CAMEL)).toHaveAttribute('data-recording-step', 'recording');
    await word(page, CAMEL).getByRole('button', { name: /Stop/ }).click();
    await expect(word(page, CAMEL)).toHaveAttribute('data-recording-step', 'review');
    expect(await page.evaluate(() => (window as unknown as { micAsked: number }).micAsked)).toBe(2);
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('heading', { name: 'Sprout' })).toBeVisible();
    expect(uploads).toEqual([]);
  });
});

test.describe('Say it with Mithu', () => {
  test('with the microphone refused it becomes listen and repeat, with a Done button, and saves nothing', async ({ page }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await refuseMic(page);
    const heard = await hearHindi(page);
    const writes: string[] = [];
    page.on('request', (request) => {
      if (/\/api\/recording/.test(request.url()) && request.method() !== 'GET') writes.push(`${request.method()} ${request.url()}`);
    });
    await signUp(page);
    await addChild(page, 'Robin', 'Kindergarten', 'done', true);
    await openHome(page, 'Robin');
    await (await openMenu(page)).getByRole('button', { name: 'Hindi', exact: true }).click();
    const card = page.getByRole('region', { name: 'Say it with Mithu' });
    await expect(card).toHaveAttribute('data-say-it-card', 'closed');
    await card.getByRole('button', { name: /Say it/ }).click();
    await expect(card).toHaveAttribute('data-say-it-card', 'open');
    const sayIt = card.getByRole('region', { name: 'Say it', exact: true });
    // The word with its picture, said as it opens; then the microphone waits.
    const word = ((await sayIt.locator('[data-hindi]').textContent()) ?? '').normalize('NFC');
    expect(word).toMatch(DEVANAGARI);
    await expect(sayIt.locator('img[data-emoji]')).toBeVisible();
    await expect(sayIt).toHaveAttribute('data-say-it', 'ready');
    await expect.poll(() => heard.filter((line) => line.replace(/।$/, '') === word).length).toBeGreaterThanOrEqual(1);
    await expect(sayIt).toHaveAttribute('data-say-mode', 'record');
    await expect(sayIt.getByRole('button', { name: 'Say it' })).toBeEnabled();
    expect(await sayIt.innerText()).not.toMatch(/[A-Za-z]/);
    await checkScreen(page, 'Say it with Mithu', 64);

    // The microphone is refused: no message, no error. The word is said twice more, and Done moves on.
    const before = heard.filter((line) => line.replace(/।$/, '') === word).length;
    await sayIt.getByRole('button', { name: 'Say it' }).click();
    await expect(sayIt).toHaveAttribute('data-say-mode', 'repeat');
    await expect(sayIt).toHaveAttribute('data-say-it', 'compared');
    await expect.poll(() => heard.filter((line) => line.replace(/।$/, '') === word).length).toBe(before + 2);
    await expect(sayIt.locator('[data-say-mic]')).toHaveCount(0);
    await expect(sayIt.locator('[data-say-again]')).toHaveCount(0);
    await expect(card.getByRole('alert')).toHaveCount(0);
    expect(await sayIt.innerText()).not.toMatch(/[A-Za-z]/);
    await expect(sayIt.getByRole('button', { name: 'Hear it' })).toBeEnabled();
    await expect(sayIt.getByRole('button', { name: 'Done' })).toBeEnabled();
    await checkScreen(page, 'Say it, listen and repeat', 64);

    // Five words, then the card closes.
    const words = [word];
    for (let n = 1; n < 5; n += 1) {
      await sayIt.getByRole('button', { name: 'Done' }).click();
      await expect(sayIt.locator('[data-hindi]')).not.toHaveText(words[n - 1] as string);
      words.push(((await sayIt.locator('[data-hindi]').textContent()) ?? '').normalize('NFC'));
    }
    expect(new Set(words).size).toBe(5);
    await sayIt.getByRole('button', { name: 'Done' }).click();
    await expect(card).toHaveAttribute('data-say-it-card', 'closed');
    await expect(card.getByRole('button', { name: /Say it/ })).toBeEnabled();

    // Nothing was scored, saved or sent.
    expect(writes).toEqual([]);
    const kept = await page.evaluate(
      () =>
        new Promise<{ attempts: number; sessions: number }>((resolve, reject) => {
          const open = indexedDB.open('sprout');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const tx = open.result.transaction(['attempts', 'sessions']);
            const attempts = tx.objectStore('attempts').count();
            const sessions = tx.objectStore('sessions').count();
            tx.oncomplete = () => {
              open.result.close();
              resolve({ attempts: attempts.result, sessions: sessions.result });
            };
          };
        }),
    );
    expect(kept).toEqual({ attempts: 0, sessions: 0 });
  });
});
