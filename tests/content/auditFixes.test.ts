import { describe, expect, it } from 'vitest';
import { SEQUENCES } from '../../src/content/data/h3-stories';
import { generateQuestion } from '../../src/content/registry';
import type { Level, Question } from '../../src/engine/types';

// The questions the owner asked to have put right (Dec 30, 2026, "Fix them all"): arguable answers, words a child
// cannot read or follow, and levels with too few different questions.

const all = (skillId: string, level: number): Question[] => Array.from({ length: 400 }, (_, i) => generateQuestion(skillId, level as Level, i + 1));
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);
const both = (question: Question, one: string, two: string): boolean => [one, two].every((name) => strings(question.facts.options).includes(name));
const answerOf = (question: Question): string => (question.type === 'choice' ? (strings(question.facts.options)[question.answerIndex] ?? '') : '');

describe('one answer that cannot be argued', () => {
  it('never offers a car beside a horse, a cow or (pre-K) an elephant for heavier and lighter', () => {
    for (const level of [1, 2, 3]) {
      for (const question of all('M-K-F4', level)) expect(both(question, 'car', 'horse') || both(question, 'car', 'cow')).toBe(false);
      for (const question of all('M-PK-C4', level)) expect(both(question, 'car', 'elephant')).toBe(false);
    }
  });

  it('never offers a bike or an elephant for "Which one do you ride in?"', () => {
    for (const level of [1, 2, 3]) {
      for (const question of all('E-PK-C1', level).filter((each) => each.facts.target === 'vehicles')) {
        for (const word of ['bike', 'elephant']) expect(strings(question.facts.options)).not.toContain(word);
      }
    }
  });

  it('never offers a woman beside a girl, or a man beside a boy, unless the sentence has both', () => {
    for (const skillId of ['E-PK-D2', 'E-K-E7']) {
      for (const level of [1, 2]) {
        for (const question of all(skillId, level)) {
          const story = String(question.facts.story);
          for (const [grown, child] of [['woman', 'girl'], ['man', 'boy']] as const) {
            if (both(question, grown, child)) expect(story.includes(grown) && story.includes(child), story).toBe(true);
          }
        }
      }
    }
  });

  it('tells each step before asking what comes next, and never names the picture that comes next', () => {
    for (const sequence of SEQUENCES) {
      expect(sequence.tell).toHaveLength(sequence.steps.length - 1);
      sequence.tell.forEach((line, i) => expect(line.toLowerCase(), sequence.id).not.toMatch(new RegExp(`\\b${sequence.steps[i + 1]?.word ?? ''}\\b`)));
    }
    for (const question of all('E-PK-D1', 2)) expect(question.prompt.text).toMatch(/\. What comes next\?$/);
  });
});

describe('levels that cannot be learned by heart', () => {
  it('has at least 8 different questions where there were 2 to 4', () => {
    for (const [skillId, level] of [['M-K-F3', 1], ['M-K-F3', 2], ['M-K-F3', 3], ['M-K-E7', 1], ['M-K-E7', 2], ['R-A12', 1], ['M-PK-A8', 1]] as const) {
      expect(new Set(all(skillId, level).map((question) => question.key)).size, `${skillId} ${level}`).toBeGreaterThanOrEqual(8);
    }
    expect(new Set(all('M-K-E5', 1).map((question) => question.key)).size).toBe(5);
  });

  it('spreads the last letter: no letter is the answer in more than a third of the look-alike questions', () => {
    const counts = new Map<string, number>();
    for (const question of all('E-K-B2', 2)) counts.set(answerOf(question), (counts.get(answerOf(question)) ?? 0) + 1);
    for (const [letter, count] of counts) expect(count / 400, letter).toBeLessThan(1 / 3);
  });
});

describe('answers a child who cannot read can tell apart', () => {
  it('has a picture beside every word on the tiles, and says the word on a tap', () => {
    const picturesIn = (question: Question): boolean => {
      if (question.type !== 'choice') return false;
      return question.options.every((option) => (option.speak ?? []).length > 0 && (option.kind === 'emojiGroup' || (option.kind === 'row' && option.children.some((child) => child.kind === 'shape' || child.kind === 'text'))));
    };
    for (const [skillId, level] of [['M-K-A11', 3], ['M-K-F6', 1], ['M-K-F6', 2], ['E-K-E5', 1], ['E-K-D5', 3]] as const) {
      for (const question of all(skillId, level)) expect(picturesIn(question), `${skillId} ${level}`).toBe(true);
    }
  });
});
