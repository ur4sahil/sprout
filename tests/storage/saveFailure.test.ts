import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { freezeClock } from '../../src/lib/clock';
import { clearErrors, connectErrorLog, logError, recentErrors } from '../../src/lib/errorLog';
import type { Backend } from '../../src/storage/backend';
import { memoryBackend } from '../../src/storage/backend';
import { reportsOf } from '../../src/storage/errorReport';
import { DB_NAME, DB_VERSION, idbBackend, openSproutDb } from '../../src/storage/idbRepo';
import { REPORT_GAP_MS, openRepo, sendErrors, setDataApiForTests } from '../../src/storage/index';
import type { FakeDataApi } from '../../src/storage/online';
import { ServerError, fakeDataApi } from '../../src/storage/online';
import { explainFailures } from '../../src/storage/saveFailure';
import { T, attempt, child } from './fixtures';

// A save the device refuses says why, and what it says reaches the server (the iPad of Dec 12, 2026: 15 minutes of
// refused answers, and nothing but "AbortError" to go on).

const quota = (): DOMException => new DOMException('The quota has been exceeded.', 'QuotaExceededError');
const facts = { estimate: async () => ({ usage: 12 * 1_048_576, quota: 1000 * 1_048_576 }), persisted: async () => false };
// A device that refuses to write these stores.
function refusing(stores: readonly string[]): Backend {
  const device = memoryBackend();
  const write = device.write;
  device.write = async (changes) => {
    if ((changes.puts ?? []).some((put) => stores.includes(put.store))) throw quota();
    await write(changes);
  };
  return device;
}
const put = (store: 'attempts' | 'device', key: string): Parameters<Backend['write']>[0] => ({ puts: [{ store, key, value: { id: key, text: 'x'.repeat(3000) } }] });

beforeEach(() => {
  clearErrors();
  freezeClock(new Date(T(5)));
});

describe('a refused save', () => {
  it('fails as before, and the error list says how full the device is and whether a tiny save works', async () => {
    const device = refusing(['attempts']);
    await expect(explainFailures(device, facts).write(put('attempts', 'a'))).rejects.toMatchObject({ name: 'QuotaExceededError' });
    await vi.waitFor(() => expect(recentErrors()).toHaveLength(1));
    const [{ message } = { message: '' }] = recentErrors();
    expect(message).toContain('QuotaExceededError');
    expect(message).toContain('Writing attempts: 1 records, 3 KB');
    expect(message).toContain('12 MB used of 1000 MB, kept: no');
    expect(message).toContain('A tiny save worked');
    expect(await device.keys('device')).toEqual([]); // the tiny save is cleared away
  });

  it('says when nothing at all can be saved, explains once a minute, and never explains its own list', async () => {
    const backend = explainFailures(refusing(['attempts', 'device']), facts);
    connectErrorLog([], () => void backend.write(put('device', 'device')).catch(() => undefined));
    for (let i = 0; i < 4; i += 1) await expect(backend.write(put('attempts', `a${i}`))).rejects.toThrow();
    await vi.waitFor(() => expect(recentErrors()).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(recentErrors()).toHaveLength(1);
    expect(recentErrors()[0]?.count).toBeUndefined();
    expect(recentErrors()[0]?.message).toContain('A tiny save failed too (QuotaExceededError)');
    freezeClock(new Date(T(5, 2)));
    await expect(backend.write(put('attempts', 'later'))).rejects.toThrow();
    await vi.waitFor(() => expect(recentErrors()[0]?.count).toBe(2));
  });

  it('a browser that never answers holds nothing up', async () => {
    vi.useFakeTimers();
    try {
      const backend = explainFailures(refusing(['attempts']), { estimate: () => new Promise(() => undefined) });
      await expect(backend.write(put('attempts', 'a'))).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(4000);
      expect(recentErrors()[0]?.message).toContain('Storage: no answer, kept: unknown');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the error list', () => {
  it('keeps the same message once with a count, so one bad record cannot push out the rest', () => {
    logError(new Error('the real problem'));
    for (let i = 0; i < 50; i += 1) logError(new Error('A saved attempts record could not be read (x)'));
    expect(recentErrors()).toMatchObject([{ message: 'the real problem' }, { message: 'A saved attempts record could not be read (x)', count: 50 }]);
  });
});

describe('what goes up to the server', () => {
  const at = (minute: number): string => T(5, minute);
  it('has no names, emails or stacks, and only what is new', () => {
    const list = [
      { at: at(1), message: 'old', stack: null },
      { at: at(2), message: "Robin's sheet for parent.one@example.com broke", stack: 'secret stack', count: 3 },
    ];
    expect(reportsOf(list, at(1), ['Robin'])).toEqual([{ at: at(2), message: "…'s sheet for … broke", count: 3 }]);
  });

  it("when the children's names cannot be read, only the storage layer's own messages go", () => {
    const list = [
      { at: at(1), message: "Robin's sheet broke", stack: null },
      { at: at(2), message: 'Storage refused a save: UnknownError', stack: null },
    ];
    expect(reportsOf(list, null, null).map((each) => each.message)).toEqual(['Storage refused a save: UnknownError']);
  });

  let api: FakeDataApi;
  const start = async (): Promise<void> => {
    api = fakeDataApi();
    setDataApiForTests(api, memoryBackend());
    await (await openRepo()).repo.saveChild(child('a', { name: 'Robin' }));
  };

  it('goes once, and again only when there is something new', async () => {
    await start();
    logError(new Error('Robin fell over'));
    await sendErrors();
    expect(api.reported).toEqual([{ at: T(5), message: '… fell over', count: 1 }]);
    freezeClock(new Date(new Date(T(5)).getTime() + REPORT_GAP_MS));
    await sendErrors();
    expect(api.reported).toHaveLength(1);
    logError(new Error('again'));
    await sendErrors();
    expect(api.reported.map((each) => each.message)).toEqual(['… fell over', 'again']);
  });

  it('an older server that does not know the route is asked once, and it makes no error of its own', async () => {
    await start();
    let asked = 0;
    api.report = async () => {
      asked += 1;
      throw new ServerError(404);
    };
    logError(new Error('one'));
    await sendErrors();
    freezeClock(new Date(new Date(T(5)).getTime() + REPORT_GAP_MS));
    logError(new Error('two'));
    await sendErrors();
    expect(asked).toBe(1);
    expect(recentErrors().map((each) => each.message)).toEqual(['one', 'two']);
  });
});

describe('two copies of the app and a newer database', () => {
  it('the older copy is told to let go, and the newer one opens once it has', async () => {
    const name = `${DB_NAME}-watch`;
    let wanted = 0;
    const old = await openSproutDb(name, { wanted: () => (wanted += 1) });
    let opened = false;
    const newer = new Promise<IDBDatabase>((resolve, reject) => {
      const ask = indexedDB.open(name, DB_VERSION + 1);
      ask.onsuccess = () => {
        opened = true;
        resolve(ask.result);
      };
      ask.onerror = () => reject(ask.error as DOMException);
    });
    await vi.waitFor(() => expect(wanted).toBe(1));
    expect(opened).toBe(false);
    // Until it lets go, the older copy still saves.
    await idbBackend(old).write({ puts: [{ store: 'attempts', key: 'a', value: attempt('a', 'kid', 'S', true, T(3)) }] });
    old.close();
    (await newer).close();
  });

  it('the newer copy is told it is blocked', async () => {
    const name = `${DB_NAME}-blocked`;
    const first = await new Promise<IDBDatabase>((resolve) => {
      const ask = indexedDB.open(name, 1);
      ask.onupgradeneeded = () => ask.result.close();
      ask.onerror = () => {
        const again = indexedDB.open(`${name}-2`, 1);
        again.onsuccess = () => resolve(again.result);
      };
    });
    let blocked = 0;
    const opening = openSproutDb(`${name}-2`, { blocked: () => (blocked += 1) }).catch(() => null);
    await vi.waitFor(() => expect(blocked).toBe(1));
    first.close();
    (await opening)?.close();
  });
});
