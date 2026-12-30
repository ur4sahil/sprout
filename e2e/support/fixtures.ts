import fs from 'node:fs';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test as base } from '@playwright/test';
import { runPassword } from './password';
import { BASE_URL, COUNTER, POOL_SIZE, WORKER_LOG, poolEmail } from './paths';
import type { StripOptions } from './strip';
import { standInStrip } from './strip';

export const PASSWORD = runPassword();
export const SAME_MESSAGE = 'That email or password is not right.';

// A made-up address on the family list that no other test has used.
export function listedEmail(): string {
  const next = Number(fs.readFileSync(COUNTER, 'utf8'));
  if (next >= POOL_SIZE) throw new Error('The pool of test addresses ran out. Raise POOL_SIZE.');
  fs.writeFileSync(COUNTER, String(next + 1));
  return poolEmail(next);
}

export function strangerEmail(): string {
  return `stranger-${Date.now()}-${Math.floor(performance.now())}@example.com`;
}

export function logMark(): number {
  return fs.statSync(WORKER_LOG).size;
}

// What the Worker has printed since the mark. The mark is a count of bytes.
export function logAfter(mark: number): string {
  return fs.readFileSync(WORKER_LOG).subarray(mark).toString('utf8');
}

function codesAfter(mark: number): string[] {
  const text = logAfter(mark);
  return [...text.matchAll(/sign-in code: (\d{8})/g)].map((match) => match[1] ?? '');
}

// The local Worker prints the code in its terminal instead of emailing it.
export async function codeAfter(mark: number): Promise<string> {
  let code = '';
  await expect
    .poll(() => {
      code = codesAfter(mark).at(-1) ?? '';
      return code;
    })
    .toMatch(/^\d{8}$/);
  return code;
}

export function codeCountAfter(mark: number): number {
  return codesAfter(mark).length;
}

export function wrongCode(right: string): string {
  return right === '00000000' ? '00000001' : '00000000';
}

export async function openSignedOut(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
}

export async function fillSignIn(page: Page, email: string, password: string): Promise<void> {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
}

export const PIN = '1234';

// Types a PIN on the grown-ups number pad.
export async function typePin(page: Page, pin = PIN): Promise<void> {
  for (const digit of pin) await page.getByRole('button', { name: digit, exact: true }).click();
}

// A family with no PIN yet is asked to choose one before the start screen. Chooses 1234.
export async function choosePinIfAsked(page: Page): Promise<void> {
  const start = page.getByRole('heading', { name: 'Sprout' });
  const choose = page.getByRole('heading', { name: 'Choose a grown-ups PIN' });
  // The start screen can show for a moment before the family record arrives and the app asks for a PIN,
  // so the start screen counts only once it has stayed for a second and a half.
  let steady = 0;
  for (;;) {
    await expect(start.or(choose)).toBeVisible();
    if (await choose.isVisible()) break;
    steady += 250;
    if (steady >= 1500) return;
    await page.waitForTimeout(250);
  }
  await typePin(page);
  await expect(page.getByText('Type it once more.')).toBeVisible();
  await typePin(page);
}

export async function expectStartScreen(page: Page): Promise<void> {
  await expect(page.getByLabel('Email')).toHaveCount(0);
  await choosePinIfAsked(page);
  await expect(page.getByRole('heading', { name: 'Sprout' })).toBeVisible();
  await expect(page).toHaveURL(`${BASE_URL}/`);
}

// Opens the set-password steps and asks for a code. Ends on the code step.
export async function askForCode(page: Page, email: string, link = 'First time here'): Promise<string> {
  await page.getByRole('button', { name: link }).click();
  await expect(page.getByRole('heading', { name: 'Set a password' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  const mark = logMark();
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  return codeAfter(mark);
}

export async function fillNewPassword(page: Page, code: string, password: string, again = password): Promise<void> {
  await page.getByLabel('Code from the email').fill(code);
  await page.getByLabel('New password', { exact: true }).fill(password);
  await page.getByLabel('New password again').fill(again);
  await page.getByRole('button', { name: 'Save password and sign in' }).click();
}

// Signs a new parent up through the screens. Ends on the start screen.
export async function signUp(page: Page, email = listedEmail(), password = PASSWORD): Promise<string> {
  await openSignedOut(page);
  const code = await askForCode(page, email);
  await fillNewPassword(page, code, password);
  await expectStartScreen(page);
  return email;
}

// What the device record in IndexedDB says about the sign-in.
export async function savedSignIn(page: Page): Promise<{ email: string | null; expiresAt: string | null } | null> {
  return page.evaluate(
    () =>
      new Promise<{ email: string | null; expiresAt: string | null } | null>((resolve) => {
        const request = indexedDB.open('sprout');
        request.onerror = () => resolve(null);
        request.onsuccess = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains('device')) {
            db.close();
            resolve(null);
            return;
          }
          const get = db.transaction('device').objectStore('device').get('device');
          get.onsuccess = () => {
            const device = get.result as { signedInEmail?: string | null; sessionExpiresAt?: string | null } | undefined;
            db.close();
            resolve(device ? { email: device.signedInEmail ?? null, expiresAt: device.sessionExpiresAt ?? null } : null);
          };
          get.onerror = () => resolve(null);
        };
      }),
  );
}

// The server no longer accepts this device's session. The app stays open for this launch,
// notices in the background, and locks at the next launch.
export async function expectLockedAtNextLaunch(page: Page): Promise<void> {
  await page.goto('/');
  await expectStartScreen(page);
  await expect.poll(async () => (await savedSignIn(page))?.email ?? null).toBeNull();
  await openSignedOut(page, '/');
}

// Ends the session on the server only, as another device or the server itself would.
export async function signOutByApi(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const reply = await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    return reply.status;
  });
}

// Signs out the way the app does: the server session ends and the device forgets the sign-in.
export async function signOutFully(page: Page): Promise<void> {
  expect(await signOutByApi(page)).toBe(200);
  await expectLockedAtNextLaunch(page);
}

interface Fixtures {
  // Fails a test if the page throws or logs an error nobody expected.
  problems: string[];
  // Every test address belongs to the one test family, so they would all share one backup file.
  // By default a test sees a server with no backup, and its uploads go nowhere. The sync tests turn this on.
  realBackup: boolean;
  // The iPhone Duo's side strip, stood in for by a safe area this wide on the right (see strip.ts). A project sets it.
  strip: StripOptions['strip'];
}

async function noBackup(context: BrowserContext): Promise<void> {
  await context.route('**/api/backup**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ version: route.request().method() === 'PUT' ? 'not-kept' : null }) }),
  );
}

// For a context a test opens by itself, such as a second iPad: the same silence as every other page.
export async function quiet(context: BrowserContext): Promise<void> {
  await context.addInitScript(silence);
}

// Browser tests make no noise on the machine that runs them. The voice is replaced by a silent one
// that still reports each sentence as finished, and sound effects have no audio output to play through.
// What is said, and when, is checked by the unit tests.
function silence(): void {
  // A whole stand-in for the voice. Assigning over the real object's `speak` is ignored by WebKit.
  const silent = {
    speaking: false,
    pending: false,
    paused: false,
    onvoiceschanged: null,
    getVoices: (): SpeechSynthesisVoice[] => [],
    speak: (utterance: SpeechSynthesisUtterance): void => {
      setTimeout(() => utterance.onend?.(new Event('end') as SpeechSynthesisEvent), 20);
    },
    cancel: (): void => undefined,
    pause: (): void => undefined,
    resume: (): void => undefined,
    addEventListener: (): void => undefined,
    removeEventListener: (): void => undefined,
    dispatchEvent: (): boolean => true,
    silentForTests: true,
  };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: () => silent });
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    Object.defineProperty(window, name, { configurable: true, value: undefined });
  }
}

// True when the page's voice is the silent stand-in and it has no audio output.
export async function isSilent(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const synth = window.speechSynthesis as unknown as { silentForTests?: boolean };
    const w = window as unknown as { AudioContext?: unknown; webkitAudioContext?: unknown };
    return synth.silentForTests === true && w.AudioContext === undefined && w.webkitAudioContext === undefined;
  });
}

export const test = base.extend<Fixtures>({
  realBackup: [false, { option: true }],
  strip: [0, { option: true }],
  context: async ({ context, realBackup, strip }, run) => {
    await context.addInitScript(silence);
    if (strip > 0) await standInStrip(context, strip);
    // A lesson opens on its video (video first). YouTube itself is never loaded in tests: a blank page stands in.
    await context.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>player</title>' }));
    if (!realBackup) await noBackup(context);
    await run(context);
  },
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => {
        // WebKit reports a request that was cut off by leaving the page in these words. Every request the app
        // makes is to its own address, so this is never a real cross-site refusal. The app catches the failure itself.
        if (/due to access control checks/.test(error.message)) return;
        problems.push(`page error: ${error.message}`);
      });
      page.on('console', (message) => {
        if (message.type() !== 'error') return;
        const text = message.text();
        // A browser logs every refused request. Those refusals are what the tests check.
        if (/Failed to load resource/.test(text)) return;
        problems.push(`console error: ${text}`);
      });
      await use(problems);
      expect(problems, 'unexpected errors in the page').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
