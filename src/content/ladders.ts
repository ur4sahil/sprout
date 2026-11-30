import type { SkillGrade } from '../engine/types';
import type { Subject } from './catalogue';
import { HINDI_LADDERS } from './hindiLevels';
import { HINDI_EAR_LADDER } from './generators/hindi/earRows';
import { LETTERS_LADDER } from './generators/hindi/lettersRows';
import { LADDER_STEPS as H1_STEPS } from './waves/h1/ladders';
import { LADDER_STEPS as H2_STEPS } from './waves/h2/ladders';
import { LADDER_STEPS as H3_STEPS } from './waves/h3/ladders';
import { LADDER_STEPS as H4_STEPS } from './waves/h4/ladders';
import { LADDER_STEPS as H5_STEPS } from './waves/h5/ladders';


// Every ladder as a list of skill ids, in order (plan section 7).
// A ladder holds only skills that truly build on each other, across grades.

// A wave's skill placed on a ladder right after another skill (plan section 15, waves H1 to H5).
export interface LadderStep {
  ladder: string;
  skillId: string;
  after: string;
}

export interface Ladder {
  id: string;
  subject: Subject;
  skillIds: string[];
}

function run(prefix: string, category: string, from: number, to: number): string[] {
  return Array.from({ length: to - from + 1 }, (_, i) => `${prefix}-${category}${from + i}`);
}

const M = { PK: 'M-PK', K: 'M-K', G1: 'M-1', G2: 'M-2', G3: 'M-3' };
const E = { PK: 'E-PK', K: 'E-K', G1: 'E-1', G2: 'E-2' };

const BASE_LADDERS: Ladder[] = [
  { id: 'counting', subject: 'math', skillIds: [...run(M.PK, 'A', 1, 8), ...run(M.K, 'A', 1, 7), ...run(M.G1, 'A', 1, 2), 'M-2-A4'] },
  { id: 'comparing', subject: 'math', skillIds: [...run(M.PK, 'B', 1, 2), ...run(M.K, 'B', 1, 3), 'M-1-A4', 'M-2-A3', 'M-3-A3'] },
  { id: 'add-subtract', subject: 'math', skillIds: [...run(M.K, 'C', 1, 11), ...run(M.G1, 'B', 1, 13), ...run(M.G2, 'B', 1, 11), ...run(M.G3, 'B', 1, 4)] },
  { id: 'place-value', subject: 'math', skillIds: ['M-K-D1', 'M-1-A3', 'M-1-A5', 'M-2-A1', 'M-2-A2', 'M-2-A6', 'M-3-A1', 'M-3-A2', 'M-3-A4'] },
  { id: 'shapes', subject: 'math', skillIds: [...run(M.PK, 'C', 1, 2), ...run(M.K, 'E', 1, 5), 'M-1-D2', 'M-1-D3', 'M-2-D1', 'M-2-D3', 'M-3-G1'] },
  { id: 'length', subject: 'math', skillIds: ['M-PK-C3', 'M-K-F1', 'M-K-F3', 'M-1-C2', 'M-1-C5', 'M-2-C3', 'M-2-C5', 'M-2-C6', 'M-3-F4', 'M-3-F3'] },
  { id: 'patterns', subject: 'math', skillIds: [...run(M.PK, 'D', 1, 3), 'M-K-G1', 'M-1-E1', 'M-2-A5', 'M-3-A5'] },
  { id: 'data', subject: 'math', skillIds: ['M-K-F2', 'M-1-C3', 'M-2-C4', 'M-2-C7', 'M-3-F6', 'M-3-F7'] },
  { id: 'time', subject: 'math', skillIds: ['M-1-C1', 'M-2-C1', 'M-3-F1', 'M-3-F2'] },
  { id: 'money', subject: 'math', skillIds: ['M-1-C4', 'M-2-C2'] },
  { id: 'fractions', subject: 'math', skillIds: ['M-1-D1', 'M-2-D2', 'M-3-G2', ...run(M.G3, 'E', 1, 4)] },
  { id: 'multiply-divide', subject: 'math', skillIds: [...run(M.G3, 'C', 1, 6), ...run(M.G3, 'D', 1, 3), 'M-3-C7'] },
  { id: 'measures', subject: 'math', skillIds: ['M-3-F5'] },
  { id: 'letters', subject: 'ela', skillIds: [...run(E.PK, 'A', 1, 5), ...run(E.K, 'A', 1, 2)] },
  { id: 'sounds', subject: 'ela', skillIds: [...run(E.PK, 'B', 1, 3), ...run(E.K, 'B', 1, 3), 'E-K-B6'] },
  { id: 'phonics', subject: 'ela', skillIds: ['E-K-B4', 'E-K-B5', 'E-K-B7', ...run(E.G1, 'A', 1, 5), ...run(E.G2, 'A', 1, 3)] },
  { id: 'sight-words', subject: 'ela', skillIds: [...run(E.K, 'C', 1, 3), 'E-1-B1'] },
  { id: 'grammar', subject: 'ela', skillIds: [...run(E.K, 'D', 1, 3), ...run(E.G1, 'C', 1, 3), ...run(E.G2, 'C', 1, 4)] },
  { id: 'vocabulary', subject: 'ela', skillIds: [...run(E.PK, 'C', 1, 2), 'E-1-B2', 'E-1-B3', ...run(E.G2, 'B', 1, 5)] },
  { id: 'reading', subject: 'ela', skillIds: [...run(E.K, 'E', 1, 3), ...run(E.G1, 'D', 1, 5), ...run(E.G2, 'D', 1, 6)] },
  { id: 'figures', subject: 'reasoning', skillIds: [...run('R', 'A', 1, 7), 'R-A12', 'R-A13'] },
  { id: 'words-numbers', subject: 'reasoning', skillIds: ['R-A9', 'R-A14', 'R-A15', 'R-A16', 'R-A8', 'R-A10', 'R-A11', 'R-A17'] },
  // Hindi (plan section 22): one ladder for each track, in level order. A track with nothing built yet is an empty
  // ladder: every reader of LADDERS copes with one, and the check-in leaves it out (diagnosticLadders).
  { id: HINDI_LADDERS.ear, subject: 'hindi', skillIds: [...HINDI_EAR_LADDER] },
  { id: HINDI_LADDERS.letters, subject: 'hindi', skillIds: [...LETTERS_LADDER] },
];

// Each wave's steps, in wave order. A step whose ladder or anchor is missing stops the app at once in tests.
function withSteps(ladders: Ladder[], steps: readonly LadderStep[]): Ladder[] {
  const out = ladders.map((ladder) => ({ ...ladder, skillIds: [...ladder.skillIds] }));
  for (const step of steps) {
    const ladder = out.find((each) => each.id === step.ladder);
    const at = ladder ? ladder.skillIds.indexOf(step.after) : -1;
    if (!ladder || at === -1) throw new Error(`Ladder step for ${step.skillId}: no ${step.after} on ${step.ladder}`);
    ladder.skillIds.splice(at + 1, 0, step.skillId);
  }
  return out;
}

export const LADDERS: readonly Ladder[] = withSteps(BASE_LADDERS, [...H1_STEPS, ...H2_STEPS, ...H3_STEPS, ...H4_STEPS, ...H5_STEPS]);

// The grade written into a skill id: 'M-K-C4' is K, 'R-A4' and 'H-1E2' are all.
export function gradeOfSkillId(skillId: string): SkillGrade {
  const parts = skillId.split('-');
  if (parts[0] === 'R') return 'all';
  // Hindi has its own levels, the same for every grade: 'H-1E2' is all.
  if (parts[0] === 'H' && /^[1-7][EL][1-9][0-9]*$/.test(parts[1] ?? '') && parts.length === 2) return 'all';
  const grade = parts[1];
  if (grade === 'PK' || grade === 'K' || grade === '1' || grade === '2' || grade === '3') return grade;
  throw new Error(`Skill id ${skillId} has no grade part`);
}

export function ladderById(id: string): Ladder | undefined {
  return LADDERS.find((ladder) => ladder.id === id);
}

export function ladderOf(skillId: string): Ladder | undefined {
  return LADDERS.find((ladder) => ladder.skillIds.includes(skillId));
}

// A skill's default prerequisite: the skill before it on its ladder, across grades.
export function ladderPrerequisite(skillId: string): string | null {
  const ladder = ladderOf(skillId);
  if (!ladder || ladder.subject === 'reasoning') return null; // reasoning ladders are an order, not a staircase
  const index = ladder.skillIds.indexOf(skillId);
  return index > 0 ? (ladder.skillIds[index - 1] ?? null) : null;
}
