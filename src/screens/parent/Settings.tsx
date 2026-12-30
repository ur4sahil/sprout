import Art from '../../visuals/Art';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { hasPass } from '../../app/pin';
import { planChanged } from '../../app/dayPlan';
import Gate from './Gate';
import { CHECK_IN_SUBJECTS, SUBJECT_NAME } from '../../app/checkIn';
import { useAppStore } from '../../app/store';
import { isMuted, setMuted } from '../../audio/mute';
import { VOICE_SPEEDS } from '../../audio/speeds';
import BigButton from '../../components/BigButton';
import CenterRow from '../../components/CenterRow';
import Notice from '../../components/Notice';
import SelectField from '../../components/SelectField';
import Tabs from '../../components/Tabs';
import ToggleField from '../../components/ToggleField';
import { VIDEOS_ENABLED } from '../../content/videos';
import { newProgress } from '../../engine/diagnostic';
import { now } from '../../lib/clock';
import { logError } from '../../lib/errorLog';
import { openRepo } from '../../storage/index';
import type { Child, ChildSettings, DiagnosticSubject, Grade } from '../../storage/schema';
import { withHindi } from '../../storage/schema';
import ChildSetup from './ChildSetup';
import ChoosePin from './ChoosePin';
import InviteParent from './InviteParent';
import ParentArea from './ParentArea';
import styles from './Parent.module.css';
import { useChildren } from './useChildren';

const GRADES = [
  { value: 'PK', label: 'Pre-K' },
  { value: 'K', label: 'Kindergarten' },
  { value: '1', label: 'Grade 1' },
  { value: '2', label: 'Grade 2' },
  { value: '3', label: 'Grade 3' },
];
const numbers = (values: number[], unit: (n: number) => string): { value: string; label: string }[] => values.map((n) => ({ value: String(n), label: unit(n) }));
const SESSION = numbers([5, 6, 8, 10, 12, 15, 20], (n) => `${n} questions`);
// The subjects that can have a Practice part in today's plan. Hindi's is offered only while Hindi is on for the child.
const PRACTICE_SUBJECTS = [
  { id: 'math', label: 'Math' },
  { id: 'ela', label: 'Language Arts' },
  { id: 'reasoning', label: 'Reasoning' },
  { id: 'hindi', label: 'Hindi' },
] as const;
const MINUTES = numbers([0, 10, 15, 20, 30, 45, 60, 90], (n) => (n === 0 ? 'No limit' : `${n} minutes`));
// The five voice speeds, from the one list the child's turtle button also reads.
const RATE = VOICE_SPEEDS.map((speed) => ({ value: String(speed.rate), label: speed.label }));
const HOME_VIEWS = [
  { value: 'garden', label: 'The garden' },
  { value: 'list', label: 'A list' },
];
// A saved value that is not on the list is still shown, so opening the screen never changes it.
const withValue = (options: { value: string; label: string }[], value: number, unit: string): { value: string; label: string }[] =>
  options.some((option) => Number(option.value) === value) ? options : [...options, { value: String(value), label: `${value} ${unit}` }];

// Per child: grade and how practice behaves. For the device: mute. For the family: the PIN.
export default function Settings() {
  const navigate = useNavigate();
  const { children, child, pick, reload } = useChildren();
  // Opened from the profile page's "Add a child" (?add=1): straight to adding a child, then back to that page.
  const [params] = useSearchParams();
  const fromStart = params.get('add') === '1';
  const [mode, setMode] = useState<'settings' | 'addChild' | 'pin'>(fromStart ? 'addChild' : 'settings');
  const [, setPassed] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [muted, setMutedHere] = useState(isMuted());

  // The change is made to the record as it is saved now, never to the copy this page read: two switches tapped quickly,
  // or a change from another device, must both stay.
  async function save(change: (current: Child) => Child): Promise<void> {
    if (!child) return;
    try {
      const { repo } = await openRepo();
      const saved = await repo.updateChild(child.id, (current) => ({ ...change(current), updatedAt: now().toISOString() }));
      if (!saved) throw new Error('The child whose settings changed could not be read');
      // Parts of today's plan not started yet are chosen again from the new settings.
      await planChanged(repo, [saved.id]);
      setMessage('Saved.');
      reload();
    } catch (error) {
      logError(error);
      setMessage('That could not be saved. Try again.');
    }
  }
  const set = (change: Partial<ChildSettings> | ((settings: ChildSettings) => Partial<ChildSettings>)): void =>
    void save((current) => ({ ...current, settings: { ...current.settings, ...(typeof change === 'function' ? change(current.settings) : change) } }));

  // Starts the check-in again for one subject. Skill Scores are not touched, and the new check-in starts from the last placement.
  async function restart(subject: DiagnosticSubject): Promise<void> {
    if (!child) return;
    try {
      await (await openRepo()).repo.saveDiagnosticProgress(newProgress(child.id, subject, now().toISOString()));
      setMessage(`${child.name} will be offered the ${SUBJECT_NAME[subject]} check-in again.`);
    } catch (error) {
      logError(error);
      setMessage('That could not be saved. Try again.');
    }
  }

  async function mute(value: boolean): Promise<void> {
    setMuted(value);
    setMutedHere(value);
    useAppStore.getState().setMuted(value);
    await (await openRepo()).repo.updateDeviceState({ muted: value }).catch(logError);
  }

  if (mode === 'addChild') {
    // Adding a child is for grown-ups: the PIN first, as for every grown-up page.
    if (!hasPass()) return <Gate onPass={() => setPassed((n) => n + 1)} onCancel={() => void navigate('/', { replace: true })} />;
    const back = (): void => {
      if (fromStart) void navigate('/', { replace: true });
      else {
        setMode('settings');
        reload();
      }
    };
    return <ChildSetup onDone={back} onCancel={back} />;
  }
  if (mode === 'pin') return <ChoosePin title="Choose a new PIN" onDone={() => setMode('settings')} onCancel={() => setMode('settings')} />;

  return (
    <ParentArea page="settings" title="Settings">
      {message && <Notice role="status">{message}</Notice>}
      {children !== null && children.length > 1 && child && <Tabs label="Child" tabs={children.map((each) => ({ id: each.id, label: each.name }))} current={child.id} onPick={pick} />}
      {child && (
        <section className={styles.panel} aria-label={`Settings for ${child.name}`}>
          <h2>
            <Art emoji={child.avatar} /> {child.name}
          </h2>
          <SelectField label="Grade" value={child.grade} options={GRADES} onValue={(grade) => void save((current) => ({ ...current, grade: grade as Grade }))} />
          <SelectField label="Questions in a session" value={String(child.settings.sessionLength)} options={withValue(SESSION, child.settings.sessionLength, 'questions')} onValue={(value) => set({ sessionLength: Number(value) })} />
          <SelectField label="Daily time limit" value={String(child.settings.dailyMinutes)} options={withValue(MINUTES, child.settings.dailyMinutes, 'minutes')} onValue={(value) => set({ dailyMinutes: Number(value) })} />
          <SelectField label="Voice speed" value={String(child.settings.speechRate)} options={withValue(RATE, child.settings.speechRate, '')} onValue={(value) => set({ speechRate: Number(value) })} />
          <ToggleField label="Read questions aloud" checked={child.settings.autoSpeak} onChange={(autoSpeak) => set({ autoSpeak })} />
          <ToggleField label="Pre-reader mode" hint="Picture tiles and spoken buttons, for a child who cannot read yet." checked={child.settings.preReader} onChange={(preReader) => set({ preReader })} />
          <ToggleField label="Gentle scoring" hint="A wrong answer takes fewer points away." checked={child.settings.gentleScoring} onChange={(gentleScoring) => set({ gentleScoring })} />
          <ToggleField label="Show a timer" checked={child.settings.showTimer} onChange={(showTimer) => set({ showTimer })} />
          <ToggleField label="Calm mode" hint="Movement becomes short fades: no bouncing, no confetti. The iPad's own Reduce Motion setting does the same." checked={child.settings.calm} onChange={(calm) => set({ calm })} />
          <ToggleField label="Music" hint="Soft music in the garden and while choosing an answer. It dips whenever the voice speaks." checked={child.settings.music} onChange={(music) => set({ music })} />
          {VIDEOS_ENABLED && <ToggleField label="Videos in lessons" checked={child.settings.allowVideos} onChange={(allowVideos) => set({ allowVideos })} />}
          <h3>Today's plan</h3>
          <p className={styles.soft}>The daily goal on the home screen is the plan's questions added up.</p>
          <SelectField label="Home shows" value={child.settings.homeView} options={HOME_VIEWS} onValue={(value) => set({ homeView: value === 'list' ? 'list' : 'garden' })} />
          {PRACTICE_SUBJECTS.filter(({ id }) => id !== 'hindi' || child.settings.hindi).map(({ id, label }) => (
            <ToggleField
              key={id}
              label={`${label} practice`}
              hint="One skill a day, 10 questions."
              checked={child.settings.planPractice.includes(id)}
              onChange={(on) => set((settings) => ({ planPractice: PRACTICE_SUBJECTS.map((subject) => subject.id).filter((each) => (each === id ? on : settings.planPractice.includes(each))) }))}
            />
          ))}
          <ToggleField label="Something new each day" hint="One new skill, opening on its video, lesson or example." checked={child.settings.planNew} onChange={(planNew) => set({ planNew })} />
          <ToggleField label="Mixed bag" hint="Questions from several topics in progress, mixed together." checked={child.settings.planMixed} onChange={(planMixed) => set({ planMixed })} />
          <h3>Hindi</h3>
          <ToggleField
            label="Hindi"
            hint="A fourth subject, with Mithu the parrot: Hindi by ear first, then its letters. Adds Hindi practice to today's plan. While it is off, nothing about Hindi shows."
            checked={child.settings.hindi}
            onChange={(on) => void save((current) => ({ ...current, settings: withHindi(current.settings, on), hindiDefaulted: true }))}
          />
          {/* The family's own voice for the Hindi words no computer voice says well (plan section 22, Dec 5, 2026):
              listed once a child has Hindi on, and kept here after they are recorded, to hear or record again. */}
          {(children ?? []).some((each) => each.settings.hindi) && (
            <>
              <p className={styles.soft}>A few Hindi words no computer voice says well. Record them once and the app says them in your voice.</p>
              <CenterRow>
                <BigButton tone="quiet" data-hindi-record="" onClick={() => void navigate('/parent/hindi-record', { replace: true })}>
                  Record Hindi in your voice
                </BigButton>
              </CenterRow>
            </>
          )}
          <h3>Check-in</h3>
          <CenterRow>
            {[...CHECK_IN_SUBJECTS, ...(child.settings.hindi ? (['hindi'] as const) : [])].map((subject) => (
              <BigButton key={subject} onClick={() => void restart(subject)}>
                Restart {SUBJECT_NAME[subject]} check-in
              </BigButton>
            ))}
          </CenterRow>
        </section>
      )}
      <section className={styles.panel} aria-label="Family and device">
        <h2>Family and this device</h2>
        <ToggleField label="Mute this device" hint="Turns off the voice and the sounds here." checked={muted} onChange={(value) => void mute(value)} />
        <CenterRow>
          <BigButton onClick={() => setMode('addChild')}>Add a child</BigButton>
          <BigButton onClick={() => setMode('pin')}>Change the PIN</BigButton>
          <BigButton onClick={() => void navigate('/parent/sound', { replace: true })}>Sound check</BigButton>
        </CenterRow>
      </section>
      <InviteParent />
    </ParentArea>
  );
}
