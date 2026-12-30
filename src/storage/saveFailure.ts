import { now } from '../lib/clock';
import { logError } from '../lib/errorLog';
import type { Backend, StoreName } from './backend';

// Why a save on this device failed. On Dec 12, 2026 every answer on the iPad was refused for about 15 minutes and the
// error said only "AbortError". Now a refused save also notes how full the device is, whether the browser has agreed
// to keep the data, what was being written, and whether a tiny write works at that moment. No names and no answers:
// store names, counts and sizes only.

const EVERY_MS = 60_000; // a run of failures is explained once a minute
const WAIT_MS = 3_000;
const PROBE_KEY = 'probe';

export interface StorageFacts {
  estimate?: () => Promise<{ usage?: number | undefined; quota?: number | undefined }>;
  persisted?: () => Promise<boolean>;
}

function browserFacts(): StorageFacts {
  const storage = typeof navigator === 'undefined' ? undefined : (navigator.storage as StorageManager | undefined);
  return {
    ...(typeof storage?.estimate === 'function' ? { estimate: () => storage.estimate() } : {}),
    ...(typeof storage?.persisted === 'function' ? { persisted: () => storage.persisted() } : {}),
  };
}

const nameOf = (error: unknown): string => (typeof error === 'object' && error !== null && 'name' in error ? String((error as { name: unknown }).name) : 'Error');
const messageOf = (error: unknown): string => (typeof error === 'object' && error !== null && 'message' in error ? String((error as { message: unknown }).message) : String(error)).slice(0, 120);
const megabytes = (bytes: number | undefined): string => (bytes === undefined ? 'unknown' : `${Math.round(bytes / 1_048_576)} MB`);

// The answer, or "unknown" when the browser cannot say or does not answer in time.
async function told(ask: () => Promise<string>): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([ask(), new Promise<string>((resolve) => (timer = setTimeout(() => resolve('no answer'), WAIT_MS)))]);
  } catch {
    return 'unknown';
  } finally {
    clearTimeout(timer);
  }
}

type Changes = Parameters<Backend['write']>[0];

export async function describeFailure(device: Backend, changes: Changes, error: unknown, facts: StorageFacts = browserFacts()): Promise<string> {
  const puts = changes.puts ?? [];
  const removes = changes.removes ?? [];
  const stores = [...new Set([...puts, ...removes].map((each) => each.store))].join(', ');
  const size = await told(async () => `${Math.ceil(puts.reduce((sum, put) => sum + (JSON.stringify(put.value) ?? '').length, 0) / 1024)} KB`);
  const room = await told(async () => {
    if (!facts.estimate) return 'unknown';
    const { usage, quota } = await facts.estimate();
    return `${megabytes(usage)} used of ${megabytes(quota)}`;
  });
  const kept = await told(async () => (facts.persisted ? ((await facts.persisted()) ? 'yes' : 'no') : 'unknown'));
  const small = await told(async () => {
    try {
      await device.write({ puts: [{ store: 'device', key: PROBE_KEY, value: { id: PROBE_KEY } }] });
      await device.write({ removes: [{ store: 'device', key: PROBE_KEY }] });
      return 'worked';
    } catch (probe) {
      return `failed too (${nameOf(probe)})`;
    }
  });
  return `Storage refused a save: ${nameOf(error)}: ${messageOf(error)}. Writing ${stores}: ${puts.length + removes.length} records, ${size}. Storage: ${room}, kept: ${kept}. A tiny save ${small}.`;
}

// The device's store, with every refused save explained in the error list. The failure itself goes on to whoever was
// saving, at once and unchanged.
export function explainFailures(device: Backend, facts?: StorageFacts): Backend {
  let last = Number.NEGATIVE_INFINITY;
  return {
    all: (store) => device.all(store),
    byChild: (store, childId) => device.byChild(store, childId),
    attempts: (childId, wanted) => device.attempts(childId, wanted),
    get: (store, key) => device.get(store, key),
    keys: (store) => device.keys(store),
    quarantine: (item) => device.quarantine(item),
    quarantined: () => device.quarantined(),
    async write(changes) {
      try {
        await device.write(changes);
      } catch (error) {
        const stores: StoreName[] = [...(changes.puts ?? []), ...(changes.removes ?? [])].map((each) => each.store);
        const at = now().getTime();
        // The device record holds the error list itself: explaining its own failed save would never end.
        if (stores.some((store) => store !== 'device') && at - last >= EVERY_MS) {
          last = at;
          void describeFailure(device, changes, error, facts).then((text) => logError(new Error(text)), () => undefined);
        }
        throw error;
      }
    },
  };
}
