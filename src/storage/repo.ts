import type {
  Attempt,
  AudioClip,
  AwardEarned,
  Child,
  DeviceState,
  DiagnosticProgress,
  FactState,
  DiagnosticResult,
  DiagnosticSubject,
  Family,
  Flag,
  Plan,
  PrintedSheet,
  DayPlan,
  Session,
  SkillState,
} from './schema';

// The only way the app reads and writes saved data (plan section 4).

export interface QuarantinedItem {
  store: string;
  key: string;
  raw: unknown; // exactly what was found, untouched
  error: string;
  at: string;
}

// The ten backed-up record types, plus anything that could not be read.
export interface ExportFile {
  format: 'sprout-export';
  version: number;
  exportedAt: string;
  children: Child[];
  skillStates: SkillState[];
  attempts: Attempt[];
  sessions: Session[];
  awards: AwardEarned[];
  plans: Plan[];
  diagnostics: DiagnosticResult[];
  flags: Flag[];
  diagnosticProgress: DiagnosticProgress[];
  factStates: FactState[];
  printedSheets: PrintedSheet[];
  dayPlans: DayPlan[];
  family: Family;
  quarantined: QuarantinedItem[];
}

export interface ImportReport {
  added: number;
  updated: number;
  skipped: number;
}

export interface Repo {
  listChildren(): Promise<Child[]>; // leaves out soft-deleted children
  saveChild(c: Child): Promise<void>;
  // Changes a child from the record as it is saved now, in one turn, so a screen holding an older copy never writes that
  // copy back over a change made elsewhere. `change` gives null to leave it as it is. Gives the child as it is then
  // saved, or null when there is no such child. The caller sets `updatedAt` (a grown-up's change moves it on).
  updateChild(childId: string, change: (current: Child) => Child | null): Promise<Child | null>;
  resetChild(childId: string): Promise<void>;
  getSkillStates(childId: string): Promise<SkillState[]>;
  saveSkillState(s: SkillState): Promise<void>;
  addAttempt(a: Attempt): Promise<void>;
  // Oldest first. With a limit, the newest `limit` of them.
  listAttempts(childId: string, opts: { since?: string; until?: string; skillId?: string; skillIds?: readonly string[]; limit?: number }): Promise<Attempt[]>;
  // One answer and everything it changes, saved together in one step: the attempt (only ever added),
  // then any skill states, check-in results, the session and the check-in progress.
  saveAnswer(parts: { attempt: Attempt; states?: SkillState[]; session?: Session; diagnostics?: DiagnosticResult[]; progress?: DiagnosticProgress }): Promise<void>;
  saveSession(s: Session): Promise<void>;
  listSessions(childId: string, since?: string): Promise<Session[]>;
  listAwards(childId: string): Promise<AwardEarned[]>;
  addAward(a: AwardEarned): Promise<void>;
  listPlans(): Promise<Plan[]>; // leaves out soft-deleted plans
  savePlan(p: Plan): Promise<void>;
  listDiagnostics(childId: string): Promise<DiagnosticResult[]>;
  saveDiagnostic(d: DiagnosticResult): Promise<void>;
  listFlags(): Promise<Flag[]>;
  saveFlag(f: Flag): Promise<void>;
  getDiagnosticProgress(childId: string, subject: DiagnosticSubject): Promise<DiagnosticProgress | null>;
  saveDiagnosticProgress(p: DiagnosticProgress): Promise<void>;
  listFactStates(childId: string): Promise<FactState[]>;
  saveFactStates(states: FactState[]): Promise<void>; // all in one write
  // Worksheets printed for a child (plan section 21), newest first.
  listPrintedSheets(childId: string): Promise<PrintedSheet[]>;
  savePrintedSheet(sheet: PrintedSheet): Promise<void>;
  // A printed sheet marked by a grown-up: every answer it turns into, the skill states and sessions they change, and the
  // sheet itself with its marks, saved together in one step. Refuses a sheet that is already marked.
  // `adding`: these are marks for questions a marked sheet had left not marked. Refuses unless the kept sheet is marked,
  // of the same round, and none of the questions has an answer yet.
  saveMarking(parts: { sheet: PrintedSheet; attempts: Attempt[]; states: SkillState[]; sessions: Session[]; adding?: boolean }): Promise<void>;
  // A marking undone (engine/undo.ts): the sheet as it is now (not marked, its round one higher), the skill states
  // without the marking, and the marking's answers, sessions and stickers removed, all in one step. Refuses unless the
  // kept sheet is marked and one round behind.
  undoMarking(parts: { sheet: PrintedSheet; states: SkillState[]; attemptIds: string[]; sessionIds: string[]; awardIds: string[] }): Promise<void>;
  // The plan a child's day was given when it was first made (plan section 18), or null when none is kept.
  getDayPlan(childId: string): Promise<DayPlan | null>;
  // Joins the plan with the copy already kept (mergeDayPlan), so a choice that arrived from another device in the
  // meantime is never written over. Gives the plan as it is now kept.
  saveDayPlan(plan: DayPlan): Promise<DayPlan>;
  getClip(key: string): Promise<AudioClip | null>;
  saveClip(c: AudioClip): Promise<void>;
  deleteClip(key: string): Promise<void>;
  listClipKeys(): Promise<string[]>;
  getFamily(): Promise<Family>; // returns defaults when nothing is saved
  saveFamily(f: Family): Promise<void>;
  getDeviceState(): Promise<DeviceState>; // returns defaults when nothing is saved
  saveDeviceState(d: DeviceState): Promise<void>; // replaces the whole record. App code uses updateDeviceState
  // Changes only the fields given, on the record as it is at that moment. Safe when several jobs run at once.
  updateDeviceState(change: Partial<Omit<DeviceState, 'id'>>): Promise<DeviceState>;
  countQuarantined(): Promise<number>;
  listQuarantined(): Promise<Omit<QuarantinedItem, 'raw'>[]>; // what could not be read and why, newest first
  exportAll(): Promise<ExportFile>; // the ten backed-up record types
  importAll(file: ExportFile): Promise<ImportReport>; // validates with zod first
}
