import type { D1Database, R2Bucket } from '@cloudflare/workers-types';

// The only way the Worker reaches its database. Tests use memoryStore().

export interface UserRow {
  email: string;
  pwHash: string;
  pwSalt: string;
  createdAt: string;
  updatedAt: string;
}

export interface SessionRow {
  tokenHash: string;
  email: string;
  createdAt: string;
  expiresAt: string;
}

export interface EmailCodeRow {
  email: string;
  codeHash: string;
  sentAt: string;
  expiresAt: string;
  tries: number;
}

export interface LoginAttemptRow {
  email: string;
  windowStart: string;
  count: number;
}

// How often an address's emailed codes were guessed wrong, and how many were sent, in the last day.
export interface CodeUse {
  wrong: number;
  sent: number;
}

// A one-time link a parent of the first family made for another family (the owner's choice, Nov 21, 2026).
export interface InviteRow {
  tokenHash: string; // SHA-256 of the token in the link
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
}

// A parent who joined through an invite, and the family of their own that they joined into.
export interface MemberRow {
  email: string;
  family: string;
  joinedAt: string;
}

// A one-time link the first family makes for a parent they invited, to set a new password (no email: the
// owner's choice A, Nov 21, 2026).
export interface ResetRow {
  tokenHash: string;
  email: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
}

export interface Store {
  getUser(email: string): Promise<UserRow | null>;
  saveUser(row: UserRow): Promise<void>;
  createSession(row: SessionRow): Promise<void>;
  getSession(tokenHash: string): Promise<SessionRow | null>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteSessionsFor(email: string): Promise<void>;
  getCode(email: string): Promise<EmailCodeRow | null>;
  // Keeps a new code in place of the address's old one, unless the old one was sent after `resendBefore`: then false,
  // and nothing changes. One step, so many asks at once send one email.
  saveCode(row: EmailCodeRow, resendBefore: string): Promise<boolean>;
  // Uses up one try if any are left. Returns false when all tries are gone.
  claimCodeTry(email: string, maxTries: number): Promise<boolean>;
  deleteCode(email: string): Promise<void>;
  // The day's counts for an address: each runs from its first wrong guess, or first code sent, and starts afresh when
  // that is at or before `dayBefore`.
  codeUse(email: string, dayBefore: string): Promise<CodeUse>;
  // Uses up one of the day's guesses at codes. False when `max` are gone, however many ask at once.
  claimGuess(email: string, at: string, dayBefore: string, max: number): Promise<boolean>;
  clearGuesses(email: string): Promise<void>;
  countSent(email: string, at: string, dayBefore: string): Promise<void>;
  getAttempts(email: string): Promise<LoginAttemptRow | null>;
  saveAttempts(row: LoginAttemptRow): Promise<void>;
  clearAttempts(email: string): Promise<void>;
  saveInvite(row: InviteRow): Promise<void>;
  getInvite(tokenHash: string): Promise<InviteRow | null>;
  // Marks an unused invite used. False when it was already used (or is not there): only one parent gets in on it.
  claimInvite(tokenHash: string, at: string): Promise<boolean>;
  getMember(email: string): Promise<MemberRow | null>;
  saveMember(row: MemberRow): Promise<void>;
  listMembers(): Promise<MemberRow[]>;
  saveReset(row: ResetRow): Promise<void>;
  getReset(tokenHash: string): Promise<ResetRow | null>;
  claimReset(tokenHash: string, at: string): Promise<boolean>;
  // Deletes what can never be used again: sessions, invites and reset links past their end at `now`, and login
  // tries whose window began at or before `triesBefore`, and the day's code counts from before `dayBefore`.
  sweepExpired(now: string, triesBefore: string, dayBefore: string): Promise<void>;
}

export function memoryStore(): Store {
  const users = new Map<string, UserRow>();
  const sessions = new Map<string, SessionRow>();
  const codes = new Map<string, EmailCodeRow>();
  const attempts = new Map<string, LoginAttemptRow>();
  const uses = new Map<string, { wrongSince: string; wrong: number; sentSince: string; sent: number }>();
  const countsOf = (email: string, dayBefore: string) => {
    const row = uses.get(email) ?? { wrongSince: '', wrong: 0, sentSince: '', sent: 0 };
    if (row.wrongSince <= dayBefore) row.wrong = 0;
    if (row.sentSince <= dayBefore) row.sent = 0;
    uses.set(email, row);
    return row;
  };
  const invites = new Map<string, InviteRow>();
  const members = new Map<string, MemberRow>();
  const resets = new Map<string, ResetRow>();
  return {
    async listMembers() {
      return [...members.values()].map((row) => ({ ...row })).sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
    },
    async saveReset(row) {
      resets.set(row.tokenHash, { ...row });
    },
    async getReset(tokenHash) {
      const row = resets.get(tokenHash);
      return row ? { ...row } : null;
    },
    async claimReset(tokenHash, at) {
      const row = resets.get(tokenHash);
      if (!row || row.usedAt !== null) return false;
      row.usedAt = at;
      return true;
    },
    async saveInvite(row) {
      invites.set(row.tokenHash, { ...row });
    },
    async getInvite(tokenHash) {
      const row = invites.get(tokenHash);
      return row ? { ...row } : null;
    },
    async claimInvite(tokenHash, at) {
      const row = invites.get(tokenHash);
      if (!row || row.usedAt !== null) return false;
      row.usedAt = at;
      return true;
    },
    async getMember(email) {
      const row = members.get(email);
      return row ? { ...row } : null;
    },
    async saveMember(row) {
      members.set(row.email, { ...row });
    },
    async getUser(email) {
      const row = users.get(email);
      return row ? { ...row } : null;
    },
    async saveUser(row) {
      const old = users.get(row.email);
      users.set(row.email, { ...row, createdAt: old ? old.createdAt : row.createdAt });
    },
    async createSession(row) {
      sessions.set(row.tokenHash, { ...row });
    },
    async getSession(tokenHash) {
      const row = sessions.get(tokenHash);
      return row ? { ...row } : null;
    },
    async deleteSession(tokenHash) {
      sessions.delete(tokenHash);
    },
    async deleteSessionsFor(email) {
      for (const [key, row] of sessions) if (row.email === email) sessions.delete(key);
    },
    async getCode(email) {
      const row = codes.get(email);
      return row ? { ...row } : null;
    },
    async saveCode(row, resendBefore) {
      const old = codes.get(row.email);
      if (old && old.sentAt > resendBefore) return false;
      codes.set(row.email, { ...row });
      return true;
    },
    async claimCodeTry(email, maxTries) {
      const row = codes.get(email);
      if (!row || row.tries >= maxTries) return false;
      row.tries += 1;
      return true;
    },
    async deleteCode(email) {
      codes.delete(email);
    },
    async codeUse(email, dayBefore) {
      const { wrong, sent } = countsOf(email, dayBefore);
      return { wrong, sent };
    },
    async claimGuess(email, at, dayBefore, max) {
      const row = countsOf(email, dayBefore);
      if (row.wrong >= max) return false;
      if (row.wrong === 0) row.wrongSince = at;
      row.wrong += 1;
      return true;
    },
    async clearGuesses(email) {
      const row = uses.get(email);
      if (row) row.wrong = 0;
    },
    async countSent(email, at, dayBefore) {
      const row = countsOf(email, dayBefore);
      if (row.sent === 0) row.sentSince = at;
      row.sent += 1;
    },
    async getAttempts(email) {
      const row = attempts.get(email);
      return row ? { ...row } : null;
    },
    async saveAttempts(row) {
      attempts.set(row.email, { ...row });
    },
    async clearAttempts(email) {
      attempts.delete(email);
    },
    async sweepExpired(now, triesBefore, dayBefore) {
      for (const [key, row] of uses) if (row.wrongSince <= dayBefore && row.sentSince <= dayBefore) uses.delete(key);
      for (const held of [sessions, invites, resets]) for (const [key, row] of held) if (row.expiresAt <= now) held.delete(key);
      for (const [key, row] of attempts) if (row.windowStart <= triesBefore) attempts.delete(key);
    },
  };
}

interface UserRecord {
  email: string;
  pw_hash: string;
  pw_salt: string;
  created_at: string;
  updated_at: string;
}
interface SessionRecord {
  token_hash: string;
  email: string;
  created_at: string;
  expires_at: string;
}
interface CodeRecord {
  email: string;
  code_hash: string;
  sent_at: string;
  expires_at: string;
  tries: number;
}
interface InviteRecord {
  token_hash: string;
  created_by: string;
  created_at: string;
  expires_at: string;
  used_at: string | null;
}
interface MemberRecord {
  email: string;
  family: string;
  joined_at: string;
}
interface ResetRecord {
  token_hash: string;
  email: string;
  created_by: string;
  created_at: string;
  expires_at: string;
  used_at: string | null;
}
interface AttemptRecord {
  email: string;
  window_start: string;
  count: number;
}

// The `code_limits` table came on Dec 30, 2026. Until worker/schema.sql has been run on a database that is older, the
// Worker signs parents in as it did before, with no day's limit, instead of failing.
async function withTable<T>(without: T, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof Error && /no such table/i.test(error.message)) {
      console.error('run worker/schema.sql: the code_limits table is missing');
      return without;
    }
    throw error;
  }
}

export function d1Store(db: D1Database): Store {
  return {
    async listMembers() {
      const { results } = await db.prepare('select * from family_members order by joined_at').all<MemberRecord>();
      return results.map((r) => ({ email: r.email, family: r.family, joinedAt: r.joined_at }));
    },
    async saveReset(row) {
      await db
        .prepare('insert into reset_links (token_hash, email, created_by, created_at, expires_at, used_at) values (?, ?, ?, ?, ?, ?)')
        .bind(row.tokenHash, row.email, row.createdBy, row.createdAt, row.expiresAt, row.usedAt)
        .run();
    },
    async getReset(tokenHash) {
      const r = await db.prepare('select * from reset_links where token_hash = ?').bind(tokenHash).first<ResetRecord>();
      if (!r) return null;
      return { tokenHash: r.token_hash, email: r.email, createdBy: r.created_by, createdAt: r.created_at, expiresAt: r.expires_at, usedAt: r.used_at };
    },
    async claimReset(tokenHash, at) {
      const result = await db.prepare('update reset_links set used_at = ? where token_hash = ? and used_at is null').bind(at, tokenHash).run();
      return result.meta.changes > 0;
    },
    async saveInvite(row) {
      await db
        .prepare('insert into invites (token_hash, created_by, created_at, expires_at, used_at) values (?, ?, ?, ?, ?)')
        .bind(row.tokenHash, row.createdBy, row.createdAt, row.expiresAt, row.usedAt)
        .run();
    },
    async getInvite(tokenHash) {
      const r = await db.prepare('select * from invites where token_hash = ?').bind(tokenHash).first<InviteRecord>();
      if (!r) return null;
      return { tokenHash: r.token_hash, createdBy: r.created_by, createdAt: r.created_at, expiresAt: r.expires_at, usedAt: r.used_at };
    },
    async claimInvite(tokenHash, at) {
      const result = await db.prepare('update invites set used_at = ? where token_hash = ? and used_at is null').bind(at, tokenHash).run();
      return result.meta.changes > 0;
    },
    async getMember(email) {
      const r = await db.prepare('select * from family_members where email = ?').bind(email).first<MemberRecord>();
      if (!r) return null;
      return { email: r.email, family: r.family, joinedAt: r.joined_at };
    },
    async saveMember(row) {
      await db.prepare('insert into family_members (email, family, joined_at) values (?, ?, ?)').bind(row.email, row.family, row.joinedAt).run();
    },
    async getUser(email) {
      const r = await db.prepare('select * from users where email = ?').bind(email).first<UserRecord>();
      if (!r) return null;
      return { email: r.email, pwHash: r.pw_hash, pwSalt: r.pw_salt, createdAt: r.created_at, updatedAt: r.updated_at };
    },
    async saveUser(row) {
      await db
        .prepare(
          `insert into users (email, pw_hash, pw_salt, created_at, updated_at) values (?, ?, ?, ?, ?)
           on conflict (email) do update set
             pw_hash = excluded.pw_hash, pw_salt = excluded.pw_salt, updated_at = excluded.updated_at`,
        )
        .bind(row.email, row.pwHash, row.pwSalt, row.createdAt, row.updatedAt)
        .run();
    },
    async createSession(row) {
      await db
        .prepare('insert into sessions (token_hash, email, created_at, expires_at) values (?, ?, ?, ?)')
        .bind(row.tokenHash, row.email, row.createdAt, row.expiresAt)
        .run();
    },
    async getSession(tokenHash) {
      const r = await db.prepare('select * from sessions where token_hash = ?').bind(tokenHash).first<SessionRecord>();
      if (!r) return null;
      return { tokenHash: r.token_hash, email: r.email, createdAt: r.created_at, expiresAt: r.expires_at };
    },
    async deleteSession(tokenHash) {
      await db.prepare('delete from sessions where token_hash = ?').bind(tokenHash).run();
    },
    async deleteSessionsFor(email) {
      await db.prepare('delete from sessions where email = ?').bind(email).run();
    },
    async getCode(email) {
      const r = await db.prepare('select * from email_codes where email = ?').bind(email).first<CodeRecord>();
      if (!r) return null;
      return { email: r.email, codeHash: r.code_hash, sentAt: r.sent_at, expiresAt: r.expires_at, tries: r.tries };
    },
    async saveCode(row, resendBefore) {
      const saved = await db
        .prepare(
          `insert into email_codes (email, code_hash, sent_at, expires_at, tries) values (?1, ?2, ?3, ?4, ?5)
           on conflict (email) do update set
             code_hash = excluded.code_hash, sent_at = excluded.sent_at,
             expires_at = excluded.expires_at, tries = excluded.tries
           where email_codes.sent_at <= ?6`,
        )
        .bind(row.email, row.codeHash, row.sentAt, row.expiresAt, row.tries, resendBefore)
        .run();
      return saved.meta.changes > 0;
    },
    async claimCodeTry(email, maxTries) {
      const result = await db
        .prepare('update email_codes set tries = tries + 1 where email = ? and tries < ?')
        .bind(email, maxTries)
        .run();
      return result.meta.changes > 0;
    },
    async deleteCode(email) {
      await db.prepare('delete from email_codes where email = ?').bind(email).run();
    },
    codeUse(email, dayBefore) {
      return withTable({ wrong: 0, sent: 0 }, async () => {
        const r = await db
          .prepare('select case when wrong_since > ?2 then wrong else 0 end as wrong, case when sent_since > ?2 then sent else 0 end as sent from code_limits where email = ?1')
          .bind(email, dayBefore)
          .first<CodeUse>();
        return { wrong: r?.wrong ?? 0, sent: r?.sent ?? 0 };
      });
    },
    claimGuess(email, at, dayBefore, max) {
      return withTable(true, async () => {
        const claimed = await db
          .prepare(
            `insert into code_limits (email, wrong_since, wrong) values (?1, ?2, 1)
             on conflict (email) do update set
               wrong = case when wrong_since > ?3 then wrong + 1 else 1 end,
               wrong_since = case when wrong_since > ?3 then wrong_since else excluded.wrong_since end
             where wrong_since <= ?3 or wrong < ?4`,
          )
          .bind(email, at, dayBefore, max)
          .run();
        return claimed.meta.changes > 0;
      });
    },
    clearGuesses(email) {
      return withTable(undefined, async () => {
        await db.prepare("update code_limits set wrong = 0, wrong_since = '' where email = ?").bind(email).run();
      });
    },
    countSent(email, at, dayBefore) {
      return withTable(undefined, async () => {
        await db
          .prepare(
            `insert into code_limits (email, sent_since, sent) values (?1, ?2, 1)
             on conflict (email) do update set
               sent = case when sent_since > ?3 then sent + 1 else 1 end,
               sent_since = case when sent_since > ?3 then sent_since else excluded.sent_since end`,
          )
          .bind(email, at, dayBefore)
          .run();
      });
    },
    async getAttempts(email) {
      const r = await db.prepare('select * from login_attempts where email = ?').bind(email).first<AttemptRecord>();
      if (!r) return null;
      return { email: r.email, windowStart: r.window_start, count: r.count };
    },
    async saveAttempts(row) {
      await db
        .prepare(
          `insert into login_attempts (email, window_start, count) values (?, ?, ?)
           on conflict (email) do update set window_start = excluded.window_start, count = excluded.count`,
        )
        .bind(row.email, row.windowStart, row.count)
        .run();
    },
    async clearAttempts(email) {
      await db.prepare('delete from login_attempts where email = ?').bind(email).run();
    },
    async sweepExpired(now, triesBefore, dayBefore) {
      await db.batch([
        db.prepare('delete from sessions where expires_at <= ?').bind(now),
        db.prepare('delete from invites where expires_at <= ?').bind(now),
        db.prepare('delete from reset_links where expires_at <= ?').bind(now),
        db.prepare('delete from login_attempts where window_start <= ?').bind(triesBefore),
      ]);
      await withTable(undefined, async () => {
        await db.prepare('delete from code_limits where wrong_since <= ?1 and sent_since <= ?1').bind(dayBefore).run();
      });
    },
  };
}

// ---- The voice pack: one file in R2, served only to a signed-in device ----

export interface PackStore {
  // The pack's version, or null when no pack has been uploaded.
  version(): Promise<string | null>;
  // The pack file and its version, or null when there is none.
  read(): Promise<{ version: string; body: ArrayBuffer } | null>;
}

export const VOICE_PACK_KEY = 'voice-pack.json';

export interface MemoryPackStore extends PackStore {
  put(text: string, version: string): void;
  clear(): void;
}

export function memoryPackStore(): MemoryPackStore {
  let held: { version: string; body: ArrayBuffer } | null = null;
  return {
    put(text, version) {
      held = { version, body: new TextEncoder().encode(text).buffer as ArrayBuffer };
    },
    clear() {
      held = null;
    },
    async version() {
      return held ? held.version : null;
    },
    async read() {
      return held ? { version: held.version, body: held.body.slice(0) } : null;
    },
  };
}

// The version is the R2 object's etag: it changes whenever a new pack is uploaded.
export function r2PackStore(bucket: R2Bucket): PackStore {
  return {
    async version() {
      const head = await bucket.head(VOICE_PACK_KEY);
      return head ? head.etag : null;
    },
    async read() {
      const object = await bucket.get(VOICE_PACK_KEY);
      return object ? { version: object.etag, body: await object.arrayBuffer() } : null;
    },
  };
}

// ---- The family backup: one gzip file in R2, plus one history copy a day ----

export type BackupBase = { version: string } | 'none'; // what an upload was built on

export interface BackupStore {
  version(): Promise<string | null>;
  read(): Promise<{ version: string; body: ArrayBuffer } | null>;
  // Stores the file only if the current one is still the version the upload was built on
  // ('none': only if there is no file yet). Returns the new version, or null when refused.
  write(body: ArrayBuffer, base: BackupBase): Promise<string | null>;
  // Copies the current file to the day's history copy, unless that day already has one. True if it copied.
  keepHistory(day: string): Promise<boolean>;
}

export const BACKUP_KEY = 'family.json.gz';
export const historyKey = (day: string): string => `history/${day}.json.gz`;

export interface MemoryBackupStore extends BackupStore {
  history(): Record<string, ArrayBuffer>;
  writes(): number;
}

export function memoryBackupStore(): MemoryBackupStore {
  let held: { version: string; body: ArrayBuffer } | null = null;
  const kept: Record<string, ArrayBuffer> = {};
  let count = 0;
  return {
    history: () => kept,
    writes: () => count,
    async version() {
      return held ? held.version : null;
    },
    async read() {
      return held ? { version: held.version, body: held.body.slice(0) } : null;
    },
    async write(body, base) {
      if (base === 'none' ? held !== null : held?.version !== base.version) return null;
      count += 1;
      held = { version: `v${count}`, body: body.slice(0) };
      return held.version;
    },
    async keepHistory(day) {
      if (!held || kept[day]) return false;
      kept[day] = held.body.slice(0);
      return true;
    },
  };
}

// The version is the R2 object's etag. R2 checks the condition as part of the write itself,
// so two iPads uploading at the same moment can never both succeed.
export function r2BackupStore(bucket: R2Bucket): BackupStore {
  return {
    async version() {
      const head = await bucket.head(BACKUP_KEY);
      return head ? head.etag : null;
    },
    async read() {
      const object = await bucket.get(BACKUP_KEY);
      return object ? { version: object.etag, body: await object.arrayBuffer() } : null;
    },
    async write(body, base) {
      // "Only if none exists" is the standard If-None-Match: * header, which R2 accepts in place of a condition object.
      const ifNone = new Headers({ 'If-None-Match': '*' }) as unknown as import('@cloudflare/workers-types').Headers;
      const onlyIf = base === 'none' ? ifNone : { etagMatches: base.version };
      const stored = await bucket.put(BACKUP_KEY, body, { onlyIf, httpMetadata: { contentType: 'application/gzip' } });
      return stored ? stored.etag : null;
    },
    async keepHistory(day) {
      if (await bucket.head(historyKey(day))) return false;
      const current = await bucket.get(BACKUP_KEY);
      if (!current) return false;
      await bucket.put(historyKey(day), await current.arrayBuffer(), { httpMetadata: { contentType: 'application/gzip' } });
      return true;
    },
  };
}

// ---- The family's records: the one copy of children, scores, answers and the rest ----

export interface RecordRow {
  store: string;
  key: string;
  value: string; // the record as JSON text, exactly as the app sent it
}

export interface DataStore {
  // Up to `limit` of one family's rows after the given one, ordered by store and then key. Pass null to start.
  page(family: string, after: { store: string; key: string } | null, limit: number): Promise<RecordRow[]>;
  // One record's text, or null.
  one(family: string, store: string, key: string): Promise<string | null>;
  // Every change lands together or not at all.
  apply(family: string, puts: RecordRow[], removes: { store: string; key: string }[], at: string): Promise<void>;
}

export interface MemoryDataStore extends DataStore {
  rows(family?: string): RecordRow[];
  failNext(): void; // the next apply fails, as a database error would
}

const rowOrder = (one: { store: string; key: string }, two: { store: string; key: string }): number => (one.store === two.store ? (one.key < two.key ? -1 : one.key > two.key ? 1 : 0) : one.store < two.store ? -1 : 1);

export function memoryDataStore(): MemoryDataStore {
  const families = new Map<string, Map<string, RecordRow>>();
  let failing = false;
  const id = (row: { store: string; key: string }): string => `${row.store}\u0000${row.key}`;
  const held = (family: string): Map<string, RecordRow> => {
    const found = families.get(family) ?? new Map<string, RecordRow>();
    families.set(family, found);
    return found;
  };
  const sorted = (family: string): RecordRow[] => [...held(family).values()].sort(rowOrder);
  return {
    rows: (family = 'family') => sorted(family).map((row) => ({ ...row })),
    failNext() {
      failing = true;
    },
    async page(family, after, limit) {
      return sorted(family)
        .filter((row) => after === null || rowOrder(row, after) > 0)
        .slice(0, limit)
        .map((row) => ({ ...row }));
    },
    async one(family, store, key) {
      return held(family).get(id({ store, key }))?.value ?? null;
    },
    async apply(family, puts, removes) {
      if (failing) {
        failing = false;
        throw new Error('the database is not answering');
      }
      for (const put of puts) held(family).set(id(put), { ...put });
      for (const remove of removes) held(family).delete(id(remove));
    },
  };
}

export function d1DataStore(db: D1Database): DataStore {
  return {
    async page(family, after, limit) {
      // The row-value comparison lets the primary key start at the cursor. Written out with `or`, it started at the
      // first row of the cursor's store, so a page deep in the answers read every answer before it again.
      const found =
        after === null
          ? await db.prepare('select store, key, value from records where family = ?1 order by store, key limit ?2').bind(family, limit).all<RecordRow>()
          : await db.prepare('select store, key, value from records where family = ?1 and (store, key) > (?2, ?3) order by store, key limit ?4').bind(family, after.store, after.key, limit).all<RecordRow>();
      return found.results;
    },
    async one(family, store, key) {
      return (await db.prepare('select value from records where family = ?1 and store = ?2 and key = ?3').bind(family, store, key).first<{ value: string }>())?.value ?? null;
    },
    async apply(family, puts, removes, at) {
      const upsert = db.prepare('insert into records (family, store, key, value, updated_at) values (?1, ?2, ?3, ?4, ?5) on conflict (family, store, key) do update set value = excluded.value, updated_at = excluded.updated_at');
      const remove = db.prepare('delete from records where family = ?1 and store = ?2 and key = ?3');
      const work = [...puts.map((put) => upsert.bind(family, put.store, put.key, put.value, at)), ...removes.map((each) => remove.bind(family, each.store, each.key))];
      // One batch is one transaction: all of it lands, or none of it.
      if (work.length > 0) await db.batch(work);
    },
  };
}

// ---- The spoken voice: one MP3 for each sentence, in its own R2 bucket ----

// A Piper sentence also has a timing file beside its MP3 (when the mouth takes each shape, JSON text). The
// recorded letter sounds are kept in the same bucket, as sound/<key>/<form>.mp3.
export interface VoiceStore {
  get(key: string): Promise<ArrayBuffer | null>;
  put(key: string, body: ArrayBuffer): Promise<void>;
  getJson(key: string): Promise<string | null>;
  putJson(key: string, text: string): Promise<void>;
}

export interface MemoryVoiceStore extends VoiceStore {
  keys(): string[];
  typeOf(key: string): string | null; // the content type a file was kept with
}

export function memoryVoiceStore(): MemoryVoiceStore {
  const held = new Map<string, { body: ArrayBuffer; type: string }>();
  return {
    async get(key) {
      return held.get(key)?.body.slice(0) ?? null;
    },
    async put(key, body) {
      held.set(key, { body: body.slice(0), type: 'audio/mpeg' });
    },
    async getJson(key) {
      const found = held.get(key);
      return found ? new TextDecoder().decode(found.body) : null;
    },
    async putJson(key, text) {
      held.set(key, { body: new TextEncoder().encode(text).buffer as ArrayBuffer, type: 'application/json' });
    },
    keys: () => [...held.keys()].sort(),
    typeOf: (key) => held.get(key)?.type ?? null,
  };
}

export function r2VoiceStore(bucket: R2Bucket): VoiceStore {
  return {
    async get(key) {
      const object = await bucket.get(key);
      return object ? await object.arrayBuffer() : null;
    },
    async put(key, body) {
      await bucket.put(key, body, { httpMetadata: { contentType: 'audio/mpeg' } });
    },
    async getJson(key) {
      const object = await bucket.get(key);
      return object ? await object.text() : null;
    },
    async putJson(key, text) {
      await bucket.put(key, text, { httpMetadata: { contentType: 'application/json' } });
    },
  };
}

// ---- Photo marking (plan section 21, W6): jobs in D1, their photos in R2, and the home Mac's doorbell ----

// A printed sheet's photos waiting for the marking computer at home, and what it read. The photos live in R2 only
// until they are read, or for a day at most; the row stays, so the app can fetch the result.
export type MarkJobStatus = 'waiting' | 'reading' | 'done' | 'failed';

export interface MarkJobRow {
  id: string;
  family: string;
  status: MarkJobStatus;
  createdAt: string;
  claimedAt: string | null; // when the marking computer last took it
  job: string; // the job description as JSON text, exactly as the app sent it: the questions, never the answers
  result: string | null; // what the marking computer read, as JSON text, once done or failed
  photos: number; // how many photos it has
  photosGone: boolean; // its photos have been deleted from R2
}

export interface MarkJobStore {
  // Keeps a new job, unless its family has `maxOpen` jobs with photos here already: then false, and nothing is kept.
  // The count and the insert are one step, so uploads sent side by side cannot pass the cap together.
  create(row: MarkJobRow, maxOpen: number): Promise<boolean>;
  get(id: string): Promise<MarkJobRow | null>;
  // Takes a job that is waiting, or reading but claimed before `staleBefore` (the computer stopped half way), whose
  // photos are still there. Families take turns: the one whose last job was taken longest ago goes first, and within
  // a family the oldest job, so one family's long sheet never holds up another's single page. Marks it reading,
  // claimed `at`. Two callers never get the same job.
  claim(at: string, staleBefore: string): Promise<MarkJobRow | null>;
  // When the job being read the longest was taken, or null when none is (its photos still there).
  oldestReading(): Promise<string | null>;
  // Saves the result of a job being read. False when it is not being read (finished already, or never claimed).
  finish(id: string, status: 'done' | 'failed', result: string): Promise<boolean>;
  // Jobs made before `before` whose photos are still in R2.
  stale(before: string): Promise<MarkJobRow[]>;
  // Notes the photos deleted; a job not yet read fails with `result`.
  retire(id: string, result: string): Promise<void>;
  // How many of a family's jobs still have their photos here (sent, not read yet).
  openCount(family: string): Promise<number>;
}

export interface MemoryMarkJobStore extends MarkJobStore {
  rows(): MarkJobRow[];
}

export function memoryMarkJobStore(): MemoryMarkJobStore {
  const held = new Map<string, MarkJobRow>();
  const byAge = (): MarkJobRow[] => [...held.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  return {
    rows: () => byAge().map((row) => ({ ...row })),
    async create(row, maxOpen) {
      if ([...held.values()].filter((each) => each.family === row.family && !each.photosGone).length >= maxOpen) return false;
      held.set(row.id, { ...row });
      return true;
    },
    async get(id) {
      const row = held.get(id);
      return row ? { ...row } : null;
    },
    async claim(at, staleBefore) {
      const lastTaken = (family: string): string => [...held.values()].reduce((last, row) => (row.family === family && (row.claimedAt ?? '') > last ? (row.claimedAt ?? '') : last), '');
      const inTurn = byAge().sort((a, b) => lastTaken(a.family).localeCompare(lastTaken(b.family)));
      const found = inTurn.find((row) => !row.photosGone && (row.status === 'waiting' || (row.status === 'reading' && row.claimedAt !== null && row.claimedAt < staleBefore)));
      const row = found ? held.get(found.id) : undefined;
      if (!row) return null;
      row.status = 'reading';
      row.claimedAt = at;
      return { ...row };
    },
    async oldestReading() {
      return [...held.values()].filter((row) => row.status === 'reading' && !row.photosGone && row.claimedAt !== null).map((row) => row.claimedAt as string).sort()[0] ?? null;
    },
    async finish(id, status, result) {
      const row = held.get(id);
      if (!row || row.status !== 'reading') return false;
      row.status = status;
      row.result = result;
      return true;
    },
    async stale(before) {
      return byAge()
        .filter((row) => !row.photosGone && row.createdAt < before)
        .map((row) => ({ ...row }));
    },
    async openCount(family) {
      return [...held.values()].filter((row) => row.family === family && !row.photosGone).length;
    },
    async retire(id, result) {
      const row = held.get(id);
      if (!row) return;
      row.photosGone = true;
      if (row.status === 'waiting' || row.status === 'reading') {
        row.status = 'failed';
        row.result = result;
      }
    },
  };
}

interface MarkJobRecord {
  id: string;
  family: string;
  status: MarkJobStatus;
  created_at: string;
  claimed_at: string | null;
  job: string;
  result: string | null;
  photos: number;
  photos_gone: number;
}
const markJobRow = (r: MarkJobRecord): MarkJobRow => ({ id: r.id, family: r.family, status: r.status, createdAt: r.created_at, claimedAt: r.claimed_at, job: r.job, result: r.result, photos: r.photos, photosGone: r.photos_gone !== 0 });

export function d1MarkJobStore(db: D1Database): MarkJobStore {
  return {
    async create(row, maxOpen) {
      const kept = await db
        .prepare(
          `insert into mark_jobs (id, family, status, created_at, claimed_at, job, result, photos, photos_gone)
           select ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
           where (select count(*) from mark_jobs where family = ?2 and photos_gone = 0) < ?10`,
        )
        .bind(row.id, row.family, row.status, row.createdAt, row.claimedAt, row.job, row.result, row.photos, row.photosGone ? 1 : 0, maxOpen)
        .run();
      return kept.meta.changes > 0;
    },
    async get(id) {
      const r = await db.prepare('select * from mark_jobs where id = ?').bind(id).first<MarkJobRecord>();
      return r ? markJobRow(r) : null;
    },
    async claim(at, staleBefore) {
      // One statement, so two callers can never take the same job.
      const r = await db
        .prepare(
          `update mark_jobs set status = 'reading', claimed_at = ?1
           where id = (select id from mark_jobs as each where photos_gone = 0 and (status = 'waiting' or (status = 'reading' and claimed_at < ?2))
                       order by coalesce((select max(claimed_at) from mark_jobs as taken where taken.family = each.family), ''), created_at, id limit 1)
           returning *`,
        )
        .bind(at, staleBefore)
        .first<MarkJobRecord>();
      return r ? markJobRow(r) : null;
    },
    async oldestReading() {
      const r = await db.prepare("select min(claimed_at) as at from mark_jobs where photos_gone = 0 and status = 'reading'").first<{ at: string | null }>();
      return r?.at ?? null;
    },
    async finish(id, status, result) {
      const done = await db.prepare("update mark_jobs set status = ?2, result = ?3 where id = ?1 and status = 'reading'").bind(id, status, result).run();
      return done.meta.changes > 0;
    },
    async stale(before) {
      const { results } = await db.prepare('select * from mark_jobs where photos_gone = 0 and created_at < ? order by created_at, id limit 50').bind(before).all<MarkJobRecord>();
      return results.map(markJobRow);
    },
    async openCount(family) {
      const r = await db.prepare('select count(*) as n from mark_jobs where family = ? and photos_gone = 0').bind(family).first<{ n: number }>();
      return r?.n ?? 0;
    },
    async retire(id, result) {
      await db
        .prepare(
          `update mark_jobs set photos_gone = 1,
             result = case when status in ('waiting', 'reading') then ?2 else result end,
             status = case when status in ('waiting', 'reading') then 'failed' else status end
           where id = ?1`,
        )
        .bind(id, result)
        .run();
    },
  };
}

// The photos themselves, kept under `mark-photos/<job>/<n>.jpg` in the backups bucket for as long as they are needed.
export const markPhotoKey = (job: string, n: number): string => `mark-photos/${job}/${n}.jpg`;

export interface PhotoStore {
  put(key: string, body: ArrayBuffer): Promise<void>;
  get(key: string): Promise<ArrayBuffer | null>;
  remove(keys: string[]): Promise<void>;
}

export interface MemoryPhotoStore extends PhotoStore {
  keys(): string[];
}

export function memoryPhotoStore(): MemoryPhotoStore {
  const held = new Map<string, ArrayBuffer>();
  return {
    keys: () => [...held.keys()].sort(),
    async put(key, body) {
      held.set(key, body.slice(0));
    },
    async get(key) {
      return held.get(key)?.slice(0) ?? null;
    },
    async remove(keys) {
      for (const key of keys) held.delete(key);
    },
  };
}

export function r2PhotoStore(bucket: R2Bucket): PhotoStore {
  return {
    async put(key, body) {
      await bucket.put(key, body, { httpMetadata: { contentType: 'image/jpeg' } });
    },
    async get(key) {
      const object = await bucket.get(key);
      return object ? await object.arrayBuffer() : null;
    },
    async remove(keys) {
      if (keys.length > 0) await bucket.delete(keys);
    },
  };
}

// The doorbell to the marking computer: the Durable Object that holds its one open WebSocket (worker/markerHub.ts).
// `connect` hands it the computer's WebSocket request; `ring` tells the connected computer a job is waiting.
export interface MarkerBell {
  connect(request: Request): Promise<Response>;
  ring(): Promise<void>;
}

export interface MemoryMarkerBell extends MarkerBell {
  rings: number;
  connects: number;
}

export function memoryMarkerBell(): MemoryMarkerBell {
  const bell: MemoryMarkerBell = {
    rings: 0,
    connects: 0,
    async connect() {
      bell.connects += 1;
      // A test runtime cannot make a 101 reply; the real one comes from the Durable Object.
      return new Response('connected', { status: 200 });
    },
    async ring() {
      bell.rings += 1;
    },
  };
  return bell;
}

// The one Durable Object, named "home", reached through its namespace binding.
export interface HubNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request | string, init?: RequestInit): Promise<Response> };
}

export function durableMarkerBell(namespace: HubNamespace): MarkerBell {
  const hub = () => namespace.get(namespace.idFromName('home'));
  return {
    connect: (request) => hub().fetch(request),
    async ring() {
      await hub().fetch('https://marker-hub/ring', { method: 'POST' });
    },
  };
}

// ---- The family's own recordings (plan section 22): a parent's voice for Hindi letters and words ----

// One object for each thing recorded, kept in the backups bucket under `recordings/<family>/<sha256 of the key>`.
// The key itself (hi:word:...) is Devanagari, so the object is named by its hash and carries the key beside it.
// A family reads and writes only under its own folder: recordings are never shared across families.
export interface RecordingMeta {
  key: string; // what was recorded, as the app names it
  type: string; // the audio's mime type
  seconds: number;
}

export interface RecordingStore {
  // Saves (or replaces) a recording. Gives its version, which changes with every save.
  put(family: string, name: string, body: ArrayBuffer, meta: RecordingMeta): Promise<string>;
  get(family: string, name: string): Promise<{ body: ArrayBuffer; etag: string; meta: RecordingMeta } | null>;
  list(family: string): Promise<{ key: string; etag: string; seconds: number }[]>;
  remove(family: string, name: string): Promise<void>;
}

export const recordingObject = (family: string, name: string): string => `recordings/${encodeURIComponent(family)}/${name}`;

export interface MemoryRecordingStore extends RecordingStore {
  objects(): string[];
}

export function memoryRecordingStore(): MemoryRecordingStore {
  const held = new Map<string, { body: ArrayBuffer; etag: string; meta: RecordingMeta }>();
  let saves = 0;
  return {
    objects: () => [...held.keys()].sort(),
    async put(family, name, body, meta) {
      saves += 1;
      const etag = `v${saves}`;
      held.set(recordingObject(family, name), { body: body.slice(0), etag, meta: { ...meta } });
      return etag;
    },
    async get(family, name) {
      const found = held.get(recordingObject(family, name));
      return found ? { body: found.body.slice(0), etag: found.etag, meta: { ...found.meta } } : null;
    },
    async list(family) {
      const prefix = recordingObject(family, '');
      return [...held.entries()].filter(([object]) => object.startsWith(prefix)).map(([, found]) => ({ key: found.meta.key, etag: found.etag, seconds: found.meta.seconds }));
    },
    async remove(family, name) {
      held.delete(recordingObject(family, name));
    },
  };
}

// R2 custom metadata is plain text in a header, so the Devanagari key is kept percent-encoded.
const recordingMeta = (custom: Record<string, string> | undefined, type: string | undefined): RecordingMeta | null => {
  if (!custom || typeof custom.key !== 'string') return null;
  try {
    return { key: decodeURIComponent(custom.key), type: type ?? 'application/octet-stream', seconds: Number(custom.seconds) || 0 };
  } catch {
    return null;
  }
};

export function r2RecordingStore(bucket: R2Bucket): RecordingStore {
  return {
    async put(family, name, body, meta) {
      const saved = await bucket.put(recordingObject(family, name), body, { httpMetadata: { contentType: meta.type }, customMetadata: { key: encodeURIComponent(meta.key), seconds: String(meta.seconds) } });
      return saved.etag;
    },
    async get(family, name) {
      const object = await bucket.get(recordingObject(family, name));
      if (!object) return null;
      const meta = recordingMeta(object.customMetadata, object.httpMetadata?.contentType);
      return meta ? { body: await object.arrayBuffer(), etag: object.etag, meta } : null;
    },
    async list(family) {
      const found: { key: string; etag: string; seconds: number }[] = [];
      let cursor: string | undefined;
      // A listing that asks for metadata may come back in short pages: follow the cursor to the end.
      for (let page = 0; page < 50; page += 1) {
        const listed = await bucket.list({ prefix: recordingObject(family, ''), include: ['customMetadata'], ...(cursor ? { cursor } : {}) });
        for (const object of listed.objects) {
          const meta = recordingMeta(object.customMetadata, undefined);
          if (meta) found.push({ key: meta.key, etag: object.etag, seconds: meta.seconds });
        }
        if (!listed.truncated) break;
        cursor = listed.cursor;
      }
      return found;
    },
    async remove(family, name) {
      await bucket.delete(recordingObject(family, name));
    },
  };
}

// Worksheet PDFs (plan section 21, one print engine): a PDF made by `POST /api/sheet-pdf` is kept a short while in the
// backups bucket as `sheet-pdfs/<id>.pdf`, with the time it was made, so the device can open it from a plain address.
// `sweep` deletes every one made before the time given.
export interface SheetPdfStore {
  put(id: string, pdf: ArrayBuffer, madeAt: string): Promise<void>;
  get(id: string): Promise<{ pdf: ArrayBuffer; madeAt: string } | null>;
  sweep(before: Date): Promise<void>;
}

export interface MemorySheetPdfStore extends SheetPdfStore {
  ids(): string[];
}

export function memorySheetPdfStore(): MemorySheetPdfStore {
  const held = new Map<string, { pdf: ArrayBuffer; madeAt: string }>();
  return {
    ids: () => [...held.keys()].sort(),
    async put(id, pdf, madeAt) {
      held.set(id, { pdf: pdf.slice(0), madeAt });
    },
    async get(id) {
      const found = held.get(id);
      return found ? { pdf: found.pdf.slice(0), madeAt: found.madeAt } : null;
    },
    async sweep(before) {
      for (const [id, { madeAt }] of [...held]) if (new Date(madeAt).getTime() < before.getTime()) held.delete(id);
    },
  };
}

const SHEET_PDF_PREFIX = 'sheet-pdfs/';

export function r2SheetPdfStore(bucket: R2Bucket): SheetPdfStore {
  return {
    async put(id, pdf, madeAt) {
      await bucket.put(`${SHEET_PDF_PREFIX}${id}.pdf`, pdf, { httpMetadata: { contentType: 'application/pdf' }, customMetadata: { madeAt } });
    },
    async get(id) {
      const object = await bucket.get(`${SHEET_PDF_PREFIX}${id}.pdf`);
      if (!object) return null;
      return { pdf: await object.arrayBuffer(), madeAt: object.customMetadata?.madeAt ?? object.uploaded.toISOString() };
    },
    async sweep(before) {
      const old: string[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 20; page += 1) {
        const listed = await bucket.list({ prefix: SHEET_PDF_PREFIX, ...(cursor ? { cursor } : {}) });
        for (const object of listed.objects) if (object.uploaded.getTime() < before.getTime()) old.push(object.key);
        if (!listed.truncated) break;
        cursor = listed.cursor;
      }
      for (let i = 0; i < old.length; i += 1000) await bucket.delete(old.slice(i, i + 1000));
    },
  };
}
