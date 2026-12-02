// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { hindiAhead, workerReadsHindi } from '../../scripts/hindi-ahead';
import { HINDI_NOT_QUITE, HINDI_PRAISE, MITHU_CHEERS } from '../../src/audio/hindiLines';
import { hindiWords } from '../../src/engine/lang';
import { HINDI_VOICE_ID, hindiKey } from '../../worker/voice';

// scripts/hindi-ahead.ts lists every Hindi sentence to make ahead in Mithu's voice (plan section 22). Each must be
// kept under the key the Worker looks up, and the lines heard most come first.

describe('the list of Hindi sentences to make ahead', () => {
  it('keys each sentence as the Worker does, once, with Mithu’s own lines first and the ear track before the letters', async () => {
    const ahead = await hindiAhead({ seeds: 2 });
    expect(ahead.refused).toEqual([]);
    expect(new Set(ahead.lines.map((line) => line.key)).size).toBe(ahead.lines.length);
    for (const line of ahead.lines.filter((_, i) => i % 37 === 0)) {
      expect(line.key).toBe(await hindiKey(line.sentence));
      expect(line.key.startsWith(`${HINDI_VOICE_ID}/`)).toBe(true);
    }
    const groups = ahead.lines.map((line) => line.group);
    expect([...groups].sort((a, b) => a - b)).toEqual(groups);
    const mithu = [...HINDI_PRAISE, ...MITHU_CHEERS, HINDI_NOT_QUITE].map((say) => hindiWords(say));
    for (const sentence of mithu) expect(ahead.lines.filter((line) => line.group === 1).map((line) => line.sentence)).toContain(sentence);
    const sentences = new Set(ahead.lines.map((line) => line.sentence));
    expect(sentences.has('बिल्ली कहाँ है?')).toBe(true);
    expect(ahead.lines.some((line) => line.group === 2 && line.what.startsWith('H-1E'))).toBe(true);
    expect(ahead.lines.some((line) => line.group === 3 && line.what.startsWith('H-2L'))).toBe(true);
    expect(ahead.lines.some((line) => line.group === 5 && line.what.startsWith('recording '))).toBe(true);
    // A lone letter or akshara is left to the family's recording or the device's voice.
    expect(ahead.lone).toEqual(expect.arrayContaining(['क', 'अ', 'का']));
    // A word of one akshara is still made.
    for (const word of ['दो', 'है', 'क्या']) expect(ahead.lone).not.toContain(word);
    for (const line of ahead.lines) expect(ahead.lone).not.toContain(line.sentence);
  });

  it('reads a sentence exactly as the Worker does, and refuses what it refuses', async () => {
    expect(await workerReadsHindi('  बिल्ली कहाँ है?  ')).toEqual({ sentence: 'बिल्ली कहाँ है?', key: await hindiKey('बिल्ली कहाँ है?') });
    expect(await workerReadsHindi('billi')).toBeNull();
  });
});
