import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_OPEN_JOBS, MAX_PHOTOS, PHOTO_LIFE_MS, STUCK_MS } from '../../worker/markPhoto';
import { markPhotoKey } from '../../worker/store';
import type { Harness } from './harness';
import { OTHER_PARENT, makeHarness } from './harness';

// Photo marking (plan section 21, W6): the app's routes need a session and keep to the family; the marking
// computer's routes answer only to MARKER_KEY; jobs are claimed oldest first; photos are deleted once read, or after
// a day.

const KEY = 'marker-key-for-tests-0123456789abcdef0123';
let h: Harness;
let cookie: string;

const jpeg = (tag: string): string => btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0) + tag);
const job = (sheetId = 'sheet-1') => ({ kind: 'sprout-sheet', version: 1, sheetId, photos: 1, questions: [{ number: 1, form: 'write', type: 'numberPad', page: null, marks: 'number', how: 'a number in a box' }] });
const upload = (body: unknown = { job: job(), photos: [jpeg('page one')] }, as: string | null = cookie) => h.call('POST', '/api/mark-photo', body, { cookie: as });
const machine = (method: string, path: string, body?: unknown, key: string | null = KEY) =>
  h.call(method, path, body, { origin: null, headers: key === null ? {} : { 'X-Marker-Key': key } });
const next = async (): Promise<{ job: { id: string; description: unknown; photos: string[] } | null }> => (await (await machine('POST', '/api/marker/next')).json()) as never;
const idOf = async (reply: Response): Promise<string> => ((await reply.json()) as { id: string }).id;

beforeEach(async () => {
  h = makeHarness();
  cookie = await h.signUp();
  h.deps.markerKey = KEY;
});

describe('the app routes', () => {
  it('need a session, and the app itself for the upload', async () => {
    expect((await upload(undefined, null)).status).toBe(401);
    expect((await h.call('POST', '/api/mark-photo', { job: job(), photos: [jpeg('x')] }, { cookie, origin: 'https://evil.example' })).status).toBe(403);
    expect((await h.call('GET', '/api/mark-photo/aaaaaaaaaaaaaaaaaaaaaa')).status).toBe(401);
    expect(h.markJobs.rows()).toEqual([]);
  });

  it('stores the photos and a waiting job, rings the marking computer, and answers its status', async () => {
    const reply = await upload({ job: job(), photos: [jpeg('one'), jpeg('two')] });
    expect(reply.status).toBe(200);
    const id = await idOf(reply);
    expect(h.markPhotos.keys()).toEqual([markPhotoKey(id, 0), markPhotoKey(id, 1)]);
    expect(h.markerBell.rings).toBe(1);
    const status = (await (await h.call('GET', `/api/mark-photo/${id}`, undefined, { cookie })).json()) as { status: string; result: unknown };
    expect(status).toMatchObject({ id, status: 'waiting', result: null });
  });

  it('refuses what is not a job and photos', async () => {
    expect((await upload({ job: 'x', photos: [jpeg('x')] })).status).toBe(400);
    expect((await upload({ job: job(), photos: [] })).status).toBe(400);
    expect((await upload({ job: job(), photos: [btoa('not a picture')] })).status).toBe(400);
    expect((await upload({ job: job(), photos: Array.from({ length: MAX_PHOTOS + 1 }, () => jpeg('x')) })).status).toBe(400);
    expect(h.markJobs.rows()).toEqual([]);
  });

  it('page by page: a 30-page sheet is 30 one-photo jobs, all taken; a family may not pile up more than MAX_OPEN_JOBS', async () => {
    for (let page = 1; page <= 30; page += 1) expect((await upload({ job: { ...job(), sheetPage: page, sheetPages: 30 }, photos: [jpeg(`page ${page}`)] })).status).toBe(200);
    expect(h.markJobs.rows()).toHaveLength(30);
    expect(h.markJobs.rows().every((row) => row.photos === 1)).toBe(true);
    // The description is kept as sent, the page with it.
    expect(h.markJobs.rows().map((row) => (JSON.parse(row.job) as { sheetPage: number }).sheetPage).sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    for (let more = 30; more < MAX_OPEN_JOBS; more += 1) expect((await upload()).status).toBe(200);
    const refused = await upload();
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: 'too_many' });
    expect(h.markJobs.rows()).toHaveLength(MAX_OPEN_JOBS);
    // One read (its photos deleted) makes room again.
    const claimed = await next();
    await machine('POST', `/api/marker/result/${claimed.job?.id ?? ''}`, { readings: { '1': '4' } });
    expect((await upload()).status).toBe(200);
    // Another family is not held back by this one.
    h.deps.familyOf = async (email) => (email === OTHER_PARENT ? 'family-two' : 'family');
    const other = await h.signUp(OTHER_PARENT);
    expect((await upload(undefined, other)).status).toBe(200);
  });

  it('uploads sent side by side cannot pass the cap together, and one turned away leaves no photo behind', async () => {
    for (let i = 0; i < MAX_OPEN_JOBS - 1; i += 1) expect((await upload()).status).toBe(200);
    const replies = await Promise.all([upload(), upload(), upload()]);
    expect(replies.map((reply) => reply.status).sort((x, y) => x - y)).toEqual([200, 429, 429]);
    expect(h.markJobs.rows()).toHaveLength(MAX_OPEN_JOBS);
    expect(h.markPhotos.keys()).toHaveLength(MAX_OPEN_JOBS);
  });

  it("keeps to the family: another family's parent never sees the job", async () => {
    const id = await idOf(await upload());
    // The invited parent of another family.
    h.deps.familyOf = async (email) => (email === OTHER_PARENT ? 'family-two' : 'family');
    const other = await h.signUp(OTHER_PARENT);
    expect((await h.call('GET', `/api/mark-photo/${id}`, undefined, { cookie: other })).status).toBe(404);
    expect((await h.call('GET', `/api/mark-photo/${id}`, undefined, { cookie })).status).toBe(200);
  });
});

describe('the marking computer routes', () => {
  it('refuse a missing or wrong key, and everything while MARKER_KEY is not set', async () => {
    await upload();
    expect((await machine('POST', '/api/marker/next', {}, null)).status).toBe(401);
    expect((await machine('POST', '/api/marker/next', {}, `${KEY}x`)).status).toBe(401);
    expect((await machine('GET', '/api/marker/socket', undefined, 'nope')).status).toBe(401);
    // A session is no key.
    expect((await h.call('POST', '/api/marker/next', {}, { cookie })).status).toBe(401);
    h.deps.markerKey = null;
    expect((await machine('POST', '/api/marker/next')).status).toBe(401);
    expect((await machine('GET', '/api/marker/socket', undefined)).status).toBe(401);
    expect(h.markJobs.rows()[0]?.status).toBe('waiting');
  });

  it('the socket needs a WebSocket request, and reaches the doorbell', async () => {
    expect((await machine('GET', '/api/marker/socket')).status).toBe(426);
    const reply = await h.call('GET', '/api/marker/socket', undefined, { headers: { 'X-Marker-Key': KEY, Upgrade: 'websocket' } });
    expect(reply.status).toBe(200);
    expect(h.markerBell.connects).toBe(1);
  });

  it('claims the oldest waiting job first, once, with its description and photos', async () => {
    const first = await idOf(await upload({ job: job('a'), photos: [jpeg('a')] }));
    h.advance(1000);
    const second = await idOf(await upload({ job: job('b'), photos: [jpeg('b1'), jpeg('b2')] }));
    const one = await next();
    expect(one.job?.id).toBe(first);
    expect(one.job?.description).toEqual(job('a'));
    expect(one.job?.photos).toEqual([jpeg('a')]);
    const two = await next();
    expect(two.job?.id).toBe(second);
    expect(two.job?.photos).toEqual([jpeg('b1'), jpeg('b2')]);
    expect((await next()).job).toBeNull();
    const status = (await (await h.call('GET', `/api/mark-photo/${first}`, undefined, { cookie })).json()) as { status: string };
    expect(status.status).toBe('reading');
  });

  it('a job stuck in reading for over 5 minutes can be claimed again', async () => {
    const id = await idOf(await upload());
    expect((await next()).job?.id).toBe(id);
    h.advance(STUCK_MS - 1000);
    expect((await next()).job).toBeNull();
    h.advance(2000);
    expect((await next()).job?.id).toBe(id);
  });

  it('says when a job left half read can be claimed again, so the computer asks once more then', async () => {
    const id = await idOf(await upload());
    const ask = async (): Promise<{ job: { id: string } | null; retryInMs?: number }> => (await (await machine('POST', '/api/marker/next')).json()) as never;
    expect((await ask()).job?.id).toBe(id);
    h.advance(2 * 60_000);
    const told = await ask();
    expect(told.job).toBeNull();
    expect(told.retryInMs).toBe(STUCK_MS - 2 * 60_000 + 1000);
    h.advance(told.retryInMs ?? 0);
    expect((await ask()).job?.id).toBe(id);
    await machine('POST', `/api/marker/result/${id}`, { readings: { '1': '4' } });
    // Nothing is being read: nothing to come back for.
    expect(await ask()).toEqual({ job: null });
  });

  it('stores the result and deletes the photos at once; the app then reads it', async () => {
    const id = await idOf(await upload());
    await next();
    const saved = await machine('POST', `/api/marker/result/${id}`, { readings: { '1': '7', '2': 'unclear' } });
    expect(saved.status).toBe(200);
    expect(h.markPhotos.keys()).toEqual([]);
    const status = (await (await h.call('GET', `/api/mark-photo/${id}`, undefined, { cookie })).json()) as { status: string; result: unknown };
    expect(status).toMatchObject({ status: 'done', result: { readings: { '1': '7', '2': 'unclear' } } });
    // Once only, and only a job being read.
    expect((await machine('POST', `/api/marker/result/${id}`, { readings: {} })).status).toBe(409);
    const unclaimed = await idOf(await upload());
    expect((await machine('POST', `/api/marker/result/${unclaimed}`, { readings: {} })).status).toBe(409);
  });

  it('a reading it could not do fails the job, and its photos go too', async () => {
    const id = await idOf(await upload());
    await next();
    expect((await machine('POST', `/api/marker/result/${id}`, { error: 'model_down' })).status).toBe(200);
    expect(h.markPhotos.keys()).toEqual([]);
    const status = (await (await h.call('GET', `/api/mark-photo/${id}`, undefined, { cookie })).json()) as { status: string };
    expect(status.status).toBe('failed');
  });

  it('refuses a result that is not readings', async () => {
    const id = await idOf(await upload());
    await next();
    expect((await machine('POST', `/api/marker/result/${id}`, { readings: { one: '7' } })).status).toBe(400);
    expect((await machine('POST', `/api/marker/result/${id}`, { readings: { '1': 7 } })).status).toBe(400);
    expect((await machine('POST', `/api/marker/result/${id}`, [])).status).toBe(400);
    expect(h.markPhotos.keys()).toHaveLength(1);
  });

  it('photos of a job not read within 24 hours are deleted on the next call, and the job fails', async () => {
    const old = await idOf(await upload());
    h.advance(PHOTO_LIFE_MS - 60_000);
    const fresh = await idOf(await upload());
    h.advance(120_000);
    // The next claim sweeps first: the old job is gone, the fresh one is handed over.
    expect((await next()).job?.id).toBe(fresh);
    expect(h.markPhotos.keys()).toEqual([markPhotoKey(fresh, 0)]);
    const status = (await (await h.call('GET', `/api/mark-photo/${old}`, undefined, { cookie })).json()) as { status: string; result: unknown };
    expect(status).toMatchObject({ status: 'failed', result: { error: 'expired' } });
  });

  it('a job being read when its day ran out cannot be claimed or finished after', async () => {
    const id = await idOf(await upload());
    await next();
    h.advance(PHOTO_LIFE_MS + 1000);
    expect((await next()).job).toBeNull();
    expect(h.markPhotos.keys()).toEqual([]);
    expect((await machine('POST', `/api/marker/result/${id}`, { readings: { '1': '3' } })).status).toBe(409);
  });
});
