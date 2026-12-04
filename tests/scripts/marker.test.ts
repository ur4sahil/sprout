// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { UNCLEAR, buildPrompt, extractJson, mergePages, parseReadings } from '../../scripts/marker/read.mjs';

// The marking computer's pure parts (plan section 21, W6): the prompt it builds from a job, and reading the vision
// model's reply, however messy.

const job = {
  questions: [
    { number: 2, how: 'Options printed with letters A, B, C. The child circles one. Report the letter circled.', page: null, options: [{ letter: 'A', is: 'cat' }, { letter: 'B', is: 'dog' }] },
    { number: 3, how: 'A number written in a box. Report the digits written.', page: null },
    { number: 4, how: 'Numbered things, and groups with names.', page: 2, groups: ['Red', 'Blue'] },
  ],
};

describe('buildPrompt', () => {
  it('lists every question with its options and groups, says which page, and asks only what the child marked', () => {
    const prompt = buildPrompt(job, 1, 2);
    expect(prompt).toContain('page 1 of 2');
    expect(prompt).toContain('Question 2: Options printed with letters A, B, C. The child circles one. Report the letter circled. Options: A = cat; B = dog.');
    expect(prompt).toContain('Question 3: A number written in a box.');
    // Question 4 is on page 2, so the first photo is not asked about it.
    expect(prompt).not.toContain('Question 4');
    expect(buildPrompt(job, 2, 2)).toContain('Question 4: Numbered things, and groups with names. Groups: Red; Blue.');
    expect(prompt).toMatch(/Do not work out the questions yourself/);
    expect(prompt).toContain(`"${UNCLEAR}"`);
    expect(prompt).toMatch(/Reply with JSON only/);
  });

  it('a one-photo job of a known page (sent page by page) says which printed page it is and lists its questions', () => {
    const page = { sheetPage: 7, sheetPages: 16, questions: [job.questions[0], job.questions[1]].flatMap((question) => (question ? [question] : [])) };
    const prompt = buildPrompt(page, 1, 1);
    expect(prompt).toContain('page 7 of 16');
    expect(prompt).toContain('Question 2:');
    expect(prompt).toContain('Question 3:');
    // An older job without the page: as before.
    expect(buildPrompt({ questions: page.questions }, 1, 1)).toContain('page 1 of 1');
    // One page's photo merges to its own readings.
    expect(mergePages([{ '2': 'B', '3': UNCLEAR }], page)).toEqual({ '2': 'B', '3': UNCLEAR });
  });

  it('says nothing about right answers: built from the job alone', () => {
    expect(buildPrompt(job)).not.toMatch(/correct answer|right answer|answer key/i);
    expect(buildPrompt({ questions: [] })).toContain('Reply with JSON only');
  });
});

describe('extractJson and parseReadings', () => {
  it('reads plain JSON in the shape asked for', () => {
    expect(parseReadings('{"answers": {"2": "B", "3": "12"}}', job)).toEqual({ '2': 'B', '3': '12' });
  });

  it('finds the JSON inside words and a code fence, and forgives a trailing comma', () => {
    const messy = 'Sure! Here is what I can see:\n```json\n{"answers": {"2": "A", "3": "7",}}\n```\nLet me know if you need more.';
    expect(parseReadings(messy, job)).toEqual({ '2': 'A', '3': '7' });
    expect(extractJson('no json here')).toBeNull();
    expect(parseReadings('nothing useful', job)).toEqual({});
  });

  it('takes other shapes: bare keys, "Question 3" keys, a list, numbers and nested values', () => {
    expect(parseReadings('{"2": "B", "Question 3": 15}', job)).toEqual({ '2': 'B', '3': '15' });
    expect(parseReadings('{"answers": [{"number": 2, "reading": "C"}, {"question": "3", "answer": "4"}]}', job)).toEqual({ '2': 'C', '3': '4' });
    expect(parseReadings('{"readings": {"4": ["Red: 1, 3", "Blue: 2"]}}', job)).toEqual({ '4': 'Red: 1, 3, Blue: 2' });
  });

  it('keeps only the job\'s question numbers, leaves out what was not reported, and makes "not sure" unclear', () => {
    const read = parseReadings('{"answers": {"2": "not sure", "3": "", "9": "5", "4": null}}', job);
    expect(read).toEqual({ '2': UNCLEAR, '3': UNCLEAR, '4': UNCLEAR });
    expect(parseReadings('{"answers": {"3": "8"}}', job)).toEqual({ '3': '8' });
    expect(parseReadings('{"answers": {"2": "<what the child marked>"}}', job)).toEqual({ '2': UNCLEAR });
  });
});

describe('mergePages', () => {
  it('takes the one clear reading, says unclear for a clash, and leaves out a question no page reported', () => {
    const merged = mergePages([{ '2': 'B', '3': UNCLEAR }, { '2': UNCLEAR, '3': '4' }], { questions: [...job.questions, { number: 5, how: 'x', page: null }] });
    expect(merged).toEqual({ '2': 'B', '3': '4' });
    expect(mergePages([{ '2': 'A' }, { '2': 'B' }], job)).toEqual({ '2': UNCLEAR });
    expect(mergePages([{ '2': UNCLEAR }], job)).toEqual({ '2': UNCLEAR });
  });

  it('a clash on a question whose page is known takes that page', () => {
    expect(mergePages([{ '4': 'Red: 1' }, { '4': 'Red: 1, 2; Blue: 3' }], job)).toEqual({ '4': 'Red: 1, 2; Blue: 3' });
  });
});
