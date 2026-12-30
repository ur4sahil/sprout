import { isHindiPart } from '../engine/lang';
import type { Say } from '../engine/types';
import { canonical, lineWords } from '../hindi/text';
import { now } from '../lib/clock';
import { recordingsApi } from './recordingsApi';

// The family's own recordings on this device (plan section 22: "until a recording exists the computer voice says
// it; sentences use the computer voice"). When the app is about to say a Hindi piece that is exactly one recorded
// thing (a lone letter, a first-set akshara, a single word), speech.ts plays the family's recording in place of the
// computer voice. The device learns which exist from the server at launch and after a recording is made, and holds
// that list in memory. The sound itself is fetched when first wanted and held in memory for this visit only:
// recordings are not kept on the device (the owner's choice). Anything missing or failing gives null, and the
// speech path carries on exactly as it would without recordings.

const MAX_HELD = 120; // recordings held in memory
export const ASK_AGAIN_MS = 30_000; // a device that could not fetch the list asks again no sooner than this
export const RECORDING_WAIT_MS = 6000; // a recording slower than this is not waited for: the computer voice speaks

let on = false; // turned on by the real app at launch. Tests run without it unless they turn it on
let known = new Map<string, string>(); // key -> version, as the server last listed them
let loaded = false; // the server has answered with its list at least once
let loading: Promise<boolean> | null = null;
let askedAt: number | null = null; // when the list was last asked for in the background
let skipping = 0; // above 0 while a grown-up asked to hear the computer voice
const held = new Map<string, { etag: string; bytes: Promise<ArrayBuffer | null> }>();
const listeners = new Set<() => void>();

function changed(): void {
  for (const listener of listeners) listener();
}

export function setRecordingsOn(value: boolean): void {
  on = value;
}

// For tests.
export function resetRecordings(): void {
  on = false;
  known = new Map();
  loaded = false;
  loading = null;
  askedAt = null;
  skipping = 0;
  held.clear();
  listeners.clear();
}

// Calls `listener` whenever the list of recordings changes. Returns how to stop listening.
export function onRecordingsChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// The keys recorded so far, with their versions, as last heard from the server. A new map whenever it changes.
export function knownRecordings(): ReadonlyMap<string, string> {
  return known;
}

export function recordingsLoaded(): boolean {
  return loaded;
}

// Asks the server which recordings the family has. True when it answered. Never throws: with no answer the list
// stays as it was, and speech carries on with the computer voice for anything not known.
export function refreshRecordings(): Promise<boolean> {
  loading ??= recordingsApi()
    .list()
    .then((rows) => {
      known = new Map(rows.map((row) => [row.key, row.etag]));
      // A take that was replaced or removed elsewhere is not played from memory again.
      for (const [key, entry] of held) if (known.get(key) !== entry.etag) held.delete(key);
      loaded = true;
      changed();
      return true;
    })
    .catch(() => false)
    .finally(() => {
      loading = null;
    });
  return loading;
}

// On a device that has not heard the list yet (signed in after launch, or launched offline), asks for it in the
// background, at most once every ASK_AGAIN_MS. Nothing in tests unless they turn recordings on.
export function askIfUnknown(): void {
  if (!on || loaded) return;
  const at = now().getTime();
  if (askedAt !== null && at - askedAt < ASK_AGAIN_MS) return;
  askedAt = at;
  void refreshRecordings();
}

// As refreshRecordings, but throws what went wrong (offline, signed out), for a page that shows it.
export async function loadRecordings(): Promise<void> {
  const rows = await recordingsApi().list();
  known = new Map(rows.map((row) => [row.key, row.etag]));
  for (const [key, entry] of held) if (known.get(key) !== entry.etag) held.delete(key);
  loaded = true;
  changed();
}

// The key of the one recorded thing a piece of speech is, or null: a single Hindi part that is exactly a recorded
// letter, akshara or word once its closing stop is set aside, or exactly one of Mithu's recorded lines (its words,
// whatever its stops). Any other sentence is never one.
export function recordingKeyFor(piece: Say): string | null {
  const only = piece.length === 1 ? piece[0] : undefined;
  if (only === undefined || !isHindiPart(only)) return null;
  const line = `hi:line:${lineWords(only.text)}`;
  const text = canonical(only.text.replace(/^[\s,.!?-]+|[\s,.!?।-]+$/g, '').replace(/\s+/g, ' '));
  if (text === '' || /[,.!?।-]/.test(text)) return known.has(line) ? line : null;
  for (const kind of ['letter', 'akshara', 'word'] as const) {
    const key = `hi:${kind}:${text}`;
    if (known.has(key)) return key;
  }
  return known.has(line) ? line : null;
}

// A fetch that stalls is given up (as a failure), so a later hearing asks afresh instead of waiting on a dead request.
const FETCH_LIMIT_MS = 8000;
function withinReason<T>(work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The recording did not arrive in time.')), FETCH_LIMIT_MS);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

function fetchBytes(key: string, etag: string): Promise<ArrayBuffer | null> {
  const kept = held.get(key);
  if (kept && kept.etag === etag) return kept.bytes;
  const bytes = withinReason(recordingsApi().fetch(key, etag))
    .catch((error: unknown) => {
      // One that could not be fetched is asked for again next time. One the server no longer has is forgotten.
      if (held.get(key)?.bytes === bytes) held.delete(key);
      if ((error as { status?: unknown } | null)?.status === 404 && known.get(key) === etag) {
        known = new Map([...known].filter(([each]) => each !== key));
        changed();
      }
      return null;
    });
  held.set(key, { etag, bytes });
  if (held.size > MAX_HELD) {
    const oldest = held.keys().next().value;
    if (oldest !== undefined) held.delete(oldest);
  }
  return bytes;
}

// The sound of one recording by its key, or null when the family has none or it cannot be had now.
export function recordingBytes(key: string): Promise<ArrayBuffer | null> {
  const etag = known.get(key);
  return etag === undefined ? Promise.resolve(null) : fetchBytes(key, etag);
}

// The family's recording for a piece of speech, or null: no recording of exactly this, a fetch that failed or
// took too long, or a grown-up asked for the computer voice. Never throws.
export async function familyRecording(piece: Say): Promise<ArrayBuffer | null> {
  if (skipping > 0) return null;
  // A device that has not heard the list yet (signed in after launch, or launched offline) asks now, in the
  // background: this word is said by the computer voice, later ones by the family.
  if (only(piece)) askIfUnknown();
  const key = recordingKeyFor(piece);
  if (key === null) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), RECORDING_WAIT_MS);
  });
  try {
    return await Promise.race([recordingBytes(key), late]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const only = (piece: Say): boolean => piece.length === 1 && piece[0] !== undefined && isHindiPart(piece[0]);

// Starts fetching a piece's recording so it is ready when it is said. True when there is one to fetch.
export function warmRecording(piece: Say): boolean {
  const key = recordingKeyFor(piece);
  if (key === null) return false;
  void recordingBytes(key);
  return true;
}

// Runs `work` with recordings set aside, so a grown-up can hear the computer voice say what they are recording.
export async function withoutRecordings<T>(work: () => Promise<T>): Promise<T> {
  skipping += 1;
  try {
    return await work();
  } finally {
    skipping -= 1;
  }
}

// Keeps a new take on the server and remembers it here, so it is the one played from now on. Throws when the
// server could not be reached or refused it: the page shows that and keeps the take.
export async function saveRecording(key: string, wav: ArrayBuffer, seconds: number): Promise<void> {
  const etag = await recordingsApi().save(key, wav, seconds);
  known = new Map(known).set(key, etag);
  held.set(key, { etag, bytes: Promise.resolve(wav.slice(0)) });
  changed();
}

export async function removeRecording(key: string): Promise<void> {
  await recordingsApi().remove(key);
  known = new Map([...known].filter(([each]) => each !== key));
  held.delete(key);
  changed();
}
