import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { planSheetRequest, requestSkills } from '../../src/app/planSheet';
import type { SheetRequest } from '../../src/app/worksheet';
import { buildSheet, onPaper, sameContent } from '../../src/app/worksheet';
import { CATALOGUE } from '../../src/content/catalogue';
import { generateQuestion } from '../../src/content/registry';
import type { Grade } from '../../src/storage/schema';
import { gradeSchema, sheetRequestSchema } from '../../src/storage/schema';
import before from './sheetsBeforeDistinct.json';

// No repeated picture sets on a sheet (the owner's choice, Dec 1, 2026): a sheet made with `distinct` leaves off a
// question that shows what one already on it shows (the same pictures in another order) while the level has others.
// Sheets printed before have no flag and must build exactly as they did.

const gradeOf = (grade: string): Grade => (gradeSchema.safeParse(grade).success ? gradeSchema.parse(grade) : 'K');
const fingerprint = (request: SheetRequest): string => createHash('sha256').update(JSON.stringify(buildSheet(requestSkills(request), [], request))).digest('hex').slice(0, 16);
const hashes = before.hashes as Record<string, string>;

describe('a sheet printed before the rule', () => {
  it('builds exactly as it did: the owner\'s kept plan sheet and every skill on its own', () => {
    const plan = sheetRequestSchema.parse(before.planRequest);
    expect(plan.distinct).toBeUndefined();
    expect(fingerprint(plan)).toBe(hashes.plan);
    let checked = 0;
    for (const skill of CATALOGUE) {
      const want = hashes[skill.id];
      if (want === undefined) continue;
      checked += 1;
      expect(fingerprint({ skillIds: [skill.id], count: 6, shift: 0, seed: 4242, grade: gradeOf(skill.grade) }), skill.id).toBe(want);
    }
    expect(checked).toBeGreaterThan(300);
  });
});

describe('what a question shows', () => {
  it('is the same for the same pictures in another order, and different for other pictures', () => {
    const story = (seed: number) => generateQuestion('E-K-E4', 2, seed);
    const all = Array.from({ length: 60 }, (_, i) => story(i + 1));
    const byContent = new Map<string, Set<string>>();
    for (const question of all) byContent.set(sameContent(question), (byContent.get(sameContent(question)) ?? new Set()).add(question.key));
    // Some story comes in more than one order, and each is one content.
    expect([...byContent.values()].some((keys) => keys.size > 1)).toBe(true);
    for (const question of all) {
      if (question.type !== 'order') throw new Error('not an order');
      const pictures = question.items.map((item) => JSON.stringify(item)).sort().join();
      for (const other of all) {
        if (other.type !== 'order') continue;
        const same = other.items.map((item) => JSON.stringify(item)).sort().join() === pictures;
        expect(sameContent(other) === sameContent(question)).toBe(same);
      }
    }
  });

  it('a question with nothing to shuffle is its key', () => {
    const question = generateQuestion('M-1-B1', 1, 3);
    if (question.type === 'choice' || question.type === 'order') return;
    expect(sameContent(question)).toBe(question.key);
  });
});

describe('a sheet made with distinct', () => {
  it('the kindergarten story sheet has no picture set twice, Watch me included', () => {
    // The level has 7 stories: Try with me, 5 to answer and Watch me fit with none twice.
    for (const seed of [4242, 7, 99]) {
      const request: SheetRequest = { skillIds: ['E-K-E4'], count: 5, shift: 0, seed, grade: 'K', levels: { 'E-K-E4': 2 }, distinct: true };
      const sheet = buildSheet(requestSkills(request), [], request);
      const section = sheet.sections[0];
      const shown = [...(section?.items ?? []).map((item) => item.question), ...(section?.example ? [section.example.question] : [])].map(sameContent);
      expect(shown).toHaveLength(7);
      expect(new Set(shown).size, `seed ${seed}`).toBe(7);
    }
  });

  it('repeats a content only when the level has too few, and every skill still fills', () => {
    for (const count of [6, 20]) {
      for (const skill of CATALOGUE) {
        const grade = gradeOf(skill.grade);
        const old: SheetRequest = { skillIds: [skill.id], count, shift: 0, seed: 4242, grade };
        const fresh: SheetRequest = { ...old, distinct: true };
        const was = buildSheet(requestSkills(old), [], old);
        const now = buildSheet(requestSkills(fresh), [], fresh);
        // Never fewer questions, and never a Watch me lost (one may be found where there was none).
        expect(now.items.length, skill.id).toBe(was.items.length);
        was.sections.forEach((section, i) => {
          if (section.example) expect(now.sections[i]?.example, skill.id).not.toBeNull();
        });
        const section = now.sections[0];
        if (!section) continue;
        const contents = section.items.map((item) => sameContent(item.question));
        const repeated = contents.length - new Set(contents).size;
        if (repeated === 0) continue;
        // A repeat: the seeds the sheet tried held fewer different contents than it needed.
        const level = section.items[0]?.question.level ?? 1;
        const wanted = 1 + count;
        const tried = new Set<string>();
        for (let n = 0; n < wanted * 12; n += 1) {
          const question = generateQuestion(skill.id, level, 4242 + n);
          if (onPaper(question)) tried.add(sameContent(question));
        }
        expect(tried.size, `${skill.id} at ${count}`).toBeLessThan(section.items.length);
        expect(new Set(contents).size, `${skill.id} at ${count}`).toBe(Math.min(tried.size, section.items.length));
      }
    }
  });

  it('is set on every new sheet: today\'s plan and a made sheet', () => {
    expect(planSheetRequest({ id: 'kid-1', grade: 'K' } as Parameters<typeof planSheetRequest>[0], [], [], 5).distinct).toBe(true);
    expect(sheetRequestSchema.parse({ skillIds: [], count: 0, shift: 0, seed: 1, grade: 'K', distinct: true }).distinct).toBe(true);
  });
});
