// A Hindi lesson turn is praised in Hindi: Mithu said "That's right." in English (Dec 12, 2026).
import { describe, expect, it } from 'vitest';
import { lessonPraise } from '../../src/app/useTeach';
import { HINDI_PRAISE } from '../../src/audio/hindiLines';
import { PRAISE } from '../../src/audio/say';
import { LESSONS } from '../../src/lessons';

const turns = Object.values(LESSONS).flatMap((make) => make().parts.flatMap((part) => (part.kind === 'turn' ? [part.turn.question] : [])));
const hindi = turns.filter((q) => q.skillId.startsWith('H-'));
const english = turns.filter((q) => !q.skillId.startsWith('H-'));

describe('praise after a lesson turn', () => {
  it('is Hindi for every Hindi lesson turn', () => {
    expect(hindi.length).toBeGreaterThan(20);
    for (const q of hindi) for (let attempt = 0; attempt < 3; attempt += 1) expect(HINDI_PRAISE).toContainEqual(lessonPraise(q, attempt));
  });
  it('stays English for the other subjects', () => {
    expect(english.length).toBeGreaterThan(100);
    for (const q of english.slice(0, 200)) expect(PRAISE.map((p) => p.say)).toContainEqual(lessonPraise(q, 0));
  });
});
