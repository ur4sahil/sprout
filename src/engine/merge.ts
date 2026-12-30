import type { Attempt, Child, DayPlan, Flag, PlannedSkill, PrintedSheet, Session, SkillState } from '../storage/schema';
import { withHindi } from '../storage/schema';

// Merging two copies of one record (plan section 4). Used by import and by sync.

function later(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  return a >= b ? a : b;
}

// The copy with the later updatedAt wins. On a tie the local copy stays.
export function laterWins<T extends { updatedAt: string }>(local: T, incoming: T): T {
  return incoming.updatedAt > local.updatedAt ? incoming : local;
}

// A printed worksheet: the copy whose marking has been undone more times wins (an undo beats the marked copy it
// undid, and a marking made after an undo beats that undo: engine/undo.ts). Between copies of the same round a marked
// copy beats an unmarked one (its answers are saved with the mark); otherwise the later copy wins.
export function mergePrintedSheet(local: PrintedSheet, incoming: PrintedSheet): PrintedSheet {
  if (local.round !== incoming.round) return incoming.round > local.round ? incoming : local;
  const localMarked = local.markedAt !== null;
  const incomingMarked = incoming.markedAt !== null;
  if (localMarked !== incomingMarked) return incomingMarked ? incoming : local;
  return laterWins(local, incoming);
}

// A session grows with every answer and is then ended: the copy with more questions is the later one, then an ended
// copy over one still open, then the one ended later. Alike, the local copy stays.
export function mergeSession(local: Session, incoming: Session): Session {
  if (local.questions !== incoming.questions) return incoming.questions > local.questions ? incoming : local;
  return (incoming.endedAt ?? '') > (local.endedAt ?? '') ? incoming : local;
}

// A flag is raised once and resolved once: a resolved copy beats an open one.
export function mergeFlag(local: Flag, incoming: Flag): Flag {
  return local.resolvedAt === null && incoming.resolvedAt !== null ? incoming : local;
}

// A day's remembered plan (app/todaysPlan.ts). A later day replaces an earlier one. For the same day each choice is
// settled on its own: the one made later wins, and two made at the same instant settle on the skill id that sorts
// first, so two devices that each made a plan end with the same one whichever way round they meet. Nothing is ever
// taken away within a day, so merging the same copies again changes nothing.
function laterChoice(a: PlannedSkill | null | undefined, b: PlannedSkill | null | undefined): PlannedSkill | null {
  if (!a) return b ?? null;
  if (!b) return a;
  if (a.at !== b.at) return a.at > b.at ? a : b;
  return a.skillId <= b.skillId ? a : b;
}
// The Hindi mix is one choice: the later one wins, a tie going to the list that sorts first.
function laterMix(a: DayPlan['hindiMix'] | undefined, b: DayPlan['hindiMix'] | undefined): DayPlan['hindiMix'] {
  if (!a) return b ?? null;
  if (!b) return a;
  if (a.at !== b.at) return a.at > b.at ? a : b;
  return a.skillIds.join(',') <= b.skillIds.join(',') ? a : b;
}
export function mergeDayPlan(local: DayPlan, incoming: DayPlan): DayPlan {
  if (local.day !== incoming.day) return incoming.day > local.day ? incoming : local;
  const practice: DayPlan['practice'] = {};
  for (const subject of [...new Set([...Object.keys(local.practice), ...Object.keys(incoming.practice)])].sort()) {
    const choice = laterChoice(local.practice[subject], incoming.practice[subject]);
    if (choice) practice[subject] = choice;
  }
  return {
    childId: local.childId,
    day: local.day,
    newSkill: laterChoice(local.newSkill, incoming.newSkill),
    practice,
    hindiMix: laterMix(local.hindiMix, incoming.hindiMix),
    hindiNew: laterChoice(local.hindiNew, incoming.hindiNew),
    changedAt: later(local.changedAt, incoming.changedAt),
    updatedAt: incoming.updatedAt > local.updatedAt ? incoming.updatedAt : local.updatedAt,
  };
}

// Children: the later copy wins, and resetAt is the later of the two.
// Hindi's one-time turning on (hindiDefaulted, app/hindiDefault.ts) is done once for a child, on whichever device gets
// there first: once true it stays true. It is saved without a new updatedAt, so a copy a grown-up changed afterwards
// always wins; on a tie the copy that has had it wins. When the winning copy has not had it and the other has, the
// Hindi switch is the other copy's: what the one time set, or what a grown-up chose after it.
export function mergeChild(local: Child, incoming: Child): Child {
  const tieForIncoming = incoming.updatedAt === local.updatedAt && incoming.hindiDefaulted && !local.hindiDefaulted;
  const base = tieForIncoming ? incoming : laterWins(local, incoming);
  const other = base === local ? incoming : local;
  return {
    ...base,
    settings: !base.hindiDefaulted && other.hindiDefaulted ? withHindi(base.settings, other.settings.hindi) : base.settings,
    hindiDefaulted: local.hindiDefaulted || incoming.hindiDefaulted,
    resetAt: later(local.resetAt, incoming.resetAt),
    levelWeeks: mergeWeeks(local.levelWeeks, incoming.levelWeeks),
    storiesRead: mergeStories(local.storiesRead, incoming.storiesRead),
    // A sticker pressed on either iPad stays pressed.
    stickersPlaced: [...new Set([...local.stickersPlaced, ...incoming.stickersPlaced])].sort(),
  };
}

// Weekly level snapshots from two devices: every week either has, the later snapshot of a week both have.
// A story finished on either iPad is finished, on the earlier of the two days.
export function mergeStories(a: Child['storiesRead'], b: Child['storiesRead']): Child['storiesRead'] {
  const byId = new Map<string, Child['storiesRead'][number]>();
  for (const row of [...a, ...b]) {
    const known = byId.get(row.episodeId);
    if (!known || row.day < known.day) byId.set(row.episodeId, row);
  }
  return [...byId.values()].sort((x, y) => x.day.localeCompare(y.day) || x.episodeId.localeCompare(y.episodeId));
}

export function mergeWeeks(a: Child['levelWeeks'], b: Child['levelWeeks']): Child['levelWeeks'] {
  const byWeek = new Map<string, Child['levelWeeks'][number]>();
  for (const snapshot of [...a, ...b]) {
    const held = byWeek.get(snapshot.week);
    if (!held || snapshot.at > held.at) byWeek.set(snapshot.week, snapshot);
  }
  return [...byWeek.values()].sort((x, y) => (x.week < y.week ? -1 : 1)).slice(-26);
}

// Rows that are only ever added: one already on the device is skipped.
export function addOnly<T>(local: readonly T[], incoming: readonly T[], keyOf: (row: T) => string): { merged: T[]; added: T[] } {
  const seen = new Set(local.map(keyOf));
  const added: T[] = [];
  for (const row of incoming) {
    const key = keyOf(row);
    if (seen.has(key)) continue;
    seen.add(key);
    added.push(row);
  }
  return { merged: [...local, ...added], added };
}

// A row made before the child's reset is dead everywhere.
export function isDead(madeAt: string, resetAt: string | null): boolean {
  return resetAt !== null && madeAt < resetAt;
}

// attempts, correct, hintedRight and recent, recounted from the practice answers in the attempt log.
export function recount(state: SkillState, attempts: readonly Attempt[]): SkillState {
  const mine = attempts
    .filter((attempt) => attempt.childId === state.childId && attempt.skillId === state.skillId && attempt.kind === 'practice')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  return {
    ...state,
    attempts: mine.length,
    correct: mine.filter((attempt) => attempt.correct).length,
    hintedRight: mine.filter((attempt) => attempt.correct && (attempt.hinted || attempt.itemType === 'trace')).length,
    recent: mine.slice(-10).map((attempt) => attempt.correct),
  };
}

// Skill state: score, streak, mastery and review come from the copy practised later.
// bestScore is the higher. placedOut is true if either says so.
// Pass the merged attempt log to recount the answer counts, so two devices never lose each other's answers.
export function mergeSkillState(local: SkillState, incoming: SkillState, attempts?: readonly Attempt[]): SkillState {
  const localAt = local.lastPracticedAt ?? '';
  const incomingAt = incoming.lastPracticedAt ?? '';
  const base = incomingAt > localAt || (incomingAt === localAt && incoming.updatedAt > local.updatedAt) ? incoming : local;
  const merged: SkillState = {
    ...base,
    bestScore: Math.max(local.bestScore, incoming.bestScore),
    placedOut: local.placedOut || incoming.placedOut,
    updatedAt: later(local.updatedAt, incoming.updatedAt) ?? base.updatedAt,
  };
  return attempts ? recount(merged, attempts) : merged;
}
