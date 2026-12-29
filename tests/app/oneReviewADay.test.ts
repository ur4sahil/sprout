import { describe, expect, it } from 'vitest';
import { summariseDay } from '../../src/app/childDay';
import { CATALOGUE } from '../../src/content/catalogue';
import { REVIEW_SESSION_SKILLS, reviewForToday } from '../../src/engine/review';
import type { Attempt, Child, SkillState } from '../../src/storage/schema';
import { defaultSettings, newSkillState } from '../../src/storage/schema';

// One review a day (the owner's choice, Dec 29, 2026): a finished review of 8 skills (24 questions) used to open the
// next 8 due skills at once. Now the day's review is one session: a review left in the middle can be finished, and
// skills still due wait for tomorrow, the longest overdue first.

const TODAY = '2026-03-09';
const NOW = `${TODAY}T16:30:00.000Z`;
const TOMORROW = '2026-03-10T16:30:00.000Z';
const EARLIER = '2026-02-01T16:30:00.000Z';

const child: Child = { id: 'kid-1', name: 'Robin', avatar: '🐢', grade: 'K', settings: { ...defaultSettings('K'), planPractice: [], planNew: false, planMixed: false }, resetAt: null, levelWeeks: [], storiesRead: [], stickersPlaced: [], hindiDefaulted: true, createdAt: EARLIER, updatedAt: EARLIER, deletedAt: null };
// 12 kindergarten Math skills, all due; the first is the longest overdue.
const IDS = CATALOGUE.filter((skill) => skill.subject === 'math' && skill.grade === 'K' && !skill.retired)
  .slice(0, 12)
  .map((skill) => skill.id);
const due = (skillId: string, i: number): SkillState => ({ ...newSkillState('kid-1', skillId, EARLIER), attempts: 15, correct: 15, score: 100, bestScore: 100, masteredAt: EARLIER, lastPracticedAt: EARLIER, reviewBox: 0, reviewDueAt: `2026-02-${String(10 + i).padStart(2, '0')}T12:00:00.000Z` });
// Reviewed: 3 right moves the skill up a box, due again in 5 days.
const reviewed = (state: SkillState): SkillState => ({ ...state, reviewBox: 1, reviewDueAt: '2026-03-14T12:00:00.000Z' });
let made = 0;
const reviewAnswer = (skillId: string, day = TODAY): Attempt => ({ id: `${skillId}-${(made += 1)}`, childId: 'kid-1', skillId, sessionId: 'r1', level: 1, seed: made, itemType: 'choice', response: { index: 0 }, source: 'app', contentVersion: 1, snapshot: { prompt: '', correct: '', given: '' }, correct: true, hinted: false, ms: 3000, scoreBefore: 100, scoreAfter: 100, kind: 'review', day, createdAt: `${day}T15:00:00.000Z` });
const threeEach = (ids: readonly string[]): Attempt[] => ids.flatMap((id) => [reviewAnswer(id), reviewAnswer(id), reviewAnswer(id)]);

const summary = (states: SkillState[], attempts: Attempt[], nowIso = NOW): ReturnType<typeof summariseDay> => summariseDay({ child, nowIso, states, attempts, sessions: [], plans: [], diagnostics: [], canListen: true });
const reviewPart = (day: ReturnType<typeof summariseDay>) => day.plan.find((part) => part.kind === 'review');

describe('reviewForToday', () => {
  const ids = Array.from({ length: 12 }, (_, i) => `S-${i}`);
  it('takes the first 8 when nothing was reviewed today', () => {
    expect(reviewForToday(ids, new Set())).toEqual(ids.slice(0, REVIEW_SESSION_SKILLS));
  });
  it('keeps a skill begun today and fills only the places left', () => {
    expect(reviewForToday(['S-5', 'S-6', 'S-7', 'S-8'], new Set(['S-0', 'S-1', 'S-2', 'S-3', 'S-4', 'S-5']))).toEqual(['S-5', 'S-6', 'S-7']);
  });
  it('gives nothing once 8 skills were reviewed today, unless one is unfinished', () => {
    const done = new Set(ids.slice(0, 8));
    expect(reviewForToday(ids.slice(8), done)).toEqual([]);
    expect(reviewForToday(['S-7', ...ids.slice(8)], done)).toEqual(['S-7']);
  });
});

describe('one review a day', () => {
  const states = IDS.map(due);
  it('offers the 8 longest overdue at first', () => {
    expect(IDS).toHaveLength(12);
    const day = summary(states, []);
    expect(day.reviewsDue).toEqual(IDS.slice(0, 8));
    expect(reviewPart(day)?.done).toBe(false);
  });

  it('after the 24 questions, the review is done for today and the other 4 wait for tomorrow', () => {
    const after = states.map((state, i) => (i < 8 ? reviewed(state) : state));
    const answers = threeEach(IDS.slice(0, 8));
    const day = summary(after, answers);
    expect(day.reviewsDue).toEqual([]);
    expect(reviewPart(day)).toMatchObject({ done: true, answered: 24 });
    expect(summary(after, answers, TOMORROW).reviewsDue).toEqual(IDS.slice(8));
  });

  it('a review left in the middle can be finished, with the same skills', () => {
    // 3 skills done, the 4th begun (1 of its 3), 4 not started.
    const after = states.map((state, i) => (i < 3 ? reviewed(state) : state));
    const answers = [...threeEach(IDS.slice(0, 3)), reviewAnswer(IDS[3] as string)];
    const day = summary(after, answers);
    expect(day.reviewsDue).toEqual(IDS.slice(3, 8));
    expect(reviewPart(day)?.done).toBe(false);
  });

  it('answers from yesterday do not count against today', () => {
    const answers = IDS.slice(0, 8).map((id) => reviewAnswer(id, '2026-03-08'));
    expect(summary(states, answers).reviewsDue).toEqual(IDS.slice(0, 8));
  });
});
