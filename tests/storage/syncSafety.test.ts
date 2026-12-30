// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { clearErrors, recentErrors } from '../../src/lib/errorLog';
import type { Backend } from '../../src/storage/backend';
import { memoryBackend } from '../../src/storage/backend';
import type { FakeDataApi, ServerRow, TrackedBackend } from '../../src/storage/online';
import { MAX_RECORD_CHARS, ServerError, fakeDataApi, trackedBackend } from '../../src/storage/online';
import type { Repo } from '../../src/storage/repo';
import { makeRepo } from '../../src/storage/repoCore';
import type { PrintedSheet } from '../../src/storage/schema';
import { printedSheetSchema } from '../../src/storage/schema';
import type { Syncer } from '../../src/storage/sync';
import { makeSyncer } from '../../src/storage/sync';
import { T, attempt, child, state } from './fixtures';

// The sync faults the audit of Dec 30, 2026 reproduced, each with two devices and a stand-in server that keeps the
// real one's limits.

interface Device {
  repo: Repo;
  backend: TrackedBackend;
  sync: Syncer;
}
let api: FakeDataApi;
function device(store: Backend = memoryBackend()): Device {
  const backend = trackedBackend(store);
  const repo = makeRepo(backend);
  return { repo, backend, sync: makeSyncer(repo, backend, api) };
}
// A device that joined online storage before today.
async function known(): Promise<Device> {
  const each = device();
  await each.repo.updateDeviceState({ movedOnline: true });
  return each;
}
const valueOnServer = (store: string, key: string): Record<string, unknown> | undefined => api.rows().find((row) => row.store === store && row.key === key)?.value as Record<string, unknown> | undefined;
const sheet = (id: string, chars: number): PrintedSheet =>
  printedSheetSchema.parse({ id, childId: 'a', day: '2026-01-05', title: "Today's plan", request: { skillIds: ['x'.repeat(chars)], count: 1, shift: 0, seed: 1, grade: 'K' }, createdAt: T(2), updatedAt: T(2) });

beforeEach(() => {
  api = fakeDataApi();
  clearErrors();
});

describe('a record the server will not take', () => {
  it('does not hold back the rest: everything else goes up, and the record keeps its note and is named', async () => {
    const [a, b] = [await known(), await known()];
    await a.repo.saveChild(child('a'));
    await a.repo.savePrintedSheet(sheet('big', MAX_RECORD_CHARS));
    for (let i = 0; i < 5; i += 1) await a.repo.addAttempt(attempt(`att-${i}`, 'a', 'M-K-C4', true, T(3, i)));
    expect(await a.sync.run()).toMatchObject({ outcome: 'done', sent: 6 });
    await b.sync.run();
    expect(await b.repo.listAttempts('a', {})).toHaveLength(5);
    // Still on the device, still waiting, and named for the grown-up.
    expect(await a.repo.listPrintedSheets('a')).toHaveLength(1);
    expect(await a.sync.waiting()).toBe(1);
    expect(a.sync.refused()).toMatchObject([{ store: 'printedSheets', key: 'big', name: "Today's plan, 2026-01-05", status: 413 }]);
    expect(recentErrors().filter((error) => error.message.includes('would not take a printedSheets record'))).toHaveLength(1);
    // Not sent again and again: later answers go up at once.
    const saves = api.saves;
    await a.repo.addAttempt(attempt('att-9', 'a', 'M-K-C4', true, T(4)));
    expect(await a.sync.send()).toMatchObject({ outcome: 'done', sent: 1 });
    expect(api.saves).toBe(saves + 1);
  });

  it('goes up once it is small enough, or once the server takes more', async () => {
    const store = memoryBackend();
    const a = device(store);
    await a.repo.saveChild(child('a'));
    await a.repo.savePrintedSheet(sheet('big', MAX_RECORD_CHARS));
    await a.repo.savePrintedSheet(sheet('bigger', MAX_RECORD_CHARS + 5000));
    await a.sync.run();
    expect(a.sync.refused()).toHaveLength(2);
    await a.repo.savePrintedSheet(sheet('big', 10));
    await a.sync.run();
    expect(valueOnServer('printedSheets', 'big')).toBeTruthy();
    expect(a.sync.refused().map((each) => each.key)).toEqual(['bigger']);
    // The app opened again, on a server with a higher limit.
    api.maxRecord = MAX_RECORD_CHARS * 2;
    const again = device(store);
    await again.sync.run();
    expect(valueOnServer('printedSheets', 'bigger')).toBeTruthy();
    expect(await again.sync.waiting()).toBe(0);
  });

  it('one of a kind an older server does not know is set aside the same way', async () => {
    const a = await known();
    const save = api.save.bind(api);
    api.save = async (changes) => {
      if (changes.puts.some((put) => put.store === 'dayPlans')) throw new ServerError(400);
      await save(changes);
    };
    await a.repo.saveChild(child('a'));
    await a.repo.saveDayPlan({ childId: 'a', day: '2026-01-05', newSkill: null, practice: {}, hindiMix: null, hindiNew: null, changedAt: null, updatedAt: T(3) });
    await a.repo.addAttempt(attempt('att-1', 'a', 'M-K-C4', true, T(3)));
    expect(await a.sync.run()).toMatchObject({ outcome: 'done', sent: 2 });
    expect(a.sync.refused()).toMatchObject([{ store: 'dayPlans', status: 400 }]);
  });

  it('a request is kept under the size the server takes, whatever the number of records', async () => {
    const a = await known();
    await a.repo.saveChild(child('a'));
    for (let i = 0; i < 80; i += 1) await a.repo.savePrintedSheet(sheet(`s-${i}`, 40_000));
    expect(await a.sync.run()).toMatchObject({ outcome: 'done', sent: 81 });
    expect(api.saves).toBe(3);
    expect(a.sync.refused()).toEqual([]);
  });

  it('a server that refuses everything stops the send, and nothing loses its note', async () => {
    const a = await known();
    await a.repo.saveChild(child('a'));
    for (let i = 0; i < 100; i += 1) await a.repo.addAttempt(attempt(`att-${i}`, 'a', 'M-K-C4', true, T(3)));
    let asked = 0;
    api.save = async () => {
      asked += 1;
      throw new ServerError(400);
    };
    expect((await a.sync.run()).outcome).toBe('failed');
    expect(asked).toBeLessThan(60);
    expect(await a.sync.waiting()).toBe(101);
  });
});

describe('a device joining a family that already has records', () => {
  it('sends back nothing it just fetched, only what it alone holds', async () => {
    const [a, b] = [await known(), device()];
    await a.repo.saveChild(child('a'));
    for (let i = 0; i < 300; i += 1) await a.repo.addAttempt(attempt(`att-${i}`, 'a', 'M-K-C4', true, T(3)));
    await a.repo.saveSkillState(state('a', 'M-K-C4', { score: 40, attempts: 300, correct: 300, recent: Array.from({ length: 10 }, () => true) }));
    await a.sync.run();
    await b.repo.saveChild(child('b'));
    const saves = api.saves;
    expect(await b.sync.run()).toMatchObject({ outcome: 'done', changed: true, sent: 1 });
    expect(api.saves).toBe(saves + 1);
    expect(await b.repo.listAttempts('a', {})).toHaveLength(300);
  });

  it('does not put back an older copy of a score another device saved meanwhile', async () => {
    const [a, b] = [await known(), device()];
    await a.repo.saveChild(child('a'));
    await a.repo.saveSkillState(state('a', 'M-K-C4', { score: 40, updatedAt: T(3) }));
    await a.sync.run();
    const load = api.load.bind(api);
    api.load = async () => {
      const rows = await load();
      api.load = load;
      // Just after B fetched, A saves the next answer.
      await a.repo.saveSkillState(state('a', 'M-K-C4', { score: 55, updatedAt: T(4) }));
      await a.sync.send();
      return rows;
    };
    await b.sync.run();
    expect(valueOnServer('skillStates', 'a|M-K-C4')).toMatchObject({ score: 55 });
  });
});

describe('a device on an older build', () => {
  // A field this build does not know, as one added by tomorrow's build is to today's.
  const withNew = (row: ServerRow): ServerRow => ({ ...row, value: { ...(row.value as object), addedTomorrow: { kept: true } } });

  it('does not strip a field it does not know from the copy on the server', async () => {
    const old = await known();
    await old.repo.saveChild(child('a', { updatedAt: T(1) }));
    await old.repo.savePrintedSheet(sheet('s-1', 10));
    await old.sync.run();
    api.put(withNew({ store: 'children', key: 'a', value: child('a', { name: 'Renamed', updatedAt: T(5) }) }));
    api.put(withNew({ store: 'printedSheets', key: 's-1', value: { ...sheet('s-1', 10), markedAt: T(5), updatedAt: T(5) } }));
    expect(await old.sync.run()).toMatchObject({ changed: true, sent: 0 });
    expect((await old.repo.listChildren())[0]?.name).toBe('Renamed');
    expect(valueOnServer('children', 'a')).toHaveProperty('addedTomorrow');
    expect(valueOnServer('printedSheets', 's-1')).toHaveProperty('addedTomorrow');
  });

  it('nor when it joins for the first time', async () => {
    const old = device();
    api.put(withNew({ store: 'children', key: 'a', value: child('a') }));
    expect(await old.sync.run()).toMatchObject({ changed: true, sent: 0 });
    expect(valueOnServer('children', 'a')).toHaveProperty('addedTomorrow');
  });

  it('a record it changes itself still goes up', async () => {
    const old = await known();
    api.put(withNew({ store: 'children', key: 'a', value: child('a', { updatedAt: T(1) }) }));
    await old.sync.run();
    await old.repo.saveChild(child('a', { name: 'Later', updatedAt: T(6) }));
    await old.sync.run();
    expect(valueOnServer('children', 'a')).toMatchObject({ name: 'Later' });
  });
});
