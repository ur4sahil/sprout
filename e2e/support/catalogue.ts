import type { Subject } from '../../src/content/catalogue';
import { CATALOGUE } from '../../src/content/catalogue';
import { offeredToChild } from '../../src/engine/grades';
import type { SkillGrade } from '../../src/engine/types';
import type { Grade } from '../../src/storage/schema';

// What a subject page shows for one grade, read from the catalogue, so a new skill never breaks a count. Given the
// child's grade, only the skills that child is offered (offeredToChild: the word puzzles start at grade 1, and Hindi's
// skills are there only with `hindi`, for a child with Hindi on).
const rows = (subject: Subject, grade: SkillGrade, child?: Grade, hindi = false) => CATALOGUE.filter((skill) => skill.subject === subject && skill.grade === grade && !skill.retired && (child === undefined || offeredToChild(skill, { grade: child, hindi })));
export const skillCount = (subject: Subject, grade: SkillGrade, child?: Grade, hindi = false): number => rows(subject, grade, child, hindi).length;
// Whether a child of this grade is offered the skill at all.
export const offeredAt = (id: string, grade: Grade): boolean => CATALOGUE.some((skill) => skill.id === id && offeredToChild(skill, { grade, hindi: false }));
export const groupNames = (subject: Subject, grade: SkillGrade, child?: Grade, hindi = false): string[] => [...new Set(rows(subject, grade, child, hindi).map((skill) => skill.category))];
