import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { playBytes } from '../../audio/clips';
import { RECORDING_LIST, RECORDING_SESSIONS, nextSession, recordedCount } from '../../audio/recordingList';
import type { RecordingItem } from '../../audio/recordingList';
import { knownRecordings, loadRecordings, onRecordingsChange, recordingBytes, removeRecording, saveRecording, withoutRecordings } from '../../audio/recordings';
import type { CleanTake } from '../../audio/recordingsClean';
import { cleanTake } from '../../audio/recordingsClean';
import type { LiveTake } from '../../audio/recordingsMic';
import { MicError, mic } from '../../audio/recordingsMic';
import { unlockAudio } from '../../audio/sfx';
import { DEFAULT_RATE, speak, stop } from '../../audio/speech';
import BigButton from '../../components/BigButton';
import CenterRow from '../../components/CenterRow';
import HindiText from '../../components/HindiText';
import Icon from '../../components/Icon';
import Notice from '../../components/Notice';
import SelectField from '../../components/SelectField';
import { hi } from '../../engine/lang';
import { logError } from '../../lib/errorLog';
import { OfflineError, ServerError } from '../../storage/online';
import styles from './HindiRecord.module.css';
import parent from './Parent.module.css';
import { useChildren } from './useChildren';

// The longest one take runs: a word is a second or two, and the take stops by itself after this.
export const RECORD_MAX_MS = 6000;

// 'idle': nothing is happening. 'recording': the microphone is on. 'working': the take is being tidied.
// 'review': a take is waiting for Keep or Again. 'saving': it is on its way to the server.
type Step = 'idle' | 'starting' | 'recording' | 'working' | 'review' | 'saving';

const MIC_REFUSED =
  'Sprout is not allowed to use the microphone. On an iPad: open the Settings app, tap Apps, then Safari, then Microphone, and choose Ask or Allow. Come back here, tap Record, and tap Allow when the iPad asks.';
const MIC_MISSING = 'This device has no microphone that Sprout can use. Try another iPad, phone or computer signed in to your family.';
const MIC_FAILED = 'The recording did not work. Tap Record to try again.';
const NOTHING_HEARD = 'Nothing was heard in that take. Hold the device a little closer and try again.';
const OFFLINE = 'There is no internet, so this cannot reach the server. Your take is still here: tap Keep again when you are back online.';

// What went wrong talking to the server, in words a parent can act on.
function serverTrouble(error: unknown, doing: string): string {
  if (error instanceof OfflineError) return doing === 'save' ? OFFLINE : 'There is no internet. Try again when you are back online.';
  if (error instanceof ServerError && error.status === 401) return 'This device is signed out. Sign in again, then come back.';
  if (error instanceof ServerError && error.status === 413) return 'That take is too long to keep. Record just the one letter or word.';
  return doing === 'save' ? 'That could not be saved. Your take is still here: tap Keep to try again.' : 'That did not work. Try again.';
}

// The recording page itself: what is left to record, one thing at a time, with Record, the take played back,
// Keep or Again, Skip, and the computer voice to compare. Every recording is the family's own: any parent, on any
// device signed in to the family, adds to the same set.
export default function HindiRecorder() {
  const navigate = useNavigate();
  const { children } = useChildren();
  const recorded = useSyncExternalStore(onRecordingsChange, knownRecordings);
  const [list, setList] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [listError, setListError] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [place, setPlace] = useState<number | null>(null);
  const [step, setStep] = useState<Step>('idle');
  const [take, setTake] = useState<CleanTake | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const live = useRef<LiveTake | null>(null);
  const limit = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);

  async function load(): Promise<void> {
    setList('loading');
    setListError(null);
    try {
      await loadRecordings();
      if (alive.current) setList('ready');
    } catch (failure) {
      logError(failure);
      if (!alive.current) return;
      setList('failed');
      setListError(serverTrouble(failure, 'load'));
    }
  }

  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
      if (limit.current !== null) clearTimeout(limit.current);
      live.current?.cancel();
      live.current = null;
      stop();
    };
  }, []);

  // Until the children have been read there is nothing to say about them.
  if (children === null) return null;
  if (!children.some((child) => child.settings.hindi)) {
    return (
      <section className={parent.panel} aria-label="Hindi recordings">
        <Notice role="status">Hindi is not turned on for any child. Turn it on in Settings first.</Notice>
        <CenterRow>
          <BigButton onClick={() => void navigate('/parent/settings', { replace: true })}>Back to Settings</BigButton>
        </CenterRow>
      </section>
    );
  }

  const session = RECORDING_SESSIONS.find((each) => each.id === sessionId) ?? nextSession(recorded);
  if (!session) return null;
  // Where the page stands in the sitting: where the parent last went, or the first thing not yet recorded.
  const firstOpen = session.items.findIndex((each) => !recorded.has(each.key));
  const index = Math.min(session.items.length - 1, place ?? (firstOpen === -1 ? 0 : firstOpen));
  const item: RecordingItem | undefined = session.items[index];
  const done = recordedCount(recorded);
  const inSession = session.items.filter((each) => recorded.has(each.key)).length;
  const has = item ? recorded.has(item.key) : false;
  const busy = step !== 'idle' && step !== 'review';

  function clearTake(): void {
    if (limit.current !== null) clearTimeout(limit.current);
    limit.current = null;
    live.current?.cancel();
    live.current = null;
    setTake(null);
    setStep('idle');
  }

  function go(to: number | null, sitting: number = session?.id ?? 1): void {
    clearTake();
    stop();
    setError(null);
    setNote(null);
    setSessionId(sitting);
    setPlace(to);
  }

  // On to the next thing in the sitting that has no recording yet; at the end, the sitting is done.
  function onward(): void {
    if (!session) return;
    const later = session.items.findIndex((each, i) => i > index && !recorded.has(each.key));
    if (later !== -1) go(later);
    else if (index + 1 < session.items.length) go(index + 1);
    else {
      const following = RECORDING_SESSIONS.find((each) => each.id === session.id + 1);
      if (following) go(0, following.id);
      else go(index);
    }
  }

  async function finish(): Promise<void> {
    if (limit.current !== null) clearTimeout(limit.current);
    limit.current = null;
    const running = live.current;
    live.current = null;
    if (!running) return;
    setStep('working');
    try {
      const cleaned = cleanTake(await running.stop());
      if (!alive.current) return;
      if (!cleaned) {
        setError(NOTHING_HEARD);
        setStep('idle');
        return;
      }
      setTake(cleaned);
      setStep('review');
      // The take is played back at once, so the parent hears what the child will hear.
      void playBytes(cleaned.wav);
    } catch (failure) {
      logError(failure);
      if (!alive.current) return;
      setError(failure instanceof MicError && failure.problem === 'unsupported' ? MIC_MISSING : MIC_FAILED);
      setStep('idle');
    }
  }

  async function record(): Promise<void> {
    stop();
    setError(null);
    setNote(null);
    setTake(null);
    setStep('starting');
    try {
      const started = await mic().start();
      if (!alive.current) {
        started.cancel();
        return;
      }
      live.current = started;
      setStep('recording');
      limit.current = setTimeout(() => void finish(), RECORD_MAX_MS);
    } catch (failure) {
      if (!alive.current) return;
      const problem = failure instanceof MicError ? failure.problem : 'failed';
      setError(problem === 'refused' ? MIC_REFUSED : problem === 'unsupported' ? MIC_MISSING : MIC_FAILED);
      setStep('idle');
    }
  }

  async function keep(): Promise<void> {
    if (!item || !take) return;
    setError(null);
    setStep('saving');
    try {
      await saveRecording(item.key, take.wav, take.seconds);
      if (!alive.current) return;
      setNote(`Kept: ${item.say}.`);
      setTake(null);
      setStep('idle');
      const later = session?.items.findIndex((each, i) => i > index && !recorded.has(each.key)) ?? -1;
      if (later !== -1) setPlace(later);
      else setPlace(index);
      setSessionId(session?.id ?? null);
    } catch (failure) {
      logError(failure);
      if (!alive.current) return;
      // The take stays, so nothing has to be said again.
      setError(serverTrouble(failure, 'save'));
      setStep('review');
    }
  }

  async function remove(): Promise<void> {
    if (!item) return;
    setError(null);
    setNote(null);
    setStep('saving');
    try {
      await removeRecording(item.key);
      if (alive.current) setNote('Removed. The computer voice says this one again.');
    } catch (failure) {
      logError(failure);
      if (alive.current) setError(serverTrouble(failure, 'remove'));
    } finally {
      if (alive.current) setStep('idle');
    }
  }

  async function playOurs(): Promise<void> {
    if (!item) return;
    stop();
    await unlockAudio();
    const bytes = await recordingBytes(item.key);
    if (!alive.current) return;
    if (!bytes) setError('Your recording could not be fetched just now. Check the internet and try again.');
    else void playBytes(bytes);
  }

  async function computerVoice(): Promise<void> {
    if (!item) return;
    setNote(null);
    await unlockAudio();
    const said = await withoutRecordings(() => speak([hi(item.hi)], DEFAULT_RATE, 'normal', 'mithu'));
    if (alive.current && !said) setNote('The computer has no Hindi voice on this device right now, so there is nothing to compare with.');
  }

  return (
    <>
      {/* No "N of 455 recorded" line (the owner's choice, Dec 5, 2026): the computer voices already say every line
          well, so recording is optional, not a list to finish. The count stays on the section for the tests. */}
      <section className={parent.panel} aria-label="Hindi recordings" data-recorded={done} data-recording-total={RECORDING_LIST.length}>
        <p className={parent.soft}>
          Record each letter and word in your own voice: the app then says it your way, not the computer's. Sentences stay with the computer voice. Either parent can record, on any device signed in to your family. About 20 at a sitting.
        </p>
        {list === 'loading' && <Notice role="status">Checking what has been recorded…</Notice>}
        {list === 'failed' && (
          <>
            <Notice role="alert">{listError} Until then this page cannot tell what is already recorded.</Notice>
            <CenterRow>
              <BigButton tone="quiet" onClick={() => void load()}>
                Try again
              </BigButton>
            </CenterRow>
          </>
        )}
        <SelectField
          label="Sitting"
          value={String(session.id)}
          disabled={busy}
          options={RECORDING_SESSIONS.map((each) => ({ value: String(each.id), label: `${each.id}. ${(each.items[0]?.group ?? each.title).split(':')[0]} (${each.items.filter((one) => recorded.has(one.key)).length} of ${each.items.length})`, hint: each.title }))}
          onValue={(value) => go(null, Number(value))}
        />
      </section>
      {item && (
        <section className={`${parent.panel} ${styles.item}`} aria-label="Record this one" data-recording-key={item.key} data-recording-step={step} data-recorded-here={has ? '' : undefined}>
          <p className={parent.soft} data-recording-place="">
            {index + 1} of {session.items.length} in this sitting ({inSession} recorded) · {item.group}
          </p>
          <HindiText text={item.hi} size="xxl" block />
          <p className={styles.say} data-recording-say="">
            {item.say}
          </p>
          <p className={styles.means} data-recording-means="">
            {item.en}
          </p>
          {has && step === 'idle' && <p className={styles.kept}>Recorded. The app says this one in your voice.</p>}
          {error && <Notice role="alert">{error}</Notice>}
          {note && <Notice role="status">{note}</Notice>}
          {step === 'recording' && <Notice role="status">Recording… say it once, clearly, then tap Stop.</Notice>}
          {step === 'working' && <Notice role="status">Tidying the take…</Notice>}
          {step === 'saving' && <Notice role="status">Saving…</Notice>}
          <CenterRow>
            {step === 'recording' ? (
              <BigButton data-record-stop="" onClick={() => void finish()}>
                <Icon name="stop" />
                Stop
              </BigButton>
            ) : step === 'review' ? (
              <>
                <BigButton data-record-keep="" onClick={() => void keep()}>
                  <Icon name="check" />
                  Keep
                </BigButton>
                <BigButton tone="quiet" data-record-again="" onClick={() => void record()}>
                  <Icon name="repeat" />
                  Again
                </BigButton>
                <BigButton tone="quiet" onClick={() => take && void playBytes(take.wav)}>
                  <Icon name="speaker" />
                  Play the take
                </BigButton>
              </>
            ) : (
              <BigButton data-record-start="" disabled={busy} onClick={() => void record()}>
                <Icon name="mic" />
                {has ? 'Record again' : 'Record'}
              </BigButton>
            )}
          </CenterRow>
          <CenterRow>
            <BigButton tone="quiet" disabled={busy} onClick={() => void computerVoice()}>
              <Icon name="speaker" />
              Hear the computer voice
            </BigButton>
            {has && step === 'idle' && (
              <>
                <BigButton tone="quiet" onClick={() => void playOurs()}>
                  <Icon name="play" />
                  Play our recording
                </BigButton>
                <BigButton tone="quiet" onClick={() => void remove()}>
                  <Icon name="close" />
                  Remove our recording
                </BigButton>
              </>
            )}
          </CenterRow>
          <CenterRow>
            <BigButton tone="quiet" disabled={busy || index === 0} onClick={() => go(index - 1)}>
              <Icon name="back" />
              Back
            </BigButton>
            <BigButton tone="quiet" disabled={busy} data-record-skip="" onClick={onward}>
              <Icon name="skip" />
              {has ? 'Next' : 'Skip'}
            </BigButton>
          </CenterRow>
        </section>
      )}
    </>
  );
}
