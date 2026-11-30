import type { Page } from '@playwright/test';

// The microphone in a browser test (plan section 22, recording). A test browser has no microphone and makes no
// sound, so each test says which device it is on: one whose microphone is refused, or one with a stand-in
// microphone that hands over a short, clear tone. Call before the page is opened.

// As when a grown-up taps "Don't Allow": asking for the microphone is refused.
export async function refuseMic(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const devices = { getUserMedia: () => Promise.reject(new DOMException('The request is not allowed', 'NotAllowedError')) };
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, get: () => devices });
    // A device that can record (an iPad can; a test browser may have no recorder at all, and the app would then
    // say, rightly, that it has no microphone it can use, before it ever asked).
    if (typeof (window as unknown as { MediaRecorder?: unknown }).MediaRecorder === 'undefined') {
      Object.defineProperty(window, 'MediaRecorder', { configurable: true, writable: true, value: class {} });
    }
  });
}

// A stand-in microphone, recorder and sound output. What comes out of the "recording" is a real sound (a 440 Hz
// tone of 0.8 s with silence at both ends), so the app's own tidying, encoding and upload all run on it; nothing
// is played aloud. The browser's own capture, encoding and decoding are NOT exercised: that needs an iPad in hand.
export async function fakeMic(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.micAsked = 0;
    const stream = { getTracks: () => [{ stop: (): void => undefined }] };
    const devices = {
      getUserMedia: () => {
        w.micAsked = (w.micAsked as number) + 1;
        return Promise.resolve(stream);
      },
    };
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, get: () => devices });

    class Recorder {
      static isTypeSupported(type: string): boolean {
        return type === 'audio/webm';
      }
      state = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: (() => void) | null = null;
      start(): void {
        this.state = 'recording';
      }
      stop(): void {
        this.state = 'inactive';
        setTimeout(() => {
          this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/webm' }) });
          this.onstop?.();
        }, 20);
      }
    }
    Object.defineProperty(window, 'MediaRecorder', { configurable: true, writable: true, value: Recorder });

    // Anything else the app asks of the sound output is answered with something harmless.
    const soft = (): unknown =>
      new Proxy(function nothing() {}, {
        get: (_target, key) => (key === Symbol.toPrimitive ? () => 0 : key === 'then' ? undefined : soft()),
        apply: () => soft(),
        construct: () => soft() as object,
        set: () => true,
      });
    const RATE = 44_100;
    const tone = (): Float32Array => {
      const samples = new Float32Array(Math.round(RATE * 1.2));
      for (let i = Math.round(RATE * 0.2); i < Math.round(RATE * 1.0); i += 1) samples[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / RATE);
      return samples;
    };
    class Output {
      state = 'running';
      sampleRate = RATE;
      currentTime = 0;
      destination = soft();
      resume(): Promise<void> {
        return Promise.resolve();
      }
      decodeAudioData(bytes: ArrayBuffer): Promise<unknown> {
        const samples = tone();
        w.decoded = ((w.decoded as number | undefined) ?? 0) + 1;
        return Promise.resolve({ numberOfChannels: 1, sampleRate: RATE, length: samples.length, duration: bytes.byteLength > 0 ? samples.length / RATE : 0, getChannelData: () => samples });
      }
      createBufferSource(): unknown {
        const source = {
          buffer: null,
          playbackRate: { value: 1 },
          onended: null as (() => void) | null,
          connect: (): void => undefined,
          disconnect: (): void => undefined,
          start: (): void => {
            w.played = ((w.played as number | undefined) ?? 0) + 1;
            setTimeout(() => source.onended?.(), 30);
          },
          stop: (): void => undefined,
        };
        return source;
      }
    }
    const made = function Context(): unknown {
      const real = new Output();
      return new Proxy(real, { get: (target, key) => (key in target ? (target as unknown as Record<string | symbol, unknown>)[key] : soft()) });
    };
    for (const name of ['AudioContext', 'webkitAudioContext']) Object.defineProperty(window, name, { configurable: true, writable: true, value: made });
  });
}
