// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { runHindiDefault } from '../../src/app/hindiDefault';
import { mergeChild } from '../../src/engine/merge';
import { memoryBackend } from '../../src/storage/backend';
import type { FakeDataApi, TrackedBackend } from '../../src/storage/online';
import { fakeDataApi, trackedBackend } from '../../src/storage/online';
import type { Repo } from '../../src/storage/repo';
import { makeRepo } from '../../src/storage/repoCore';
import type { Child } from '../../src/storage/schema';
import { defaultSettings, withHindi } from '../../src/storage/schema';
import type { Syncer } from '../../src/storage/sync';
import { makeSyncer } from '../../src/storage/sync';
import { T, child } from '../storage/fixtures';

// Hindi is on by default (the owner's choice, Nov 30, 2026). A child saved before that day, with Hindi off because
// off was then the default, is turned on once. After that only a grown-up's switch changes it: the one time never
// runs again for the child, on this device or any other, and never turns back on what a grown-up turned off.

interface Device {
  repo: Repo;
  backend: TrackedBackend;
  sync: Syncer;
}
let api: FakeDataApi;
function device(): Device {
  const backend = trackedBackend(memoryBackend());
  const repo = makeRepo(backend);
  return { repo, backend, sync: makeSyncer(repo, backend, api) };
}
// A child as saved before the change: Hindi off, no Hindi part in the plan, never turned on by the one time.
const old = (id: string, change: Partial<Child> = {}): Child => child(id, { settings: withHindi(defaultSettings('K'), false), hindiDefaulted: false, ...change });
const only = async (repo: Repo, id = 'a'): Promise<Child> => {
  const found = (await repo.listChildren()).find((each) => each.id === id);
  if (!found) throw new Error(`no child ${id}`);
  return found;
};
// A grown-up's switch in Settings: the switch, a new updatedAt, and the child is past the one time.
const switched = (from: Child, on: boolean, at: string): Child => ({ ...from, settings: withHindi(from.settings, on), hindiDefaulted: true, updatedAt: at });
const hindiOf = (who: Child): { hindi: boolean; part: boolean; defaulted: boolean } => ({ hindi: who.settings.hindi, part: who.settings.planPractice.includes('hindi'), defaulted: who.hindiDefaulted });
const ON = { hindi: true, part: true, defaulted: true };
const OFF = { hindi: false, part: false, defaulted: true };

beforeEach(() => {
  api = fakeDataApi();
});

describe('the one-time turning on', () => {
  it('turns Hindi on for every child saved before it was the default, with its plan part, and changes nothing else', async () => {
    const { repo } = device();
    const before = old('a', { settings: { ...withHindi(defaultSettings('1'), false), planPractice: ['ela'], calm: true } });
    await repo.saveChild(before);
    await repo.saveChild(old('b'));
    expect(await runHindiDefault(repo)).toBe(2);
    const after = await only(repo);
    expect(after).toEqual({ ...before, settings: { ...before.settings, hindi: true, planPractice: ['ela', 'hindi'] }, hindiDefaulted: true });
    // Not a grown-up's change: the record keeps its time, so a copy a grown-up changed since still wins a merge.
    expect(after.updatedAt).toBe(before.updatedAt);
    expect(hindiOf(await only(repo, 'b'))).toEqual(ON);
  });

  it('runs once: a second run changes nothing and saves nothing', async () => {
    const a = device();
    await a.repo.saveChild(old('a'));
    expect(await runHindiDefault(a.repo)).toBe(1);
    await a.sync.run();
    expect(await a.sync.waiting()).toBe(0);
    expect(await runHindiDefault(a.repo)).toBe(0);
    expect(await a.sync.waiting()).toBe(0);
  });

  it('never turns back on what a grown-up turned off', async () => {
    const { repo } = device();
    await repo.saveChild(old('a'));
    await runHindiDefault(repo);
    await repo.saveChild(switched(await only(repo), false, T(5)));
    expect(await runHindiDefault(repo)).toBe(0);
    expect(hindiOf(await only(repo))).toEqual(OFF);
  });

  it('leaves alone a child made since: on, or turned off on the setup screen', async () => {
    const { repo } = device();
    await repo.saveChild(child('a'));
    await repo.saveChild(child('b', { settings: withHindi(defaultSettings('K'), false) }));
    expect(await runHindiDefault(repo)).toBe(0);
    expect(hindiOf(await only(repo, 'a'))).toEqual(ON);
    expect(hindiOf(await only(repo, 'b'))).toEqual(OFF);
  });

  it('a child record from before the switch existed is turned on too', async () => {
    const { repo, backend } = device();
    const without = (record: object, field: string): object => Object.fromEntries(Object.entries(record).filter(([name]) => name !== field));
    const before = old('a');
    await backend.write({ puts: [{ store: 'children', key: 'a', value: { ...without(before, 'hindiDefaulted'), settings: without(before.settings, 'hindi') } }] });
    expect(await runHindiDefault(repo)).toBe(1);
    expect(hindiOf(await only(repo))).toEqual(ON);
  });
});

describe('merging two copies of a child', () => {
  const stepped = (from: Child): Child => ({ ...from, settings: withHindi(from.settings, true), hindiDefaulted: true });

  it('once the one time has been done on either copy, it has been done', () => {
    const plain = old('a');
    for (const [local, incoming] of [[plain, stepped(plain)], [stepped(plain), plain]] as const) expect(hindiOf(mergeChild(local, incoming))).toEqual(ON);
    expect(mergeChild(plain, plain).hindiDefaulted).toBe(false);
  });

  it('a grown-up turning Hindi off beats the one time done later on another device from an older copy', () => {
    const plain = old('a');
    const off = switched(stepped(plain), false, T(5));
    for (const [local, incoming] of [[off, stepped(plain)], [stepped(plain), off]] as const) expect(hindiOf(mergeChild(local, incoming))).toEqual(OFF);
  });

  it('a later change to something else on a copy not yet turned on keeps that change and takes the switch from the copy that was', () => {
    const plain = old('a');
    const renamed: Child = { ...plain, name: 'New name', updatedAt: T(7) };
    // The other copy had the one time only: Hindi comes on.
    for (const [local, incoming] of [[renamed, stepped(plain)], [stepped(plain), renamed]] as const) {
      const merged = mergeChild(local, incoming);
      expect(merged.name).toBe('New name');
      expect(hindiOf(merged)).toEqual(ON);
    }
    // The other copy was turned off by a grown-up after the one time: it stays off, and is never turned on again.
    const off = switched(stepped(plain), false, T(5));
    for (const [local, incoming] of [[renamed, off], [off, renamed]] as const) {
      const merged = mergeChild(local, incoming);
      expect(merged.name).toBe('New name');
      expect(hindiOf(merged)).toEqual(OFF);
    }
  });

  it('two copies that both had the one time merge as before: the later one wins', () => {
    const on = stepped(old('a'));
    const off = switched(on, false, T(5));
    const onAgain = switched(off, true, T(6));
    expect(hindiOf(mergeChild(off, onAgain))).toEqual(ON);
    expect(hindiOf(mergeChild(onAgain, off))).toEqual(ON);
    expect(hindiOf(mergeChild(on, off))).toEqual(OFF);
  });
});

describe('two devices', () => {
  // Both devices hold the child as it was before the change, and the server has it too.
  async function pair(): Promise<[Device, Device]> {
    const a = device();
    const b = device();
    await a.repo.saveChild(old('a'));
    await a.sync.run();
    await b.sync.run();
    expect(hindiOf(await only(b.repo))).toEqual({ hindi: false, part: false, defaulted: false });
    return [a, b];
  }

  it('the one time done on one device reaches the server and the other device, which then has nothing to do', async () => {
    const [a, b] = await pair();
    expect(await runHindiDefault(a.repo)).toBe(1);
    await a.sync.run();
    expect(api.rows().find((row) => row.store === 'children')?.value).toMatchObject({ hindiDefaulted: true, settings: { hindi: true } });
    await b.sync.run();
    expect(hindiOf(await only(b.repo))).toEqual(ON);
    expect(await runHindiDefault(b.repo)).toBe(0);
    expect(await b.sync.waiting()).toBe(0);
  });

  it('both devices doing it before they sync agree, and settle with nothing left to send', async () => {
    const [a, b] = await pair();
    await runHindiDefault(a.repo);
    await runHindiDefault(b.repo);
    await a.sync.run();
    await b.sync.run();
    await a.sync.run();
    await b.sync.run();
    expect(hindiOf(await only(a.repo))).toEqual(ON);
    expect(hindiOf(await only(b.repo))).toEqual(ON);
    expect(await a.sync.waiting()).toBe(0);
    expect(await b.sync.waiting()).toBe(0);
  });

  it('turned off on one device stays off on both, however the other device comes to it, and they never flip-flop', async () => {
    const [a, b] = await pair();
    // Device A: the one time, then a grown-up turns Hindi off. Device B was offline all along and does the one
    // time itself, from its old copy, afterwards.
    await runHindiDefault(a.repo);
    await a.repo.saveChild(switched(await only(a.repo), false, T(5)));
    await a.sync.run();
    await runHindiDefault(b.repo);
    expect(hindiOf(await only(b.repo))).toEqual(ON);
    for (let round = 0; round < 3; round += 1) {
      await b.sync.run();
      await runHindiDefault(b.repo);
      await a.sync.run();
      await runHindiDefault(a.repo);
      expect(hindiOf(await only(a.repo)), `A, round ${round}`).toEqual(OFF);
      expect(hindiOf(await only(b.repo)), `B, round ${round}`).toEqual(OFF);
    }
    expect(await a.sync.waiting()).toBe(0);
    expect(await b.sync.waiting()).toBe(0);
    expect(api.rows().find((row) => row.store === 'children')?.value).toMatchObject({ hindiDefaulted: true, settings: { hindi: false } });
  });

  it('turned off, then a device still holding the old copy changes something else: Hindi stays off', async () => {
    const [a, b] = await pair();
    await runHindiDefault(a.repo);
    await a.repo.saveChild(switched(await only(a.repo), false, T(5)));
    await a.sync.run();
    // Device B, offline and never turned on, saves a new name later.
    await b.repo.saveChild({ ...(await only(b.repo)), name: 'New name', updatedAt: T(8) });
    await b.sync.run();
    await runHindiDefault(b.repo);
    await a.sync.run();
    await runHindiDefault(a.repo);
    for (const each of [a, b]) {
      const now = await only(each.repo);
      expect(now.name).toBe('New name');
      expect(hindiOf(now)).toEqual(OFF);
    }
  });
});
