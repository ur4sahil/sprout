import { aksharas } from '../hindi/text';
import type { Say, SayPart } from './types';

// The language of spoken text (plan section 22). English is plain Say parts, as ever. Hindi is the typed part
// { lang: 'hi', text }, written in Devanagari, so it can never be handed to an English voice by mistake.

export type Lang = 'en' | 'hi';
export type HindiPart = Extract<SayPart, { lang: 'hi' }>;

const DEVANAGARI = /[\u0900-\u097F]/;
// What a Hindi part may hold: Devanagari, the joiners that shape a conjunct, spaces, and the stops a sentence ends on.
const HINDI_TEXT = /^[\u0900-\u097F\u200C\u200D ,.!?-]+$/;

export function hasDevanagari(text: string): boolean {
  return DEVANAGARI.test(text);
}

// Whether text is Hindi a voice can be given: Devanagari and plain stops only, with at least one letter.
export function isHindiText(text: string): boolean {
  return HINDI_TEXT.test(text) && DEVANAGARI.test(text);
}

export function isHindiPart(part: SayPart): part is HindiPart {
  return typeof part === 'object' && 'lang' in part;
}

// A Hindi part: hi('बिल्ली कहाँ है?').
export function hi(text: string): HindiPart {
  return { lang: 'hi', text };
}

export function partLang(part: SayPart): Lang {
  return isHindiPart(part) ? 'hi' : 'en';
}

// The language a whole Say is in, or 'mixed' when it holds both ("Not quite." before a Hindi step).
export function sayLang(say: Say): Lang | 'mixed' {
  const hindi = say.filter(isHindiPart).length;
  return hindi === 0 ? 'en' : hindi === say.length ? 'hi' : 'mixed';
}

// A Say cut into runs of one language each, in order. English with no Hindi in it comes back as the one run it is.
export function langRuns(say: Say): { lang: Lang; say: Say }[] {
  const runs: { lang: Lang; say: Say }[] = [];
  for (const part of say) {
    const lang = partLang(part);
    const last = runs[runs.length - 1];
    if (last && last.lang === lang) last.say.push(part);
    else runs.push({ lang, say: [part] });
  }
  return runs;
}

// The words of a Hindi Say as one string, as a Hindi voice is given them.
export function hindiWords(say: Say): string {
  return say
    .filter(isHindiPart)
    .map((part) => part.text.trim())
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Whether a line of text shows a Hindi target (a listen question's word, a hint's giveaway), in one normal spelling.
// A word is looked for anywhere in the line, because Hindi words take endings. A single letter or akshara (क, का)
// is looked for only as a word standing on its own: every sentence holds letters, and that shows nothing.
export function showsHindi(text: string, target: string): boolean {
  const wanted = target.normalize('NFC').trim();
  if (wanted.length === 0) return false;
  const line = text.normalize('NFC');
  if (aksharas(wanted).length > 1) return line.includes(wanted);
  return line.split(/[^\u0900-\u0963\u0966-\u097F\u200C\u200D]+/).includes(wanted);
}
