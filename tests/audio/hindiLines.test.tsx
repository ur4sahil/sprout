import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FRIEND_PRAISE_AFTER, praiseFor } from '../../src/app/usePractice';
import { setVoiceEngine } from '../../src/audio/engine';
import { HINDI_HINT_EXAMPLE, HINDI_HINT_NUDGE, HINDI_NOT_QUITE, HINDI_PRAISE, MITHU_CHEERS, isHindiQuestion, pickMithuCheer } from '../../src/audio/hindiLines';
import { LINES as FIXED } from '../../src/audio/lines';
import { PRAISE, sayWords } from '../../src/audio/say';
import { openingWords } from '../../src/audio/stepSay';
import { hindiVoiceText, voicePieces, voiceText } from '../../src/audio/voice';
import { LINES } from '../../src/cast/lines';
import HintPanel from '../../src/components/HintPanel';
import { generateQuestion } from '../../src/content/registry';
import { sayLang } from '../../src/engine/lang';
import { makeRng } from '../../src/engine/rng';
import type { Say } from '../../src/engine/types';

vi.mock('../../src/audio/voice', async (original) => ({ ...(await original<typeof import('../../src/audio/voice')>()), warmQuestion: () => undefined }));

// Mithu's Hindi lines (plan section 22): inside Hindi the praise, the words after a miss and the opening words of a
// hint are Hindi, said by the Hindi voice. They stand beside the English lines, which are unchanged, so every line
// the English voices record is still theirs to record.

const ALL: [string, Say][] = [
  ...HINDI_PRAISE.map((say, i): [string, Say] => [`praise ${i}`, say]),
  ...MITHU_CHEERS.map((say, i): [string, Say] => [`cheer ${i}`, say]),
  ['not quite', HINDI_NOT_QUITE],
  ['hint nudge', HINDI_HINT_NUDGE],
  ['hint example', HINDI_HINT_EXAMPLE],
];
const hindi = (seed: number) => generateQuestion('H-1E6', 1, seed);
const english = (seed: number) => generateQuestion('M-K-A1', 1, seed);

afterEach(() => setVoiceEngine('kokoro'));

describe('Mithu\'s Hindi lines', () => {
  it.each(ALL)('%s is short Hindi the Hindi voice can say, and never an English voice', (_name, say) => {
    expect(sayLang(say)).toBe('hi');
    expect(hindiVoiceText(say)).not.toBeNull();
    expect(voiceText(say)).toBeNull();
    expect(sayWords(say).split(/\s+/).length).toBeLessThanOrEqual(6);
  });

  it('there are five different praises and five different cheers; the owner\'s three are among them', () => {
    expect(new Set(HINDI_PRAISE.map((say) => sayWords(say))).size).toBe(5);
    expect(new Set(MITHU_CHEERS.map((say) => sayWords(say))).size).toBe(5);
    expect(HINDI_PRAISE.map((say) => sayWords(say))).toEqual(expect.arrayContaining(['शाबाश!', 'बहुत अच्छे!']));
    expect(sayWords(HINDI_NOT_QUITE)).toBe('चलो, फिर से देखते हैं।');
  });

  it('no line is unkind about a miss, and none speaks to the child as a boy or as a girl', () => {
    for (const [, say] of ALL) {
      const text = sayWords(say);
      // Whole words: wrong, no, bad, lost, quickly.
      const unkind = ['गलत', 'ग़लत', 'नहीं', 'बुरा', 'हार', 'हारे', 'जल्दी'];
      for (const word of text.split(/[\s,।?!]+/)) expect(unkind, text).not.toContain(word);
      expect(text).not.toMatch(/(ते|ती) हो|ोगे|ोगी/);
    }
  });

  it('the English lines are what they were: Mithu\'s own English lines, the praise and the fixed lines hold no Hindi', () => {
    for (const lines of Object.values(LINES.mithu)) for (const line of lines) expect(sayLang(line)).toBe('en');
    for (const each of PRAISE) expect(sayLang(each.say)).toBe('en');
    for (const line of Object.values(FIXED)) expect(sayLang([...line])).toBe('en');
  });
});

describe('where they are said', () => {
  it('a Hindi question is told from any other by its prompt', () => {
    expect(isHindiQuestion(hindi(1))).toBe(true);
    expect(isHindiQuestion(english(1))).toBe(false);
  });

  it('a right answer in Hindi is praised in Hindi, by Mithu, before and after the voice switch', () => {
    const usual = new Set(HINDI_PRAISE.map((say) => JSON.stringify(say)));
    for (const engine of ['kokoro', 'piper'] as const) {
      setVoiceEngine(engine);
      for (let seed = 1; seed <= 200; seed += 1) {
        for (let before = 0; before < FRIEND_PRAISE_AFTER; before += 1) {
          const praise = praiseFor(hindi(seed), before, 'mithu', { index: null });
          expect(usual.has(JSON.stringify(praise.say))).toBe(true);
          expect(praise.who).toBe('mithu');
        }
      }
    }
  });

  it('later in a sitting, about one time in three it is one of Mithu\'s own cheers; the same question always gets the same words', () => {
    const cheers = new Set(MITHU_CHEERS.map((say) => JSON.stringify(say)));
    const usual = new Set(HINDI_PRAISE.map((say) => JSON.stringify(say)));
    let own = 0;
    for (let seed = 1; seed <= 600; seed += 1) {
      const praise = praiseFor(hindi(seed), 5, 'mithu', { index: null });
      const again = praiseFor(hindi(seed), 5, 'mithu', { index: null });
      expect(again.say).toEqual(praise.say);
      const text = JSON.stringify(praise.say);
      expect(cheers.has(text) || usual.has(text)).toBe(true);
      expect(sayLang(praise.say)).toBe('hi');
      if (cheers.has(text)) own += 1;
    }
    expect(own).toBeGreaterThan(150);
    expect(own).toBeLessThan(250);
  });

  it('Mithu never says the same cheer twice running, and every cheer gets its turn', () => {
    const rng = makeRng(11);
    const heard = new Set<number>();
    let last: number | null = null;
    for (let i = 0; i < 200; i += 1) {
      const picked = pickMithuCheer(last, rng);
      expect(picked.index).not.toBe(last);
      expect(picked.say).toBe(MITHU_CHEERS[picked.index]);
      heard.add(picked.index);
      last = picked.index;
    }
    expect(heard.size).toBe(MITHU_CHEERS.length);
  });

  it('a question of another subject is praised in English, exactly as before', () => {
    const generic = new Set(PRAISE.map((each) => JSON.stringify(each.say)));
    for (let seed = 1; seed <= 100; seed += 1) {
      const praise = praiseFor(english(seed), 0, 'pip', { index: null });
      expect(generic.has(JSON.stringify(praise.say))).toBe(true);
      expect(praise.who).toBe('sprout');
      expect(sayLang(praise.say)).toBe('en');
    }
  });

  it('after a miss a Hindi question opens in Hindi, one language and one voice; an English one says "Not quite."', () => {
    for (let seed = 1; seed <= 50; seed += 1) {
      const opening = openingWords(hindi(seed));
      expect(opening.slice(0, 1)).toEqual(HINDI_NOT_QUITE);
      expect(sayLang(opening)).toBe('hi');
      for (const piece of voicePieces(opening)) expect(hindiVoiceText(piece)).not.toBeNull();
      expect(openingWords(english(seed))[0]).toBe('Not quite.');
    }
  });

  it('a hint on a Hindi question is said in Hindi from its first word; on an English one it opens as before', async () => {
    const said: Say[] = [];
    const first = render(<HintPanel question={hindi(3)} who="mithu" onClose={() => undefined} onSpeak={(say) => said.push(say)} />);
    await waitFor(() => expect(said.length).toBeGreaterThan(0));
    expect(said[0]?.slice(0, 1)).toEqual(HINDI_HINT_NUDGE);
    expect(sayLang(said[0] ?? [])).toBe('hi');
    first.unmount();
    said.length = 0;
    render(<HintPanel question={english(3)} who="pip" onClose={() => undefined} onSpeak={(say) => said.push(say)} />);
    await waitFor(() => expect(said.length).toBeGreaterThan(0));
    expect(said[0]?.[0]).toBe(FIXED.hintNudge[0] === said[0]?.[0] ? FIXED.hintNudge[0] : FIXED.hintExample[0]);
    expect(sayLang(said[0] ?? [])).toBe('en');
  });
});
