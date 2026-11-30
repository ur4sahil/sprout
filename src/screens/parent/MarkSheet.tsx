import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { markPhotoApi, photoTiming } from '../../app/markPhotoApi';
import { markSheet } from '../../app/paperMarking';
import { keyAnswer, markFromPhoto, photoJob, photoResultSchema } from '../../app/photoMarking';
import { requestSkills } from '../../app/planSheet';
import type { Sheet } from '../../app/worksheet';
import { buildSheet } from '../../app/worksheet';
import BigButton from '../../components/BigButton';
import CenterRow from '../../components/CenterRow';
import Icon from '../../components/Icon';
import Notice from '../../components/Notice';
import PhotoPicker from '../../components/PhotoPicker';
import ToggleField from '../../components/ToggleField';
import { now } from '../../lib/clock';
import { logError } from '../../lib/errorLog';
import { openRepo } from '../../storage/index';
import { OfflineError, ServerError } from '../../storage/online';
import type { Child, PrintedSheet } from '../../storage/schema';
import ParentArea from './ParentArea';
import styles from './Parent.module.css';

type Found = { child: Child; record: PrintedSheet; sheet: Sheet };
// What photo marking is doing: photos taken and not sent yet, sending, or waiting for the reading.
type Photo = { step: 'idle' } | { step: 'taken'; photos: string[] } | { step: 'sending'; photos: string[] };

// /parent/worksheets/:childId/mark/:sheetId: marking a printed sheet (plan section 21, W3). Every numbered question
// with its words and the answer from the key. All start as right; the grown-up taps the ones that were wrong, then
// Save. The answers then count like answers in the app, for the day the sheet was printed for. A sheet is marked once.
// Or (W6) "Mark from a photo": one photo a page goes to the marking computer at home, which reads what the child wrote;
// the page compares it with the key and saves the marks straight away. Tap-to-mark stays while it waits.
export default function MarkSheet() {
  const navigate = useNavigate();
  const { childId = '', sheetId = '' } = useParams();
  const [found, setFound] = useState<Found | null | 'missing'>(null);
  const [wrong, setWrong] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [photo, setPhoto] = useState<Photo>({ step: 'idle' });
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [asleep, setAsleep] = useState(false);
  const [offline, setOffline] = useState(false);
  const [fromPhoto, setFromPhoto] = useState<number[] | null>(null); // the questions the photo showed wrong
  const latest = useRef<Found | null>(null);
  useEffect(() => {
    latest.current = found === null || found === 'missing' ? null : found;
  }, [found]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const { repo } = await openRepo();
      const child = (await repo.listChildren()).find((each) => each.id === childId);
      const record = child ? (await repo.listPrintedSheets(child.id)).find((each) => each.id === sheetId) : undefined;
      if (!alive) return;
      if (!child || !record) {
        setFound('missing');
        return;
      }
      // Built from its record, so it is exactly the sheet that was printed.
      setFound({ child, record, sheet: buildSheet(requestSkills(record.request), [], record.request) });
      setWrong(new Set(record.wrong));
    })().catch((error: unknown) => {
      logError(error);
      if (alive) setFound('missing');
    });
    return () => {
      alive = false;
    };
  }, [childId, sheetId]);

  // A photo sent and not read yet: ask every few seconds until it is, and stop on leaving the page. The job is kept on
  // the printed sheet, so this picks up again when the page opens later.
  const jobId = found !== null && found !== 'missing' && found.record.markedAt === null ? found.record.photoJob : null;
  useEffect(() => {
    if (jobId === null) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const started = now().getTime();

    // Forgets the job on the sheet, so the page stops asking about it. The sheet stays unmarked.
    async function forget(message: string): Promise<void> {
      setPhotoError(message);
      const current = latest.current;
      if (!current) return;
      const record: PrintedSheet = { ...current.record, photoJob: null, updatedAt: now().toISOString() };
      try {
        const { repo } = await openRepo();
        await repo.savePrintedSheet(record);
      } catch (error) {
        logError(error);
      }
      if (alive) setFound({ ...current, record });
    }

    // Marks the sheet from what was read. True when it is finished with (marked, or already marked elsewhere).
    async function markFrom(result: unknown): Promise<boolean> {
      const current = latest.current;
      const read = photoResultSchema.safeParse(result);
      if (!current) return true;
      if (!read.success) {
        await forget('The marking computer sent back something this app cannot read. Mark the sheet by tapping, or send the photos again.');
        return true;
      }
      try {
        const { repo } = await openRepo();
        const saved = (await repo.listPrintedSheets(current.child.id)).find((each) => each.id === current.record.id);
        if (saved && saved.markedAt !== null) {
          if (alive) setFound({ ...current, record: saved });
          return true;
        }
        const marking = markFromPhoto({ child: current.child, printed: saved ?? current.record, built: current.sheet, states: await repo.getSkillStates(current.child.id), readings: read.data.readings, at: now() });
        await repo.saveMarking(marking);
        if (alive) {
          setFound({ ...current, record: marking.sheet });
          setWrong(new Set(marking.sheet.wrong));
          setFromPhoto(marking.sheet.wrong);
          setPhotoError(null);
        }
        return true;
      } catch (error) {
        logError(error);
        if (alive) setPhotoError('The marks from the photo could not be saved. Trying again.');
        return false;
      }
    }

    async function look(): Promise<void> {
      try {
        const state = await markPhotoApi().check(jobId as string);
        if (!alive) return;
        setOffline(false);
        if (state.status === 'done') {
          if (await markFrom(state.result)) return;
        } else if (state.status === 'failed') {
          await forget('The marking computer could not read the photos. Mark the sheet by tapping, or send the photos again.');
          return;
        } else {
          const since = Number.isNaN(Date.parse(state.created)) ? started : Date.parse(state.created);
          setAsleep(state.status === 'waiting' && now().getTime() - since >= photoTiming().asleepMs);
        }
      } catch (error) {
        if (!alive) return;
        if (error instanceof ServerError && error.status === 404) {
          await forget('The photos are no longer on the server. Mark the sheet by tapping, or send the photos again.');
          return;
        }
        if (!(error instanceof OfflineError)) logError(error);
        setOffline(true);
      }
      if (alive) timer = setTimeout(() => void look(), photoTiming().pollMs);
    }

    void look();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [jobId]);

  const back = (): void => {
    void navigate(`/parent/worksheets/${encodeURIComponent(childId)}`, { replace: true });
  };

  async function save(): Promise<void> {
    if (found === null || found === 'missing' || found.record.markedAt !== null) return;
    setSaving(true);
    setSaveError(false);
    try {
      const { repo } = await openRepo();
      const marking = markSheet({ child: found.child, printed: found.record, built: found.sheet, states: await repo.getSkillStates(found.child.id), wrong, at: now() });
      await repo.saveMarking(marking);
      setFound({ ...found, record: marking.sheet });
    } catch (error) {
      logError(error);
      setSaveError(true);
    }
    setSaving(false);
  }

  async function addPhotos(files: File[]): Promise<void> {
    setPhotoError(null);
    const before = photo.step === 'taken' ? photo.photos : [];
    try {
      const made: string[] = [];
      for (const file of files) made.push(await markPhotoApi().shrink(file));
      setPhoto({ step: 'taken', photos: [...before, ...made] });
    } catch (error) {
      logError(error);
      setPhotoError('The photo could not be got ready. Try taking it again.');
    }
  }

  async function sendPhotos(): Promise<void> {
    if (found === null || found === 'missing' || photo.step !== 'taken') return;
    const photos = photo.photos;
    setPhoto({ step: 'sending', photos });
    setPhotoError(null);
    let id: string;
    try {
      id = await markPhotoApi().send(photoJob(found.record, found.sheet, photos.length), photos);
    } catch (error) {
      if (!(error instanceof OfflineError)) logError(error);
      setPhoto({ step: 'taken', photos });
      setPhotoError(error instanceof OfflineError ? 'No internet, so the photos were not sent. The sheet is not marked. Try again when you are online.' : 'The server could not take the photos. The sheet is not marked. Try again, or mark it by tapping.');
      return;
    }
    const record: PrintedSheet = { ...found.record, photoJob: id, updatedAt: now().toISOString() };
    setPhoto({ step: 'idle' });
    setAsleep(false);
    setFound({ ...found, record });
    try {
      const { repo } = await openRepo();
      await repo.savePrintedSheet(record);
    } catch (error) {
      logError(error);
      setPhotoError('The photos were sent, but this iPad could not note it. Stay on this page until the marks arrive.');
    }
  }

  const marked = found !== null && found !== 'missing' && found.record.markedAt !== null;
  const reading = !marked && jobId !== null;
  return (
    <ParentArea page="worksheets" title="Mark a sheet" done={back}>
      {found === 'missing' && <Notice role="alert">This sheet could not be found.</Notice>}
      {found && found !== 'missing' && (
        <section className={styles.panel} aria-label="Marking" data-marking={found.record.id}>
          <p className={styles.soft}>
            {found.record.title} · printed for {found.record.day} · sheet {found.record.request.seed}
          </p>
          {marked && fromPhoto !== null && (
            <div data-photo-marked="">
              <Notice role="status">
                Marked from the photo: {found.record.right} of {found.record.counted} right. These answers count for {found.record.day}.
              </Notice>
              {fromPhoto.length > 0 && (
                <ul className={styles.soft} aria-label="Wrong on the photo">
                  {found.sheet.items
                    .filter((item) => fromPhoto.includes(item.number))
                    .map((item) => (
                      <li key={item.number} data-photo-wrong={item.number}>
                        {item.number}. {item.prompt} The answer is {keyAnswer(item)}.
                      </li>
                    ))}
                </ul>
              )}
            </div>
          )}
          {marked && fromPhoto === null && (
            <Notice role="status">
              Marked: {found.record.right} of {found.record.counted} right. These answers count for {found.record.day}.
            </Notice>
          )}
          {!marked && (
            <div className={styles.panel} data-photo-marking="">
              {reading ? (
                <Notice role="status">{asleep ? 'Waiting for the marking computer to wake up. You can leave this page and come back.' : 'Reading the photo…'}</Notice>
              ) : (
                <>
                  <p className={styles.soft}>
                    {photo.step === 'idle' ? 'Take one photo of each page of the finished sheet. The marking computer at home reads it and the marks are saved.' : `${photo.photos.length} ${photo.photos.length === 1 ? 'photo' : 'photos'} ready.`}
                  </p>
                  <CenterRow>
                    <PhotoPicker disabled={photo.step === 'sending'} onPhotos={(files) => void addPhotos(files)}>
                      <Icon name="camera" />
                      {photo.step === 'idle' ? 'Mark from a photo' : 'Photo of the next page'}
                    </PhotoPicker>
                    {photo.step !== 'idle' && (
                      <BigButton tone="quiet" disabled={photo.step === 'sending'} onClick={() => void sendPhotos()}>
                        <Icon name="check" />
                        {photo.step === 'sending' ? 'Sending…' : 'Send for marking'}
                      </BigButton>
                    )}
                  </CenterRow>
                </>
              )}
              {offline && reading && <Notice role="status">No internet just now. The marks will be fetched when it is back.</Notice>}
              {photoError && <Notice role="alert">{photoError}</Notice>}
            </div>
          )}
          {!marked && <p className={styles.soft}>Or tap each question that was wrong, then Save. Questions done together are not counted.</p>}
          {found.sheet.items.map((item) => (
            <div key={item.number} className={styles.logged} data-mark-question={item.number} data-together={item.together ? '' : undefined}>
              <p className={styles.prompt}>
                {item.number}. {item.prompt}
              </p>
              <p className={styles.small}>
                Answer: {item.answer} ({item.skill.code} {item.skill.name})
              </p>
              {item.together ? (
                <p className={styles.small}>Done together: not counted.</p>
              ) : (
                <ToggleField
                  label={`${item.number} was wrong`}
                  checked={wrong.has(item.number)}
                  disabled={marked || saving}
                  onChange={(on) =>
                    setWrong((now) => {
                      const next = new Set(now);
                      if (on) next.add(item.number);
                      else next.delete(item.number);
                      return next;
                    })
                  }
                />
              )}
            </div>
          ))}
          {saveError && <Notice role="alert">The marks could not be saved. Tap Save to try again.</Notice>}
          {!marked && (
            <BigButton disabled={saving} onClick={() => void save()}>
              <Icon name="check" />
              Save marks
            </BigButton>
          )}
        </section>
      )}
    </ParentArea>
  );
}
