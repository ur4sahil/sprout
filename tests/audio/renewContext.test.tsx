import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { audioContext, renewAudioContext, resetAudioContext } from '../../src/audio/context';
import VideoPlayer from '../../src/components/VideoPlayer';
import { allVideos } from '../../src/content/videos';
import { recentErrors } from '../../src/lib/errorLog';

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
