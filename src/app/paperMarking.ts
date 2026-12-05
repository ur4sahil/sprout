import type { Skill } from '../content/catalogue';
import { describeAnswer, describePrompt } from '../engine/describe';
import { applyReview, reviewRight } from '../engine/review';
import { applyPractice } from '../engine/skillscore';
import { paperAttemptId } from '../engine/undo';
import { newId } from '../lib/ids';
import type { Attempt, Child, PrintedSheet, Session, SkillState } from '../storage/schema';
import { newSkillState } from '../storage/schema';
import type { Sheet, SheetItem } from './worksheet';

// Marking a printed sheet (plan section 21, W3). A grown-up taps the questions that were wrong; every counted question
// then becomes an answer that counts exactly like one given in the app (the owner's choice): the Skill Score moves
// through the same engine (applyPractice for practice, the new skill and the Mixed bag; applyReview once for a review
// of 3), and the answers land in the question log, trouble spots, reviews and stickers as any answer does.
// They count for the day the sheet was printed for, whenever it is marked (the owner's choice, Nov 29, 2026), so they
// tick off that day's plan. Try with me (done together) and Watch me (a worked example) count for nothing.

export interface Marking {
  sheet: PrintedSheet; // marked, with its score
  attempts: Attempt[];
  states: SkillState[]; // every skill state the answers changed
  sessions: Session[];
}

// The questions that count on a sheet: every numbered one but Try with me.
export function countedItems(sheet: Sheet): SheetItem[] {
  return sheet.items.filter((item) => !item.together);
}

export function markSheet(input: { child: Child; printed: PrintedSheet; built: Sheet; states: readonly SkillState[]; wrong: ReadonlySet<number>; at: Date }): Marking {
  const { child, printed, built, wrong } = input;
  // A sheet marked again after an undo is marked after that undo, whatever this device's clock says.
  const at = printed.undo !== null && input.at.toISOString() <= printed.undo.at ? new Date(Date.parse(printed.undo.at) + 1) : input.at;
  const atIso = at.toISOString();
  // Each answer a millisecond after the last, so the log keeps the sheet's order.
  let tick = 0;
  const stamp = (): string => new Date(at.getTime() + tick++).toISOString();
  const current = new Map(input.states.map((state) => [state.skillId, state]));
  const changed = new Set<string>();
  const stateOf = (skillId: string): SkillState => current.get(skillId) ?? newSkillState(child.id, skillId, atIso);
  const sessions = new Map<string, Session>();
  // One session for the review, and one for each skill's practice (a Mixed bag's carry mixed, as the app's bag does).
  const sessionFor = (kind: 'review' | 'practice', skillId: string | null, mixed: boolean): string => {
    const key = `${kind}|${skillId ?? ''}|${mixed ? 'mixed' : ''}`;
    // A session of answers on paper belongs to the day the sheet was printed for.
    if (!sessions.has(key)) sessions.set(key, { id: newId(), childId: child.id, kind, skillId, startedAt: atIso, endedAt: atIso, questions: 0, correct: 0, day: printed.day, mixed });
    return key;
  };
  const attempts: Attempt[] = [];
  const answer = (skill: Skill, item: SheetItem, kind: 'review' | 'practice', sessionKey: string, state: SkillState, scoreAfter: number, createdAt: string): Attempt => {
    const correct = !wrong.has(item.number);
    const session = sessions.get(sessionKey) as Session;
    sessions.set(sessionKey, { ...session, questions: session.questions + 1, correct: session.correct + (correct ? 1 : 0) });
    return {
      id: paperAttemptId(printed.id, item.number, printed.round),
      childId: child.id,
      skillId: skill.id,
      sessionId: session.id,
      level: item.question.level,
      seed: item.question.seed,
      itemType: item.question.type,
      response: null, // nothing the child tapped: the grown-up's mark is the answer
      contentVersion: skill.version,
      snapshot: { prompt: describePrompt(item.question), correct: describeAnswer(item.question), given: correct ? describeAnswer(item.question) : 'wrong on paper' },
      correct,
      hinted: false,
      ms: 0,
      scoreBefore: state.score,
      scoreAfter,
      kind,
      day: printed.day,
      createdAt,
      source: 'paper',
    };
  };

  let right = 0;
  let counted = 0;
  for (const section of built.sections) {
    const items = section.items.filter((item) => !item.together);
    if (items.length === 0) continue;
    const skill = section.skill;
    if (section.kind === 'review') {
      // A review on paper is a review of that skill: its result is applied once, after its questions, and moving up a
      // box takes them all right.
      const state = stateOf(skill.id);
      let rightHere = 0;
      let last = atIso;
      for (const item of items) {
        const session = sessionFor('review', null, false);
        last = stamp();
        const made = answer(skill, item, 'review', session, state, state.score, last);
        attempts.push(made);
        if (made.correct) rightHere += 1;
      }
      current.set(skill.id, applyReview(state, reviewRight(rightHere, 0), last).state);
      changed.add(skill.id);
      right += rightHere;
      counted += items.length;
      continue;
    }
    for (const item of items) {
      const session = sessionFor('practice', skill.id, section.kind === 'mixed');
      const state = stateOf(skill.id);
      const createdAt = stamp();
      const correct = !wrong.has(item.number);
      const result = applyPractice(state, correct, child.settings.gentleScoring, createdAt, false, item.question.type === 'trace');
      attempts.push(answer(skill, item, 'practice', session, state, result.state.score, createdAt));
      current.set(skill.id, result.state);
      changed.add(skill.id);
      if (correct) right += 1;
      counted += 1;
    }
  }
  const numbers = new Set(countedItems(built).map((item) => item.number));
  // Each changed skill as it was before this marking, kept so the marking can be undone exactly.
  const was = new Map(input.states.map((state) => [state.skillId, state]));
  const before = [...changed].map((id) => was.get(id) ?? newSkillState(child.id, id, atIso));
  const sheet: PrintedSheet = { ...printed, before, markedAt: atIso, updatedAt: atIso, wrong: [...wrong].filter((n) => numbers.has(n)).sort((a, b) => a - b), right, counted };
  return { sheet, attempts, states: [...changed].map((id) => current.get(id) as SkillState), sessions: [...sessions.values()] };
}
