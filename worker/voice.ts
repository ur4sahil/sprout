import { json } from './auth';
import { readText } from './body';
import type { VoiceStore } from './store';

export type { VoiceStore } from './store';

// The spoken voice. One sentence in, one MP3 out. Each sentence is made once by the voice machine,
// kept in R2, and served from there ever after. The caller has already checked the session and the Origin.

// Which voice machine makes new sentences (plan section 20, Nov 22, 2026): Kokoro on the live app until the owner
// switches, Piper on the test copy. The plain setting VOICE_ENGINE; anything but "piper" is Kokoro.
export type VoiceEngine = 'kokoro' | 'piper';
export function voiceEngine(setting: string | undefined): VoiceEngine {
  return setting === 'piper' ? 'piper' : 'kokoro';
}

// /build.json, which the app asks for at launch, on its way back to the front and every quarter of an hour, also
// says which voice machine this server speaks with ("voice"). It is the app's one switch for the new voices
// (src/audio/engine.ts), so it flips with VOICE_ENGINE and nothing else. Anything that is not the build file as
// expected is passed on untouched.
export async function buildWithEngine(reply: Response, engine: VoiceEngine): Promise<Response> {
  if (!reply.ok) return reply;
  let body: unknown;
  try {
    body = await reply.clone().json();
  } catch {
    return reply;
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return reply;
  return new Response(JSON.stringify({ ...body, voice: engine }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

// ---- Kokoro ----

// The voice and its speed. A different voice or speed is a different set of saved files.
// Questions are said at 0.9; lessons and their examples slower, at 0.7, with longer pauses (the owner's choices, Nov 17, 2026).
// The voice is Bella (the owner's choice, Nov 17, 2026, after Heart added an 'a' before lone words).
export type Pace = 'normal' | 'lesson';
export const VOICE_NAME = 'af_bella';
export const PACES: Record<Pace, { id: string; speed: number }> = {
  normal: { id: `kokoro-${VOICE_NAME}-0.9`, speed: 0.9 },
  lesson: { id: `kokoro-${VOICE_NAME}-0.7`, speed: 0.7 },
};
export const VOICE_ID = PACES.normal.id;
// Each character of the cast has a voice of its own (the owner's choice, Nov 18, 2026: two girls and two boys).
// Sprout is Bella, the teaching voice; a line with no speaker named is Sprout's. A different voice is a different
// set of saved files, as a different speed is.
// Mithu the parrot is Hindi's friend (plan section 22). Mithu's voice is the Hindi voice, made by its own machine
// (see Hindi, below): a request names Mithu only together with lang "hi", on either engine.
export type Who = 'sprout' | 'pip' | 'olive' | 'finn' | 'mithu';
export const WHO_VOICE: Record<Who, string> = { sprout: VOICE_NAME, olive: 'af_sarah', pip: 'am_puck', finn: 'am_michael', mithu: 'mithu' };
const isWho = (value: unknown): value is Who => typeof value === 'string' && Object.hasOwn(WHO_VOICE, value);
// The folder a sentence is kept in: the voice and its speed.
function voiceId(pace: Pace, who: Who): string {
  return who === 'sprout' ? PACES[pace].id : `kokoro-${WHO_VOICE[who]}-${PACES[pace].speed}`;
}
export const MAX_VOICE_TEXT = 300;
export const MAX_VOICE_BYTES = 16 * 1024; // the request: 300 letters are under 2 KB, even in Hindi written as escapes
// Plain words only: what the app's own sentences are made of.
// The same characters the app sends (src/audio/voice.ts), quotation marks included.
const SAFE_TEXT = /^[A-Za-z0-9 .,:;!?'’"“”-]+$/;
// A Hindi sentence: Devanagari, the joiners that shape a conjunct, spaces and plain stops, with at least one letter.
// The same rule as the app's (src/engine/lang.ts).
const HINDI_TEXT = /^[\u0900-\u097F\u200C\u200D ,.!?-]+$/;
const DEVANAGARI = /[\u0900-\u097F]/;
export type Lang = 'en' | 'hi';

// Makes the audio for one sentence, or gives null when it cannot just now.
export interface VoiceMaker {
  make(text: string, speed: number, voice?: string): Promise<ArrayBuffer | null>;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function voiceKey(text: string, pace: Pace = 'normal', who: Who = 'sprout'): Promise<string> {
  return `${voiceId(pace, who)}/${await sha256Hex(text)}.mp3`;
}

// `timing`: the sentence's timing file, sent as the X-Timing header (Piper only).
const audio = (body: ArrayBuffer, from: 'saved' | 'made', timing: string | null = null): Response =>
  new Response(body, { status: 200, headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Voice': from, ...(timing === null ? {} : { 'X-Timing': timing }) } });

// What the app asked for: one sentence, its pace and who says it. A reply instead when the request cannot be taken.
interface Ask {
  sentence: string;
  pace: Pace;
  who: Who;
  lang: Lang;
}

async function readAsk(request: Request): Promise<Ask | Response> {
  const sent = await readText(request, MAX_VOICE_BYTES);
  if (sent === null) return json(413, { error: 'too_big' });
  let text: unknown;
  let asked: unknown;
  let speaker: unknown;
  let lang: unknown;
  try {
    const body = JSON.parse(sent) as { text?: unknown; pace?: unknown; who?: unknown; lang?: unknown };
    text = body.text;
    asked = body.pace ?? 'normal';
    lang = body.lang ?? 'en';
    // Hindi is Mithu's; everything else is Sprout's unless it names a friend.
    speaker = body.who ?? (lang === 'hi' ? 'mithu' : 'sprout');
  } catch {
    return json(400, { error: 'bad_request' });
  }
  if (typeof text !== 'string' || (asked !== 'normal' && asked !== 'lesson') || !isWho(speaker) || (lang !== 'en' && lang !== 'hi')) return json(400, { error: 'bad_request' });
  // Mithu's voice is the Hindi voice and no other: Hindi is never said by an English voice, nor English by Mithu's.
  if ((lang === 'hi') !== (speaker === 'mithu')) return json(400, { error: 'bad_request' });
  const sentence = text.replace(/\s+/g, ' ').trim();
  const safe = lang === 'hi' ? HINDI_TEXT.test(sentence) && DEVANAGARI.test(sentence) : SAFE_TEXT.test(sentence);
  if (sentence.length === 0 || sentence.length > MAX_VOICE_TEXT || !safe) return json(400, { error: 'bad_text' });
  return { sentence, pace: asked, who: speaker, lang };
}

// POST /api/voice { text, pace?, who? }: the sentence as speech, at the pace asked for (normal when left out), in
// the voice of the character named (Sprout when left out). 503 when this server has no voice machine,
// 502 when the machine did not answer: the app then uses the device's own voice.
// `hindi`: the Hindi voice machine, or null where there is none (see Hindi, below).
export async function voice(store: VoiceStore, maker: VoiceMaker | null, request: Request, defer: (work: Promise<void>) => void, hindi: PiperMaker | null = null): Promise<Response> {
  const asked = await readAsk(request);
  if (asked instanceof Response) return asked;
  if (asked.lang === 'hi') return hindiVoice(store, hindi, asked.sentence, defer);
  const { sentence, pace, who } = asked;

  const key = await voiceKey(sentence, pace, who);
  const saved = await store.get(key);
  if (saved) return audio(saved, 'saved');
  if (!maker) return json(503, { error: 'no_voice' });
  const made = await maker.make(sentence, PACES[pace].speed, WHO_VOICE[who]);
  if (!made) return json(502, { error: 'voice_down' });
  // Saved after the reply, so the child is not kept waiting for it.
  defer(store.put(key, made.slice(0)));
  return audio(made, 'made');
}

// The voice machine, reached over its own private address with a shared key.
export function remoteVoiceMaker(url: string, key: string, fetcher: typeof fetch = fetch): VoiceMaker {
  return {
    async make(text, speed, voice = VOICE_NAME) {
      try {
        const reply = await fetcher(`${url.replace(/\/$/, '')}/tts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Voice-Key': key },
          body: JSON.stringify({ text, speed, voice }),
          signal: AbortSignal.timeout(25_000),
        });
        if (!reply.ok || !(reply.headers.get('Content-Type') ?? '').startsWith('audio/')) return null;
        const body = await reply.arrayBuffer();
        return body.byteLength > 0 ? body : null;
      } catch {
        return null;
      }
    },
  };
}

// ---- Piper (plan section 20, the owner's choices of Nov 21 to 22, 2026) ----

// One voice for each English-speaking friend: Sprout Amy, Pip Ryan, Olive LibriTTS speaker 396, Finn Joe. The voice machine applies the one slow
// pace (Piper length 1.6) and makes Pip and Finn younger, so the Worker sends only the text and the voice. The app's
// two paces are that one pace, so both are kept in one folder for each voice: piper-<voice>-1.6/<sha256>.mp3, with
// the sentence's timing beside it as <sha256>.json. No Kokoro file is ever served for a Piper sentence.
// Mithu's key is `hi`: the Hindi voice, which the Hindi machine knows by the name "mithu" (PIPER_SENT).
export type PiperVoice = 'amy' | 'ryan' | 'lt396' | 'bryce' | 'hi';
export const PIPER_VOICE: Record<Who, PiperVoice> = { sprout: 'amy', pip: 'ryan', olive: 'lt396', finn: 'bryce', mithu: 'hi' };
// The name each voice key is sent to its voice machine under: its own, except the Hindi voice.
export const PIPER_SENT: Record<PiperVoice, string> = { amy: 'amy', ryan: 'ryan', lt396: 'lt396', bryce: 'bryce', hi: 'mithu' };
export const PIPER_PACE = '1.6';
// Each voice's pace, in its folder's name. Finn is Bryce since Dec 12, 2026 (the owner's pick: speech-to-text heard every
// word of his test lines, Joe's swallowed "are" and "is"); Bryce at the one pace talks slower than Joe did, so the
// voice machine makes him at 1.35 (`PACES` in its server.py).
export const PIPER_PACES: Record<PiperVoice, string> = { amy: PIPER_PACE, ryan: PIPER_PACE, lt396: PIPER_PACE, bryce: '1.35', hi: PIPER_PACE };
// The folder each voice's sentences are kept in. Olive is LibriTTS speaker 396 since Dec 9, 2026 (the owner's pick by
// ear), trained on American English, so she says "zee". Kristin (Olive until then) was trained on British sounds: set to
// American on Dec 6 she garbled words ("Which letter" came out "Which law"), so neither of her folders is served.
export const PIPER_FOLDER: Record<PiperVoice, string> = { amy: 'amy', ryan: 'ryan', lt396: 'libritts-396', bryce: 'bryce', hi: 'hi' };

// One word said alone ("Twenty.") came out garbled (Dec 10, 2026: Pip said 17 of 29 numbers wrong). Since then the voice
// machine says such a word inside a short sentence and keeps only the word (its ONE_WORD rule, which this copies), so
// those words are kept in a folder of their own and none made the old way is served.
export const ONE_WORD = /^[A-Za-z][A-Za-z'’-]*[.!?]?$/;

// How a line is said, not what it is (Dec 10, 2026, every number line checked by Whisper). Pip and Olive blur a
// hyphened number ("forty-five" heard as "4 to 5", "eight hundred forty-six" as "840, 6") and say it clearly with a
// space (Pip 18 to 40 of 49 hard lines right, Olive 23 to 60 of 60). A line of more than one word that ends with no
// stop loses its last sound in Pip's, Olive's and Finn's voices ("eight hundred eight" heard as "800 A"), so it is
// given one. The voice machine keeps the same rules; the key is made from the words as said, so a line these rules
// change is made again and every other line keeps its recording.
const TENS_UNIT = /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(one|two|three|four|five|six|seven|eight|nine)\b/gi;
const UNHYPHENED: ReadonlySet<PiperVoice> = new Set(['ryan', 'lt396']);
const STOPPED: ReadonlySet<PiperVoice> = new Set(['ryan', 'lt396', 'bryce']);
const ENDS_STOPPED = /[.!?]["”’']?\s*$/;

export function spokenText(text: string, voice: PiperVoice): string {
  const spaced = UNHYPHENED.has(voice) ? text.replace(TENS_UNIT, '$1 $2') : text;
  if (!STOPPED.has(voice) || ONE_WORD.test(spaced.trim()) || ENDS_STOPPED.test(spaced)) return spaced;
  return `${spaced.trimEnd()}.`;
}

export async function piperKey(text: string, who: Who = 'sprout'): Promise<string> {
  const said = spokenText(text, PIPER_VOICE[who]);
  const lone = ONE_WORD.test(said.trim()) ? '-one' : '';
  return `piper-${PIPER_FOLDER[PIPER_VOICE[who]]}-${PIPER_PACES[PIPER_VOICE[who]]}${lone}/${await sha256Hex(said)}.mp3`;
}

// The timing file kept beside a sentence's MP3.
export function timingKey(key: string): string {
  return key.replace(/\.mp3$/, '.json');
}

// The timing of a sentence (the voice machine's X-Timing header): {"d": seconds, "v": [[seconds, shape], ...]}, the
// mouth shape from each moment on. The shapes are the four a talking mouth moves through (src/cast/types.ts).
export const TIMING_SHAPES = ['closed', 'small', 'round', 'wide'] as const;
const MAX_TIMING = 16_384; // characters: a 300-character sentence needs about a quarter of it
const isSeconds = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

// The timing checked and written out again, compact and safe to send as a header, or null when it is missing or
// not a timing. A sentence is never refused for want of its timing.
export function cleanTiming(text: string | null | undefined): string | null {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_TIMING) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { d, v } = value as { d?: unknown; v?: unknown };
  if (!isSeconds(d) || !Array.isArray(v)) return null;
  const marks: [number, string][] = [];
  for (const mark of v as unknown[]) {
    if (!Array.isArray(mark) || mark.length !== 2) return null;
    const [at, shape] = mark as [unknown, unknown];
    if (!isSeconds(at) || typeof shape !== 'string' || !(TIMING_SHAPES as readonly string[]).includes(shape)) return null;
    const before = marks[marks.length - 1];
    if (before && at < before[0]) return null; // in time order
    marks.push([at, shape]);
  }
  return JSON.stringify({ d, v: marks });
}

// Makes one sentence in a Piper voice: the MP3, and its timing when the machine sent one.
export interface PiperMaker {
  make(text: string, voice: PiperVoice): Promise<{ audio: ArrayBuffer; timing: string | null } | null>;
}

// Saved after the reply, so the child is not kept waiting. The timing file goes first, so a kept MP3 always has its
// timing beside it when there was one. A timing that cannot be saved never stops the sentence being kept.
async function keep(store: VoiceStore, key: string, body: ArrayBuffer, timing: string | null): Promise<void> {
  if (timing !== null) {
    try {
      await store.putJson(timingKey(key), timing);
    } catch {
      // Kept without its timing: the friend's mouth then follows the loudness.
    }
  }
  await store.put(key, body);
}

// POST /api/voice on a Worker whose VOICE_ENGINE is piper. The same request and replies as Kokoro's; every reply
// that has a timing carries it in X-Timing. A timing that is missing or cannot be read never fails the audio.
export async function piperVoice(store: VoiceStore, maker: PiperMaker | null, request: Request, defer: (work: Promise<void>) => void, hindi: PiperMaker | null = null): Promise<Response> {
  const asked = await readAsk(request);
  if (asked instanceof Response) return asked;
  if (asked.lang === 'hi') return hindiVoice(store, hindi, asked.sentence, defer);
  const { sentence, who } = asked; // the pace is checked, but there is one pace
  return madeOrSaved(store, maker, await piperKey(sentence, who), spokenText(sentence, PIPER_VOICE[who]), PIPER_VOICE[who], defer);
}

// ---- Hindi (plan section 22) ----

// Mithu's voice is Chatterbox Multilingual (the owner's choice, Dec 1, 2026). It is far too slow to make a sentence
// while a child waits, so every Hindi sentence the app can say is made ahead on the home Mac (scripts/hindi-ahead.ts
// lists them, scripts/hindi-voice/ makes and uploads them) and kept in the voice bucket under its own prefix, apart
// from every English file. The Worker serves what is kept. A sentence that is not kept is answered 404 (not_made):
// the app says that one sentence with the device's own Hindi voice and goes on asking for the others; it never falls
// back to an English voice.
// A live voice machine may still be named by the plain setting HINDI_VOICE_URL (beside VOICE_URL, answering to the
// same VOICE_KEY, Piper's request and replies: { text, voice: "mithu" } in, an MP3 and its timing out); what it makes
// is kept in the same folder, so it must speak in the same voice. None is set: the owner chose made-ahead only.
// Change HINDI_VOICE_ID when the voice changes, so no file of the old voice is served.
export const HINDI_VOICE_ID = 'hindi-chatterbox-1';

export async function hindiKey(text: string): Promise<string> {
  return `${HINDI_VOICE_ID}/${await sha256Hex(text)}.mp3`;
}

async function hindiVoice(store: VoiceStore, maker: PiperMaker | null, sentence: string, defer: (work: Promise<void>) => void): Promise<Response> {
  return madeOrSaved(store, maker, await hindiKey(sentence), sentence, PIPER_VOICE.mithu, defer, 'not_made');
}

// One sentence in one Piper-style voice: from the bucket when it was made before, else from the machine, then kept.
// `missing`: what to answer when the sentence is not kept and there is no machine: 503 no_voice (the app stops asking
// that voice), or 404 not_made (made-ahead Hindi: the app gives up on that sentence only).
async function madeOrSaved(store: VoiceStore, maker: PiperMaker | null, key: string, sentence: string, voice: PiperVoice, defer: (work: Promise<void>) => void, missing: 'no_voice' | 'not_made' = 'no_voice'): Promise<Response> {
  const savedTiming = async (): Promise<string | null> => {
    try {
      return await store.getJson(timingKey(key));
    } catch {
      return null;
    }
  };
  const [saved, timing] = await Promise.all([store.get(key), savedTiming()]);
  if (saved) return audio(saved, 'saved', cleanTiming(timing));
  if (!maker) return missing === 'not_made' ? json(404, { error: 'not_made' }) : json(503, { error: 'no_voice' });
  const made = await maker.make(sentence, voice);
  if (!made) return json(502, { error: 'voice_down' });
  const madeTiming = cleanTiming(made.timing);
  defer(keep(store, key, made.audio.slice(0), madeTiming));
  return audio(made.audio, 'made', madeTiming);
}

// The Piper voice machine, behind its own address, answering to the same shared key as Kokoro. The Hindi voice
// machine is reached the same way, at its own address.
export function remotePiperMaker(url: string, key: string, fetcher: typeof fetch = fetch): PiperMaker {
  return {
    async make(text, voice) {
      try {
        const reply = await fetcher(`${url.replace(/\/$/, '')}/tts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Voice-Key': key },
          body: JSON.stringify({ text, voice: PIPER_SENT[voice] }),
          signal: AbortSignal.timeout(25_000),
        });
        if (!reply.ok || !(reply.headers.get('Content-Type') ?? '').startsWith('audio/')) return null;
        const body = await reply.arrayBuffer();
        return body.byteLength > 0 ? { audio: body, timing: reply.headers.get('X-Timing') } : null;
      } catch {
        return null;
      }
    },
  };
}
