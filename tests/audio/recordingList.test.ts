import { describe, expect, it } from 'vitest';
import { HINDI_HINT_EXAMPLE, HINDI_HINT_NUDGE, HINDI_NOT_QUITE, HINDI_PRAISE, MITHU_CHEERS } from '../../src/audio/hindiLines';
import { RECORDING_LIST, RECORDING_SESSIONS, SESSION_SIZE, aksharaKey, letterKey, lineKey, nextSession, recordedCount, recordingItem, wordKey } from '../../src/audio/recordingList';
import { hindiWords } from '../../src/engine/lang';
import { CONTRASTS } from '../../src/content/data/hindi/contrasts';
import { saySounds } from '../../src/content/data/hindi/say';
import { HINDI_WORDS } from '../../src/content/data/hindi/words';
import { CONSONANTS, FIRST_SET, NUKTA, SPECIAL_CONJUNCTS, aksharas, canonical, withMatra } from '../../src/hindi/text';

// What a parent records (plan section 22): the letter sounds, the first-set aksharas, the hard pairs and the
// level 1 and 2 words, each under a key that never changes, most useful first, in sittings of about 20.

const keys = RECORDING_LIST.map((item) => item.key);
const of = (kind: string) => RECORDING_LIST.filter((item) => item.kind === kind);
const firstConsonants = FIRST_SET.filter((unit) => CONSONANTS.includes(unit));

describe('the recording list', () => {
  it('names each thing once, by a key in canonical spelling', () => {
    expect(new Set(keys).size).toBe(keys.length);
    for (const item of RECORDING_LIST) {
      expect(item.key).toBe(item.kind === 'line' ? lineKey(item.hi) : `hi:${item.kind}:${canonical(item.hi)}`);
      expect(item.key, item.key).toMatch(/^hi:(letter|akshara|word|line):[\u0900-\u097F ]+$/);
      expect(recordingItem(item.key)).toBe(item);
    }
  });

  it('holds the counts the plan asks for', () => {
    // 33 consonants, 11 vowels with the two marks said after them, four joined letters and four dotted ones.
    expect(of('letter')).toHaveLength(33 + 13 + 4 + 4);
    expect(of('akshara')).toHaveLength(7);
    const words = new Set([...HINDI_WORDS.filter((word) => word.level <= 2).map((word) => canonical(word.hi)), ...CONTRASTS.flatMap((pair) => [canonical(pair.a.hi), canonical(pair.b.hi)])]);
    expect(of('word')).toHaveLength(words.size);
    expect(HINDI_WORDS.filter((word) => word.level <= 2).length).toBeGreaterThan(240);
    const mithu = HINDI_PRAISE.length + MITHU_CHEERS.length + 3;
    expect(of('line')).toHaveLength(mithu);
    expect(RECORDING_LIST).toHaveLength(54 + 7 + words.size + mithu);
    // The keys are stable: a recording made today is found tomorrow. These must never change.
    expect(keys.slice(0, 3)).toEqual(['hi:letter:क', 'hi:letter:ब', 'hi:letter:स']);
    expect(keys).toContain('hi:akshara:का');
    expect(keys).toContain('hi:word:पानी');
    expect(keys).toContain(`hi:letter:ड${NUKTA}`);
    expect(letterKey('क')).toBe('hi:letter:क');
    expect(aksharaKey('का')).toBe('hi:akshara:का');
    expect(wordKey('पानी')).toBe('hi:word:पानी');
  });

  it('has every consonant, every special joined letter, and every level 1 and 2 word and both words of every pair', () => {
    for (const letter of CONSONANTS) expect(keys).toContain(letterKey(letter));
    for (const letter of SPECIAL_CONJUNCTS) expect(keys).toContain(letterKey(letter));
    for (const base of ['ड', 'ढ', 'ज', 'फ']) expect(keys).toContain(letterKey(base + NUKTA));
    for (const letter of firstConsonants) expect(keys).toContain(aksharaKey(withMatra(letter, FIRST_SET[FIRST_SET.length - 1] ?? '')));
    for (const word of HINDI_WORDS.filter((each) => each.level <= 2)) expect(keys).toContain(wordKey(word.hi));
    for (const pair of CONTRASTS) {
      expect(keys).toContain(wordKey(pair.a.hi));
      expect(keys).toContain(wordKey(pair.b.hi));
    }
    // Nothing above level 2 is asked for unless it is one of a hard pair.
    const pairWords = new Set(CONTRASTS.flatMap((pair) => [wordKey(pair.a.hi), wordKey(pair.b.hi)]));
    for (const word of HINDI_WORDS.filter((each) => each.level > 2)) if (!pairWords.has(wordKey(word.hi))) expect(keys).not.toContain(wordKey(word.hi));
  });

  it('shows each one with how it is said and what it means, for the grown-up', () => {
    for (const item of RECORDING_LIST) {
      expect(item.say.trim(), item.key).not.toBe('');
      expect(item.en.trim(), item.key).not.toBe('');
      expect(item.group.trim(), item.key).not.toBe('');
      expect(/[\u0900-\u097F]/.test(item.say), item.key).toBe(false);
    }
    // A letter is said as a teacher says it: its sound with a short "a". A first-set akshara has the long one.
    expect(recordingItem(letterKey('क'))?.say).toBe('ka');
    expect(recordingItem(letterKey('ख'))?.say).toBe('kha');
    expect(recordingItem(letterKey('ट'))?.say).toBe('Ta');
    expect(recordingItem(aksharaKey('का'))?.say).toBe('kaa');
    for (const item of of('letter').filter((each) => CONSONANTS.includes(each.hi))) expect(item.say, item.hi).toMatch(/^[A-Za-z]+a$/);
    // A letter or an akshara is one akshara on screen; a word's say is in the scheme of say.ts.
    for (const item of [...of('letter'), ...of('akshara')]) expect(aksharas(item.hi), item.hi).toHaveLength(1);
    for (const item of of('word')) expect(() => saySounds(item.say), item.key).not.toThrow();
  });

  it('ends with every one of Mithu’s Hindi lines, by its words, with how it is said and what it means', () => {
    const lines = [...HINDI_PRAISE, ...MITHU_CHEERS, HINDI_NOT_QUITE, HINDI_HINT_NUDGE, HINDI_HINT_EXAMPLE].map((say) => hindiWords(say));
    expect(RECORDING_LIST.slice(-lines.length).map((item) => item.hi)).toEqual(lines);
    expect(lineKey('वाह! सही जवाब।')).toBe('hi:line:वाह सही जवाब');
    for (const item of of('line')) {
      expect(item.group).toBe("Mithu's lines");
      for (const word of item.say.split(' ')) expect(() => saySounds(word), item.key).not.toThrow();
    }
  });

  it('puts the most useful first: the first letters, level 1 words theme by theme, the pairs, then the rest', () => {
    const at = (key: string): number => keys.indexOf(key);
    const first = RECORDING_LIST.slice(0, 14);
    expect(first.slice(0, 7).map((item) => item.hi)).toEqual(firstConsonants);
    expect(first.slice(7).every((item) => item.kind === 'akshara')).toBe(true);
    const level1 = HINDI_WORDS.filter((word) => word.level === 1);
    const level2 = HINDI_WORDS.filter((word) => word.level === 2);
    const lastLevel1 = Math.max(...level1.map((word) => at(wordKey(word.hi))));
    expect(lastLevel1).toBe(14 + new Set(level1.map((word) => wordKey(word.hi))).size - 1);
    // Level 1 words of one theme sit together.
    const themes = RECORDING_LIST.slice(14, lastLevel1 + 1).map((item) => item.group);
    expect(themes.filter((group, i) => group !== themes[i - 1])).toHaveLength(new Set(themes).size);
    // Every pair word not already listed comes next, before any level 2 word and any other letter.
    const laterPairs = CONTRASTS.flatMap((pair) => [pair.a, pair.b]).map((side) => at(wordKey(side.hi))).filter((place) => place > lastLevel1);
    const pairKeys = new Set(CONTRASTS.flatMap((pair) => [wordKey(pair.a.hi), wordKey(pair.b.hi)]));
    const firstLevel2 = Math.min(...level2.filter((word) => !pairKeys.has(wordKey(word.hi))).map((word) => at(wordKey(word.hi))));
    expect(Math.max(...laterPairs)).toBeLessThan(firstLevel2);
    const otherLetters = of('letter').filter((item) => !firstConsonants.includes(item.hi));
    expect(Math.min(...otherLetters.map((item) => at(item.key)))).toBeGreaterThan(Math.max(...level2.map((word) => at(wordKey(word.hi)))));
  });

  it('is cut into sittings of about 20, in order, nothing left out', () => {
    expect(RECORDING_SESSIONS.flatMap((session) => session.items)).toEqual([...RECORDING_LIST]);
    expect(RECORDING_SESSIONS.map((session) => session.id)).toEqual(RECORDING_SESSIONS.map((_, i) => i + 1));
    for (const session of RECORDING_SESSIONS.slice(0, -1)) expect(session.items).toHaveLength(SESSION_SIZE);
    for (const session of RECORDING_SESSIONS) {
      expect(session.items.length).toBeGreaterThan(0);
      expect(session.title).not.toBe('');
    }
    expect(RECORDING_SESSIONS[0]?.title).toContain('First letters');
  });

  it('counts what is recorded and finds the sitting to carry on with', () => {
    expect(recordedCount(new Set())).toBe(0);
    expect(nextSession(new Set())?.id).toBe(1);
    const firstSitting = new Set(RECORDING_SESSIONS[0]?.items.map((item) => item.key));
    // A key that is not on the list (an old one) is not counted.
    expect(recordedCount(new Set([...firstSitting, 'hi:word:कुछ'.concat('नहीं')]))).toBe(SESSION_SIZE);
    expect(nextSession(firstSitting)?.id).toBe(2);
    expect(nextSession(new Map(keys.map((key) => [key, 'v1'])))?.id).toBe(1);
  });
});
