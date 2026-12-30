import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { audioContext, renewAudioContext, resetAudioContext, setMicInUse, wakeAudioOnTaps } from '../../src/audio/context';
import { startPlaying } from '../../src/audio/playing';
import VideoPlayer from '../../src/components/VideoPlayer';
import { allVideos } from '../../src/content/videos';
import { recentErrors } from '../../src/lib/errorLog';
import { openApp, setUp } from '../app/practiceHelpers';

// After a YouTube video the iPad left Sprout's sound silent until the app was opened again (Dec 29, 2026). When a
// video goes, the old audio context is closed and a new one made and woken.

class FakeContext {
  static made: FakeContext[] = [];
  state: 'suspended' | 'running' | 'closed' = 'suspended';
  resumed = 0;
  constructor() {
    FakeContext.made.push(this);
  }
  resume(): Promise<void> {
    this.resumed += 1;
    this.state = 'running';
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }
}

const w = window as unknown as { AudioContext?: unknown };
let before: unknown;

beforeEach(() => {
  before = w.AudioContext;
  w.AudioContext = FakeContext;
  FakeContext.made = [];
  resetAudioContext();
});

afterEach(() => {
  w.AudioContext = before;
  resetAudioContext();
});

describe('renewAudioContext', () => {
  it('closes the old context, makes a new one and wakes it', () => {
    const first = audioContext() as unknown as FakeContext;
    first.state = 'running'; // says running, but the iPad has gone silent
    renewAudioContext();
    expect(first.state).toBe('closed');
    const second = audioContext() as unknown as FakeContext;
    expect(second).not.toBe(first);
    expect(second.resumed).toBe(1);
    expect(FakeContext.made).toHaveLength(2);
  });

  it('is safe with no context yet', () => {
    expect(() => renewAudioContext()).not.toThrow();
    expect(FakeContext.made).toHaveLength(1);
  });
});

describe('a context that misbehaves', () => {
  it('one that will not close, and one that cannot be made, are in the error list, the second once', async () => {
    const first = audioContext() as unknown as FakeContext;
    first.close = () => Promise.reject(new Error('will not close'));
    renewAudioContext();
    await Promise.resolve();
    await Promise.resolve();
    expect(recentErrors().map((error) => error.message)).toEqual(['will not close']);
    resetAudioContext();
    w.AudioContext = class {
      constructor() {
        throw new Error('too many contexts');
      }
    };
    expect(audioContext()).toBeNull();
    expect(audioContext()).toBeNull();
    expect(recentErrors().map((error) => error.message)).toEqual(['will not close', 'too many contexts']);
  });
});

describe('after the app was left or the microphone was used', () => {
  let stopListening: () => void;
  beforeEach(() => {
    stopListening = wakeAudioOnTaps();
  });
  afterEach(() => {
    stopListening();
    vi.restoreAllMocks();
  });
  const leave = (): void => {
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    state.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const tap = (type: string, pointerType?: string): void => void document.body.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerType }));

  it('the next tap starts the sound afresh, once, and never outside a tap', () => {
    const first = audioContext();
    tap('touchend');
    expect(audioContext()).toBe(first); // nothing is in doubt
    leave();
    expect(audioContext()).toBe(first);
    tap('pointerdown', 'touch'); // Safari does not count a finger going down as a tap yet
    expect(audioContext()).toBe(first);
    tap('touchend');
    const second = audioContext();
    expect(second).not.toBe(first);
    expect((first as unknown as FakeContext).state).toBe('closed');
    tap('touchend');
    expect(audioContext()).toBe(second);
  });

  it('waits for what is being said to end', () => {
    const first = audioContext();
    leave();
    const over = startPlaying({ bytes: new ArrayBuffer(1), clock: { currentTime: 0 }, startedAt: 0, speed: 1 });
    tap('touchend');
    expect(audioContext()).toBe(first);
    over();
    tap('touchend');
    expect(audioContext()).not.toBe(first);
  });

  it('a take is never disturbed, and the first tap after it starts the sound afresh', () => {
    const first = audioContext();
    leave();
    setMicInUse(true);
    tap('touchend');
    expect(audioContext()).toBe(first);
    setMicInUse(false);
    tap('touchend');
    expect(audioContext()).not.toBe(first);
  });
});

describe('Restart sound on Sound check', () => {
  it('starts the sound afresh inside its tap', async () => {
    await setUp('K');
    const user = openApp('/parent/sound');
    const button = await screen.findByRole('button', { name: 'Restart sound' });
    const first = audioContext() as unknown as FakeContext;
    await user.click(button);
    expect(first.state).toBe('closed');
    expect((audioContext() as unknown as FakeContext).state).toBe('running');
  });
});

describe('the video player', () => {
  it('renews the sound when it goes away', () => {
    const video = Object.values(allVideos())[0];
    if (!video) throw new Error('no video');
    const first = audioContext() as unknown as FakeContext;
    const shown = render(<VideoPlayer video={video} onClose={() => undefined} />);
    expect(first.state).not.toBe('closed');
    shown.unmount();
    expect(first.state).toBe('closed');
    expect(audioContext()).not.toBe(first);
  });
});
