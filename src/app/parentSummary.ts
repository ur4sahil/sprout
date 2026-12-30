import { listSkills } from './awardsRun';
import { CHECK_IN_SUBJECTS, SUBJECT_NAME, diagnosticLadders } from './checkIn';
import { loadChildDay } from './childDay';
import { hindiLevelOf } from './hindiSpeaking';
import type { DayBar, TroubleSpot } from './parentData';
import { LADDER_NAME, dayBars, ladderLevel, troubleSpots } from './parentData';
import { shownSheets } from './sheetLists';
import { planProgress } from './todaysPlan';
import type { TopicRow } from './topicLevels';
import { topicLevels, topicRows, withWeek } from './topicLevels';
import { skillById } from '../content/catalogue';
import { addDays, localDayOf, localWeek, now } from '../lib/clock';
import { logError } from '../lib/errorLog';
import { openRepo, syncFamily } from '../storage/index';
import type { Child, DiagnosticResult, PrintedSheet } from '../storage/schema';

// What the grown-ups' Home and the Dashboard show about one child, read once.
export interface Summary {
  bars: DayBar[];
  mastered: number;
  picks: string[];
  levels: { ladder: string; text: string }[];
  topics: TopicRow[];
  saveFailed: boolean;
  hindiLevel: number; // for today's Hindi phrase (plan section 22)
  goal: { done: number; goal: number }; // today's plan: its questions, and how many are answered
  trouble: TroubleSpot[];
  sheets: PrintedSheet[]; // every sheet printed for the child
  today: string; // the local day all of this is for
}

// Reads a child's summary. This week's level snapshot is saved on the way, so the line over time ends on the
// level the child had the last time a grown-up looked.
export async function summarise(child: Child): Promise<Summary> {
  const { repo } = await openRepo();
  const nowIso = now().toISOString();
  const [attempts, states, results, day, sheets] = await Promise.all([
    repo.listAttempts(child.id, { since: addDays(nowIso, -14) }),
    repo.getSkillStates(child.id),
    repo.listDiagnostics(child.id),
    loadChildDay(child),
    repo.listPrintedSheets(child.id),
  ]);
  const latest = new Map<string, DiagnosticResult>();
  for (const result of results) latest.set(result.ladderId, result);
  const ladders = CHECK_IN_SUBJECTS.flatMap((subject) => diagnosticLadders(subject).map((ladder) => ({ subject, ladder })));
  // Each topic's level now, and this week's snapshot saved for the line over time.
  const week = localWeek();
  const levels = topicLevels(states);
  // Written on the child as saved now, not as the screen was handed it, with `updatedAt` as it was: the snapshot is
  // not a grown-up's change, and must not carry old settings over new ones. The weeks are joined whichever copy wins.
  const current = (await repo.listChildren()).find((each) => each.id === child.id) ?? child;
  const updated = withWeek(current, levels, week, nowIso);
  let saveFailed = false;
  if (updated) {
    try {
      await repo.saveChild(updated);
      void syncFamily().catch(logError); // fetches first, so what goes up holds the newest settings
    } catch (error) {
      logError(error);
      saveFailed = true;
    }
  }
  return {
    topics: topicRows(updated ?? current, levels, week),
    saveFailed,
    hindiLevel: hindiLevelOf(states),
    bars: dayBars(attempts, nowIso),
    mastered: states.filter((state) => state.masteredAt !== null).length,
    goal: planProgress(day.plan),
    picks: day.picks.map((pick) => skillById(pick.skillId)?.name ?? pick.skillId),
    levels: ladders.flatMap(({ subject, ladder }) => {
      const result = latest.get(ladder.id);
      return result ? [{ ladder: `${SUBJECT_NAME[subject]}: ${LADDER_NAME[ladder.id] ?? ladder.id}`, text: ladderLevel(result, ladder, (id) => skillById(id)?.name ?? id) }] : [];
    }),
    trouble: troubleSpots(listSkills(child), states, attempts),
    sheets,
    today: localDayOf(nowIso),
  };
}

// A printed sheet waits to be marked for this many days. An older one is still on the Worksheets page, but it no
// longer asks: nothing on Home should nag for ever about paper that was thrown away.
// The sheets waiting to be marked, the newest day first: the ones the Worksheets page shows (`shownSheets`) that are not
// marked. So a "Today's plan" sheet that was opened, never used and replaced by a newer one the same day is not
// counted, and neither is a sheet not marked more than UNMARKED_SHOWN_DAYS after its day: Home never counts a sheet
// its own Mark button could not find. `today` is a local day, YYYY-MM-DD.
export function sheetsToMark(sheets: readonly PrintedSheet[], today: string): PrintedSheet[] {
  return shownSheets(sheets, `${today}T12:00:00`)
    .filter((sheet) => sheet.markedAt === null && sheet.day <= today)
    .sort((a, b) => b.day.localeCompare(a.day) || b.createdAt.localeCompare(a.createdAt));
}

// What is waiting for a grown-up (Home's To do card). Only real things: a part with nothing in it is left off.
export interface HomeTodo {
  toMark: PrintedSheet[];
  planLeft: number; // questions of today's plan still to answer, when no plan sheet is printed yet today. 0: nothing to print
  trouble: TroubleSpot[];
  rows: number; // how many rows the card has. 0: no card
}

export function homeTodo(summary: Pick<Summary, 'sheets' | 'goal' | 'trouble' | 'today'>): HomeTodo {
  const toMark = sheetsToMark(summary.sheets, summary.today);
  // Today's plan is already on paper once a sheet with the plan's parts has been printed for today.
  const printedToday = summary.sheets.some((sheet) => sheet.day === summary.today && (sheet.request.sections ?? []).length > 0);
  const planLeft = printedToday ? 0 : Math.max(0, summary.goal.goal - summary.goal.done);
  return { toMark, planLeft, trouble: summary.trouble, rows: (toMark.length > 0 ? 1 : 0) + (planLeft > 0 ? 1 : 0) + (summary.trouble.length > 0 ? 1 : 0) };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// A local day as people say it: "Dec 4", never 2026-12-04.
export function dayWords(day: string): string {
  const [, month = '', date = ''] = day.split('-');
  const name = MONTHS[Number(month) - 1];
  return name ? `${name} ${Number(date)}` : day;
}

// "1 sheet", "2 sheets".
export function countOf(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
