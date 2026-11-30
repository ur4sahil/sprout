import { describe, expect, it } from 'vitest';
import { DEFAULT_RATE } from '../../src/audio/speech';
import { FASTEST_RATE, NORMAL_RATE, SLOWEST_RATE, VOICE_SPEEDS, faster, playbackSpeed, slower, speedLabel, turtleRate } from '../../src/audio/speeds';
import { openRepo } from '../../src/storage/index';
import type { Child } from '../../src/storage/schema';
import { childSchema, childSettingsSchema, defaultSettings } from '../../src/storage/schema';

// The voice speeds (the owner's choice, Nov 30, 2026): five steps, one list.
describe('the voice speeds', () => {
  it('are five, slowest first, with the names a grown-up chooses from', () => {
    expect(VOICE_SPEEDS).toEqual([
      { rate: 0.6, label: 'Very slow' },
      { rate: 0.7, label: 'Slow' },
      { rate: 0.85, label: 'Normal' },
      { rate: 1, label: 'Fast' },
      { rate: 1.15, label: 'Very fast' },
    ]);
    expect(SLOWEST_RATE).toBe(0.6);
    expect(FASTEST_RATE).toBe(1.15);
  });

  it('Normal is the recording as it was made, and is still what a new child gets', () => {
    expect(NORMAL_RATE).toBe(DEFAULT_RATE);
    expect(playbackSpeed(NORMAL_RATE)).toBe(1);
    for (const grade of ['PK', 'K', '1', '2', '3'] as const) expect(defaultSettings(grade).speechRate).toBe(0.85);
  });

  it('play a recording at 0.71, 0.82, 1, 1.18 and 1.35 times its speed', () => {
    expect(VOICE_SPEEDS.map((speed) => Number(playbackSpeed(speed.rate).toFixed(2)))).toEqual([0.71, 0.82, 1, 1.18, 1.35]);
  });

  it('step one slower and one faster, and stop at the ends', () => {
    expect([1.15, 1, 0.85, 0.7, 0.6].map(slower)).toEqual([1, 0.85, 0.7, 0.6, 0.6]);
    expect([0.6, 0.7, 0.85, 1, 1.15].map(faster)).toEqual([0.7, 0.85, 1, 1.15, 1.15]);
    for (const speed of VOICE_SPEEDS) {
      if (speed.rate !== SLOWEST_RATE) expect(faster(slower(speed.rate))).toBe(speed.rate);
      if (speed.rate !== FASTEST_RATE) expect(slower(faster(speed.rate))).toBe(speed.rate);
    }
  });

  it('step from a saved rate that is not on the list to the nearest step that way, never the wrong way', () => {
    expect(slower(0.9)).toBe(0.85);
    expect(faster(0.9)).toBe(1);
    expect(slower(1.1)).toBe(1);
    expect(faster(1.1)).toBe(1.15);
    expect(slower(1.2)).toBe(1.15);
    // Past the ends, a step never turns round.
    expect(slower(0.55)).toBe(0.55);
    expect(faster(1.2)).toBe(1.2);
  });

  it('the turtle is two steps slower, never below the slowest step', () => {
    expect([1.15, 1, 0.85, 0.7, 0.6].map(turtleRate)).toEqual([0.85, 0.7, 0.6, 0.6, 0.6]);
    expect(turtleRate(0.9)).toBe(0.7);
    for (const speed of VOICE_SPEEDS) expect(turtleRate(speed.rate)).toBeGreaterThanOrEqual(SLOWEST_RATE);
  });

  it('name a step, and give null for a rate that is not one', () => {
    expect(speedLabel(0.6)).toBe('Very slow');
    expect(speedLabel(1.15)).toBe('Very fast');
    expect(speedLabel(0.9)).toBeNull();
  });
});

describe('the saved voice speed', () => {
  const settings = (speechRate: number): unknown => ({ ...defaultSettings('1'), speechRate });

  it('takes every step', () => {
    for (const speed of VOICE_SPEEDS) expect(childSettingsSchema.safeParse(settings(speed.rate)).success).toBe(true);
  });

  it('still takes everything the old range took (0.7 to 1.1), so no old record is lost', () => {
    for (const rate of [0.7, 0.75, 0.85, 0.9, 1, 1.1]) expect(childSettingsSchema.safeParse(settings(rate)).success).toBe(true);
  });

  it('refuses a speed outside 0.55 to 1.2', () => {
    for (const rate of [0.5, 0.54, 1.21, 2, 0]) expect(childSettingsSchema.safeParse(settings(rate)).success).toBe(false);
  });

  it('an old child record saved at Slow (0.7) loads as it was, and a new one at Very slow or Very fast saves and loads', async () => {
    const at = new Date(2026, 2, 9, 16, 30).toISOString();
    const child = (id: string, speechRate: number): Child => ({ id, name: 'Robin', avatar: '🐢', grade: '1', settings: { ...defaultSettings('1'), speechRate }, resetAt: null, levelWeeks: [], storiesRead: [], stickersPlaced: [], hindiDefaulted: true, createdAt: at, updatedAt: at, deletedAt: null });
    // As an older build wrote it: only the fields it knew.
    const old = { id: 'kid-old', name: 'Robin', avatar: '🐢', grade: '1', settings: { gentleScoring: false, sessionLength: 10, speechRate: 0.7, autoSpeak: true, showTimer: false, dailyGoalQuestions: 15, allowVideos: true, dailyMinutes: 0, preReader: false }, resetAt: null, createdAt: at, updatedAt: at, deletedAt: null };
    expect(childSchema.parse(old).settings.speechRate).toBe(0.7);

    const { repo } = await openRepo();
    await repo.saveChild(child('kid-slow', 0.7));
    await repo.saveChild(child('kid-slowest', 0.6));
    await repo.saveChild(child('kid-fastest', 1.15));
    const saved = await repo.listChildren();
    expect(saved.find((each) => each.id === 'kid-slow')?.settings.speechRate).toBe(0.7);
    expect(saved.find((each) => each.id === 'kid-slowest')?.settings.speechRate).toBe(0.6);
    expect(saved.find((each) => each.id === 'kid-fastest')?.settings.speechRate).toBe(1.15);
  });
});
