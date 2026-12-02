import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetClips } from '../../src/audio/clips';
import { setVoiceEngine } from '../../src/audio/engine';
import { setMuted } from '../../src/audio/mute';
import { sayWords } from '../../src/audio/say';
import { resetAudioContext } from '../../src/audio/sfx';
import { speakingAs } from '../../src/audio/speaking';
import { pickHindiVoice, pickVoice, resetSpeech, speak } from '../../src/audio/speech';
import { hindiVoiceText, pieceLang, readyVoice, recordedWho, resetVoice, setVoiceOn, voicePieces, voiceText, warm, warmAll, warmQuestion } from '../../src/audio/voice';
import { generateQuestion } from '../../src/content/registry';
import { sayText } from '../../src/engine/describe';
import { hasDevanagari, hi, hindiWords, isHindiText, langRuns, sayLang } from '../../src/engine/lang';
import type { Say } from '../../src/engine/types';

// Hindi speech (plan section 22). A Hindi line is the typed part { lang: 'hi', text }. It goes to the server's Hindi
// voice; when that cannot come it is said by the device's own Hindi voice as hi-IN; and when the device has none it
// is not said at all. It is never given to an English voice, recorded or the device's. English is untouched.

const WHERE: Say = [hi('बिल्ली कहाँ है?')];
const THIS: Say = [hi('यह बिल्ली है।')];

// ---- stand-ins for the browser's voice, its audio and the server ----
let events: string[];
interface Said {
  text: string;
  lang: string;
  voice: string | null;
}
let said: Said[];

class FakeUtterance {
  text: string;
  rate = 1;
  lang = '';
  voice: { name: string } | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

const SAMANTHA = { name: 'Samantha', lang: 'en-US', localService: true };
const LEKHA = { name: 'Lekha', lang: 'hi-IN', localService: true };

function installSpeech(voices: Partial<SpeechSynthesisVoice>[]): void {
  const engine = {
    getVoices: () => voices as SpeechSynthesisVoice[],
    cancel: () => undefined,
    speak: (utterance: FakeUtterance) => {
      events.push(`say:${utterance.text}`);
      said.push({ text: utterance.text, lang: utterance.lang, voice: utterance.voice?.name ?? null });
      setTimeout(() => utterance.onend?.(), 5);
    },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  vi.stubGlobal('speechSynthesis', engine);
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: engine });
}

function installAudio(): void {
  class FakeContext {
    state = 'running';
    currentTime = 0;
    destination = {};
    async resume(): Promise<void> {
      this.state = 'running';
    }
    async decodeAudioData(bytes: ArrayBuffer): Promise<{ duration: number; text: string }> {
      return { duration: 0.01, text: new TextDecoder().decode(bytes) };
    }
    createBufferSource(): { buffer: unknown; playbackRate: { value: number }; connect: () => void; start: () => void; stop: () => void; onended: (() => void) | null } {
      const source = {
        buffer: null as { text: string } | null,
        playbackRate: { value: 1 },
        onended: null as (() => void) | null,
        connect: () => undefined,
        stop: () => undefined,
        start: () => {
          events.push(`clip:${source.buffer?.text}`);
          setTimeout(() => source.onended?.(), 5);
        },
      };
      return source;
    }
    createGain(): { gain: { setValueAtTime: () => void; linearRampToValueAtTime: () => void; value: number }; connect: () => void } {
      return { gain: { setValueAtTime: () => undefined, linearRampToValueAtTime: () => undefined, value: 1 }, connect: () => undefined };
    }
    createAnalyser(): { fftSize: number; connect: () => void; getByteTimeDomainData: () => void } {
      return { fftSize: 0, connect: () => undefined, getByteTimeDomainData: () => undefined };
    }
  }
  vi.stubGlobal('AudioContext', FakeContext);
  Object.defineProperty(window, 'AudioContext', { configurable: true, value: FakeContext });
}

// What the server was asked, and how it answers each kind of request.
interface Asked {
  text: string;
  who?: string;
  lang?: string;
  pace?: string;
}
let asked: Asked[];
let hindiReply: (text: string) => Response;
let englishReply: (text: string) => Response;
const audio = (text: string): Response => new Response(new TextEncoder().encode(`mp3:${text}`), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
const refused = (status: number): Response => new Response('{}', { status });
const bytesText = (bytes: ArrayBuffer | null): string | null => (bytes ? new TextDecoder().decode(bytes) : null);

beforeEach(() => {
  events = [];
  said = [];
  asked = [];
  hindiReply = () => refused(503); // as today: the Hindi voice machine does not exist yet
  englishReply = (text) => audio(text);
  resetSpeech();
  resetClips();
  resetAudioContext();
  resetVoice();
  setMuted(false);
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Asked;
    asked.push(body);
    return body.lang === 'hi' ? hindiReply(body.text) : englishReply(body.text);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, 'speechSynthesis');
  Reflect.deleteProperty(window, 'AudioContext');
  resetVoice();
});

describe('a Hindi part of speech', () => {
  it('is Devanagari words and plain stops, and nothing else', () => {
    expect(isHindiText('बिल्ली कहाँ है?')).toBe(true);
    expect(isHindiText('यह सफ़ेद रंग है।')).toBe(true);
    expect(isHindiText('billi')).toBe(false);
    expect(isHindiText('बिल्ली cat')).toBe(false);
    expect(isHindiText('?!')).toBe(false);
    expect(isHindiText('')).toBe(false);
    expect(hasDevanagari('The cat is बिल्ली')).toBe(true);
    expect(hasDevanagari('The cat')).toBe(false);
  });

  it('tells the language of a whole line, and cuts a mixed one where the language changes', () => {
    expect(sayLang(['Find the letter', { letter: 'b' }, '.'])).toBe('en');
    expect(sayLang(WHERE)).toBe('hi');
    expect(sayLang(['Not quite.', ...THIS])).toBe('mixed');
    expect(langRuns(['Not quite.', ...THIS, 'Got it.'])).toEqual([
      { lang: 'en', say: ['Not quite.'] },
      { lang: 'hi', say: THIS },
      { lang: 'en', say: ['Got it.'] },
    ]);
    expect(hindiWords([hi(' बिल्ली। '), hi('कुत्ता।')])).toBe('बिल्ली। कुत्ता।');
  });

  it('is shown as it is written', () => {
    expect(sayText(WHERE)).toBe('बिल्ली कहाँ है?');
    expect(sayWords(THIS)).toBe('यह बिल्ली है।');
  });

  it('is never an English sentence: nothing with Hindi in it can be sent to an English voice', () => {
    expect(voiceText(WHERE)).toBeNull();
    expect(voiceText(['Not quite.', ...THIS])).toBeNull();
    expect(hindiVoiceText(WHERE)).toBe('बिल्ली कहाँ है?');
    // And the Hindi voice is never given English, or a line with English in it.
    expect(hindiVoiceText(['Not quite.'])).toBeNull();
    expect(hindiVoiceText(['Not quite.', ...THIS])).toBeNull();
    expect(hindiVoiceText([{ lang: 'hi', text: 'billi' }])).toBeNull();
  });

  it('is its own piece of speech, and the English around it is cut as English always is', () => {
    expect(voicePieces(WHERE)).toEqual([WHERE]);
    expect(voicePieces(['Not quite.', ...THIS])).toEqual([['Not quite.'], THIS]);
    expect(voicePieces([hi('बिल्ली।'), hi('कुत्ता।')])).toEqual([[hi('बिल्ली।')], [hi('कुत्ता।')]]);
    expect(voicePieces(WHERE).map(pieceLang)).toEqual(['hi']);
    expect(voicePieces(['Not quite.', ...THIS]).map(pieceLang)).toEqual(['en', 'hi']);
  });

  it('is said in the Hindi voice whoever speaks, and English inside Hindi is Sprout\'s recording', () => {
    expect(recordedWho('mithu', 'hi')).toBe('mithu');
    expect(recordedWho('sprout', 'hi')).toBe('mithu');
    expect(recordedWho('mithu', 'en')).toBe('sprout');
    for (const who of ['sprout', 'pip', 'olive', 'finn'] as const) expect(recordedWho(who, 'en')).toBe(who);
  });
});

describe('the server\'s Hindi voice', () => {
  it('is asked for a Hindi sentence as Mithu, in Hindi, and never as an English voice', async () => {
    setVoiceOn(true);
    hindiReply = (text) => audio(text);
    expect(bytesText(await readyVoice(WHERE, 500, 'normal', 'mithu'))).toBe('mp3:बिल्ली कहाँ है?');
    expect(asked).toEqual([{ text: 'बिल्ली कहाँ है?', who: 'mithu', lang: 'hi' }]);
    // Asked for once, whoever the screen says is speaking (before the voice switch that is Sprout).
    expect(bytesText(await readyVoice(WHERE, 500, 'normal', 'sprout'))).toBe('mp3:बिल्ली कहाँ है?');
    expect(asked).toHaveLength(1);
  });

  it('a 404 (a sentence not made ahead) is for that sentence only: the next Hindi sentence is asked for', async () => {
    setVoiceOn(true);
    hindiReply = (text) => (text === 'बिल्ली कहाँ है?' ? refused(404) : audio(text));
    expect(await readyVoice(WHERE, 500, 'normal', 'mithu')).toBeNull();
    expect(bytesText(await readyVoice(THIS, 500, 'normal', 'mithu'))).not.toBeNull();
    expect(asked.filter((each) => each.lang === 'hi')).toHaveLength(2);
  });

  for (const status of [503]) {
    it(`a ${status} stops the app asking for Hindi, and English is asked for as before`, async () => {
      setVoiceOn(true);
      hindiReply = () => refused(status);
      expect(await readyVoice(WHERE, 500, 'normal', 'mithu')).toBeNull();
      expect(await readyVoice(THIS, 500, 'normal', 'mithu')).toBeNull();
      warm(THIS, 'normal', 'mithu');
      warmAll([WHERE, THIS], 'normal', 'mithu');
      expect(asked.filter((each) => each.lang === 'hi')).toHaveLength(1);
      // English still comes from the server.
      expect(bytesText(await readyVoice(['Great job.'], 500))).toBe('mp3:Great job.');
      expect(asked.at(-1)).toEqual({ text: 'Great job.' });
    });
  }

  it('any other failure is for that sentence only: Hindi is asked for again', async () => {
    setVoiceOn(true);
    hindiReply = () => refused(502);
    expect(await readyVoice(WHERE, 500, 'normal', 'mithu')).toBeNull();
    hindiReply = (text) => audio(text);
    expect(bytesText(await readyVoice(WHERE, 500, 'normal', 'mithu'))).toBe('mp3:बिल्ली कहाँ है?');
  });

  it('a server with no English voice still gives Hindi, and the other way round', async () => {
    setVoiceOn(true);
    englishReply = () => refused(503);
    hindiReply = (text) => audio(text);
    expect(await readyVoice(['Great job.'], 500)).toBeNull();
    expect(await readyVoice(['Well done.'], 500)).toBeNull();
    expect(asked.filter((each) => each.lang !== 'hi')).toHaveLength(1); // English is given up on, as ever
    expect(bytesText(await readyVoice(WHERE, 500, 'normal', 'mithu'))).toBe('mp3:बिल्ली कहाँ है?');
  });

  it('English said by Mithu is asked for as Sprout, exactly as Sprout\'s own line is', async () => {
    setVoiceOn(true);
    await readyVoice(['Great job.'], 500, 'normal', 'mithu');
    await readyVoice(['Great job.'], 500, 'normal', 'sprout');
    expect(asked).toEqual([{ text: 'Great job.' }]);
  });

  it('a Hindi question is fetched early in Hindi, its "try again" too: nothing of it is asked of an English voice', async () => {
    setVoiceOn(true);
    hindiReply = (text) => audio(text);
    const question = generateQuestion('H-1E1', 1, 5);
    warmQuestion(question, 'mithu');
    await new Promise((resolve) => setTimeout(resolve, 20));
    const hindi = asked.filter((each) => each.lang === 'hi').map((each) => each.text);
    expect(hindi).toHaveLength(3); // the question, Mithu's "try again", and the one step of its explanation
    for (const text of hindi) expect(isHindiText(text)).toBe(true);
    expect(asked.filter((each) => each.lang !== 'hi')).toEqual([]);
    for (const each of asked) if (each.lang !== 'hi') expect(hasDevanagari(each.text)).toBe(false);
  });
});

describe('speaking Hindi', () => {
  it('plays the server\'s Hindi recording when it comes', async () => {
    installSpeech([SAMANTHA, LEKHA]);
    installAudio();
    setVoiceOn(true);
    hindiReply = (text) => audio(text);
    expect(await speak(WHERE, 0.85, 'normal', 'mithu')).toBe(true);
    expect(events).toEqual(['clip:mp3:बिल्ली कहाँ है?']);
    expect(said).toEqual([]);
  });

  it('today, with no Hindi voice machine, the device\'s Hindi voice says it, as hi-IN', async () => {
    installSpeech([SAMANTHA, LEKHA]);
    installAudio();
    setVoiceOn(true);
    expect(await speak(WHERE, 0.85, 'normal', 'mithu')).toBe(true);
    expect(asked).toEqual([{ text: 'बिल्ली कहाँ है?', who: 'mithu', lang: 'hi' }]);
    expect(said).toEqual([{ text: 'बिल्ली कहाँ है?', lang: 'hi-IN', voice: 'Lekha' }]);
  });

  it('with the recorded voice off (offline, tests), the device\'s Hindi voice says it', async () => {
    installSpeech([SAMANTHA, LEKHA]);
    expect(await speak(THIS)).toBe(true);
    expect(said).toEqual([{ text: 'यह बिल्ली है।', lang: 'hi-IN', voice: 'Lekha' }]);
    expect(asked).toEqual([]);
  });

  it('a device with no Hindi voice stays silent: Devanagari is never read by an English voice', async () => {
    installSpeech([SAMANTHA, { name: 'Daniel', lang: 'en-GB', localService: true }]);
    installAudio();
    setVoiceOn(true);
    expect(await speak(WHERE, 0.85, 'normal', 'mithu')).toBe(false);
    expect(said).toEqual([]);
    expect(events).toEqual([]);
    // And it does not get stuck speaking.
    expect(speakingAs()).toBeNull();
  });

  it('a device with no voices at all stays silent too', async () => {
    installSpeech([]);
    expect(await speak(WHERE)).toBe(false);
    expect(said).toEqual([]);
  }, 5000);

  it('a voice list that has not arrived yet is asked for again: a slow start never silences Hindi for the visit', async () => {
    const voices: Partial<SpeechSynthesisVoice>[] = [];
    installSpeech(voices);
    expect(await speak(WHERE)).toBe(false);
    expect(said).toEqual([]);
    voices.push(SAMANTHA, LEKHA);
    expect(await speak(WHERE)).toBe(true);
    expect(said.map((each) => [each.lang, each.voice])).toEqual([['hi-IN', 'Lekha']]);
  }, 5000);

  it('a device that has voices but no Hindi one is not asked again and again', async () => {
    const voices: Partial<SpeechSynthesisVoice>[] = [SAMANTHA];
    let asked = 0;
    installSpeech(voices);
    const engine = window.speechSynthesis as unknown as { getVoices: () => SpeechSynthesisVoice[] };
    const list = engine.getVoices;
    engine.getVoices = () => {
      asked += 1;
      return list();
    };
    expect(await speak(WHERE)).toBe(false);
    const first = asked;
    expect(first).toBeGreaterThan(0);
    expect(await speak(THIS)).toBe(false);
    expect(asked).toBe(first);
    expect(said).toEqual([]);
  });

  it('"Not quite." is said in English and the Hindi step in Hindi, each by its own voice', async () => {
    installSpeech([SAMANTHA, LEKHA]);
    expect(await speak(['Not quite.', ...THIS])).toBe(true);
    expect(said).toEqual([
      { text: 'Not quite.', lang: 'en-US', voice: 'Samantha' },
      { text: 'यह बिल्ली है।', lang: 'hi-IN', voice: 'Lekha' },
    ]);
  });

  it('with no Hindi voice the English half is still said, and the Hindi half left out', async () => {
    installSpeech([SAMANTHA]);
    expect(await speak(['Not quite.', ...THIS])).toBe(true);
    expect(said).toEqual([{ text: 'Not quite.', lang: 'en-US', voice: 'Samantha' }]);
  });

  it('Mithu is the one speaking while Hindi is said', async () => {
    installSpeech([SAMANTHA, LEKHA]);
    const speaking = speak(WHERE, 0.85, 'normal', 'mithu');
    await new Promise((resolve) => setTimeout(resolve, 62));
    expect(speakingAs()).toBe('mithu');
    await speaking;
    expect(speakingAs()).toBeNull();
  });

  it('is silent while the device is muted', async () => {
    installSpeech([SAMANTHA, LEKHA]);
    setMuted(true);
    expect(await speak(WHERE)).toBe(false);
    expect(said).toEqual([]);
  });
});

describe('choosing the device\'s voices', () => {
  const voices = [SAMANTHA, { name: 'Kiyara', lang: 'hi-IN', localService: false }, LEKHA, { name: 'Other', lang: 'hi', localService: true }] as SpeechSynthesisVoice[];

  it('the Hindi voice is a hi-IN one, kept on the device first; none when the device has no Hindi', () => {
    expect(pickHindiVoice(voices)?.name).toBe('Lekha');
    expect(pickHindiVoice([voices[1] as SpeechSynthesisVoice])?.name).toBe('Kiyara');
    expect(pickHindiVoice([{ name: 'Lekha', lang: 'hi_IN', localService: true }] as SpeechSynthesisVoice[])?.name).toBe('Lekha');
    expect(pickHindiVoice([voices[3] as SpeechSynthesisVoice])?.name).toBe('Other');
    expect(pickHindiVoice([SAMANTHA] as SpeechSynthesisVoice[])).toBeNull();
    expect(pickHindiVoice([])).toBeNull();
  });

  it('the English voice is never a Hindi one, and is chosen as before', () => {
    expect(pickVoice(voices)?.name).toBe('Samantha');
    expect(pickVoice([LEKHA] as SpeechSynthesisVoice[])).toBeNull();
  });
});

describe('English speech is as it was', () => {
  it('is asked for and cut exactly as before Hindi', async () => {
    setVoiceOn(true);
    setVoiceEngine('piper');
    expect(voicePieces(['Start at', { number: 8 }, '. Then count on.'])).toEqual([['Start at', { number: 8 }, '. Then count on.']]);
    expect(voiceText(['Start at', { number: 8 }, '.'])).toBe('Start at eight.');
    await readyVoice(['Start at', { number: 8 }, '.'], 500, 'normal', 'pip');
    await readyVoice(['A lesson line.'], 500, 'lesson', 'sprout');
    expect(asked).toEqual([
      { text: 'Start at eight.', who: 'pip' },
      { text: 'A lesson line.', pace: 'lesson' },
    ]);
  });

  it('the device voice says English as en-US with the English voice', async () => {
    installSpeech([LEKHA, SAMANTHA]);
    await speak(['Find the letter', { letter: 'b' }, '.']);
    expect(said).toEqual([{ text: 'Find the letter bee.', lang: 'en-US', voice: 'Samantha' }]);
  });
});
