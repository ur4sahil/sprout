import { beforeEach, describe, expect, it } from 'vitest';
import { loadChildDay } from '../../src/app/childDay';
import { mixedBagOrder } from '../../src/app/mixedBag';
import type { PlanPart } from '../../src/app/todaysPlan';
import { CATALOGUE_VERSION } from '../../src/content/catalogue';
import { LADDERS } from '../../src/content/ladders';
import { addDays, freezeClock, localDayOf } from '../../src/lib/clock';
import type { Backend } from '../../src/storage/backend';
import { memoryBackend } from '../../src/storage/backend';
import { openRepo, setDataApiForTests, syncFamily } from '../../src/storage/index';
import type { FakeDataApi } from '../../src/storage/online';
import { fakeDataApi, trackedBackend } from '../../src/storage/online';
import type { Repo } from '../../src/storage/repo';
import { makeRepo } from '../../src/storage/repoCore';
import type { Attempt, Child, SkillState } from '../../src/storage/schema';
import { defaultSettings, newSkillState, withHindi } from '../../src/storage/schema';
import { makeSyncer } from '../../src/storage/sync';
import { NOW } from './practiceHelpers';

// Dec 5, 2026: a device that had been put away for two weeks opened. The profile picker loads each child's day at
// once, from the device's own copy, and the plan it chose there was kept before the launch sync had merged in two
// weeks of answers: a skill mastered three days before came back as the day's new skill, on every device, all day.
// A device now keeps plan choices only once it has merged the server's records since it opened, and a kept choice
// that turns out wrong (a stale device saved it before this fix) is chosen again.

const ISO = NOW.toISOString();
const child: Child = { id: 'kid-1', name: 'Robin', avatar: '🐢', grade: '1', settings: { ...withHindi(defaultSettings('1'), false), planMixed: false }, resetAt: null, levelWeeks: [], storiesRead: [], stickersPlaced: [], hindiDefaulted: true, createdAt: ISO, updatedAt: ISO, deletedAt: null };

let api: FakeDataApi;
let device: Backend; // the device put away for two weeks
let other: { repo: Repo; run: () => Promise<unknown> }; // the device used every day

beforeEach(async () => {
  freezeClock(NOW);
  api = fakeDataApi();
  device = memoryBackend();
  setDataApiForTests(api, device);
  const backend = trackedBackend(memoryBackend());
  const repo = makeRepo(backend);
  const syncer = makeSyncer(repo, backend, api);
  other = { repo, run: () => syncer.run() };
  await repo.saveChild(child);
  for (const subject of ['math', 'ela'] as const) {
    await repo.saveDiagnosticProgress({ childId: child.id, subject, ladders: {}, sittings: 1, done: true, lastSittingDay: '', updatedAt: ISO });
    await repo.addAward({ childId: child.id, awardId: `diagnostic:${subject}`, earnedAt: ISO });
  }
  await other.run();
  // Weeks ago the put-away device synced once: it has the child, and none of what came after.
  const before = trackedBackend(device);
  const old = makeRepo(before);
  await old.updateDeviceState({ catalogueVersion: CATALOGUE_VERSION });
  await makeSyncer(old, before, api).run();
});

const newOf = (plan: PlanPart[]): string | null => {
  const part = plan.find((each) => each.kind === 'new');
  return part?.kind === 'new' ? part.skillId : null;
};
const practiceOf = (plan: PlanPart[], subject: string): string | null => {
  const part = plan.find((each) => each.kind === 'keepGoing' && each.subject === subject);
  return part?.kind === 'keepGoing' ? part.skillId : null;
};

// On the device used every day: the skill answered `count` times `days` ago and mastered then.
async function masterElsewhere(skillId: string, count: number, days: number): Promise<void> {
  const at = addDays(ISO, -days);
  const day = localDayOf(at);
  for (let i = 0; i < count; i += 1) {
    const attempt: Attempt = { id: `${skillId}-${i}`, childId: child.id, skillId, sessionId: `s-${skillId}`, level: 1, seed: i, itemType: 'choice', response: { index: 0 }, source: 'app', contentVersion: 1, snapshot: { prompt: '', correct: '', given: '' }, correct: true, hinted: false, ms: 3000, scoreBefore: 0, scoreAfter: 0, kind: 'practice', day, createdAt: at };
    await other.repo.addAttempt(attempt);
  }
  const state: SkillState = { ...newSkillState(child.id, skillId, at), attempts: count, correct: count, score: 100, bestScore: 100, streak: count, recent: Array.from({ length: Math.min(count, 10) }, () => true), masteredAt: at, reviewBox: 1, reviewDueAt: addDays(ISO, 5), lastPracticedAt: at, updatedAt: at };
  await other.repo.saveSkillState(state);
}

describe('a device that has not caught up never keeps the plan it chooses', () => {
  for (const days of [3, 20]) {
    it(`before its first sync it shows a plan but keeps none; after it, the plan it keeps has no mastered skill (mastered ${days} days ago)`, async () => {
      const repo = (await openRepo()).repo;
      // What the put-away device would choose from its old copy: a new skill and a Math practice skill.
      const first = await loadChildDay(child);
      const staleNew = newOf(first.plan);
      const staleMath = practiceOf(first.plan, 'math');
      expect(staleNew).not.toBeNull();
      expect(staleMath).not.toBeNull();
      expect(await repo.getDayPlan(child.id)).toBeNull(); // shown, not kept
      // Meanwhile both were mastered on the other device.
      await masterElsewhere(staleNew as string, 19, days);
      await masterElsewhere(staleMath as string, 10, days);
      await other.run();
      // Still not caught up: the same old choice is shown again, and still not kept.
      expect(newOf((await loadChildDay(child)).plan)).toBe(staleNew);
      expect(await repo.getDayPlan(child.id)).toBeNull();
      // The launch sync merges the server's records in: now the plan is chosen from them, and kept.
      expect((await syncFamily()).outcome).toBe('done');
      const day = await loadChildDay(child);
      const kept = await repo.getDayPlan(child.id);
      expect(newOf(day.plan)).not.toBe(staleNew);
      expect(practiceOf(day.plan, 'math')).not.toBe(staleMath);
      expect(kept?.newSkill?.skillId).toBe(newOf(day.plan));
      expect(kept?.practice.math?.skillId).toBe(practiceOf(day.plan, 'math'));
      const states = await repo.getSkillStates(child.id);
      for (const skillId of [newOf(day.plan), practiceOf(day.plan, 'math')]) expect(states.find((state) => state.skillId === skillId)?.masteredAt ?? null).toBeNull();
    });
  }

  it('a bad choice a stale device kept before this fix is chosen again by the next device that reads it', async () => {
    const repo = (await openRepo()).repo;
    const staleNew = newOf((await loadChildDay(child)).plan) as string;
    await masterElsewhere(staleNew, 19, 3);
    await other.run();
    await syncFamily();
    // As the put-away device kept it on Dec 5: the mastered skill as the new skill, chosen just now.
    const at = addDays(ISO, -0.001);
    await repo.saveDayPlan({ childId: child.id, day: localDayOf(ISO), newSkill: { skillId: staleNew, at }, practice: {}, hindiMix: null, hindiNew: null, changedAt: null, updatedAt: at });
    const day = await loadChildDay(child);
    expect(newOf(day.plan)).not.toBe(staleNew);
    const kept = await repo.getDayPlan(child.id);
    expect(kept?.newSkill?.skillId).toBe(newOf(day.plan));
    expect((kept?.newSkill?.at ?? '') > at).toBe(true); // later, so the merge on every device takes it
  });

  it('the Mixed bag never asks a skill that is mastered, whatever its score says', () => {
    const slipped: SkillState = { ...newSkillState(child.id, 'M-1-B4', ISO), attempts: 19, score: 99, masteredAt: ISO };
    const going: SkillState = { ...newSkillState(child.id, 'M-1-A7', ISO), attempts: 4, score: 40, lastPracticedAt: ISO };
    expect(mixedBagOrder([slipped, going], LADDERS, child)).not.toContain('M-1-B4');
  });
});
