import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { playBytes } from '../../audio/clips';
import { voiceNeededItems, voiceNeededLeft } from '../../audio/recordingList';
import type { RecordingItem } from '../../audio/recordingList';
import { knownRecordings, loadRecordings, onRecordingsChange, recordingBytes, recordingsLoaded, saveRecording } from '../../audio/recordings';
import type { CleanTake } from '../../audio/recordingsClean';
import { cleanTake } from '../../audio/recordingsClean';
import type { LiveTake } from '../../audio/recordingsMic';
import { MicError, mic } from '../../audio/recordingsMic';
import { unlockAudio } from '../../audio/sfx';
import { stop } from '../../audio/speech';
import BigButton from '../../components/BigButton';
import CenterRow from '../../components/CenterRow';
import HindiText from '../../components/HindiText';
import Icon from '../../components/Icon';
import Notice from '../../components/Notice';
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
  if (error instanceof ServerError && error.status === 413) return 'That take is too long to keep. Record just the one word.';
  return doing === 'save' ? 'That could not be saved. Your take is still here: tap Keep to try again.' : 'That did not work. Try again.';
}

// The recording page itself (the owner's decision, Dec 5, 2026: "just ask me for the 2 left and remove the rest"):
// only the words no computer voice says well (VOICE_NEEDED) that are not recorded yet, each with Record, the take
// played back, then Keep or Again. When none is left it says so, and each recorded one can be heard or recorded
// again. Every recording is the family's own: any parent, on any device signed in to the family, adds to the same set.
export default function HindiRecorder() {
  const navigate = useNavigate();
  const { children } = useChildren();
  const recorded = useSyncExternalStore(onRecordingsChange, knownRecordings);
  const [list, setList] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [listError, setListError] = useState<string | null>(null);
  // The word the step, the take and the error belong to: one word at a time has the microphone.
  const [active, setActive] = useState<string | null>(null);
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

  const left = voiceNeededLeft(recorded);
  // While the list is first being read nothing is shown as left or done.
  const known = list !== 'loading' || recordingsLoaded();
  const shown: RecordingItem[] = !known ? [] : left.length > 0 ? left : voiceNeededItems();
  const busy = step !== 'idle' && step !== 'review';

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

  async function record(item: RecordingItem): Promise<void> {
    stop();
    if (limit.current !== null) clearTimeout(limit.current);
    limit.current = null;
    live.current?.cancel();
    live.current = null;
    setActive(item.key);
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

  async function keep(item: RecordingItem): Promise<void> {
    if (!take) return;
    setError(null);
    setStep('saving');
    try {
      await saveRecording(item.key, take.wav, take.seconds);
      if (!alive.current) return;
      setNote(`Kept: ${item.say}.`);
      setTake(null);
      setActive(null);
      setStep('idle');
    } catch (failure) {
      logError(failure);
      if (!alive.current) return;
      // The take stays, so nothing has to be said again.
      setError(serverTrouble(failure, 'save'));
      setStep('review');
    }
  }

  async function playOurs(item: RecordingItem): Promise<void> {
    stop();
    await unlockAudio();
    const bytes = await recordingBytes(item.key);
    if (!alive.current) return;
    if (!bytes) {
      setActive(item.key);
      setError('Your recording could not be fetched just now. Check the internet and try again.');
    } else void playBytes(bytes);
  }

  return (
    <>
      <section className={parent.panel} aria-label="Hindi recordings" data-voice-left={known ? left.length : undefined}>
        {known && left.length > 0 && (
          <>
            <h2>Words to record ({left.length})</h2>
            <p className={parent.soft}>No computer voice says these well. Record each once; Sprout then uses your voice.</p>
          </>
        )}
        {known && left.length === 0 && <p data-voice-done="">Nothing to record. Sprout uses your recordings for these words.</p>}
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
        {note && <Notice role="status">{note}</Notice>}
      </section>
      {shown.map((item) => {
        const has = recorded.has(item.key);
        const mine = active === item.key;
        const here: Step = mine ? step : 'idle';
        return (
          <section key={item.key} className={`${parent.panel} ${styles.item}`} aria-label={`Record ${item.en}`} data-recording-key={item.key} data-recording-step={here} data-recorded-here={has ? '' : undefined}>
            <HindiText text={item.hi} size="xxl" block />
            <p className={styles.say} data-recording-say="">
              {item.say}
            </p>
            <p className={styles.means} data-recording-means="">
              {item.en}
            </p>
            {has && here === 'idle' && <p className={styles.kept}>Recorded. The app says this word in your voice.</p>}
            {mine && error && <Notice role="alert">{error}</Notice>}
            {here === 'recording' && <Notice role="status">Recording… say it once, clearly, then tap Stop.</Notice>}
            {here === 'working' && <Notice role="status">Tidying the take…</Notice>}
            {here === 'saving' && <Notice role="status">Saving…</Notice>}
            <CenterRow>
              {here === 'recording' ? (
                <BigButton data-record-stop="" onClick={() => void finish()}>
                  <Icon name="stop" />
                  Stop
                </BigButton>
              ) : here === 'review' ? (
                <>
                  <BigButton data-record-keep="" onClick={() => void keep(item)}>
                    <Icon name="check" />
                    Keep
                  </BigButton>
                  <BigButton tone="quiet" data-record-again="" onClick={() => void record(item)}>
                    <Icon name="repeat" />
                    Again
                  </BigButton>
                  <BigButton tone="quiet" onClick={() => take && void playBytes(take.wav)}>
                    <Icon name="speaker" />
                    Play the take
                  </BigButton>
                </>
              ) : (
                <>
                  <BigButton tone={has ? 'quiet' : 'main'} data-record-start="" disabled={busy} onClick={() => void record(item)}>
                    <Icon name="mic" />
                    {has ? 'Record again' : 'Record'}
                  </BigButton>
                  {has && (
                    <BigButton tone="quiet" disabled={busy} onClick={() => void playOurs(item)}>
                      <Icon name="play" />
                      Play our recording
                    </BigButton>
                  )}
                </>
              )}
            </CenterRow>
          </section>
        );
      })}
    </>
  );
}
