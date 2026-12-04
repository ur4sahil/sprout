import { LADDER_NAME } from './parentData';
import { CHECK_IN_SUBJECTS, SUBJECT_NAME, diagnosticLadders } from './checkIn';
import type { TopicLevel } from '../engine/topicLevel';
import { levelNumber, levelWords, topicLevel } from '../engine/topicLevel';
import type { Child, SkillState } from '../storage/schema';

// The grown-ups' "Levels by topic" (plan section 15.3): one row for each Math and Language Arts ladder.

export interface TopicRow {
  ladderId: string;
  name: string; // "Math: Time"
  level: TopicLevel;
  change: number | null; // since the latest snapshot before this week, when both have a number
  history: { week: string; value: number }[]; // the saved weeks, oldest first, then this week
}

export function topicLevels(states: readonly SkillState[]): Map<string, TopicLevel> {
  const out = new Map<string, TopicLevel>();
  for (const subject of CHECK_IN_SUBJECTS) for (const ladder of diagnosticLadders(subject)) out.set(ladder.id, topicLevel(ladder.skills, states));
  return out;
}

const valueOf = (level: TopicLevel): number | null => (level.kind === 'notTried' ? null : level.value);

export function topicRows(child: Child, levels: Map<string, TopicLevel>, week: string): TopicRow[] {
  const before = child.levelWeeks.filter((snapshot) => snapshot.week < week).at(-1);
  return CHECK_IN_SUBJECTS.flatMap((subject) =>
    diagnosticLadders(subject).map((ladder): TopicRow => {
      const level = levels.get(ladder.id) ?? { kind: 'notTried' };
      const now = valueOf(level);
      const past = before?.levels[ladder.id];
      const history = child.levelWeeks.filter((snapshot) => snapshot.week < week && snapshot.levels[ladder.id] !== undefined).map((snapshot) => ({ week: snapshot.week, value: snapshot.levels[ladder.id] as number }));
      return {
        ladderId: ladder.id,
        name: `${SUBJECT_NAME[subject]}: ${LADDER_NAME[ladder.id] ?? ladder.id}`,
        level,
        change: now !== null && past !== undefined ? Math.round((now - past) * 10) / 10 : null,
        history: now === null ? history : [...history, { week, value: now }],
      };
    }),
  );
}

// This week's snapshot, written over each time the dashboard opens so the week ends on its last level.
// Null when nothing would change, so the dashboard saves only when it has to.
export function withWeek(child: Child, levels: Map<string, TopicLevel>, week: string, at: string): Child | null {
  const values: Record<string, number> = {};
  for (const [id, level] of levels) {
    const value = valueOf(level);
    if (value !== null) values[id] = value;
  }
  const held = child.levelWeeks.find((snapshot) => snapshot.week === week);
  if (held && JSON.stringify(held.levels) === JSON.stringify(values)) return null;
  if (!held && Object.keys(values).length === 0) return null;
  const others = child.levelWeeks.filter((snapshot) => snapshot.week !== week);
  return { ...child, levelWeeks: [...others, { week, at, levels: values }].sort((a, b) => (a.week < b.week ? -1 : 1)).slice(-26) };
}

// A topic's level in words: "about early kindergarten (K.2)".
export function levelText(row: TopicRow): string {
  if (row.level.kind === 'notTried') return 'not tried yet';
  if (row.level.kind === 'above') return "above Sprout's top level";
  const number = levelNumber(row.level.value);
  return number ? `${levelWords(row.level.value)} (${number})` : levelWords(row.level.value);
}

// How a level moved since last week, or null when there is no week to compare with.
export function changeText(change: number | null): string | null {
  if (change === null) return null;
  if (change === 0) return 'same as last week';
  return change > 0 ? `up ${change.toFixed(1)} since last week` : `down ${(-change).toFixed(1)} since last week`;
}
