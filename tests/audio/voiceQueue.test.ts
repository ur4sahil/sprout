import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LINES } from '../../src/cast/lines';
import { setVoiceEngine } from '../../src/audio/engine';
import { HINDI_PRAISE, MITHU_CHEERS } from '../../src/audio/hindiLines';
import { PRAISE } from '../../src/audio/say';
import { serverSoundClips, SOUND_REQUEST_LIMIT_MS } from '../../src/audio/soundClips';
import { RECORDED_WAIT_MS, REQUEST_LIMIT_MS, WAIT_AFTER_MISS_MS, dropEarlyAsks, readyVoice, recordedWaitMs, resetVoice, setVoiceOn, voiceText, warm, warmAll, warmQuestion } from '../../src/audio/voice';
import { warmPraise } from '../../src/audio/warmPraise';
import { generateQuestion } from '../../src/content/registry';
import { hi } from '../../src/engine/lang';

// What waits for what, when sentences are asked for early: the one wanted now never waits behind the others, what
// nobody will hear is dropped, and a request that stalls gives up its place.

type Answer = Response | 'stall';
let asked: string[];
let reply: (text: string) => Promise<Answer>;
const audio = (text: string, type = 'audio/mpeg'): Response => new Response(new TextEncoder().encode(`mp3:${text}`), { status: 200, headers: { 'Content-Type': type } });
const text = (bytes: ArrayBuffer | null): string | null => (bytes ? new TextDecoder().decode(bytes) : null);
const flush = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  resetVoice();
  setVoiceOn(true);
  asked = [];
  reply = async (sentence) => audio(sentence);
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const sentence = (JSON.parse(String(init.body)) as { text: string }).text;
    asked.push(sentence);
    const answer = await reply(sentence);
    return answer === 'stall' ? await new Promise<Response>(() => undefined) : answer;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetVoice();
});

const lines = (count: number): string[][] => Array.from({ length: count }, (_, i) => [`Line ${'abcdefghijklmnopqrstuvwxyz'[i]}.`]);

describe('a sentence wanted now', () => {
  it('goes ahead of the early asks still waiting, even when it was asked for early itself', async () => {
    reply = (sentence) => new Promise((resolve) => setTimeout(() => resolve(audio(sentence)), 1000));
    warmAll(lines(10));
    warm(['The question.']);
    const wanted = readyVoice(['The question.'], 20_000);
    await flush();
    // Two early ones are under way; the question is sent beside them, not after the other eight.
    expect(asked).toEqual(['Line a.', 'Line b.', 'The question.']);
    await vi.advanceTimersByTimeAsync(1001);
    expect(text(await wanted)).toBe('mp3:The question.');
    // It is asked for once.
    await vi.advanceTimersByTimeAsync(20_000);
    expect(asked.filter((each) => each === 'The question.')).toHaveLength(1);
    expect(asked).toHaveLength(11);
  });

  it('does not add up: however many were wanted now, the early asks go back to a few at a time', async () => {
    let under = 0;
    let most = 0;
    reply = async (sentence) => {
      under += 1;
      most = Math.max(most, under);
      await new Promise((resolve) => setTimeout(resolve, 100));
      under -= 1;
      return audio(sentence);
    };
    warmAll(lines(20));
    for (const each of ['One.', 'Two.', 'Three.']) {
      void readyVoice([each], 20_000);
      await vi.advanceTimersByTimeAsync(250);
    }
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked).toHaveLength(23);
    expect(most).toBeLessThanOrEqual(4); // three early ones at most, and the one wanted now
  });
});

describe('early asks nobody will hear', () => {
  it('are dropped when what they were for has gone, and can be asked for again', async () => {
    reply = (sentence) => new Promise((resolve) => setTimeout(() => resolve(audio(sentence)), 1000));
    warmAll(lines(10));
    dropEarlyAsks();
    warm(['Line j.']); // straight away: it must not find the one that was dropped
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked).toEqual(['Line a.', 'Line b.', 'Line j.']);
    expect(text(await readyVoice(['Line j.'], 10))).toBe('mp3:Line j.');
  });

  it('are dropped by the next question', async () => {
    reply = () => new Promise(() => undefined);
    warmAll(lines(10));
    warmQuestion(generateQuestion('M-1-B1', 1, 7));
    reply = async (sentence) => audio(sentence);
    await vi.advanceTimersByTimeAsync(REQUEST_LIMIT_MS + 1);
    expect(asked.filter((each) => each.startsWith('Line '))).toEqual(['Line a.', 'Line b.']);
    expect(asked[2]).toBe(voiceText(generateQuestion('M-1-B1', 1, 7).prompt.speak));
  });
});

describe('a request that stalls', () => {
  it('does not hold up what is wanted after it, and is given up so the rest of the early asks go on', async () => {
    reply = async (sentence) => (sentence === 'Line a.' || sentence === 'Line b.' ? 'stall' : audio(sentence));
    warmAll(lines(4));
    await flush();
    warm(['The next question.']);
    expect(text(await readyVoice(['The next question.'], 20_000))).toBe('mp3:The next question.');
    await vi.advanceTimersByTimeAsync(REQUEST_LIMIT_MS + 1);
    expect(asked).toContain('Line c.');
    expect(asked).toContain('Line d.');
    // The stalled sentence is asked for afresh, not waited on for ever.
    reply = async (sentence) => audio(sentence);
    expect(text(await readyVoice(['Line a.'], 20_000))).toBe('mp3:Line a.');
  });

  it('is aborted at its limit', async () => {
    let signal: AbortSignal | null | undefined;
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
      signal = init.signal;
      return new Promise(() => undefined);
    });
    void readyVoice(['Hello.'], 20_000);
    await vi.advanceTimersByTimeAsync(REQUEST_LIMIT_MS - 1);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    expect(signal?.aborted).toBe(true);
  });

  it('for a letter sound is given up too, and asked for again', async () => {
    setVoiceEngine('piper');
    let calls = 0;
    vi.stubGlobal('fetch', () => {
      calls += 1;
      return calls === 1 ? new Promise(() => undefined) : Promise.resolve(audio('b'));
    });
    const source = serverSoundClips();
    const first = source.get('sound:b:once');
    await vi.advanceTimersByTimeAsync(SOUND_REQUEST_LIMIT_MS + 1);
    expect(await first).toBeNull();
    expect(text(await source.get('sound:b:once'))).toBe('mp3:b');
  });
});

describe('after a sentence misses its wait', () => {
  it('the next ones are waited for 4 seconds, until one arrives in good time again', async () => {
    expect(recordedWaitMs()).toBe(RECORDED_WAIT_MS);
    reply = async () => 'stall';
    const first = readyVoice(['One.'], recordedWaitMs());
    await vi.advanceTimersByTimeAsync(RECORDED_WAIT_MS);
    expect(await first).toBeNull();
    expect(recordedWaitMs()).toBe(WAIT_AFTER_MISS_MS);
    const second = readyVoice(['Two.'], recordedWaitMs());
    await vi.advanceTimersByTimeAsync(WAIT_AFTER_MISS_MS);
    expect(await second).toBeNull();
    // One that comes, but after more than the full wait, does not count as good time.
    reply = (sentence) => new Promise((resolve) => setTimeout(() => resolve(audio(sentence)), RECORDED_WAIT_MS + 500));
    warm(['Three.']);
    await vi.advanceTimersByTimeAsync(RECORDED_WAIT_MS + 600);
    expect(recordedWaitMs()).toBe(WAIT_AFTER_MISS_MS);
    reply = async (sentence) => audio(sentence);
    expect(await readyVoice(['Four.'], recordedWaitMs())).not.toBeNull();
    expect(recordedWaitMs()).toBe(RECORDED_WAIT_MS);
  });

  it('a refusal is not a miss: the device voice takes over at once', async () => {
    reply = async () => new Response('{}', { status: 502 });
    expect(await readyVoice(['One.'], recordedWaitMs())).toBeNull();
    expect(recordedWaitMs()).toBe(RECORDED_WAIT_MS);
  });
});

describe('what is kept', () => {
  it('a reply that is not sound (a sign-in page) is never kept as a sentence', async () => {
    reply = async () => audio('<html>', 'text/html');
    expect(await readyVoice(['Hello.'], 100)).toBeNull();
    reply = async (sentence) => audio(sentence);
    expect(text(await readyVoice(['Hello.'], 100))).toBe('mp3:Hello.');
  });

  it('a Hindi sentence the server does not have is asked for once, not every time it is said', async () => {
    reply = async () => new Response('{}', { status: 404 });
    warm([hi('क')], 'normal', 'mithu');
    await flush();
    expect(await readyVoice([hi('क')], 100, 'normal', 'mithu')).toBeNull();
    expect(await readyVoice([hi('क')], 100, 'normal', 'mithu')).toBeNull();
    expect(asked).toEqual(['क']);
  });

  it('forgets the sentence used longest ago, not the one said all the time', async () => {
    const name = (i: number): string => `Say ${'abcdefghijklmnopqrstuvwxyz'[Math.floor(i / 26)]} ${'abcdefghijklmnopqrstuvwxyz'[i % 26]}.`;
    await readyVoice(['Great job.'], 100);
    await readyVoice(['Once only.'], 100);
    for (let i = 0; i < 149; i += 1) {
      await readyVoice([name(i)], 100);
      await readyVoice(['Great job.'], 100);
    }
    await readyVoice(['Once only.'], 100);
    expect(asked.filter((each) => each === 'Great job.')).toHaveLength(1);
    expect(asked.filter((each) => each === 'Once only.')).toHaveLength(2);
  });
});

describe('praise', () => {
  it('is fetched after everything else, and is not dropped with it', async () => {
    setVoiceEngine('piper');
    reply = (sentence) => new Promise((resolve) => setTimeout(() => resolve(audio(sentence)), 100));
    warmPraise('pip');
    const question = generateQuestion('M-1-B1', 1, 7);
    warmQuestion(question, 'pip');
    await vi.advanceTimersByTimeAsync(5000);
    const praise = [...PRAISE.map((each) => each.say), ...LINES.pip.cheer].map((say) => voiceText(say));
    expect(praise.every((each) => each !== null && asked.includes(each))).toBe(true);
    expect(asked.indexOf(voiceText(question.prompt.speak) ?? '')).toBe(2); // right after the two already sent
  });

  it("is Mithu's Hindi for Hindi", async () => {
    warmPraise('mithu');
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked).toHaveLength(HINDI_PRAISE.length + MITHU_CHEERS.length);
    expect(asked.join('')).not.toMatch(/[A-Za-z]/);
  });
});
