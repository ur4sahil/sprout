import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setTimingForTests } from '../../src/app/timing';
import { sayWords } from '../../src/audio/say';
import { hindiVoiceText } from '../../src/audio/voice';
import TeachLesson from '../../src/components/TeachLesson';
import { skillById } from '../../src/content/catalogue';
import { hasDevanagari, sayLang } from '../../src/engine/lang';
import { LESSONS, teachingFor } from '../../src/lessons';
import { castOn, lessonBackdrop } from '../../src/lessons/backdrops';
import type { Lesson, Moment } from '../../src/lessons/types';

vi.mock('../../src/audio/speech', async (original) => ({ ...(await original<typeof import('../../src/audio/speech')>()), speak: async () => true, stop: () => undefined }));
vi.mock('../../src/audio/sfx', async (original) => ({ ...(await original<typeof import('../../src/audio/sfx')>()), playSfx: () => undefined }));

// The lessons of Hindi's ear track (plan sections 16 and 22): Mithu teaches them, every word of them is Hindi, and
// each one is built for a five-year-old: a reason to listen, things shown and named slowly, said together, a turn,
// more things, another turn, and everything once more at the end. (tests/lessons/lessons.test.ts holds every lesson
// to the rules all lessons share: valid turns the oracle agrees with, the answer said after a miss, the length.)

// Every Hindi lesson, and the ear track's own (the letters track's lessons have another shape: tests/lessons/lessons.test.ts
// and tests/app/hindiLetters.test.tsx).
const ALL_HINDI = Object.keys(LESSONS).filter((skillId) => skillById(skillId)?.subject === 'hindi');
const HINDI = ALL_HINDI.filter((skillId) => skillById(skillId)?.hindi?.track === 'ear');
const shown = (lesson: Lesson): Moment[] => lesson.parts.flatMap((part) => (part.kind === 'show' ? [part.moment] : []));
const every = (lesson: Lesson): Moment[] => lesson.parts.flatMap((part) => (part.kind === 'show' ? [part.moment] : part.turn.why));
const made = (skillId: string): Lesson => {
  const lesson = teachingFor(skillId);
  if (!lesson) throw new Error(`no lesson for ${skillId}`);
  return lesson;
};

beforeEach(() => setTimingForTests({ momentGapMs: 0 }));
afterEach(() => setTimingForTests({}));

describe('the Hindi ear lessons', () => {
  it('there is one for every level-1 skill, for the four sentence skills of level 2 and for its word skills', () => {
    const level1 = Array.from({ length: 15 }, (_, i) => `H-1E${i + 1}`);
    expect(HINDI.sort()).toEqual([...level1, 'H-2E1', 'H-2E2', 'H-2E3', 'H-2E4', 'H-2E5', 'H-2E6', 'H-2E7', 'H-2E8'].sort());
  });

  it.each(ALL_HINDI)('%s: Mithu teaches it, and every sentence is Hindi the Hindi voice can say, with no English letter on screen', (skillId) => {
    const lesson = made(skillId);
    expect(lesson.host).toBe('mithu');
    expect(lesson.look).toBe('rich');
    for (const each of every(lesson)) {
      expect(sayLang(each.say), each.text).toBe('hi');
      expect(hindiVoiceText(each.say), each.text).not.toBeNull();
      expect(hasDevanagari(each.text)).toBe(true);
      expect(/[A-Za-z0-9]/.test(each.text), each.text).toBe(false);
      // What is under the stage is what is said.
      expect(sayWords(each.say)).toBe(each.text);
      // Short sentences, said slowly: never more than ten words at once.
      expect(each.text.split(/\s+/).length, each.text).toBeLessThanOrEqual(10);
    }
    for (const part of lesson.parts) if (part.kind === 'turn') expect(sayLang(part.turn.question.prompt.speak)).toBe('hi');
  });

  it.each(HINDI)('%s: a reason to listen, I do, we do, you do, more, you do again, then everything once more', (skillId) => {
    const lesson = made(skillId);
    const kinds = lesson.parts.map((part) => part.kind);
    const turns = kinds.flatMap((kind, index) => (kind === 'turn' ? [index] : []));
    expect(turns).toHaveLength(2);
    const [first, second] = turns as [number, number];
    const texts = lesson.parts.map((part) => (part.kind === 'show' ? part.moment.text : ''));
    // It opens with a greeting and what today is about, before anything is named.
    expect(texts[0]).toContain('नमस्ते');
    expect(texts[1]).toMatch(/^आज /);
    // Before the first turn: at least three things shown and named, then said (or done) together with Mithu.
    const together = texts.findIndex((text) => text === 'अब मेरे साथ बोलो।' || text === 'अब मेरे साथ करो।');
    expect(together).toBeGreaterThan(5);
    expect(together).toBeLessThan(first);
    expect(first - together).toBeGreaterThanOrEqual(4); // three said together, then "your turn"
    expect(texts[first - 1]).toBe('अब तुम्हारी बारी है।');
    // More is shown between the turns, and the lesson does not end on a turn.
    expect(second - first).toBeGreaterThanOrEqual(3);
    expect(lesson.parts.length - second).toBeGreaterThanOrEqual(5);
    // The end says every thing again: the "together" words come back after the second turn.
    const said = texts.slice(together + 1, first - 1);
    const recap = texts.slice(second + 1);
    for (const text of said) expect(recap, `${skillId}: "${text}" is not said again at the end`).toContain(text);
    // Each thing is picked out while it is named: a lit piece in every naming moment.
    for (const each of shown(lesson).slice(together + 1, first - 1)) expect(each.scene.pieces.some((piece) => piece.lit)).toBe(true);
    // The last words are kind ones.
    expect(texts.at(-1)).toMatch(/बहुत बढ़िया|शाबाश/);
  });

  it('no lesson speaks to the child as a boy or as a girl, or tells the child off', () => {
    for (const skillId of ALL_HINDI) {
      for (const each of shown(made(skillId))) {
        // तुम with a verb that shows gender (सकते हो, करोगी, गया, गई ...), and words of blame.
        expect(each.text, each.text).not.toMatch(/(ते|ती|ोगे|ोगी) हो|तुम \S+(ोगे|ोगी)|गलत|ग़लत|बुरा|नहीं आता/);
      }
    }
  });

  it('a Hindi lesson stands in a place of its own subject and is still Mithu\'s, not the place\'s usual friend', () => {
    const lesson = made('H-1E1');
    expect(castOn(lessonBackdrop(lesson)).host).not.toBe('mithu');
    expect(lesson.host).toBe('mithu');
    // Other subjects name no host: the place decides, as before.
    expect(teachingFor('M-K-A1')?.host).toBeUndefined();
  });
});

describe('a Hindi lesson on screen', () => {
  it('draws its words with the Hindi text component, and Mithu waits beside the turn', async () => {
    const lesson = made('H-1E1');
    const { container } = render(<TeachLesson lesson={lesson} rate={0.85} who="mithu" onPractise={() => undefined} />);
    await waitFor(() => expect(container.querySelector('[data-moment-text] [data-hindi]')).not.toBeNull());
    const words = container.querySelector('[data-moment-text] [data-hindi]');
    expect(words?.getAttribute('lang')).toBe('hi');
    expect(hasDevanagari(words?.textContent ?? '')).toBe(true);
    await screen.findByText('Your turn!', undefined, { timeout: 8000 });
    expect(container.querySelector('[data-turn-host]')?.getAttribute('data-turn-host')).toBe('mithu');
  });

  it('an English lesson is drawn as it always was', async () => {
    const lesson = teachingFor('M-K-A1');
    if (!lesson) throw new Error('no lesson');
    const { container } = render(<TeachLesson lesson={lesson} rate={0.85} who="pip" onPractise={() => undefined} />);
    await waitFor(() => expect(container.querySelector('[data-moment-text]')?.textContent?.length ?? 0).toBeGreaterThan(0));
    expect(container.querySelector('[data-moment-text] [data-hindi]')).toBeNull();
  });
});
