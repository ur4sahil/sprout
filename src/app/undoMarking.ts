import { fastScore } from '../engine/fastTrack';
import { evaluateAwards } from '../engine/awards';
import { paperRound, undoSheet } from '../engine/undo';
import type { Repo } from '../storage/repo';
import type { Attempt, Child, PrintedSheet } from '../storage/schema';
import { awardSkills } from './awardsRun';

// "Undo marking" (the owner's choice, Dec 4, 2026): a marked printed sheet goes back to not marked, and the child's
// record is as if it had never been marked. The rules are in engine/undo.ts; this gathers the child's record, works
// out which stickers the marking alone had earned, and saves it all in one step.

// The time of an undo: now, and after every answer of the marking, whatever this device's clock says.
export function undoTime(sheet: PrintedSheet, paper: readonly Attempt[], now: Date): string {
  const latest = paper.reduce((time, attempt) => Math.max(time, Date.parse(attempt.createdAt)), sheet.markedAt === null ? 0 : Date.parse(sheet.markedAt));
  return new Date(Math.max(now.getTime(), latest + 1)).toISOString();
}

// Undoes the marking of one of the child's sheets and gives the sheet as it is kept now. Throws when the sheet is not
// there, is not marked, or could not be saved.
export async function undoSheetMarking(repo: Repo, child: Child, sheetId: string, now: Date): Promise<PrintedSheet> {
  const sheet = (await repo.listPrintedSheets(child.id)).find((each) => each.id === sheetId);
  if (!sheet || sheet.markedAt === null) throw new Error('This sheet has no marking to undo');
  const markedAt = sheet.markedAt;
  const [states, attempts, awards, math, ela] = await Promise.all([repo.getSkillStates(child.id), repo.listAttempts(child.id, {}), repo.listAwards(child.id), repo.getDiagnosticProgress(child.id, 'math'), repo.getDiagnosticProgress(child.id, 'ela')]);
  const paper = attempts.filter((attempt) => paperRound(sheet.id, attempt.id) === sheet.round);
  const undone = undoSheet({ sheet, states, attempts, gentle: child.settings.gentleScoring, fastTo: fastScore(child.grade), at: undoTime(sheet, paper, now) });
  if (!undone || undone.sheet.undo === null) throw new Error('This sheet has no marking to undo');

  // Stickers: one earned since the marking that the record without it does not earn goes with it.
  const gone = new Set(undone.attemptIds);
  const standing = attempts.filter((attempt) => !gone.has(attempt.id));
  const restored = new Map(undone.states.map((state) => [state.skillId, state]));
  const earned = new Set(
    evaluateAwards(
      states.map((state) => restored.get(state.skillId) ?? state),
      { questionsAnswered: standing.length, daysPractised: new Set(standing.map((attempt) => attempt.day)).size, diagnosticsFinished: { math: math?.done === true, ela: ela?.done === true } },
      awardSkills(child),
    ),
  );
  const awardIds = awards.filter((award) => award.earnedAt >= markedAt && !earned.has(award.awardId)).map((award) => award.awardId);
  const kept: PrintedSheet = { ...undone.sheet, undo: { ...undone.sheet.undo, awards: [...new Set([...undone.sheet.undo.awards, ...awardIds])].sort() } };
  await repo.undoMarking({ sheet: kept, states: undone.states, attemptIds: undone.attemptIds, sessionIds: undone.sessionIds, awardIds });
  return kept;
}
