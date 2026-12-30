import type { IDBPDatabase, IDBPTransaction } from 'idb';
import { openDB } from 'idb';
import { logError } from '../lib/errorLog';
import type { Backend, Row, StoreName } from './backend';
import { CHILD_STORES, STORES } from './backend';
import type { QuarantinedItem, Repo } from './repo';
import { makeRepo } from './repoCore';

// IndexedDB: database `sprout`, one object store for each record type, plus `quarantine`.

export const DB_NAME = 'sprout';
const QUARANTINE = 'quarantine';

type UpgradeTx = IDBPTransaction<unknown, string[], 'versionchange'>;

// The numbered upgrade steps. Opening an older database runs the missing steps in order.
// Step N takes the database from version N - 1 to version N. Never edit a step that has shipped: add a new one.
const UPGRADES: ((db: IDBPDatabase, tx: UpgradeTx) => void)[] = [
  // Version 1
  (db) => {
    // The stores as they were in version 1. Later steps add the rest.
    for (const name of STORES.filter((each) => each !== 'outbox' && each !== 'factStates' && each !== 'printedSheets' && each !== 'dayPlans')) {
      const store = db.createObjectStore(name);
      if (CHILD_STORES.includes(name)) store.createIndex('childId', 'childId');
      if (name === 'attempts') {
        store.createIndex('childSkill', ['childId', 'skillId']);
        store.createIndex('childCreated', ['childId', 'createdAt']);
      }
    }
    db.createObjectStore(QUARANTINE);
  },
  // Version 2: the list of records waiting to be sent to the server.
  (db) => {
    db.createObjectStore('outbox');
  },
  // Version 3: one row for each number fact a child has answered.
  (db) => {
    db.createObjectStore('factStates').createIndex('childId', 'childId');
  },
  // Version 4: the worksheets printed for each child (plan section 21, W2).
  (db) => {
    db.createObjectStore('printedSheets').createIndex('childId', 'childId');
  },
  // Version 5: the plan each child's day was given (plan section 18, "The plan is remembered").
  (db) => {
    db.createObjectStore('dayPlans').createIndex('childId', 'childId');
  },
];

export const DB_VERSION = UPGRADES.length;

// What to do when two copies of the app are open and one of them brings a newer database.
export interface DbWatch {
  blocked?: () => void; // this copy cannot open the newer database until the other copy lets go
  wanted?: () => void; // another copy waits for this one to let go
}

export async function openSproutDb(name = DB_NAME, watch: DbWatch = {}): Promise<IDBPDatabase> {
  return openDB(name, DB_VERSION, {
    blocked: () => watch.blocked?.(),
    blocking: () => watch.wanted?.(),
    // The browser dropped the connection by itself. The next read or write opens it again (idbBackend).
    terminated: () => logError(new Error('The database connection was closed by the browser')),
    upgrade(db, oldVersion, _newVersion, tx) {
      for (let version = oldVersion; version < DB_VERSION; version += 1) {
        (UPGRADES[version] as (db: IDBPDatabase, tx: UpgradeTx) => void)(db, tx as unknown as UpgradeTx);
      }
    },
  });
}

// True when an error says the database connection is gone, not that the data was refused. iPad Safari drops the
// connection after a sleep or when storage runs short ("Connection to Indexed Database server lost. Refresh the
// page to try again."), and every later read and write throws until the app is restarted. A closed connection
// throws InvalidStateError.
export function isLostConnection(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  if (name === 'InvalidStateError' || name === 'UnknownError') return true;
  return typeof message === 'string' && /connection|is closing|database is closed/i.test(message);
}

// The error to report for a failed write: the reason the database gave (the transaction's own error, or the first
// refused write, with its store), not the AbortError every failed transaction ends with. Its name is kept, so
// isLostConnection still reads it.
export function refusalOf(thrown: unknown, txError: unknown, refused: { error: unknown; where: string } | null): unknown {
  const cause = txError ?? refused?.error;
  if (typeof cause !== 'object' || cause === null) return thrown;
  const { name, message } = cause as { name?: unknown; message?: unknown };
  const out = new Error(`${typeof message === 'string' && message ? message : 'refused'}${refused ? ` (writing ${refused.where})` : ''}`);
  out.name = typeof name === 'string' ? name : 'Error';
  return out;
}

// The device's database. With `reopen`, a read or write that fails because the connection was lost opens the
// database again and is tried once more: a failed transaction changed nothing, so trying again is safe.
export function idbBackend(first: IDBPDatabase, reopen?: () => Promise<IDBPDatabase>): Backend {
  let db = first;
  let reopening: Promise<IDBPDatabase> | null = null;
  async function again(): Promise<void> {
    if (!reopen) return;
    reopening ??= reopen().finally(() => (reopening = null));
    const fresh = await reopening;
    if (fresh === db) return;
    try {
      db.close();
    } catch {
      // already gone
    }
    db = fresh;
  }
  async function retried<T>(job: () => Promise<T>): Promise<T> {
    try {
      return await job();
    } catch (error) {
      if (!reopen || !isLostConnection(error)) throw error;
      await again();
      return job();
    }
  }
  // Everything in one request each, never a cursor step for each row. Both lists come in the same order.
  async function rows(store: StoreName, index?: string, ...queries: (IDBValidKey | IDBKeyRange | undefined)[]): Promise<Row[]> {
    const tx = db.transaction(store, 'readonly');
    const source = index ? tx.store.index(index) : tx.store;
    const parts = await Promise.all((queries.length > 0 ? queries : [undefined]).map((query) => Promise.all([source.getAllKeys(query), source.getAll(query)])));
    await tx.done;
    return parts.flatMap(([keys, values]) => keys.map((key, i) => ({ key: String(key), value: values[i] as unknown })));
  }
  return {
    all: (store) => retried(() => rows(store)),
    byChild: (store, childId) => (CHILD_STORES.includes(store) ? retried(() => rows(store, 'childId', childId)) : Promise.resolve([])),
    attempts: (childId, { skillIds, since }) => {
      if (skillIds) return skillIds.length === 0 ? Promise.resolve([]) : retried(() => rows('attempts', 'childSkill', ...skillIds.map((skillId) => [childId, skillId])));
      if (since === undefined) return retried(() => rows('attempts', 'childId', childId));
      // Up to the child's last answer: a list sorts after every text.
      return retried(() => rows('attempts', 'childCreated', IDBKeyRange.bound([childId, since], [childId, []])));
    },
    get: (store, key) => retried(async () => (await db.get(store, key)) as unknown),
    keys: (store) => retried(async () => (await db.getAllKeys(store)).map(String)),
    write: (changes) => retried(() => writeOnce(changes)),
    quarantine: (item) => retried(() => quarantineOnce(item)),
    quarantined: () => retried(async () => (await db.getAll(QUARANTINE)) as QuarantinedItem[]),
  };
  async function writeOnce(changes: Parameters<Backend['write']>[0]): Promise<void> {
    const puts = changes.puts ?? [];
    const removes = changes.removes ?? [];
    const names = [...new Set([...puts.map((put) => put.store), ...removes.map((remove) => remove.store)])];
    if (names.length === 0) return;
    const tx = db.transaction(names, 'readwrite');
    // The first write the database refused, and where. tx.done then rejects with a bare AbortError, which hides why
    // (Dec 12, 2026: every answer on the iPad failed with "AbortError" and nothing more).
    let refused: { error: unknown; where: string } | null = null;
    const noteRefusal = (where: string) => (error: unknown) => {
      refused ??= { error, where };
    };
    try {
      // A request that fails later rejects tx.done. The catch here stops it also being reported as unhandled.
      for (const put of puts) tx.objectStore(put.store).put(put.value, put.key).catch(noteRefusal(put.store));
      for (const remove of removes) tx.objectStore(remove.store).delete(remove.key).catch(noteRefusal(remove.store));
    } catch (error) {
      // A value that cannot be stored throws at once. Undo the writes already queued, or they would be saved alone.
      tx.abort();
      await tx.done.catch(() => undefined);
      throw error;
    }
    try {
      await tx.done; // rejects, and rolls everything back, if any write failed
    } catch (error) {
      throw refusalOf(error, tx.error, refused);
    }
  }
  async function quarantineOnce(item: QuarantinedItem): Promise<void> {
    const id = `${item.store}|${item.key}`;
    const tx = db.transaction(QUARANTINE, 'readwrite');
    if ((await tx.store.get(id)) === undefined) await tx.store.put(item, id);
    await tx.done;
  }
}

export async function idbRepo(name = DB_NAME): Promise<Repo> {
  return makeRepo(idbBackend(await openSproutDb(name)));
}
