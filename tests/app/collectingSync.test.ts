import { beforeEach, describe, expect, it } from 'vitest';
import { saveStickerPlaced, saveStoryFinished } from '../../src/app/collecting';
import { summarise } from '../../src/app/parentSummary';
import { freezeClock } from '../../src/lib/clock';
import { memoryBackend } from '../../src/storage/backend';
import { SEND_AFTER_MS, openRepo, setDataApiForTests, syncFamily } from '../../src/storage/index';
import type { FakeDataApi } from '../../src/storage/online';
import { fakeDataApi, trackedBackend } from '../../src/storage/online';
import type { Repo } from '../../src/storage/repo';
import { makeRepo } from '../../src/storage/repoCore';
import type { Child } from '../../src/storage/schema';
import type { Syncer } from '../../src/storage/sync';
import { makeSyncer } from '../../src/storage/sync';
import { T, child, state } from '../storage/fixtures';

// A grown-up changes a setting on the phone while a child collects something on the iPad, which has not fetched it.
// The collecting used to stamp the child's record as newer, and the old settings won on every device.

let api: FakeDataApi;
let phone: { repo: Repo; sync: Syncer };
const minutes = (each: Child | undefined): number | undefined => each?.settings.dailyMinutes;

beforeEach(async () => {
  freezeClock(new Date(T(5)));
  api = fakeDataApi();
  setDataApiForTests(api, memoryBackend());
  const backend = trackedBackend(memoryBackend());
  const repo = makeRepo(backend);
  phone = { repo, sync: makeSyncer(repo, backend, api) };
  await repo.saveChild(child('a'));
  await repo.saveSkillState(state('a', 'M-K-A1', { score: 100, bestScore: 100, masteredAt: T(2) }));
  await phone.sync.run();
  await syncFamily();
});

async function settingOnPhone(): Promise<void> {
  const now = (await phone.repo.listChildren())[0] as Child;
  await phone.repo.saveChild({ ...now, settings: { ...now.settings, dailyMinutes: 30 }, updatedAt: T(5, 1) });
  await phone.sync.run();
}

async function settled(): Promise<Child[]> {
  await syncFamily();
  await phone.sync.run();
  await syncFamily();
  const server = api.rows().find((row) => row.store === 'children')?.value as Child;
  return [(await (await openRepo()).repo.listChildren())[0] as Child, (await phone.repo.listChildren())[0] as Child, server];
}

describe('what a child collects never undoes a setting', () => {
  it('a sticker and a story keep the new setting, and are kept themselves', async () => {
    const ipad = (await (await openRepo()).repo.listChildren())[0] as Child;
    await settingOnPhone();
    freezeClock(new Date(T(5, 2)));
    await saveStickerPlaced(ipad, 'first');
    await saveStoryFinished(ipad, 'ep-1', '2026-03-05');
    for (const each of await settled()) {
      expect(minutes(each)).toBe(30);
      expect(each.stickersPlaced).toEqual(['first']);
      expect(each.storiesRead).toHaveLength(1);
    }
  });

  it('the server has the new setting straight away, without waiting for the phone', async () => {
    const ipad = (await (await openRepo()).repo.listChildren())[0] as Child;
    await settingOnPhone();
    await saveStickerPlaced(ipad, 'first');
    await new Promise((resolve) => setTimeout(resolve, SEND_AFTER_MS + 100)); // past the send that follows every change
    const server = api.rows().find((row) => row.store === 'children')?.value as Child;
    expect(server).toMatchObject({ settings: { dailyMinutes: 30 }, stickersPlaced: ['first'] });
  });

  it("this week's levels keep it too, on a dashboard handed an old copy of the child", async () => {
    const ipad = (await (await openRepo()).repo.listChildren())[0] as Child;
    await settingOnPhone();
    freezeClock(new Date(T(5, 2)));
    await summarise(ipad);
    for (const each of await settled()) {
      expect(minutes(each)).toBe(30);
      expect(each.levelWeeks).toHaveLength(1);
    }
  });
});
