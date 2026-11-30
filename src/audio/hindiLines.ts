import { hi, sayLang } from '../engine/lang';
import type { Rng } from '../engine/rng';
import type { Question, Say } from '../engine/types';

// What Mithu says inside Hindi, in Hindi (plan section 22: "Mithu, a parrot, is Hindi's friend and says everything
// inside Hindi"). These stand beside the English lines (PRAISE in say.ts, LINES in lines.ts, Mithu's English lines in
// cast/lines.ts), which stay as they are so the English voices can record every one of theirs; a Hindi line is a
// { lang: 'hi' } part, goes to the Hindi voice only, and is never in the lists made for the English voices.
// Used wherever the words belong to a Hindi question: its praise, its "not quite" and the opening words of its hint.
// No line speaks of a miss as a loss, and none speaks to the child as a boy or as a girl.

// Whether a question is Hindi's: its prompt is said in Hindi.
export function isHindiQuestion(question: Pick<Question, 'prompt'>): boolean {
  const speak = question.prompt?.speak;
  return Array.isArray(speak) && speak.length > 0 && sayLang(speak) === 'hi';
}

// The usual praise for a right answer.
export const HINDI_PRAISE: readonly Say[] = [[hi('शाबाश!')], [hi('बहुत अच्छे!')], [hi('बिलकुल सही!')], [hi('बहुत बढ़िया!')], [hi('वाह! सही जवाब।')]];

// Mithu's own cheers, said now and then in place of the usual praise.
export const MITHU_CHEERS: readonly Say[] = [[hi('वाह! तुमने ठीक सुना।')], [hi('शाबाश! यही है।')], [hi('तुम्हारे कान बहुत तेज़ हैं!')], [hi('बहुत अच्छे! ऐसे ही सुनते रहो।')], [hi('वाह! मज़ा आ गया।')]];

// After a miss, before the explanation is read: gentle, never a telling-off.
export const HINDI_NOT_QUITE: Say = [hi('चलो, फिर से देखते हैं।')]; // "Come, let us look again." The explanation follows; the child does not retry that question.

// The opening words of a hint: before the nudge, and before the worked example.
export const HINDI_HINT_NUDGE: Say = [hi('यह सुनो।')]; // "Listen to this."
export const HINDI_HINT_EXAMPLE: Say = [hi('ऐसा ही एक और देखो।')]; // "Look at another one just like it."

// One of Mithu's cheers, never the one it said last time. `lastIndex` is the `index` this gave before, or null.
export function pickMithuCheer(lastIndex: number | null, rng: Rng): { index: number; say: Say } {
  const others = MITHU_CHEERS.map((_, index) => index).filter((index) => index !== lastIndex);
  const index = rng.pick(others);
  return { index, say: MITHU_CHEERS[index] as Say };
}
