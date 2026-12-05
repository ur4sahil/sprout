// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { planChanged } from '../../src/app/dayPlan';
import { planToday } from '../../src/app/todaysPlan';
import type { PlanInput } from '../../src/app/todaysPlan';
import { mergeDayPlan } from '../../src/engine/merge';
import type { TodayPick } from '../../src/engine/recommend';
import { freezeClock } from '../../src/lib/clock';
import { memoryBackend } from '../../src/storage/backend';
import type { FakeDataApi, TrackedBackend } from '../../src/storage/online';
import { fakeDataApi, trackedBackend } from '../../src/storage/online';
import type { Repo } from '../../src/storage/repo';
import { makeRepo } from '../../src/storage/repoCore';
import type { DayPlan } from '../../src/storage/schema';
import { dayPlanSchema, defaultSettings } from '../../src/storage/schema';
import type { Syncer } from '../../src/storage/sync';
import { makeSyncer } from '../../src/storage/sync';
import { child } from './fixtures';

// The plan kept for a child's day (plan section 18, "The plan is remembered"): its own small record, so it reaches the
// other devices without ever touching the child's settings, and two devices always settle on one plan.

const DAY = '2026-03-09';
const at = (minute: number): string => `${DAY}T15:${String(minute).padStart(2, '0')}:00.000Z`;
const plan = (change: Partial<DayPlan> = {}): DayPlan => ({ childId: 'a', day: DAY, newSkill: { skillId: 'M-K-A1', at: at(0) }, practice: { math: { skillId: 'M-K-B1', at: at(0) } }, hindiMix: null, hindiNew: null, changedAt: null, updatedAt: at(0), ...change });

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
beforeEach(() => {
  api = fakeDataApi();
});

describe('mergeDayPlan', () => {
  const one = plan();
  const two = plan({ newSkill: { skillId: 'M-K-C1', at: at(5) }, practice: { math: { skillId: 'M-K-C2', at: at(0) }, ela: { skillId: 'E-K-A1', at: at(5) } }, updatedAt: at(5) });
  const three = plan({ newSkill: null, practice: { reasoning: { skillId: 'R-A1', at: at(2) } }, changedAt: at(3), updatedAt: at(3) });

  it('each choice is settled on its own: the later one wins, and a tie goes to the skill id that sorts first', () => {
    expect(mergeDayPlan(one, two)).toEqual({
      childId: 'a',
      day: DAY,
      hindiMix: null,
      hindiNew: null,
      newSkill: { skillId: 'M-K-C1', at: at(5) },
      practice: { ela: { skillId: 'E-K-A1', at: at(5) }, math: { skillId: 'M-K-B1', at: at(0) } },
      changedAt: null,
      updatedAt: at(5),
    });
    expect(mergeDayPlan(one, three)).toMatchObject({ newSkill: one.newSkill, practice: { math: one.practice.math, reasoning: three.practice.reasoning }, changedAt: at(3) });
  });

  it('the Hindi mix is one choice and the new Hindi skill another: the later wins, a tie to the list that sorts first (Dec 5, 2026)', () => {
    const a = plan({ hindiMix: { skillIds: ['H-1E1', 'H-1E2'], at: at(1) }, hindiNew: { skillId: 'H-1E3', at: at(1) } });
    const b = plan({ hindiMix: { skillIds: ['H-1E2', 'H-1E3'], at: at(4) }, hindiNew: null });
    const tie = plan({ hindiMix: { skillIds: ['H-1E1'], at: at(1) } });
    expect(mergeDayPlan(a, b)).toMatchObject({ hindiMix: b.hindiMix, hindiNew: a.hindiNew });
    expect(mergeDayPlan(b, a)).toEqual(mergeDayPlan(a, b));
    expect(mergeDayPlan(a, tie).hindiMix).toEqual(tie.hindiMix);
    expect(mergeDayPlan(tie, a)).toEqual(mergeDayPlan(a, tie));
    // A record kept before Dec 5, 2026 has neither: it loads with both empty.
    expect(dayPlanSchema.parse({ childId: 'a', day: DAY, newSkill: null, practice: {}, changedAt: null, updatedAt: at(0) })).toMatchObject({ hindiMix: null, hindiNew: null });
  });

  it('gives the same plan whichever way round, however often, and in any grouping', () => {
    const all = [one, two, three];
    for (const a of all) {
      expect(mergeDayPlan(a, a)).toEqual(a);
      for (const b of all) {
        expect(mergeDayPlan(a, b)).toEqual(mergeDayPlan(b, a));
        expect(mergeDayPlan(mergeDayPlan(a, b), b)).toEqual(mergeDayPlan(a, b));
        for (const c of all) expect(mergeDayPlan(mergeDayPlan(a, b), c)).toEqual(mergeDayPlan(a, mergeDayPlan(b, c)));
      }
    }
  });

  it('a later day replaces an earlier one whole', () => {
    const tomorrow = plan({ day: '2026-03-10', newSkill: null, practice: {}, updatedAt: '2026-03-10T09:00:00.000Z' });
    expect(mergeDayPlan(two, tomorrow)).toEqual(tomorrow);
    expect(mergeDayPlan(tomorrow, two)).toEqual(tomorrow);
  });
});

describe('the kept plan in the Repo', () => {
  it('is one record a child, joined with the copy already kept, and saved only when it changes something', async () => {
    const { repo, backend } = device();
    await repo.saveChild(child('a'));
    await repo.saveChild(child('b'));
    expect(await repo.getDayPlan('a')).toBeNull();
    expect(await repo.saveDayPlan(plan())).toEqual(plan());
    await repo.saveDayPlan(plan({ childId: 'b' }));
    // An older choice for the same day does not write over the kept one; a choice for another subject is added.
    const joined = await repo.saveDayPlan(plan({ newSkill: null, practice: { math: { skillId: 'M-K-C1', at: '2026-03-09T14:00:00.000Z' }, ela: { skillId: 'E-K-A1', at: at(1) } }, updatedAt: at(1) }));
    expect(joined).toEqual(plan({ practice: { ela: { skillId: 'E-K-A1', at: at(1) }, math: { skillId: 'M-K-B1', at: at(0) } }, updatedAt: at(1) }));
    expect(await repo.getDayPlan('a')).toEqual(joined);
    expect((await repo.getDayPlan('b'))?.childId).toBe('b');
    // Saving what is already kept writes nothing, so nothing is sent.
    await backend.sent(await backend.waiting());
    await repo.saveDayPlan(joined);
    expect(await backend.waiting()).toEqual([]);
    // The next day's plan replaces it.
    const next = plan({ day: '2026-03-10', updatedAt: '2026-03-10T09:00:00.000Z' });
    await repo.saveDayPlan(next);
    expect(await repo.getDayPlan('a')).toEqual(next);
  });

  it('is exported and imported with the rest, and forgotten when the child is reset', async () => {
    const { repo } = device();
    await repo.saveChild(child('a'));
    await repo.saveDayPlan(plan());
    const file = await repo.exportAll();
    expect(file.dayPlans).toEqual([plan()]);
    const other = makeRepo(memoryBackend());
    expect((await other.importAll(file)).added).toBeGreaterThan(0);
    expect(await other.getDayPlan('a')).toEqual(plan());
    // A file from before plans were kept still loads.
    const { dayPlans: _left, ...older } = file;
    expect(_left).toHaveLength(1);
    await expect(makeRepo(memoryBackend()).importAll(older as typeof file)).resolves.toBeTruthy();
    freezeClock('2026-03-09T16:00:00.000Z');
    await repo.resetChild('a');
    expect(await repo.getDayPlan('a')).toBeNull();
    expect((await repo.exportAll()).dayPlans).toEqual([]);
  });

  it("a grown-up's change is noted on today's kept plan, and starts one when none is kept", async () => {
    const { repo } = device();
    await repo.saveChild(child('a'));
    await repo.saveChild(child('b'));
    await repo.saveDayPlan(plan());
    await repo.saveDayPlan(plan({ childId: 'b', day: '2026-03-08', updatedAt: '2026-03-08T15:00:00.000Z' }));
    freezeClock(new Date(2026, 2, 9, 12, 30));
    const now = new Date(2026, 2, 9, 12, 30).toISOString();
    await planChanged(repo, ['a', 'b', 'a']);
    expect(await repo.getDayPlan('a')).toEqual(plan({ changedAt: now, updatedAt: now > at(0) ? now : at(0) }));
    // Yesterday's plan is replaced by today's note: nothing chosen yet, so today's plan is made from the new settings.
    expect(await repo.getDayPlan('b')).toEqual({ childId: 'b', day: DAY, newSkill: null, practice: {}, hindiMix: null, hindiNew: null, changedAt: now, updatedAt: now });
  });
});

describe('two devices', () => {
  const kid = child('a', { settings: { ...defaultSettings('K'), planMixed: false, hindi: false, planPractice: ['math', 'ela', 'reasoning'] } });
  const next = (skillId: string): TodayPick => ({ skillId, reason: 'next' });
  const day = (who: PlanInput['child'], picks: TodayPick[]): PlanInput => ({ child: who, today: DAY, states: [], picks, reviewsDue: [], attempts: [], sessions: [] });
  // What loadChildDay does on a device: make the plan for the child as this device holds it from what is kept, and
  // keep what it chose.
  async function open(on: Device, picks: TodayPick[], nowIso: string): Promise<string[]> {
    const who = (await on.repo.listChildren())[0] ?? kid;
    const made = planToday({ ...day(who, picks), remembered: await on.repo.getDayPlan('a'), nowIso });
    if (made.remember) await on.repo.saveDayPlan(made.remember);
    return made.plan.map((part) => (part.kind === 'keepGoing' || part.kind === 'new' ? `${part.kind}:${part.skillId}` : part.kind));
  }
  async function pair(): Promise<[Device, Device]> {
    const a = device();
    const b = device();
    await a.repo.saveChild(kid);
    await a.sync.run();
    await b.sync.run();
    return [a, b];
  }

  it("the plan made on one device is the other device's plan after a sync, even where that one would choose differently", async () => {
    const [a, b] = await pair();
    const onA = await open(a, [next('M-K-A1'), next('M-K-B1'), next('E-K-A1'), next('R-A1')], at(1));
    await a.sync.run();
    await b.sync.run();
    // The other device sees other picks (it has not caught up with something), but the day's plan is already made.
    expect(await open(b, [next('M-K-C1'), next('M-K-C2'), next('E-K-B1'), next('R-A2')], at(9))).toEqual(onA);
    expect(await b.sync.waiting()).toBe(0);
  });

  it('each making a plan for the same day before they sync, they settle on one and stop: nothing flips, nothing is left to send', async () => {
    const [a, b] = await pair();
    const picksA = [next('M-K-A1'), next('M-K-B1'), next('E-K-A1'), next('R-A1')];
    const picksB = [next('M-K-C1'), next('M-K-C2'), next('E-K-B1'), next('R-A2')];
    const firstA = await open(a, picksA, at(1));
    const firstB = await open(b, picksB, at(2));
    expect(firstA).not.toEqual(firstB);
    for (let round = 0; round < 2; round += 1) {
      await a.sync.run();
      await b.sync.run();
    }
    // Each opens home again, some times, with its own picks: both show the plan made later, and keep nothing new.
    const seen: string[][] = [];
    for (let round = 0; round < 3; round += 1) {
      seen.push(await open(a, picksA, at(10 + round)), await open(b, picksB, at(10 + round)));
      const sentA = (await a.sync.run()).sent;
      const sentB = (await b.sync.run()).sent;
      expect([sentA, sentB]).toEqual([0, 0]);
    }
    for (const plan of seen) expect(plan).toEqual(firstB);
    expect(await a.repo.getDayPlan('a')).toEqual(await b.repo.getDayPlan('a'));
    expect(api.rows().find((row) => row.store === 'dayPlans')?.value).toEqual(await a.repo.getDayPlan('a'));
  });

  it("a stale device that makes the day's plan never writes over a grown-up's newer settings", async () => {
    const [a, b] = await pair();
    // A grown-up changes the settings on one device. The other has not synced since, and opens home in the morning.
    const newer = { ...kid, settings: { ...kid.settings, planPractice: ['math' as const], dailyMinutes: 20 }, updatedAt: at(30) };
    await a.repo.saveChild(newer);
    await a.sync.send();
    await open(b, [next('M-K-A1'), next('M-K-B1'), next('E-K-A1'), next('R-A1')], at(40));
    // Its change goes up straight away (send only, no fetch first), as a change does in the app.
    expect((await b.sync.send()).sent).toBe(1);
    expect(api.rows().find((row) => row.store === 'children')?.value).toEqual(newer);
    expect(api.rows().filter((row) => row.store === 'dayPlans')).toHaveLength(1);
    // Then it catches up: it has the new settings, and the plan follows them.
    await b.sync.run();
    expect((await b.repo.listChildren())[0]).toEqual(newer);
    expect(await open(b, [next('M-K-A1'), next('M-K-B1'), next('E-K-A1'), next('R-A1')], at(41))).toEqual(['keepGoing:M-K-B1', 'new:M-K-A1']);
  });

  it("a grown-up's change on one device reaches the other: its parts not started are chosen again there, once", async () => {
    const [a, b] = await pair();
    const picks = [next('M-K-A1'), next('M-K-B1'), next('E-K-A1'), next('R-A1')];
    await open(a, picks, at(1));
    await a.sync.run();
    await b.sync.run();
    freezeClock(at(20));
    await planChanged(b.repo, ['a']);
    await b.sync.run();
    await a.sync.run();
    const planned: TodayPick[] = [{ skillId: 'M-K-C1', reason: 'plan' }, ...picks];
    expect(await open(a, planned, at(25))).toContain('keepGoing:M-K-C1');
    await a.sync.run();
    await b.sync.run();
    expect(await open(b, planned, at(26))).toContain('keepGoing:M-K-C1');
    expect(await b.sync.waiting()).toBe(0);
    expect(await a.repo.getDayPlan('a')).toEqual(await b.repo.getDayPlan('a'));
  });
});
