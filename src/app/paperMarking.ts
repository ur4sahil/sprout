import type { Skill } from '../content/catalogue';
import { fastScore } from '../engine/fastTrack';
import { describeAnswer, describePrompt } from '../engine/describe';
import { applyReview, reviewRight } from '../engine/review';
import { applyPractice } from '../engine/skillscore';
import { paperAttemptId, paperNumber } from '../engine/undo';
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
//
// Right, wrong, or not marked (the owner's choice, Dec 5, 2026: "find a way to show unmarked"). A marking may leave
// questions not marked (`marked` names the ones it marks): a page that was not photographed, an answer the reader
// could not make out. A question not marked makes no answer and moves no score. Nothing is stored to say so: a
// counted question with no paper answer of the sheet's round is not marked (app/sheetMarks.ts). They can be marked
// later (`already`: the answers the marking has so far): only the new ones become answers, applied in sheet order on
// the scores as they are then, and the sheet's `counted`, `right` and `wrong` grow.
// A review of 3 is one result: it is applied when its last question is marked, counting all 3. While some are not
// marked, the ones marked are kept as answers (they show, and count in "Marked: N of M") and move nothing yet.

export interface Marking {
  sheet: PrintedSheet; // marked, with its score
  attempts: Attempt[];
  states: SkillState[]; // every skill state the answers changed
  sessions: Session[];
  adding: boolean; // marks added to a sheet already marked
}

// The questions that count on a sheet: every numbered one but Try with me.
export function countedItems(sheet: Sheet): SheetItem[] {
  return sheet.items.filter((item) => !item.together);
}

// What to hand `markSheet` from a verdict a question (right or wrong), such as a reader's `sheetStanding(...).verdicts`
// (app/paperReading.ts): a question with no verdict (unclear, blank, not photographed) is not marked, never wrong.
export function marksFromVerdicts(verdicts: Readonly<Record<string, 'right' | 'wrong'>>): { marked: Set<number>; wrong: Set<number> } {
  const marked = new Set<number>();
  const wrong = new Set<number>();
  for (const [number, verdict] of Object.entries(verdicts)) {
    marked.add(Number(number));
    if (verdict === 'wrong') wrong.add(Number(number));
  }
  return { marked, wrong };
}

export function markSheet(input: {
  child: Child;
  printed: PrintedSheet;
  built: Sheet;
  states: readonly SkillState[];
  wrong: ReadonlySet<number>;
  at: Date;
  marked?: ReadonlySet<number>; // the questions this marks; left out: every counted one
  already?: readonly Attempt[]; // for a sheet already marked: the paper answers its marking has so far
}): Marking {
  const { child, printed, built, wrong } = input;
  const adding = printed.markedAt !== null;
  // The answers the marking has so far, by question number (of this round only).
  const have = new Map<number, Attempt>();
  for (const attempt of input.already ?? []) {
    const number = paperNumber(printed.id, attempt.id);
    if (number !== null && attempt.id === paperAttemptId(printed.id, number, printed.round)) have.set(number, attempt);
  }
  const marks = (number: number): boolean => !have.has(number) && (input.marked === undefined || input.marked.has(number));
  // A sheet marked again after an undo is marked after that undo, and marks added later come after the ones before
  // them, whatever this device's clock says.
  const floor = Math.max(printed.undo === null ? 0 : Date.parse(printed.undo.at), adding ? Date.parse(printed.updatedAt) : 0, ...[...have.values()].map((attempt) => Date.parse(attempt.createdAt)));
  const at = input.at.getTime() <= floor ? new Date(floor + 1) : input.at;
  const atIso = at.toISOString();
  // Each answer a millisecond after the last, so the log keeps the sheet's order.
  let tick = 0;
  const stamp = (): string => new Date(at.getTime() + tick++).toISOString();
  const current = new Map(input.states.map((state) => [state.skillId, state]));
  const changed = new Set<string>();
  const touched = new Set<string>(); // every skill that gets an answer, changed or not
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
    const all = section.items.filter((item) => !item.together);
    const items = all.filter((item) => marks(item.number));
    if (items.length === 0) continue;
    const skill = section.skill;
    touched.add(skill.id);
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
      right += rightHere;
      // One result for the 3: applied when the last of them is marked, with the ones marked before.
      const before = all.filter((item) => have.has(item.number));
      if (before.length + items.length === all.length) {
        const rightBefore = before.filter((item) => have.get(item.number)?.correct === true).length;
        current.set(skill.id, applyReview(state, reviewRight(Math.min(rightHere + rightBefore, 3), 0), last).state);
        changed.add(skill.id);
      }
      counted += items.length;
      continue;
    }
    for (const item of items) {
      const session = sessionFor('practice', skill.id, section.kind === 'mixed');
      const state = stateOf(skill.id);
      const createdAt = stamp();
      const correct = !wrong.has(item.number);
      const result = applyPractice(state, correct, child.settings.gentleScoring, createdAt, false, item.question.type === 'trace', fastScore(child.grade));
      attempts.push(answer(skill, item, 'practice', session, state, result.state.score, createdAt));
      current.set(skill.id, result.state);
      changed.add(skill.id);
      if (correct) right += 1;
      counted += 1;
    }
  }
  const numbers = new Set(attempts.flatMap((attempt) => paperNumber(printed.id, attempt.id) ?? []));
  const wrongNow = [...wrong].filter((n) => numbers.has(n));
  // Each skill that got an answer as it was before this marking, kept so the marking can be undone exactly. A skill
  // first marked by marks added later is kept as it is now, with the time (`beforeAt`).
  const was = new Map(input.states.map((state) => [state.skillId, state]));
  const kept = new Set((printed.before ?? []).map((state) => state.skillId));
  const fresh = [...touched].filter((id) => !adding || !kept.has(id));
  const snapshots = fresh.map((id) => was.get(id) ?? newSkillState(child.id, id, atIso));
  const sheet: PrintedSheet = adding
    ? {
        ...printed,
        // A sheet marked before the states were kept has none to add to: its undo works from the answer log.
        before: printed.before === null ? null : [...printed.before, ...snapshots],
        beforeAt: printed.before === null ? printed.beforeAt : { ...printed.beforeAt, ...Object.fromEntries(fresh.map((id) => [id, atIso])) },
        updatedAt: atIso,
        wrong: [...new Set([...printed.wrong, ...wrongNow])].sort((a, b) => a - b),
        right: printed.right + right,
        counted: printed.counted + counted,
      }
    : { ...printed, before: snapshots, beforeAt: {}, markedAt: atIso, updatedAt: atIso, wrong: wrongNow.sort((a, b) => a - b), right, counted };
  return { sheet, attempts, states: [...changed].map((id) => current.get(id) as SkillState), sessions: [...sessions.values()], adding };
}
