// Lists every Hindi sentence worth making ahead of time in Mithu's voice (plan section 22: the owner chose
// Chatterbox for Hindi on Dec 1, 2026; it is far too slow to make a sentence while a child waits, so every sentence
// is made ahead on the home Mac and kept in the voice bucket, and the Worker only serves what is kept).
// Run: npx tsx scripts/hindi-ahead.ts <out.tsv>
//
// One line per sentence, key<TAB>sentence<TAB>where, once for each key, in the order the owner chose (Dec 1, 2026),
// most heard first, so a run that is stopped part way has made what children hear most:
//   1. Mithu's Hindi lines (praise, cheers, "not quite", the hint's opening words)
//   2. the ear track's questions: the question, the miss and its steps, the tapped pictures, the hint and its worked
//      example, at every level, seed by seed (seed 1 of every skill and level, then seed 2...), then the check-in's
//   3. the letters track's questions, the same way
//   4. lessons, their turns and worked examples
//   5. the daily phrases, every word of the word list (Say it with Mithu, tapped pictures) and the recording list
//      (its words: "Hear the computer voice" on the recording page)
// A letter said on its own (one of the recording list's letters or aksharas: क, अ, का, क्ष) is never listed (`lone`):
// the family's recording or the device's own voice says it. A word of one akshara (दो, है, क्या) is listed as usual.
// Seeds 1 to 1,500: the list stops growing there (2,309 sentences at 50 seeds, 2,840 at 600, 2,881 at 1,500).
// `sentence` is the text exactly as the Worker reads it and `key` the file the Worker looks up for it (hindiKey), both
// found by running the Worker's own POST /api/voice route with a store and a voice machine that only listen.
// Each thing is cut into the pieces the app sends, as `warm` does (voicePieces: each Hindi part is its own piece);
// English pieces are left out (Sprout's recordings, listed by scripts/voice-ahead.ts).
import { writeFileSync } from 'node:fs';
import { register } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Question, Say, Visual } from '../src/engine/types';
import type { PiperMaker, VoiceStore } from '../worker/voice';
import { piperVoice } from '../worker/voice';
import { VITE_STAND_INS } from './voice-ahead';

export const HINDI_GROUPS = [1, 2, 3, 4, 5] as const;
export type HindiGroup = (typeof HINDI_GROUPS)[number];
export const HINDI_GROUP_NAMES: Record<HindiGroup, string> = {
  1: "Mithu's Hindi lines",
  2: 'ear questions, misses, hints and the check-in',
  3: 'letters questions, misses, hints and the check-in',
  4: 'lessons and worked examples',
  5: 'daily phrases, words and the recording list',
};
const SEEDS = 1500;
const STOPS = /[\s,.!?।-]/g;

export interface HindiLine {
  key: string;
  sentence: string;
  group: HindiGroup;
  what: string;
}

export interface HindiAhead {
  lines: HindiLine[];
  refused: string[]; // Hindi the app or the Worker will not send: the device's own voice says it
  lone: string[]; // a letter said on its own, not made: the family's recording or the device's voice says it
  questions: number;
}

// What the Worker makes of a Hindi request: the sentence it reads and the key it looks up, or null when it refuses.
export async function workerReadsHindi(text: string): Promise<{ sentence: string; key: string } | null> {
  const heard: { sentence?: string; key?: string } = {};
  const store: VoiceStore = {
    get: async (key) => {
      heard.key = key;
      return null;
    },
    put: async () => undefined,
    getJson: async () => null,
    putJson: async () => undefined,
  };
  const maker: PiperMaker = {
    make: async (sentence) => {
      heard.sentence = sentence;
      return null;
    },
  };
  const request = new Request('https://sprout.invalid/api/voice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, who: 'mithu', lang: 'hi' }) });
  const reply = await piperVoice(store, null, request, () => undefined, maker);
  if (reply.status === 400) return null;
  if (heard.sentence === undefined || heard.key === undefined) throw new Error(`The Worker answered ${reply.status} for: ${text}`);
  return { sentence: heard.sentence, key: heard.key };
}

export async function hindiAhead(options: { seeds?: number } = {}): Promise<HindiAhead> {
  const seeds = options.seeds ?? SEEDS;
  const { setVoiceEngine, resetVoiceEngine } = await import('../src/audio/engine');
  const { hindiVoiceText, pieceLang, voicePieces } = await import('../src/audio/voice');
  const { sayWords } = await import('../src/audio/say');
  const { openingWords, spokenSteps } = await import('../src/audio/stepSay');
  const { HINDI_HINT_EXAMPLE, HINDI_HINT_NUDGE, HINDI_NOT_QUITE, HINDI_PRAISE, MITHU_CHEERS } = await import('../src/audio/hindiLines');
  const { RECORDING_LIST } = await import('../src/audio/recordingList');
  const { exampleFor, nudgeFor } = await import('../src/app/hints');
  const { diagnosticLadders } = await import('../src/app/checkIn');
  const { CATALOGUE } = await import('../src/content/catalogue');
  const { exampleQuestion, generateQuestion, generatorFor } = await import('../src/content/registry');
  const { HINDI_PHRASES } = await import('../src/content/data/hindi/phrases');
  const { HINDI_WORDS } = await import('../src/content/data/hindi/words');
  const { diagnosticLevel } = await import('../src/engine/diagnostic');
  const { hi } = await import('../src/engine/lang');
  const { speakable } = await import('../src/items/itemProps');
  const { allLessons, lessonSays, teachingFor } = await import('../src/lessons');
  const { canonical } = await import('../src/hindi/text');
  const letters = new Set(RECORDING_LIST.filter((item) => item.kind === 'letter' || item.kind === 'akshara').map((item) => canonical(item.hi)));

  setVoiceEngine('piper');
  try {
    const pending: { group: HindiGroup; what: string; text: string }[] = [];
    const queued = new Set<string>();
    const refused = new Set<string>();
    const lone = new Set<string>();
    const sends = (group: HindiGroup, what: string, words: Say): void => {
      for (const piece of voicePieces(words, 'normal')) {
        if (pieceLang(piece) !== 'hi') continue;
        const text = hindiVoiceText(piece);
        if (text === null) {
          refused.add(sayWords(piece));
          continue;
        }
        if (queued.has(text)) continue;
        queued.add(text);
        // A letter said on its own (क, अ, का, क्ष) is not made: Chatterbox cannot say one cleanly (in the trial it
        // rambled, or said आ for अ and "इड" for इ). The family's own recording says it, else the device's voice.
        if (letters.has(canonical(text.replace(STOPS, '')))) {
          lone.add(text);
          continue;
        }
        pending.push({ group, what, text });
      }
    };
    const tapped = (question: Question): Say[] => {
      const pictures: readonly Visual[] =
        question.type === 'choice' || question.type === 'multiSelect' || question.type === 'dragWord'
          ? question.options
          : question.type === 'order' || question.type === 'sort'
            ? question.items
            : question.type === 'match'
              ? [...question.left, ...question.right]
              : [];
      return pictures.map((picture) => speakable(question, picture.speak)).filter((say): say is Say => say !== null);
    };
    const skills = CATALOGUE.filter((skill) => skill.subject === 'hindi' && !skill.retired);
    const skillIds = new Set(skills.map((skill) => skill.id));

    // ---- 1. Mithu's Hindi lines (usePractice.ts praiseFor, stepSay.ts openingWords, HintPanel.tsx) ----
    for (const say of [...HINDI_PRAISE, ...MITHU_CHEERS]) sends(1, 'praise', say);
    for (const say of [HINDI_NOT_QUITE, HINDI_HINT_NUDGE, HINDI_HINT_EXAMPLE]) sends(1, 'line', say);

    // ---- 2 and 3. Questions at every level, seed by seed, the miss, the hint and its example, and the check-in ----
    let questions = 0;
    const made = (skillId: string, level: number, seed: number): Question | null => {
      try {
        return generateQuestion(skillId, level, seed);
      } catch {
        return null;
      }
    };
    for (const [group, track] of [[2, 'ear'], [3, 'letters']] as const) {
      const ofTrack = skills.filter((skill) => skill.hindi?.track === track);
      for (let seed = 1; seed <= seeds; seed += 1) {
        for (const skill of ofTrack) {
          for (let level = 1; level <= skill.maxLevel; level += 1) {
            const question = made(skill.id, level, seed);
            if (!question) continue;
            questions += 1;
            const tag = `${skill.id} level ${level}`;
            sends(group, `${tag}, question`, question.prompt.speak);
            sends(group, `${tag}, not quite`, openingWords(question));
            for (const step of spokenSteps(question)) if (step) sends(group, `${tag}, step`, step);
            for (const words of tapped(question)) sends(group, `${tag}, tapped`, words);
            const nudge = nudgeFor(question);
            if (nudge?.say) sends(group, `${tag}, hint`, [...HINDI_HINT_NUDGE, ...nudge.say]);
            const example = exampleFor(question);
            if (example) {
              sends(group, `${tag}, hint example`, [...HINDI_HINT_EXAMPLE, ...example.prompt.speak, ...(spokenSteps(example)[0] ?? [])]);
              for (const step of spokenSteps(example)) if (step) sends(group, `${tag}, hint example step`, step);
            }
          }
        }
      }
      for (const ladder of diagnosticLadders('hindi')) {
        for (const each of ladder.skills) {
          if (!ofTrack.some((skill) => skill.id === each.id)) continue;
          for (let seed = 1; seed <= seeds; seed += 1) {
            const question = made(each.id, diagnosticLevel(each), seed);
            if (!question) continue;
            sends(group, `check-in ${each.id}`, question.prompt.speak);
            for (const words of tapped(question)) sends(group, `check-in ${each.id}, tapped`, words);
          }
        }
      }
    }

    // ---- 4. Lessons (LessonPlayer.tsx, useTeach.ts), the old four beats and the worked example ----
    for (const [name, skillId, make] of allLessons()) {
      if (!skillIds.has(skillId)) continue;
      const lesson = make();
      for (const words of lessonSays(lesson)) sends(4, `${name} lesson`, words);
      for (const part of lesson.parts) {
        if (part.kind !== 'turn') continue;
        sends(4, `${name} turn`, part.turn.question.prompt.speak);
        for (const words of tapped(part.turn.question)) sends(4, `${name} turn, tapped`, words);
      }
    }
    for (const skill of skills) {
      if (teachingFor(skill.id) === null) {
        for (const beat of generatorFor(skill.id).lesson()) {
          sends(4, `${skill.id} beat`, beat.speak);
          if (beat.reveal) sends(4, `${skill.id} beat, answer`, beat.reveal.speak);
        }
      }
      const example = exampleQuestion(skill.id);
      sends(4, `${skill.id} example`, example.prompt.speak);
      sends(4, `${skill.id} example, answer`, example.explanation.speak);
    }

    // ---- 5. Daily phrases (DailyPhrase.tsx), words (SayIt.tsx, tapped pictures), the recording list ----
    for (const phrase of HINDI_PHRASES) {
      sends(5, `phrase ${phrase.id}`, [hi(phrase.hi)]);
      if (phrase.girl) sends(5, `phrase ${phrase.id}, girl`, [hi(phrase.girl.hi)]);
    }
    for (const word of HINDI_WORDS) sends(5, `word ${word.id}`, [hi(word.hi)]);
    for (const item of RECORDING_LIST) sends(5, `recording ${item.key}`, [hi(item.hi)]);

    const lines: HindiLine[] = [];
    const keys = new Set<string>();
    for (const each of pending) {
      const read = await workerReadsHindi(each.text);
      if (read === null) {
        refused.add(each.text);
        continue;
      }
      if (keys.has(read.key)) continue;
      keys.add(read.key);
      lines.push({ key: read.key, sentence: read.sentence, group: each.group, what: each.what });
    }
    return { lines, refused: [...refused], lone: [...lone], questions };
  } finally {
    resetVoiceEngine();
  }
}

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error('Usage: npx tsx scripts/hindi-ahead.ts <out.tsv>');
  register(`data:text/javascript,${encodeURIComponent(VITE_STAND_INS)}`);
  const ahead = await hindiAhead();
  writeFileSync(out, ahead.lines.map((line) => `${line.key}\t${line.sentence}\t${line.what}\n`).join(''));
  console.log(`${ahead.lines.length} Hindi sentences written to ${out} (${ahead.questions} questions made)`);
  for (const group of HINDI_GROUPS) console.log(`  ${group}. ${HINDI_GROUP_NAMES[group]}: ${ahead.lines.filter((line) => line.group === group).length}`);
  const chars = ahead.lines.reduce((sum, line) => sum + [...line.sentence].length, 0);
  console.log(`  ${chars} characters in all`);
  console.log(`Lone letters and aksharas left to the family's recordings or the device voice: ${ahead.lone.length}`);
  console.log(`Not sent (the device voice says it): ${ahead.refused.length}`);
  for (const words of ahead.refused.slice(0, 10)) console.log(`  e.g. ${words}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
