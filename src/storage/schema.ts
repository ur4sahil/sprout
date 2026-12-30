import { z } from 'zod';

// Every stored record (plan section 4). Types are inferred from the schemas.
// A field added after version 1 always gets a default, so old records still load.

export const gradeSchema = z.enum(['PK', 'K', '1', '2', '3', '4', '5']);
export type Grade = z.infer<typeof gradeSchema>;

export const itemTypeSchema = z.enum(['choice', 'multiSelect', 'tapCount', 'numberPad', 'order', 'sort', 'match', 'tiles', 'numberLineTap', 'setClock', 'buildBar', 'columnSum', 'dragWord', 'fillShape', 'aksharaTiles', 'matraBuilder', 'trace']);
export const kindSchema = z.enum(['practice', 'review', 'diagnostic']);
const levelSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
const iso = z.string().min(1);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const childSettingsSchema = z.object({
  gentleScoring: z.boolean(), // default true for PK and K, false above
  sessionLength: z.number().int().min(1).max(50), // questions per session: PK 6, K 8, 1+ 10
  speechRate: z.number().min(0.55).max(1.2), // default 0.85. The five steps are in src/audio/speeds.ts (0.6 to 1.15); the range is a little wider, and older records (0.7 to 1.1) still load
  autoSpeak: z.boolean(), // default true for PK, K, 1
  showTimer: z.boolean(), // default false. The only clock a child can ever see
  dailyGoalQuestions: z.number().int().min(1).max(200), // no longer read: the goal is today's plan added up (Nov 18, 2026)
  allowVideos: z.boolean(), // default true
  dailyMinutes: z.number().int().min(0).max(600), // 0 means no limit
  preReader: z.boolean(), // default true for PK and K
  // Minutes a parent added through the gate on one local day, on top of dailyMinutes.
  extraMinutes: z.object({ day: z.string(), minutes: z.number().int().min(0).max(600) }).default({ day: '', minutes: 0 }),
  // Fast-facts sets a parent opened before the child's grade reaches them (plan section 15.5).
  factSets: z.array(z.string()).default([]),
  // Today's plan (plan section 18): the subjects with a Practice part each day (one skill each), and whether to add
  // something new and the Mixed bag.
  // 'hindi' is in the list only while Hindi is on for the child: turning Hindi on adds it and turning it off takes it
  // out (withHindi), and nothing else about a saved list changes.
  planPractice: z.array(z.enum(['math', 'ela', 'reasoning', 'hindi'])).default(['math', 'ela', 'reasoning']),
  planNew: z.boolean().default(true),
  planMixed: z.boolean().default(true),
  // How the app feels (plan section 19). Calm mode: movement becomes short fades. The world: where its look comes from.
  calm: z.boolean().default(false),
  world: z.enum(['garden']).default('garden'),
  // What the child's home shows: the garden, or the plain list of today's plan (kept in case the garden misbehaves on a device).
  homeView: z.enum(['garden', 'list']).default('garden'),
  // Soft music under the garden and practice (docs/GAME_FEEL.md, phase 8). The mute switch silences it too.
  music: z.boolean().default(true),
  // Hindi, the fourth subject (plan section 22): on by default (the owner's choice, Nov 30, 2026); a grown-up can
  // turn it off for this child in Settings. With it off the child sees no trace of Hindi (offeredToChild in
  // engine/grades.ts).
  hindi: z.boolean().default(true),
});
export type ChildSettings = z.infer<typeof childSettingsSchema>;

export function defaultSettings(grade: Grade): ChildSettings {
  const young = grade === 'PK' || grade === 'K';
  return {
    gentleScoring: young,
    sessionLength: grade === 'PK' ? 6 : grade === 'K' ? 8 : 10,
    speechRate: 0.85,
    autoSpeak: young || grade === '1',
    showTimer: false,
    dailyGoalQuestions: 15,
    allowVideos: true,
    dailyMinutes: 0,
    preReader: young,
    extraMinutes: { day: '', minutes: 0 },
    factSets: [],
    planPractice: ['math', 'ela', 'reasoning', 'hindi'],
    planNew: true,
    planMixed: true,
    calm: false,
    world: 'garden',
    homeView: 'garden',
    music: true,
    hindi: true,
  };
}

// The settings with Hindi turned on or off (plan section 22): the switch, and today's plan gains or loses its
// "Hindi practice" part. Nothing else about the saved plan parts changes.
export function withHindi(settings: ChildSettings, on: boolean): ChildSettings {
  const others = settings.planPractice.filter((subject) => subject !== 'hindi');
  return { ...settings, hindi: on, planPractice: on ? [...others, 'hindi'] : others };
}

export const childSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(40),
  avatar: z.string().min(1), // one emoji
  grade: gradeSchema,
  settings: childSettingsSchema,
  resetAt: iso.nullable(), // rows for this child made before this time are dead
  // One snapshot of the topic levels a week (plan section 15.3), keyed by the week's Monday. A topic
  // the child has not tried is left out. The newest 26 weeks are kept.
  levelWeeks: z.array(z.object({ week: z.string(), at: iso, levels: z.record(z.string(), z.number()) })).default([]),
  // Stories the child has finished (docs/GAME_FEEL.md, phase 7): the episode's id, never its place in a list, and the
  // local day it was finished, which is what allows at most one new story a day.
  storiesRead: z.array(z.object({ episodeId: z.string().min(1), day: z.string() })).default([]),
  // Stickers the child has pressed into the sticker book: award ids.
  stickersPlaced: z.array(z.string().min(1)).default([]),
  // Hindi became on by default on Nov 30, 2026. A child saved before that is turned on once (app/hindiDefault.ts) and
  // this is then true; a child made since starts with it true. Once true it stays true on every device (mergeChild),
  // so after the one time only the Settings switch changes Hindi.
  hindiDefaulted: z.boolean().default(false),
  createdAt: iso,
  updatedAt: iso,
  deletedAt: iso.nullable(),
});
export type Child = z.infer<typeof childSchema>;

export const skillStateSchema = z.object({
  childId: z.string().min(1),
  skillId: z.string().min(1),
  score: z.number().int().min(0).max(100),
  bestScore: z.number().int().min(0).max(100), // highest score ever reached
  streak: z.number().int().min(0), // consecutive correct, resets on a miss
  attempts: z.number().int().min(0),
  correct: z.number().int().min(0),
  hintedRight: z.number().int().min(0).default(0), // right answers given after a hint (they count for half), and finished tracings: neither earns the fast track
  recent: z.array(z.boolean()).max(10), // last 10 results, newest last
  masteredAt: iso.nullable(),
  placedOut: z.boolean(), // set by the diagnostic
  reviewBox: z.number().int().min(0).max(4),
  reviewDueAt: iso.nullable(), // due once today's local day reaches this time's local day
  lastPracticedAt: iso.nullable(),
  updatedAt: iso,
});
export type SkillState = z.infer<typeof skillStateSchema>;

// One number fact for one child (plan section 15.5): 7 + 8 and 8 + 7 are two rows.
export const factStateSchema = z.object({
  childId: z.string().min(1),
  factId: z.string().min(1), // "7+8", "15-7", "6×7", "42÷6"
  answers: z.number().int().min(0),
  right: z.number().int().min(0),
  recent: z.array(z.object({ right: z.boolean(), ms: z.number().int().min(0) })).max(4), // newest last
  updatedAt: iso,
});
export type FactState = z.infer<typeof factStateSchema>;

export const attemptSchema = z.object({
  id: z.string().min(1),
  childId: z.string().min(1),
  skillId: z.string().min(1),
  sessionId: z.string().min(1),
  level: levelSchema, // the level actually asked
  seed: z.number().int().min(0), // the seed that produced the question shown
  itemType: itemTypeSchema,
  response: z.unknown(), // exactly what the child submitted
  contentVersion: z.number().int().min(1), // the skill's version when answered
  snapshot: z.object({ prompt: z.string(), correct: z.string(), given: z.string() }),
  correct: z.boolean(),
  hinted: z.boolean().default(false), // the child opened a hint on this question before answering
  ms: z.number().int().min(0).max(120_000), // question shown to answer submitted, capped
  scoreBefore: z.number().int().min(0).max(100),
  scoreAfter: z.number().int().min(0).max(100),
  kind: kindSchema,
  day, // local calendar date (for an answer marked on a printed sheet: the day the sheet was printed for)
  createdAt: iso,
  // Where the answer was given: in the app, or on a printed worksheet a grown-up marked (plan section 21, W3).
  source: z.enum(['app', 'paper']).default('app'),
});
export type Attempt = z.infer<typeof attemptSchema>;

export const sessionSchema = z.object({
  id: z.string().min(1),
  childId: z.string().min(1),
  kind: kindSchema,
  skillId: z.string().nullable(),
  startedAt: iso,
  endedAt: iso.nullable(),
  questions: z.number().int().min(0),
  correct: z.number().int().min(0),
  day, // local calendar date of startedAt
  mixed: z.boolean().default(false), // practice that was part of a Mixed bag (plan section 17)
});
export type Session = z.infer<typeof sessionSchema>;

// A printed worksheet (plan section 21, W2): everything needed to build the same sheet again, and once a grown-up
// has marked it, which numbered questions were wrong. An unmarked sheet counts for nothing.
export const sheetKindSchema = z.enum(['review', 'practice', 'new', 'mixed', 'custom']);
export type SheetKind = z.infer<typeof sheetKindSchema>;
export const sheetRequestSchema = z.object({
  skillIds: z.array(z.string()),
  count: z.number().int().min(0), // the Your turn questions on the whole sheet, when the sheet has no sections
  shift: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
  seed: z.number().int().min(0),
  grade: gradeSchema,
  // Today's plan on paper: one entry for each skill in plan order, with its exact Your turn count and its part.
  sections: z.array(z.object({ skillId: z.string().min(1), count: z.number().int().min(0), kind: sheetKindSchema, part: z.string().default('') })).optional(),
  // The level each skill was asked at when it was printed, so the sheet is the same whatever the scores are now.
  levels: z.record(z.string(), levelSchema).optional(),
  // Hindi letters skills (plan section 22, the listening gate): the words.ts ids the child had heard by ear when the
  // sheet was made, kept so the sheet is built the same again. Left out, nothing is held back.
  heard: z.array(z.string()).optional(),
  // Made on or after Dec 1, 2026: a question that shows what one already on the sheet shows (the same pictures in another
  // order) is left off while the level has others. Left out on sheets printed before, which are built as they were.
  distinct: z.boolean().optional(),
  // Made on or after Dec 4, 2026: in a section of a skill with a subject (a Hindi listening skill's word), a word is
  // not asked again until the others have had their turn. Left out on sheets printed before, which are built as they were.
  apart: z.boolean().optional(),
});
// Photo marking page by page (the owner's choices of Dec 4, 2026). Where the PDF last made of a sheet put its numbered
// questions: the sheet's own pages (the answer key's come after them) and each counted question's page.
export const pageLayoutSchema = z.object({
  sheetPages: z.number().int().min(1).max(500),
  questionPage: z.record(z.string(), z.number().int().min(1).max(500)), // question number → page
});
export type PageLayout = z.infer<typeof pageLayoutSchema>;

// One photo sent for marking: its own job on the server. `slot` is the page it was taken as (or its place in the
// photos when the pages are not known, and then `page` is null and the job lists every counted question). `whole`
// marks a job of the photos of the whole sheet at once, as sent before Dec 4, 2026. `readings` are kept as they
// arrive, so nothing read is lost when the page closes.
export const photoPageSchema = z.object({
  slot: z.number().int().min(1),
  page: z.number().int().min(1).nullable().default(null),
  job: z.string().min(1),
  sentAt: iso,
  readings: z.record(z.string(), z.string()).nullable().default(null),
  failed: z.boolean().default(false),
  whole: z.boolean().default(false),
});
export type PhotoPage = z.infer<typeof photoPageSchema>;

// What undoing a sheet's marking took away (engine/undo.ts), kept on the sheet so every device can do the same: when,
// when the marking undone was made, each changed skill's state as it was before that marking, and the sessions and
// stickers that went with it (the sessions of every undo of this sheet; the answers are told by their ids).
export const sheetUndoSchema = z.object({
  at: iso,
  markedAt: iso,
  states: z.array(skillStateSchema),
  sessions: z.array(z.string().min(1)),
  awards: z.array(z.string().min(1)).default([]),
  // For a skill first marked later than the rest (marks added to a marked sheet): when its state above was taken.
  since: z.record(z.string(), iso).default({}),
});
export type SheetUndo = z.infer<typeof sheetUndoSchema>;

// Reading answers on the phone (the owner's design of Dec 4, 2026). Where the PDF last made of a sheet put every
// counted question's choices, letters, badge and answer boxes, page by page, in points (src/lib/paper/layout.ts), and
// the tag its page codes carry. Kept only for a PDF made with the page marks on it.
const paperBox = z.tuple([z.number(), z.number(), z.number(), z.number()]);
export const paperLayoutSchema = z.object({
  tag: z.number().int().min(0).max(255),
  pages: z.array(
    z.object({
      page: z.number().int().min(1),
      other: z.array(paperBox).default([]),
      questions: z.array(
        z.object({
          number: z.number().int().min(1),
          kind: z.enum(['pickOne', 'pickMany', 'tracePick', 'traced', 'written']),
          box: paperBox,
          badge: paperBox.nullable(),
          choices: z.array(z.object({ box: paperBox, letter: paperBox.nullable() })),
          writes: z.array(paperBox),
          ink: z.array(paperBox),
          lines: z.array(z.number()).optional(),
        }),
      ),
    }),
  ),
});
export type PaperLayout = z.infer<typeof paperLayoutSchema>;

export const printedSheetSchema = z.object({
  id: z.string().min(1),
  childId: z.string().min(1),
  day, // the local day it was printed for: its answers count for this day, whenever they are marked
  title: z.string().default('Worksheet'),
  request: sheetRequestSchema,
  createdAt: iso,
  updatedAt: iso,
  markedAt: iso.nullable().default(null),
  wrong: z.array(z.number().int().min(1)).default([]), // the question numbers marked wrong
  right: z.number().int().min(0).default(0), // counted questions right, once marked
  counted: z.number().int().min(0).default(0), // counted questions (Try with me is not counted), once marked
  // Photo marking (W6): the job its photos were sent as, so the marking page picks it up again when it opens.
  photoJob: z.string().nullable().default(null),
  // Photo marking page by page (Dec 4, 2026): each photo's job, and where the last PDF made put each question.
  photoPages: z.array(photoPageSchema).default([]),
  pageLayout: pageLayoutSchema.nullable().default(null),
  paperLayout: paperLayoutSchema.nullable().default(null),
  // Today's plan on paper: the size the day's Mixed bag is held at once this sheet is printed (the bag answers already
  // given that day, and the bag questions on this sheet). Null on any other sheet, and on a plan sheet with no bag.
  mixedSize: z.number().int().min(1).nullable().default(null),
  // Marked, with questions left not marked (Dec 5, 2026): `counted` and `right` are of the questions marked so far,
  // `wrong` the wrong ones among them. A counted question with no paper answer of this round is not marked: nothing
  // is stored to say so (app/sheetMarks.ts).
  // Undo marking (Dec 4, 2026). `round`: how many times this sheet's marking has been undone; a copy with a higher
  // round wins a merge, and a paper answer of an earlier round is gone everywhere. `before`: while marked, each skill
  // state the marking changed as it was just before (null on a sheet marked before this was kept). `undo`: the last undo.
  round: z.number().int().min(0).default(0),
  before: z.array(skillStateSchema).nullable().default(null),
  // When a state in `before` was taken, for a skill first marked later than `markedAt` (not-marked questions marked
  // afterwards, Dec 5, 2026). A skill not named here was taken at `markedAt`.
  beforeAt: z.record(z.string(), iso).default({}),
  undo: sheetUndoSchema.nullable().default(null),
});
export type PrintedSheet = z.infer<typeof printedSheetSchema>;

// The plan a child's day was given when it was first made (plan section 18, "The plan is remembered"): which skill is
// the new one and which skill each subject practises. One record a child, replaced when a new day's plan is made.
// Each choice carries the time it was made: two devices settle on the later one (mergeDayPlan). changedAt is when a
// grown-up last changed the child's settings or a skill plan that day: a choice made before it, with no answers yet,
// is made again.
const plannedSkillSchema = z.object({ skillId: z.string().min(1), at: iso });
export type PlannedSkill = z.infer<typeof plannedSkillSchema>;
export const dayPlanSchema = z.object({
  childId: z.string().min(1),
  day, // the local day this plan is for
  newSkill: plannedSkillSchema.nullable().default(null),
  practice: z.record(z.string(), plannedSkillSchema).default({}), // by subject
  // Hindi practice as a mix (the owner's choice, Dec 5, 2026): the 1 to 3 Hindi skills in progress together today, in
  // the run's order, chosen at one time; and today's new Hindi skill (its lesson day; it joins the mix tomorrow).
  hindiMix: z.object({ skillIds: z.array(z.string().min(1)).min(1).max(3), at: iso }).nullable().default(null),
  hindiNew: plannedSkillSchema.nullable().default(null),
  changedAt: iso.nullable().default(null),
  updatedAt: iso,
});
export type DayPlan = z.infer<typeof dayPlanSchema>;

export const awardEarnedSchema = z.object({ childId: z.string().min(1), awardId: z.string().min(1), earnedAt: iso });
export type AwardEarned = z.infer<typeof awardEarnedSchema>;

export const planSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(60),
  skillIds: z.array(z.string()),
  childIds: z.array(z.string()),
  createdAt: iso,
  updatedAt: iso,
  deletedAt: iso.nullable(),
});
export type Plan = z.infer<typeof planSchema>;

// Hindi has a check-in of its own (plan section 22), kept apart from the Math and Language Arts sittings.
export const diagnosticSubjectSchema = z.enum(['math', 'ela', 'hindi']);
export type DiagnosticSubject = z.infer<typeof diagnosticSubjectSchema>;

export const diagnosticResultSchema = z.object({
  id: z.string().min(1),
  childId: z.string().min(1),
  subject: diagnosticSubjectSchema,
  ladderId: z.string().min(1),
  placementSkillId: z.string().nullable(), // the skill to start on. null = passed the whole ladder
  estimateGrade: gradeSchema.nullable(), // grade of the placement skill
  estimateFraction: z.number().min(0).max(1).nullable(), // 0.4 = 40% through that grade on this ladder
  takenAt: iso,
});
export type DiagnosticResult = z.infer<typeof diagnosticResultSchema>;

export const flagSchema = z.object({
  id: z.string().min(1),
  childId: z.string().min(1),
  attemptId: z.string().min(1),
  skillId: z.string().min(1),
  level: levelSchema,
  seed: z.number().int().min(0),
  note: z.string().max(500),
  createdAt: iso,
  resolvedAt: iso.nullable(),
});
export type Flag = z.infer<typeof flagSchema>;

export const ladderWalkSchema = z.object({
  currentSkillId: z.string().nullable(), // the skill being tested now
  right: z.number().int().min(0).default(0), // answers so far on the current skill
  wrong: z.number().int().min(0).default(0),
  passed: z.array(z.string()), // skill ids
  failed: z.array(z.string()), // skill ids
  asked: z.number().int().min(0),
  done: z.boolean(),
});
export type LadderWalk = z.infer<typeof ladderWalkSchema>;

export const diagnosticProgressSchema = z.object({
  childId: z.string().min(1),
  subject: diagnosticSubjectSchema,
  ladders: z.record(z.string(), ladderWalkSchema), // keyed by ladder id
  sittings: z.number().int().min(0),
  done: z.boolean(),
  lastSittingDay: z.string().default(''), // the local day the latest sitting ended, so home offers one check-in a day
  updatedAt: iso,
});
export type DiagnosticProgress = z.infer<typeof diagnosticProgressSchema>;

export const familySchema = z.object({
  id: z.literal('family'),
  pinSalt: z.string().nullable(), // null until a parent sets the PIN
  pinHash: z.string().nullable(), // PBKDF2 of the 4-digit PIN with pinSalt. Never the PIN itself
  removedVideos: z.array(z.string()).default([]), // skill ids whose video a parent took away, for every device
  updatedAt: iso,
});
export type Family = z.infer<typeof familySchema>;

export const loggedErrorSchema = z.object({ at: iso, message: z.string(), stack: z.string().nullable(), count: z.number().int().min(1).optional() });

export const deviceStateSchema = z.object({
  id: z.literal('device'),
  muted: z.boolean().default(false), // covers the voice and sound effects
  signedInEmail: z.string().nullable().default(null), // kept on the device only, never exported
  sessionExpiresAt: iso.nullable().default(null), // from the server. Past this, the app locks
  lastSyncAt: iso.nullable().default(null),
  backupVersion: z.string().nullable().default(null), // the server file version this device last merged
  dirty: z.boolean().default(false), // a backed-up record changed since the last upload
  voicePackVersion: z.string().nullable().default(null),
  persistGranted: z.boolean().nullable().default(null), // answer from navigator.storage.persist()
  lastExportAt: iso.nullable().default(null),
  browserModeAccepted: z.boolean().default(false), // parent chose "Use in this browser anyway"
  catalogueVersion: z.number().int().min(0).default(0),
  removedVideos: z.array(z.string()).default([]), // from before online storage. Moved into the family record, and no longer read
  movedOnline: z.boolean().default(false), // this device's older records have been sent up to the server
  printAnswerKey: z.boolean().default(true), // worksheets: the answer key goes to the printer (a print choice only)
  printWorkedExamples: z.boolean().default(true), // worksheets: the Watch me boxes go to the printer
  errors: z.array(loggedErrorSchema).max(20).default([]), // last 20
  errorsSentAt: iso.nullable().default(null), // errors up to this time have been sent to the server (errorReport.ts)
});
export type DeviceState = z.infer<typeof deviceStateSchema>;

// One clip from the voice pack, kept on the device only. Bytes, never a Blob.
export interface AudioClip {
  key: string; // 'letter:a', 'number:7', 'phrase:great-job'
  bytes: ArrayBuffer;
  mimeType: string; // 'audio/mp4'
  packVersion: string;
}
export const audioClipSchema = z.object({
  key: z.string().min(1),
  // Checked by what it is, not by `instanceof`: a buffer made in another frame or worker is still a buffer.
  bytes: z.custom<ArrayBuffer>((value) => Object.prototype.toString.call(value) === '[object ArrayBuffer]', 'bytes must be an ArrayBuffer'),
  mimeType: z.string().min(1),
  packVersion: z.string().min(1),
});

export function newSkillState(childId: string, skillId: string, nowIso: string): SkillState {
  return {
    childId,
    skillId,
    score: 0,
    bestScore: 0,
    streak: 0,
    attempts: 0,
    correct: 0,
    hintedRight: 0,
    recent: [],
    masteredAt: null,
    placedOut: false,
    reviewBox: 0,
    reviewDueAt: null,
    lastPracticedAt: null,
    updatedAt: nowIso,
  };
}
