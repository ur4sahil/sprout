import { SUBJECT_NAMES, skillById } from '../content/catalogue';
import type { Skill } from '../content/catalogue';
import { LADDERS } from '../content/ladders';
import { REVIEW_QUESTIONS } from '../engine/review';
import { localDay, now } from '../lib/clock';
import { newId } from '../lib/ids';
import type { Child, PrintedSheet, SkillState } from '../storage/schema';
import { NEW_HINDI_TITLE, runTurns } from './hindiMix';
import { mixedBagOrder } from './mixedBag';
import type { PlanPart } from './todaysPlan';
import { KEEP_GOING_QUESTIONS, NEW_QUESTIONS } from './todaysPlan';
import type { SheetRequest } from './worksheet';
import { buildSheet, sheetLevels } from './worksheet';

// Today's plan on paper (plan section 21, W2): one sheet holding the whole of the child's plan for today, in plan
// order. Review: 3 questions on each skill still due. Practice and the new skill: the answers the part still needs
// (10 and 5 when nothing is done yet). The Mixed bag: what is left of its size, dealt over its topics as the app's bag
// is. Parts already done, and a locked bag, are left off.

const SUBJECT_WORD = SUBJECT_NAMES;
export const PLAN_SHEET_TITLE = "Today's plan";

type Entry = NonNullable<SheetRequest['sections']>[number];

export function planSheetSections(child: Child, plan: readonly PlanPart[], states: readonly SkillState[]): Entry[] {
  const entries: Entry[] = [];
  for (const part of plan) {
    if (part.done) continue;
    switch (part.kind) {
      case 'review':
        for (const skillId of part.skillIds) entries.push({ skillId, count: REVIEW_QUESTIONS, kind: 'review', part: 'Review' });
        break;
      case 'keepGoing':
        // Hindi practice as a mix (the owner's choice, Dec 5, 2026): one section for each of its skills, under one
        // "Hindi practice" heading, holding what the run would still ask of it, so each answer is marked on its own skill.
        if (part.mix && part.mix.length > 1) {
          const open = (skillId: string): boolean => (states.find((state) => state.skillId === skillId)?.score ?? 0) < 100;
          for (const turn of runTurns(part.mix, open)) if (turn.turns > 0) entries.push({ skillId: turn.skillId, count: turn.turns, kind: 'practice', part: `${SUBJECT_WORD[part.subject]} practice` });
          break;
        }
        entries.push({ skillId: part.skillId, count: Math.max(KEEP_GOING_QUESTIONS - part.answered, 1), kind: 'practice', part: `${SUBJECT_WORD[part.subject]} practice` });
        break;
      case 'new':
        entries.push({ skillId: part.skillId, count: Math.max(NEW_QUESTIONS - part.answered, 1), kind: 'new', part: part.hindi ? NEW_HINDI_TITLE : 'New skill' });
        break;
      case 'mixed': {
        if (part.locked) break;
        // The bag's own order, as the app deals it, cut to what is left of its size; one section a skill.
        // Its Hindi topic is the plan's (the owner's choice, Dec 5, 2026); a sheet printed before keeps its own sections.
        const order = mixedBagOrder(states, LADDERS, child, part.hindiSkills ?? []).slice(0, Math.max(part.size - part.answered, 0));
        const counts = new Map<string, number>();
        for (const skillId of order) counts.set(skillId, (counts.get(skillId) ?? 0) + 1);
        for (const [skillId, count] of counts) entries.push({ skillId, count, kind: 'mixed', part: 'Mixed bag' });
        break;
      }
    }
  }
  return entries.filter((entry) => skillById(entry.skillId) !== undefined);
}

export function planSheetRequest(child: Child, plan: readonly PlanPart[], states: readonly SkillState[], seed: number): SheetRequest {
  const sections = planSheetSections(child, plan, states);
  return {
    skillIds: [...new Set(sections.map((entry) => entry.skillId))],
    count: sections.reduce((sum, entry) => sum + entry.count, 0),
    shift: 0,
    seed,
    grade: child.grade,
    sections,
    distinct: true,
    apart: true,
  };
}

// The skills a request names, in order, each once.
export function requestSkills(request: SheetRequest): Skill[] {
  const ids = request.sections ? request.sections.map((entry) => entry.skillId) : request.skillIds;
  return [...new Set(ids)].map((id) => skillById(id)).filter((skill): skill is Skill => skill !== undefined);
}

// The record kept when a sheet is printed: the request with each skill's level now, so it is built the same again,
// for the local day it is printed on.
export function printedSheetFor(child: Child, request: SheetRequest, states: readonly SkillState[], title: string): PrintedSheet {
  const at = now().toISOString();
  return {
    id: newId(),
    childId: child.id,
    day: localDay(),
    title,
    request: { ...request, levels: sheetLevels(requestSkills(request), states, request) },
    createdAt: at,
    updatedAt: at,
    markedAt: null,
    wrong: [],
    right: 0,
    counted: 0,
    photoJob: null,
    photoPages: [],
    pageLayout: null,
    paperLayout: null,
    mixedSize: null,
    round: 0,
    before: null,
    beforeAt: {},
    undo: null,
  };
}

// The record kept when today's plan is printed. It also holds the size the day's Mixed bag stays at from now on (the
// owner's choice, Nov 30, 2026): the bag answers already given today and the bag questions this sheet really holds,
// counted on the sheet as it is built, so a marked sheet reads "10 of 10" whatever topics the day's answers open.
export function printedPlanFor(child: Child, plan: readonly PlanPart[], request: SheetRequest, states: readonly SkillState[]): PrintedSheet {
  const record = printedSheetFor(child, request, states, PLAN_SHEET_TITLE);
  const built = buildSheet(requestSkills(record.request), states, record.request);
  const onPaper = built.sections.filter((section) => section.kind === 'mixed').reduce((sum, section) => sum + section.items.filter((item) => !item.together).length, 0);
  const answered = plan.find((part) => part.kind === 'mixed')?.answered ?? 0;
  return { ...record, mixedSize: onPaper > 0 ? answered + onPaper : null };
}

// A seed for a new sheet, printed on it.
export function newSheetSeed(): number {
  return (now().getTime() % 90000) + 10000;
}
