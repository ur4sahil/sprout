import type { D1Database, R2Bucket, SendEmail } from '@cloudflare/workers-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../worker/index';
import { buildDeps } from '../../worker/index';
import type { PiperVoice } from '../../worker/voice';
import { HINDI_VOICE_ID, PIPER_SENT, PIPER_VOICE, WHO_VOICE, hindiKey, piperKey, timingKey, voiceKey } from '../../worker/voice';
import type { Harness } from './harness';
import { makeHarness } from './harness';

// The Hindi voice (plan section 22). Mithu's voice is the Hindi voice, made by a machine of its own at
// HINDI_VOICE_URL. Until that setting exists a sentence not made ahead is answered 404; once it does, the sentence is sent
// on like a Piper sentence, as the voice "mithu", and kept under its own prefix. English is untouched either way.

const TIMING = '{"d":0.9,"v":[[0,"closed"],[0.1,"wide"],[0.7,"closed"]]}';
const WHERE = 'बिल्ली कहाँ है?';

let h: Harness;
let cookie: string;
let english: { text: string; voice: string }[];
let hindi: { text: string; voice: PiperVoice }[];
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(`mp3:${text}`).buffer as ArrayBuffer;
const decode = async (reply: Response): Promise<string> => new TextDecoder().decode(await reply.arrayBuffer());
const ask = (body: Record<string, unknown>, options: Parameters<Harness['call']>[3] = {}): Promise<Response> => h.call('POST', '/api/voice', body, { cookie, ...options });

function withHindiMachine(): void {
  h.deps.hindiMaker = {
    async make(text, voice) {
      hindi.push({ text, voice });
      return { audio: bytes(`${text}@hindi`), timing: TIMING };
    },
  };
}

for (const engine of ['kokoro', 'piper'] as const) {
  describe(`POST /api/voice for Hindi, on a ${engine} Worker`, () => {
    beforeEach(async () => {
      h = makeHarness();
      cookie = await h.signUp();
      english = [];
      hindi = [];
      h.deps.voiceEngine = engine;
      h.deps.voiceMaker =
        engine === 'kokoro'
          ? {
              async make(text, _speed, voice = '') {
                english.push({ text, voice });
                return bytes(`${text}@${voice}`);
              },
            }
          : null;
      h.deps.piperMaker =
        engine === 'piper'
          ? {
              async make(text, voice) {
                english.push({ text, voice });
                return { audio: bytes(`${text}@${voice}`), timing: null };
              },
            }
          : null;
    });

    it('needs a session and the app itself', async () => {
      withHindiMachine();
      expect((await ask({ text: WHERE, who: 'mithu', lang: 'hi' }, { cookie: null })).status).toBe(401);
      expect((await ask({ text: WHERE, who: 'mithu', lang: 'hi' }, { origin: 'https://evil.example' })).status).toBe(403);
      expect(hindi).toEqual([]);
    });

    it('says 404 not_made for a sentence that was not made ahead, and never hands Hindi to the English one', async () => {
      const reply = await ask({ text: WHERE, who: 'mithu', lang: 'hi' });
      expect(reply.status).toBe(404);
      expect(await reply.json()).toEqual({ error: 'not_made' });
      expect(english).toEqual([]);
      await h.flush();
      expect(h.voice.keys()).toEqual([]);
      // English is made as ever on the same Worker.
      expect((await ask({ text: 'Well done.' })).status).toBe(200);
      expect(english).toHaveLength(1);
    });

    it('once the machine exists, sends the sentence on as Mithu and keeps it under its own prefix, with its timing', async () => {
      withHindiMachine();
      const reply = await ask({ text: `  ${WHERE}  `, who: 'mithu', lang: 'hi' });
      expect(reply.status).toBe(200);
      expect(reply.headers.get('Content-Type')).toBe('audio/mpeg');
      expect(reply.headers.get('X-Voice')).toBe('made');
      expect(reply.headers.get('X-Timing')).toBe(TIMING);
      expect(await decode(reply)).toBe(`mp3:${WHERE}@hindi`);
      expect(hindi).toEqual([{ text: WHERE, voice: 'hi' }]);
      expect(english).toEqual([]);
      await h.flush();
      const key = await hindiKey(WHERE);
      expect(key).toMatch(/^hindi-chatterbox-1\/[0-9a-f]{64}\.mp3$/);
      expect(key.startsWith(`${HINDI_VOICE_ID}/`)).toBe(true);
      expect(h.voice.keys()).toEqual([timingKey(key), key].sort());
      // Apart from every English file: no English folder holds it.
      expect(key).not.toBe(await piperKey(WHERE, 'mithu'));
      expect(key).not.toBe(await voiceKey(WHERE, 'normal', 'mithu'));
    });

    it('serves a kept Hindi sentence from the bucket, even when the machine is gone again', async () => {
      withHindiMachine();
      await ask({ text: WHERE, who: 'mithu', lang: 'hi' });
      await h.flush();
      h.deps.hindiMaker = null;
      const reply = await ask({ text: WHERE, lang: 'hi' }); // Hindi with no speaker named is Mithu's
      expect(reply.status).toBe(200);
      expect(reply.headers.get('X-Voice')).toBe('saved');
      expect(reply.headers.get('X-Timing')).toBe(TIMING);
      expect(hindi).toHaveLength(1);
      expect((await ask({ text: 'कुत्ता कहाँ है?', lang: 'hi' })).status).toBe(404);
    });

    it('says 502 when the Hindi machine does not answer', async () => {
      h.deps.hindiMaker = { make: async () => null };
      expect((await ask({ text: WHERE, who: 'mithu', lang: 'hi' })).status).toBe(502);
    });

    it('refuses Hindi named for an English voice, English named for Mithu, and text that is not Hindi', async () => {
      withHindiMachine();
      // Hindi is Mithu's voice and no other.
      for (const who of ['sprout', 'pip', 'olive', 'finn']) expect((await ask({ text: WHERE, who, lang: 'hi' })).status, who).toBe(400);
      // Mithu's voice says Hindi only: English never reaches the Hindi machine.
      expect((await ask({ text: 'Well done.', who: 'mithu' })).status).toBe(400);
      expect((await ask({ text: 'Well done.', who: 'mithu', lang: 'hi' })).status).toBe(400);
      expect((await ask({ text: 'billi kahan hai?', lang: 'hi' })).status).toBe(400);
      expect((await ask({ text: `${WHERE} cat`, lang: 'hi' })).status).toBe(400);
      expect((await ask({ text: '?!', lang: 'hi' })).status).toBe(400);
      expect((await ask({ text: 'क'.repeat(301), lang: 'hi' })).status).toBe(400);
      expect((await ask({ text: WHERE, lang: 'fr' })).status).toBe(400);
      // Devanagari with no lang is not an English sentence.
      expect((await ask({ text: WHERE })).status).toBe(400);
      expect((await ask({ text: WHERE, who: 'pip' })).status).toBe(400);
      expect(hindi).toEqual([]);
      expect(english).toEqual([]);
    });

    it('leaves English requests exactly as they were', async () => {
      withHindiMachine();
      const reply = await ask({ text: 'Start at eight.', who: 'pip' });
      expect(reply.status).toBe(200);
      expect(english).toEqual([{ text: 'Start at eight.', voice: engine === 'piper' ? PIPER_VOICE.pip : WHO_VOICE.pip }]);
      expect((await ask({ text: 'Start at eight.', who: 'pip', lang: 'en' })).headers.get('X-Voice')).toBe('saved');
      expect(hindi).toEqual([]);
      await h.flush();
      const key = engine === 'piper' ? await piperKey('Start at eight.', 'pip') : await voiceKey('Start at eight.', 'normal', 'pip');
      expect(h.voice.keys()).toEqual([key]);
    });
  });
}

describe('Mithu\'s voice key', () => {
  it('is hi, which the voice machine is sent as "mithu"; every other voice is sent under its own name', () => {
    expect(PIPER_VOICE.mithu).toBe('hi');
    expect(PIPER_SENT).toEqual({ amy: 'amy', ryan: 'ryan', kristin: 'kristin', joe: 'joe', hi: 'mithu' });
  });
});

describe('the HINDI_VOICE_URL setting', () => {
  const ctx = { waitUntil: () => undefined };
  const env = (vars: Partial<Env>): Env => ({
    DB: {} as unknown as D1Database,
    MAIL: {} as unknown as SendEmail,
    BACKUPS: {} as unknown as R2Bucket,
    ASSETS: { fetch: async () => new Response('') },
    ENVIRONMENT: 'dev',
    APP_ORIGIN: 'https://sprout.test',
    AUTH_PEPPER: 'test-pepper-0123456789abcdef0123456789abcdef',
    VOICE_URL: 'https://sprout-piper.test',
    VOICE_KEY: 'the-key',
    VOICE_ENGINE: 'piper',
    ...vars,
  });
  afterEach(() => vi.unstubAllGlobals());

  it('left out: there is no Hindi machine, whichever engine speaks English', () => {
    for (const setting of ['kokoro', 'piper']) expect(buildDeps(env({ VOICE_ENGINE: setting }), ctx)?.hindiMaker).toBeNull();
    expect(buildDeps(env({ HINDI_VOICE_URL: '' }), ctx)?.hindiMaker).toBeNull();
    // And none without the shared key.
    expect(buildDeps(env({ HINDI_VOICE_URL: 'https://sprout-hindi.test', VOICE_KEY: undefined }), ctx)?.hindiMaker).toBeNull();
  });

  it('set: Hindi goes to that address with the shared key, as the voice "mithu"; English still goes to VOICE_URL', async () => {
    const seen: { url: string; key: string | null; body: unknown }[] = [];
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      seen.push({ url: String(input), key: new Headers(init?.headers).get('X-Voice-Key'), body: JSON.parse(String(init?.body)) });
      return new Response(bytes('hi'), { headers: { 'Content-Type': 'audio/mpeg', 'X-Timing': TIMING } });
    });
    for (const setting of ['kokoro', 'piper']) {
      const deps = buildDeps(env({ VOICE_ENGINE: setting, HINDI_VOICE_URL: 'https://sprout-hindi.test/' }), ctx);
      expect(await deps?.hindiMaker?.make(WHERE, PIPER_VOICE.mithu)).toMatchObject({ timing: TIMING });
    }
    expect(seen).toEqual([
      { url: 'https://sprout-hindi.test/tts', key: 'the-key', body: { text: WHERE, voice: 'mithu' } },
      { url: 'https://sprout-hindi.test/tts', key: 'the-key', body: { text: WHERE, voice: 'mithu' } },
    ]);
    seen.length = 0;
    const deps = buildDeps(env({ HINDI_VOICE_URL: 'https://sprout-hindi.test' }), ctx);
    await deps?.piperMaker?.make('Well done.', 'amy');
    expect(seen).toEqual([{ url: 'https://sprout-piper.test/tts', key: 'the-key', body: { text: 'Well done.', voice: 'amy' } }]);
  });
});
