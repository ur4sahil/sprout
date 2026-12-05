import type { Page } from '@playwright/test';
import { expect, signUp, test, typePin } from './support/fixtures';
import { DEVANAGARI, expectShapedHindi, hearHindi } from './support/hindi';
import { addChild } from './support/kid';
import { checkScreen } from './support/layout';
import { fakeMic, refuseMic } from './support/mic';
import { openParentPage } from './support/parent';
import { openHome } from './support/sheets';
import { openMenu } from './support/menu';

// Recording and speaking (plan section 22): the grown-ups' page where a parent records the Hindi letters and words
// in their own voice, and the child's "Say it with Mithu".

// A new family with a child who has Hindi on, a fresh launch, then Grown-ups → Settings behind the PIN.
async function openSettingsBehindPin(page: Page): Promise<void> {
  await signUp(page);
  await addChild(page, 'Robin', 'Kindergarten', 'done', true);
  await page.reload();
  await page.getByRole('button', { name: 'Grown-ups' }).click();
  await expect(page.getByRole('heading', { name: 'Grown-ups only' })).toBeVisible();
  await expect(page.getByRole('button', { name: '1', exact: true })).toBeVisible();
  await typePin(page);
  await openParentPage(page, 'Settings');
}

async function openRecorder(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Record Hindi in your voice' }).click();
  await expect(page.getByRole('heading', { name: 'Hindi recordings' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Record this one' })).toBeVisible();
  // The list of what is already recorded has been read.
  await expect(page.getByText('Checking what has been recorded…')).toHaveCount(0);
}

const progress = (page: Page) => page.locator('[data-recorded]');
const item = (page: Page) => page.getByRole('region', { name: 'Record this one' });

test.describe('recording Hindi in a parent\'s voice', () => {
  test('the recording page is reached from Settings behind the PIN, and shows progress and the first thing to record', async ({ page }) => {
    test.setTimeout(180_000);
    await refuseMic(page);
    await hearHindi(page);
    await openSettingsBehindPin(page);
    await openRecorder(page);
    await expect(page).toHaveURL(/\/parent\/hindi-record$/);

    // Progress: nothing recorded yet, out of the whole list.
    const total = Number(await progress(page).getAttribute('data-recording-total'));
    expect(total).toBeGreaterThan(400);
    await expect(progress(page)).toHaveAttribute('data-recorded', '0');
    await expect(progress(page)).toHaveText(`0 of ${total} recorded`);
    // Sittings of about 20, the first one chosen.
    const sitting = page.getByLabel('Sitting');
    await expect(sitting).toHaveValue('1');
    const sittings = await sitting.locator('option').allTextContents();
    expect(sittings.length).toBe(Math.ceil(total / 20));
    expect(sittings[0]).toMatch(/^1\. .+ \(0 of 20\)$/);

    // The first thing: the Hindi, how it is said in English letters, and what it is.
    await expect(item(page).locator('[data-recording-place]')).toHaveText(/^1 of 20 in this sitting \(0 recorded\) · .+/);
    const hindi = (await item(page).locator('[data-hindi]').textContent()) ?? '';
    expect(hindi).toMatch(DEVANAGARI);
    expect(hindi).not.toMatch(/[A-Za-z]/);
    await expect(item(page).locator('[data-recording-say]')).toHaveText(/^[A-Za-z~' -]+$/);
    await expect(item(page).locator('[data-recording-means]')).toHaveText(/[A-Za-z]{2,}/);
    expect(await item(page).getAttribute('data-recording-key')).toMatch(/^hi:(letter|akshara|word):/);
    await expectShapedHindi(page, 'the thing to record', '[aria-label="Record this one"]');
    await expect(item(page).getByRole('button', { name: 'Record', exact: true })).toBeEnabled();
    await expect(item(page).getByRole('button', { name: /Back/ })).toBeDisabled();
    await checkScreen(page, 'the Hindi recording page', 44);

    // Skip moves on, Back comes back; nothing is recorded by looking.
    const first = await item(page).getAttribute('data-recording-key');
    await item(page).getByRole('button', { name: /Skip/ }).click();
    await expect(item(page).locator('[data-recording-place]')).toHaveText(/^2 of 20/);
    await expect(item(page)).not.toHaveAttribute('data-recording-key', first ?? '');
    await item(page).getByRole('button', { name: /Back/ }).click();
    await expect(item(page)).toHaveAttribute('data-recording-key', first ?? '');
    await expect(progress(page)).toHaveAttribute('data-recorded', '0');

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
    await openSettingsBehindPin(page);
    await openRecorder(page);
    await item(page).getByRole('button', { name: 'Record', exact: true }).click();
    await expect(item(page).getByRole('alert')).toHaveText(
      'Sprout is not allowed to use the microphone. On an iPad: open the Settings app, tap Apps, then Safari, then Microphone, and choose Ask or Allow. Come back here, tap Record, and tap Allow when the iPad asks.',
    );
    // Back where it was: Record can be tapped again, and there is no take to keep.
    await expect(item(page)).toHaveAttribute('data-recording-step', 'idle');
    await expect(item(page).getByRole('button', { name: 'Record', exact: true })).toBeEnabled();
    await expect(item(page).getByRole('button', { name: /Keep/ })).toHaveCount(0);
    await expect(progress(page)).toHaveAttribute('data-recorded', '0');
    await checkScreen(page, 'the recording page with the microphone refused', 44);
    expect(uploads).toEqual([]);
  });

  test('with a microphone: Record, Stop, Keep; the count goes up, and the recording is still there after the app is opened again', async ({ page }) => {
    test.setTimeout(240_000);
    await fakeMic(page);
    await hearHindi(page);
    await openSettingsBehindPin(page);
    await openRecorder(page);
    const total = Number(await progress(page).getAttribute('data-recording-total'));
    const key = (await item(page).getAttribute('data-recording-key')) ?? '';
    const said = (await item(page).locator('[data-recording-say]').textContent()) ?? '';

    await item(page).getByRole('button', { name: 'Record', exact: true }).click();
    await expect(item(page)).toHaveAttribute('data-recording-step', 'recording');
    await expect(item(page).getByRole('status')).toHaveText('Recording… say it once, clearly, then tap Stop.');
    await item(page).getByRole('button', { name: /Stop/ }).click();
    // The take is tidied and waits: Keep, Again or Play the take. Nothing is saved yet.
    await expect(item(page)).toHaveAttribute('data-recording-step', 'review');
    await expect(item(page).getByRole('button', { name: /Keep/ })).toBeVisible();
    await expect(item(page).getByRole('button', { name: /Again/ })).toBeVisible();
    await expect(item(page).getByRole('button', { name: /Play the take/ })).toBeVisible();
    await expect(progress(page)).toHaveAttribute('data-recorded', '0');
    await checkScreen(page, 'a take waiting for Keep', 44);

    // Keep sends it: a WAV, to this thing's own key.
    const upload = page.waitForRequest((request) => request.method() === 'PUT' && request.url().includes('/api/recording/'));
    await item(page).getByRole('button', { name: /Keep/ }).click();
    const sent = await upload;
    expect(decodeURIComponent(new URL(sent.url()).pathname)).toBe(`/api/recording/${key}`);
    const body = sent.postDataJSON() as { audio: string; type: string; seconds: number };
    expect(body.type).toBe('audio/wav');
    expect(Buffer.from(body.audio, 'base64').subarray(0, 4).toString('latin1')).toBe('RIFF');
    // The silence at both ends is trimmed off: about the 0.8 s of sound, not the 1.2 s recorded.
    expect(body.seconds).toBeGreaterThan(0.7);
    expect(body.seconds).toBeLessThan(1.05);
    expect((await sent.response())?.status()).toBe(200);

    await expect(progress(page)).toHaveAttribute('data-recorded', '1');
    await expect(progress(page)).toHaveText(`1 of ${total} recorded`);
    await expect(item(page).getByRole('status')).toHaveText(`Kept: ${said}.`);
    // On to the next thing not yet recorded.
    await expect(item(page).locator('[data-recording-place]')).toHaveText(/^2 of 20 in this sitting \(1 recorded\)/);
    await expect(item(page)).not.toHaveAttribute('data-recording-key', key);
    await expect(page.getByLabel('Sitting').locator('option').first()).toHaveText(/\(1 of 20\)$/);

    // The app opened again: the server remembers it.
    // (The page's own address stays, so a fresh launch opens on its PIN gate.)
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Grown-ups only' })).toBeVisible();
    await expect(page.getByRole('button', { name: '1', exact: true })).toBeVisible();
    await typePin(page);
    await expect(page.getByRole('heading', { name: 'Hindi recordings' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Record this one' })).toBeVisible();
    await expect(page.getByText('Checking what has been recorded…')).toHaveCount(0);
    await expect(progress(page)).toHaveAttribute('data-recorded', '1');
    // The page opens on the first thing still to record; the one before it is listed as recorded.
    await expect(item(page).locator('[data-recording-place]')).toHaveText(/^2 of 20 in this sitting \(1 recorded\)/);
    await item(page).getByRole('button', { name: /Back/ }).click();
    await expect(item(page)).toHaveAttribute('data-recording-key', key);
    await expect(item(page)).toHaveAttribute('data-recorded-here', '');
    await expect(item(page)).toContainText('Recorded. The app says this one in your voice.');
    await expect(item(page).getByRole('button', { name: /Record again/ })).toBeVisible();
    await expect(item(page).getByRole('button', { name: /Play our recording/ })).toBeVisible();
    await checkScreen(page, 'a thing already recorded', 44);

    // Remove takes it away again, for everyone in the family.
    await item(page).getByRole('button', { name: /Remove our recording/ }).click();
    await expect(item(page).getByRole('status')).toHaveText('Removed. The computer voice says this one again.');
    await expect(progress(page)).toHaveAttribute('data-recorded', '0');
    await expect(item(page)).not.toHaveAttribute('data-recorded-here', '');
  });

  test('a take with nothing kept: Again records afresh, and leaving the page saves nothing', async ({ page }) => {
    test.setTimeout(180_000);
    await fakeMic(page);
    await hearHindi(page);
    const uploads: string[] = [];
    page.on('request', (request) => {
      if (/\/api\/recording\//.test(request.url()) && request.method() !== 'GET') uploads.push(request.method());
    });
    await openSettingsBehindPin(page);
    await openRecorder(page);
    await item(page).getByRole('button', { name: 'Record', exact: true }).click();
    await item(page).getByRole('button', { name: /Stop/ }).click();
    await expect(item(page)).toHaveAttribute('data-recording-step', 'review');
    await item(page).getByRole('button', { name: /Again/ }).click();
    await expect(item(page)).toHaveAttribute('data-recording-step', 'recording');
    await item(page).getByRole('button', { name: /Stop/ }).click();
    await expect(item(page)).toHaveAttribute('data-recording-step', 'review');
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
