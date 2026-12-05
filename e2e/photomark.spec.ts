import type { APIRequestContext, Page } from '@playwright/test';
import { expect, signUp, test } from './support/fixtures';
import { addChild } from './support/kid';
import { checkScreen } from './support/layout';
import { openParentPage } from './support/parent';
import { BASE_URL, MARKER_KEY } from './support/paths';
import { countPrints, earlierSheets, openHome, openWorksheets, printOnDevice } from './support/sheets';

// Photo marking (plan section 21, W6): a grown-up photographs a finished sheet, the marking computer at home reads
// what the child wrote, and the app compares that with its own key and saves the marks. There is no marking
// computer in a test, so the test plays its part: it claims the job and sends back a reading through the same two
// routes, with the local test server's made-up key (e2e/support/paths.ts).

// A photo: a small JPEG drawn in the page, as a camera would hand over.
async function photo(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 240;
    const pen = canvas.getContext('2d');
    if (!pen) throw new Error('no canvas');
    pen.fillStyle = '#ffffff';
    pen.fillRect(0, 0, 320, 240);
    pen.fillStyle = '#222222';
    pen.fillRect(40, 60, 120, 8);
    pen.fillRect(40, 120, 200, 8);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.8));
    if (!blob) throw new Error('no jpeg');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  });
  return Buffer.from(base64, 'base64');
}

interface ClaimedJob {
  id: string;
  description: { kind: string; sheetId: string; photos: number; questions: { number: number; marks: string; form: string; type: string }[] };
  photos: string[];
}

const marker = (request: APIRequestContext, path: string, body: unknown, key: string | null = MARKER_KEY) =>
  request.post(`${BASE_URL}${path}`, { data: body, headers: { 'Content-Type': 'application/json', ...(key === null ? {} : { 'X-Marker-Key': key }) } });

// The marking computer's first step: take waiting jobs until this sheet's is in hand.
async function claim(request: APIRequestContext, sheetId: string): Promise<ClaimedJob> {
  for (let tries = 0; tries < 20; tries += 1) {
    const reply = await marker(request, '/api/marker/next', {});
    expect(reply.status()).toBe(200);
    const { job } = (await reply.json()) as { job: ClaimedJob | null };
    if (job && job.description.sheetId === sheetId) return job;
    if (!job) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('The photo job never reached the server');
}

// A new family with a kindergartner, a ten-question adding sheet printed, on its marking page.
async function printedSheetToMark(page: Page): Promise<{ sheetId: string; answers: Map<number, string> }> {
  await countPrints(page);
  await signUp(page);
  await addChild(page, 'Robin', 'Kindergarten');
  await openHome(page, 'Robin');
  await openWorksheets(page, 'Robin');
  const form = page.getByRole('region', { name: 'Make a worksheet' });
  await form.getByLabel('What to practise').selectOption('choose');
  await form.getByRole('switch', { name: 'C.4 Add to 10' }).click();
  await form.getByRole('button', { name: /Make the worksheet/ }).click();
  await expect(page.getByRole('article', { name: 'Worksheet' }).locator('li[data-question]')).toHaveCount(11);
  await printOnDevice(page);
  await page.getByRole('button', { name: /Back/ }).click();
  await (await earlierSheets(page)).getByRole('button', { name: 'Mark', exact: true }).click();
  const marking = page.getByRole('region', { name: 'Marking' });
  await expect(marking.getByRole('switch', { name: /was wrong$/ })).toHaveCount(10);
  await expect(marking.getByRole('switch', { name: /not marked$/ })).toHaveCount(10);
  const sheetId = (await marking.getAttribute('data-marking')) ?? '';
  // The key's answer to each counted question, as the marking page prints it: a sum to 10, so a number.
  const answers = new Map<number, string>();
  for (const row of await marking.locator('[data-mark-question]:not([data-together])').all()) {
    const number = Number(await row.getAttribute('data-mark-question'));
    const line = (await row.locator('p').nth(1).textContent()) ?? '';
    const value = /Answer:\D*(\d+)/.exec(line)?.[1];
    if (value === undefined) throw new Error(`No number in "${line}"`);
    answers.set(number, value);
  }
  return { sheetId, answers };
}

test.describe('marking a sheet from a photo', () => {
  test('photos go up one by one as they are taken, the page waits for the marking computer, and its reading sets the switches for the grown-up to check and save, with unread answers left not marked and marked later by hand', async ({ page, request }) => {
    test.setTimeout(300_000);
    // The page's clock can be moved on, to pass the minute after which the computer is taken to be asleep.
    await page.clock.install();
    const { sheetId, answers } = await printedSheetToMark(page);
    const marking = page.getByRole('region', { name: 'Marking' });
    const area = page.locator('[data-photo-marking]');
    // Printed from the device: no page numbers on record, so each photo is read for every question, and the page
    // says at the start that the sheet is not marked by itself.
    await expect(area).toContainText('this sheet is not marked by itself');
    await expect(area).toContainText('This sheet has no page numbers on record');

    // One photo with the camera, then a second page from the library: each goes up as soon as it is ready.
    const jpeg = await photo(page);
    await page.locator('[data-photo-input="camera"]').setInputFiles({ name: 'page-1.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    await expect(area.locator('[data-photo-progress]')).toHaveText('1 photo');
    await expect(area.getByRole('button', { name: /Photo of the next page/ })).toBeVisible();
    await page.locator('[data-photo-input="library"]').setInputFiles({ name: 'page-2.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    await expect(area.locator('[data-photo-progress]')).toHaveText('2 photos');
    await expect(area.locator('[data-photo-slot]')).toHaveCount(2);
    await expect(area.getByRole('status')).toHaveText('Reading the photos…');
    await checkScreen(page, 'photos sent page by page', 44);
    // Nothing is marked yet, and tapping stays possible while it waits.
    await expect(area.locator('[data-photo-countdown]')).toHaveCount(0);
    await expect(area.getByRole('button', { name: /Mark from these photos/ })).toHaveCount(0);
    await expect(marking.getByRole('button', { name: /Save marks/ })).toBeEnabled();
    await expect(marking.getByRole('switch').first()).toBeEnabled();

    // A minute on with nobody reading: the page says the computer is asleep.
    await page.clock.fastForward('01:05');
    await expect(area.getByRole('status')).toHaveText('Waiting for the marking computer to wake up. You can leave this page and come back.');
    await checkScreen(page, 'waiting for the marking computer', 44);

    // The page picks the wait up again when it is opened later: the job is kept on the printed sheet.
    // The way back in is the first button on the worksheets page: the newest sheet not marked yet.
    await page.getByRole('button', { name: 'Done' }).click();
    const newest = page.getByRole('region', { name: 'Mark a sheet' }).getByRole('button', { name: /Mark a finished sheet/ });
    await expect(newest).toHaveAttribute('data-mark-newest', sheetId);
    // The worksheets page says how far the reading is: it goes on while the marking page is closed.
    await expect(page.locator(`[data-sheet-progress="${sheetId}"]`)).toContainText('0 of 2 photos read');
    await newest.click();
    await expect(area.getByRole('status')).toHaveText(/Reading the photos…|Waiting for the marking computer/);

    // The marking computer's part. Without its key nothing is handed over.
    expect((await marker(request, '/api/marker/next', {}, null)).status()).toBe(401);
    expect((await marker(request, '/api/marker/next', {}, 'not-the-key-0123456789abcdef0123456789')).status()).toBe(401);
    // One job a photo, each of one photo.
    const job = await claim(request, sheetId);
    const second = await claim(request, sheetId);
    for (const each of [job, second]) {
      expect(each.photos).toHaveLength(1);
      expect(Buffer.from(each.photos[0] ?? '', 'base64').subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
      expect(each.description.kind).toBe('sprout-sheet');
      expect(each.description.photos).toBe(1);
    }
    // Every counted question is described (the pages are not known), and never its answer.
    const numbers = [...answers.keys()].sort((a, b) => a - b);
    expect(job.description.questions.map((each) => each.number)).toEqual(numbers);
    expect(JSON.stringify(job.description)).not.toMatch(/answer/i);

    // What it "read": every answer as the key has it, but one it could not make out, one it did not report, and one
    // it read as a number that is not the answer.
    const unclear = numbers[2] as number;
    const missing = numbers[7] as number;
    const misread = numbers[4] as number;
    const readings: Record<string, string> = {};
    for (const number of numbers) {
      if (number === missing) continue;
      readings[String(number)] = number === unclear ? 'unclear' : number === misread ? '99' : (answers.get(number) ?? '');
    }
    expect((await marker(request, `/api/marker/result/${job.id}`, { readings }, null)).status()).toBe(401);
    const saved = await marker(request, `/api/marker/result/${job.id}`, { readings });
    expect(saved.status()).toBe(200);
    // A second result for the same job is refused.
    expect((await marker(request, `/api/marker/result/${job.id}`, { readings })).status()).toBe(409);
    // The second photo showed none of them.
    expect((await marker(request, `/api/marker/result/${second.id}`, { readings: Object.fromEntries(numbers.map((number) => [String(number), 'unclear'])) })).status()).toBe(200);

    // Both read. A sheet printed without page marks is never marked by its photos: the page says to check and save,
    // with no countdown and no button of its own.
    const check = area.locator('[data-photo-check]');
    await expect(check.getByRole('status')).toHaveText('The photos are read. Check the marks below, then tap Save marks.', { timeout: 30_000 });
    await expect(area.locator('[data-photo-countdown]')).toHaveCount(0);
    await expect(area.getByRole('button', { name: /Mark from these photos/ })).toHaveCount(0);
    // The switches follow the readings: the misread one is wrong, and the two no photo read are not marked.
    const state = (number: number) => marking.locator(`[data-mark-question="${number}"] [data-mark-state]`);
    await expect(state(misread)).toHaveAttribute('data-mark-state', 'wrong');
    await expect(state(unclear)).toHaveAttribute('data-mark-state', 'none');
    await expect(state(missing)).toHaveAttribute('data-mark-state', 'none');
    await expect(marking.locator('[data-mark-state="right"]')).toHaveCount(7);
    // However long it is left, nothing marks it.
    await page.clock.fastForward('02:00');
    await expect(page.locator('[data-photo-marked], [data-sheet-marked]')).toHaveCount(0);
    await expect(check).toBeVisible();
    await expect(marking.getByRole('button', { name: /Save marks/ })).toBeEnabled();
    await checkScreen(page, 'photos read: check and save', 44);
    // The grown-up's Save marks keeps what was read. A question that was not read is left not marked, never wrong:
    // 7 of the 8 that were read are right, and 2 are not marked.
    await marking.getByRole('button', { name: /Save marks/ }).click();
    const done = page.locator('[data-sheet-marked]');
    await expect(done.getByRole('status')).toHaveText(/^Marked: 7 of 8 right · 2 not marked\. These answers count for \d{4}-\d{2}-\d{2}\.$/, { timeout: 30_000 });
    await expect(marking.getByRole('switch', { name: `${misread} was wrong`, exact: true })).toBeChecked();
    await expect(marking.getByRole('switch', { name: `${misread} was wrong`, exact: true })).toBeDisabled();
    // The two not marked say so, and only they can still be changed.
    await expect(marking.locator('[data-not-marked-note]')).toContainText('2 questions are not marked');
    await expect(marking.locator('[data-mark-state="none"]')).toHaveCount(2);
    for (const number of [unclear, missing]) {
      await expect(state(number)).toHaveAttribute('data-mark-state', 'none');
      await expect(state(number)).toContainText('Not marked: no answer is counted for it.');
      await expect(marking.getByRole('switch', { name: `${number} not marked`, exact: true })).toBeChecked();
      await expect(marking.getByRole('switch', { name: `${number} not marked`, exact: true })).toBeEnabled();
    }
    await expect(marking.getByRole('switch', { name: /not marked$/ })).toHaveCount(2);
    // A photo reading can be wrong, so Undo marking is right beside the score.
    await expect(done.getByRole('button', { name: /Undo marking/ })).toBeVisible();
    // Marked: nothing more to send, and nothing to save until a question not marked is switched back in.
    await expect(page.locator('[data-photo-marking]')).toHaveCount(0);
    await expect(marking.getByRole('button', { name: /Save/ })).toHaveCount(0);
    await checkScreen(page, 'marked from a photo', 44);

    // Saved so far: the earlier sheets say 7 of 8 with 2 not marked, and only 8 answers are in the child's record.
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('[data-nothing-to-mark]')).toBeVisible();
    await expect(page.locator(`[data-sheet-result="${sheetId}"]`)).toContainText('Marked: 7 of 8 from photos · 2 not marked');
    const row = await earlierSheets(page);
    await expect(row.locator('[data-sheet-score]')).toContainText('Marked: 7 of 8 · 2 not marked');

    // The two not marked are marked later, by hand, without undoing the sheet: one was wrong, one right.
    await row.getByRole('button', { name: 'Marked', exact: true }).click();
    await expect(marking.locator('[data-not-marked-note]')).toBeVisible();
    await marking.getByRole('switch', { name: `${unclear} not marked`, exact: true }).click();
    await expect(state(unclear)).toHaveAttribute('data-mark-state', 'right');
    await marking.getByRole('switch', { name: `${unclear} was wrong`, exact: true }).click();
    await expect(state(unclear)).toHaveAttribute('data-mark-state', 'wrong');
    await expect(marking.getByRole('button', { name: 'Save these marks (1)' })).toBeVisible();
    await marking.getByRole('switch', { name: `${missing} not marked`, exact: true }).click();
    await marking.getByRole('button', { name: 'Save these marks (2)' }).click();
    await expect(marking.getByRole('status')).toHaveText(/^Marked: 8 of 10 right\. These answers count for \d{4}-\d{2}-\d{2}\.$/);
    await expect(marking.locator('[data-not-marked-note]')).toHaveCount(0);
    await expect(marking.getByRole('button', { name: /Save/ })).toHaveCount(0);
    await expect(marking.getByRole('switch', { name: /not marked$/ })).toHaveCount(0);
    await expect(marking.getByRole('switch', { name: /was wrong$/ })).toHaveCount(10);
    for (const toggle of await marking.getByRole('switch').all()) await expect(toggle).toBeDisabled();
    await expect(marking.getByRole('switch', { name: `${unclear} was wrong`, exact: true })).toBeChecked();
    await expect(marking.getByRole('switch', { name: `${missing} was wrong`, exact: true })).not.toBeChecked();

    // All ten are in the log as paper answers now, and the list says 8 of 10.
    await page.getByRole('button', { name: 'Done' }).click();
    await expect((await earlierSheets(page)).locator('[data-sheet-score]')).toHaveText(/Marked: 8 of 10\s*$/);
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: /Switch child/ }).click();
    await page.getByRole('button', { name: 'Grown-ups' }).click();
    await openParentPage(page, 'Question log');
    const log = page.getByRole('region', { name: 'Answers' });
    await expect(log.locator('[data-log-count]')).toHaveText('10 answers');
    await expect(log.locator('[data-log-row] [data-paper]')).toHaveCount(10);
  });

  test('a photo the marking computer cannot read leaves the sheet unmarked, with a clear message, and it can still be marked by tapping', async ({ page, request }) => {
    test.setTimeout(240_000);
    const { sheetId } = await printedSheetToMark(page);
    const marking = page.getByRole('region', { name: 'Marking' });
    const area = page.locator('[data-photo-marking]');
    await page.locator('[data-photo-input="camera"]').setInputFiles({ name: 'page-1.jpg', mimeType: 'image/jpeg', buffer: await photo(page) });
    await expect(area.getByRole('status')).toHaveText('Reading the photos…');
    const job = await claim(request, sheetId);
    expect((await marker(request, `/api/marker/result/${job.id}`, { error: 'the photo is too dark' })).status()).toBe(200);
    // Only that photo's tile says so; tapped, it can be tried again or taken again, and the sheet is not marked.
    const tile = area.locator('[data-photo-slot="1"]');
    await expect(tile).toHaveAttribute('data-photo-state', 'problem', { timeout: 30_000 });
    await tile.click();
    await expect(area.getByRole('region', { name: 'Photo 1' }).getByRole('alert')).toHaveText('The marking computer could not read this photo. Try it again, or take it again.');
    await expect(area.getByRole('region', { name: 'Photo 1' }).getByRole('button', { name: /Try again/ })).toBeVisible();
    await expect(page.locator('[data-photo-marked]')).toHaveCount(0);
    await marking.getByRole('switch').first().click();
    await page.getByRole('button', { name: /Save marks/ }).click();
    await expect(marking.getByRole('status')).toContainText('Marked: 9 of 10 right.');
  });

  test('something that is not a picture is refused before anything is sent', async ({ page }) => {
    test.setTimeout(180_000);
    await printedSheetToMark(page);
    const area = page.locator('[data-photo-marking]');
    let sent = 0;
    await page.route('**/api/mark-photo', (route) => {
      sent += 1;
      return route.continue();
    });
    await page.locator('[data-photo-input="camera"]').setInputFiles({ name: 'notes.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('this is not a picture') });
    await expect(area.getByRole('alert')).toHaveText('A photo could not be got ready. Try taking it again.');
    await expect(area.locator('[data-photo-slot]')).toHaveCount(0);
    expect(sent).toBe(0);
  });
});
