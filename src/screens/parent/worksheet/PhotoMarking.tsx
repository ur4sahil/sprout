import { useEffect, useRef, useState } from 'react';
import { markPhotoApi } from '../../../app/markPhotoApi';
import type { Marking } from '../../../app/paperMarking';
import { MAX_SHEET_PHOTOS, itemsOnPage, jobForSlot, nextSlot, pageCount, pendingEntries, withEntry } from '../../../app/photoPages';
import { changeEntries, follow, readingOf, setHold, useSheetReading } from '../../../app/sheetReading';
import type { Sheet } from '../../../app/worksheet';
import BigButton from '../../../components/BigButton';
import CenterRow from '../../../components/CenterRow';
import Icon from '../../../components/Icon';
import Notice from '../../../components/Notice';
import PhotoPicker from '../../../components/PhotoPicker';
import PhotoTile from '../../../components/PhotoTile';
import SelectField from '../../../components/SelectField';
import { now } from '../../../lib/clock';
import { logError } from '../../../lib/errorLog';
import { OfflineError, ServerError } from '../../../storage/online';
import type { Child, PhotoPage, PrintedSheet } from '../../../storage/schema';
import styles from '../Parent.module.css';

// Marking a printed sheet from photos, page by page (plan section 21, W6; the owner's choices of Dec 4, 2026). Up to
// 30 photos, one a page: "Photo of the next page" takes one with the camera, "Add photos" picks several from the photo
// library. Each photo goes up on its own as soon as it is ready (one at a time, in the background), as a job that
// lists only the questions on its page, so a failed upload or reading loses only that page and is tried again from its
// tile. Readings are kept on the printed sheet as they arrive (and the grown-up's switches below follow them), and
// the sheet is marked once every page with questions has been read. Without page numbers on record (a sheet printed
// before them, or from the device's own print) each photo is read for every question, and the sheet marks itself as
// well (the owner's choice of Dec 4, 2026): at once when the photos read give every counted question a clear reading,
// else `autoMarkMs` (30 s) after the last one was read, a wait that starts again when a photo is added or taken
// again. Nothing marks while a photo is going up, being read or failed. The photos stay in this page's memory only.
// The reading and the marking themselves are `app/sheetReading.ts`, the one reader every page shares, so they go on
// when this page is left; this page takes the photos, sends them, and tells the reader of photos not settled yet.

type Stage = 'waiting' | 'sending' | 'unsent' | 'sent' | 'skip';
interface Shot {
  id: number;
  slot: number;
  image: string; // base64 JPEG, made smaller
  stage: Stage;
  problem: string | null;
}

interface Props {
  child: Child;
  sheet: Sheet;
  record: PrintedSheet; // as the page opened: from then on this keeps it, and tells the page through onRecord
  onRecord: (record: PrintedSheet) => void; // the printed sheet with its photos' jobs and readings, as kept
  onMarked: (marking: Marking) => void;
}

const sendProblem = (error: unknown): string => {
  if (error instanceof OfflineError) return 'No internet, so this page was not sent. Tap it to try again.';
  if (error instanceof ServerError && error.status === 429) return 'Too many photos are waiting to be read. Try this page again in a few minutes.';
  if (error instanceof ServerError && error.status === 413) return 'This photo is too big to send. Take it again.';
  return 'The server could not take this photo. Tap it to try again.';
};

export default function PhotoMarking({ child, record, sheet, onRecord, onMarked }: Props) {
  const [shots, setShots] = useState<Shot[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [last, setLast] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(0); // photos being got ready, not on a tile yet
  // The printed sheet as the shared reader keeps it (app/sheetReading.ts): its photos' jobs and readings, and the
  // marking. `latest()` is the newest copy, for work that runs after a wait.
  useSheetReading();
  if (readingOf(record.id) === null) follow(child, record);
  const reading = readingOf(record.id);
  const current = reading?.record ?? record;
  const latest = (): PrintedSheet => readingOf(record.id)?.record ?? record;
  const asleep = reading?.asleep ?? false;
  const offline = reading?.offline ?? false;
  const marking = reading?.marking ?? false;
  const countdown = reading?.countdown ?? null;
  // Each photo going up holds a token; taking it again, moving or removing it takes the token away, so an answer that
  // arrives after that is not given to the page any more.
  const sending = useRef(new Map<number, number>());
  const nextToken = useRef(1);
  const nextId = useRef(1);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // The page above follows the sheet as kept, and is told when the photos have marked it.
  const marked = reading?.marked ?? null;
  useEffect(() => {
    if (marked) onMarked(marked);
    else if (current !== record) onRecord(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the kept sheet
  }, [current, marked]);

  const layout = current.pageLayout;
  const total = pageCount(layout);
  const entries = current.photoPages;

  const keepEntries = (change: (entries: PhotoPage[]) => PhotoPage[]): Promise<PrintedSheet | null> => changeEntries(record.id, change);

  const setShot = (id: number, change: Partial<Shot>): void => setShots((all) => all.map((shot) => (shot.id === id ? { ...shot, ...change } : shot)));

  // Sends the photos one at a time, in page order, in the background.
  useEffect(() => {
    if (shots.some((shot) => shot.stage === 'sending')) return;
    const due = shots.filter((shot) => shot.stage === 'waiting').sort((a, b) => a.slot - b.slot)[0];
    if (!due) return;
    const job = jobForSlot(latest(), sheet, latest().pageLayout, due.slot);
    if (!job) {
      setShot(due.id, { stage: 'skip' });
      return;
    }
    setShot(due.id, { stage: 'sending', problem: null });
    const token = nextToken.current;
    nextToken.current += 1;
    sending.current.set(due.id, token);
    const still = (): boolean => alive.current && sending.current.get(due.id) === token;
    void (async () => {
      let id: string;
      try {
        id = await markPhotoApi().send(job, [due.image]);
      } catch (problem) {
        if (!(problem instanceof OfflineError) && !(problem instanceof ServerError && problem.status === 429)) logError(problem);
        if (still()) {
          sending.current.delete(due.id);
          setShot(due.id, { stage: 'unsent', problem: sendProblem(problem) });
        }
        return;
      }
      // Taken again, moved or removed while it went up: this job is not the page's any more.
      if (!still()) return;
      sending.current.delete(due.id);
      const page = latest().pageLayout ? due.slot : null;
      await keepEntries((all) => withEntry(all, due.slot, { slot: due.slot, page, job: id, sentAt: now().toISOString(), readings: null, failed: false, whole: false }));
      if (alive.current) setShot(due.id, { stage: 'sent' });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the photos change
  }, [shots]);

  const taken = new Set([...shots.map((shot) => shot.slot), ...entries.map((entry) => entry.slot)]);
  const full = nextSlot(taken, last, total) === null;

  // New photos: each to the next page without one (or to `target`, taking that page again), made smaller and queued.
  async function addPhotos(files: File[], target: number | null): Promise<void> {
    setError(null);
    // Said at once, not after the next draw: nothing may mark while this photo is on its way.
    setHold(record.id, true);
    setAdding((count) => count + 1);
    try {
      await queuePhotos(files, target);
    } finally {
      if (alive.current) setAdding((count) => count - 1);
    }
  }

  async function queuePhotos(files: File[], target: number | null): Promise<void> {
    const filled = new Set(taken);
    let after = last;
    for (const file of files) {
      const slot = target ?? nextSlot(filled, after, total);
      if (slot === null) {
        setError(total === null ? `A sheet takes ${MAX_SHEET_PHOTOS} photos at most.` : 'Every page has a photo. Tap a page to take it again.');
        break;
      }
      let image: string;
      try {
        image = await markPhotoApi().shrink(file);
      } catch (problem) {
        logError(problem);
        setError('A photo could not be got ready. Try taking it again.');
        continue;
      }
      if (!alive.current) return;
      filled.add(slot);
      after = slot;
      const id = nextId.current;
      nextId.current += 1;
      for (const shot of shots) if (shot.slot === slot) sending.current.delete(shot.id);
      setShots((all) => [...all.filter((shot) => shot.slot !== slot), { id, slot, image, stage: 'waiting', problem: null }]);
      if (latest().photoPages.some((entry) => entry.slot === slot)) await keepEntries((all) => withEntry(all, slot, null));
      if (target !== null) break;
    }
    setLast(after);
  }

  function remove(slot: number): void {
    for (const shot of shots) if (shot.slot === slot) sending.current.delete(shot.id);
    setShots((all) => all.filter((shot) => shot.slot !== slot));
    if (latest().photoPages.some((entry) => entry.slot === slot)) void keepEntries((all) => withEntry(all, slot, null));
    setSelected(null);
  }

  function tryAgain(slot: number): void {
    const shot = shots.find((each) => each.slot === slot);
    if (!shot) return;
    if (latest().photoPages.some((entry) => entry.slot === slot)) void keepEntries((all) => withEntry(all, slot, null));
    setShot(shot.id, { stage: 'waiting', problem: null });
  }

  // A photo taken as the wrong page goes to its page; a photo already there takes this one's place. Both are sent
  // again as their new pages.
  function move(from: number, to: number): void {
    if (from === to) return;
    for (const shot of shots) if (shot.slot === from || shot.slot === to) sending.current.delete(shot.id);
    setShots((all) => all.map((shot) => (shot.slot === from ? { ...shot, slot: to, stage: 'waiting', problem: null } : shot.slot === to ? { ...shot, slot: from, stage: 'waiting', problem: null } : shot)));
    void keepEntries((all) => withEntry(withEntry(all, from, null), to, null));
    setSelected(to);
    setLast(to);
  }

  // ---- What the grid shows ----
  const slots = total !== null ? Array.from({ length: total }, (_, i) => i + 1) : [...taken].sort((a, b) => a - b);
  const readCount = entries.filter((entry) => entry.readings !== null).length;
  const beingRead = pendingEntries(entries).length > 0;
  const busy = shots.some((shot) => shot.stage === 'waiting' || shot.stage === 'sending');
  const needsPhoto = (slot: number): boolean => layout === null || itemsOnPage(sheet, layout, slot).length > 0;
  function tile(slot: number): { status: string; tone: 'empty' | 'busy' | 'done' | 'problem' | 'none' } {
    const shot = shots.find((each) => each.slot === slot);
    const entry = entries.find((each) => each.slot === slot);
    if (shot?.stage === 'waiting') return { status: 'Sending…', tone: 'busy' };
    if (shot?.stage === 'sending') return { status: 'Sending…', tone: 'busy' };
    if (shot?.stage === 'unsent') return { status: 'Could not send: tap to try again', tone: 'problem' };
    if (shot?.stage === 'skip' || (!shot && !entry && !needsPhoto(slot))) return { status: 'Nothing to mark', tone: 'none' };
    if (entry?.readings) return { status: 'Read', tone: 'done' };
    if (entry?.failed) return { status: 'Could not read: tap to try again', tone: 'problem' };
    if (entry) return { status: 'Reading… (about 2 min)', tone: 'busy' };
    return { status: 'No photo yet', tone: 'empty' };
  }
  const chosen = selected === null ? null : { slot: selected, shot: shots.find((each) => each.slot === selected) ?? null, entry: entries.find((each) => each.slot === selected) ?? null };
  const word = total !== null ? 'Page' : 'Photo';

  // The reader marks a sheet by itself (app/sheetReading.ts), but never while a photo here is being got ready or
  // sent, or could not be sent.
  const unsettled = adding > 0 || busy || shots.some((shot) => shot.stage === 'unsent');
  useEffect(() => {
    setHold(record.id, unsettled);
  }, [record.id, unsettled]);
  useEffect(() => () => setHold(record.id, false), [record.id]);

  return (
    <div className={styles.panel} data-photo-marking="" data-photo-pages={total ?? 'unknown'}>
      <p className={styles.soft}>
        {total !== null
          ? `Take a photo of each page in order, page 1 to ${total}. Each one is sent as soon as it is ready, and the marks are saved when every page has been read.`
          : 'This sheet has no page numbers on record, so take one photo of each page in order. Each one is sent as soon as it is ready and read for every question, and the sheet is marked by itself when they are all read.'}
        {layout !== null && layout.sheetPages > MAX_SHEET_PHOTOS ? ` Only the first ${MAX_SHEET_PHOTOS} pages can be photographed: mark the rest by tapping.` : ''}
      </p>
      <p className={styles.prompt} data-photo-progress="">
        {total !== null ? `${taken.size} of ${total} pages` : `${taken.size} ${taken.size === 1 ? 'photo' : 'photos'}`}
        {readCount > 0 ? ` · ${readCount} read` : ''}
      </p>
      <CenterRow>
        <PhotoPicker source="camera" disabled={full || marking} onPhotos={(files) => void addPhotos(files, null)}>
          <Icon name="camera" />
          {taken.size === 0 ? 'Mark from a photo' : 'Photo of the next page'}
        </PhotoPicker>
        <PhotoPicker source="library" tone="quiet" disabled={full || marking} onPhotos={(files) => void addPhotos(files, null)}>
          <Icon name="plus" />
          Add photos
        </PhotoPicker>
      </CenterRow>
      {slots.length > 0 && (
        <ul className={styles.photoGrid} aria-label="Photos of the pages">
          {slots.map((slot) => {
            const shown = tile(slot);
            const shot = shots.find((each) => each.slot === slot);
            return (
              <li key={slot}>
                <PhotoTile label={`${word} ${slot}`} image={shot ? `data:image/jpeg;base64,${shot.image}` : null} status={shown.status} tone={shown.tone} selected={selected === slot} data-photo-slot={slot} data-photo-state={shown.tone} onClick={() => setSelected(selected === slot ? null : slot)} />
              </li>
            );
          })}
        </ul>
      )}
      {chosen && (
        <section className={styles.panel} aria-label={`${word} ${chosen.slot}`} data-photo-chosen={chosen.slot}>
          <h3>
            {word} {chosen.slot}
          </h3>
          {chosen.shot?.problem && <Notice role="alert">{chosen.shot.problem}</Notice>}
          {chosen.entry?.failed && <Notice role="alert">The marking computer could not read this photo. Try it again, or take it again.</Notice>}
          <CenterRow>
            <PhotoPicker source="camera" disabled={marking} onPhotos={(files) => void addPhotos(files, chosen.slot)}>
              <Icon name="camera" />
              {chosen.shot || chosen.entry ? `Take ${word.toLowerCase()} ${chosen.slot} again` : `Take ${word.toLowerCase()} ${chosen.slot}`}
            </PhotoPicker>
            {chosen.shot && (chosen.shot.stage === 'unsent' || chosen.entry?.failed === true) && (
              <BigButton tone="quiet" onClick={() => tryAgain(chosen.slot)}>
                <Icon name="repeat" />
                Try again
              </BigButton>
            )}
            {(chosen.shot || chosen.entry) && (
              <BigButton tone="quiet" onClick={() => remove(chosen.slot)}>
                <Icon name="close" />
                Remove
              </BigButton>
            )}
          </CenterRow>
          {total !== null && chosen.shot && (
            <SelectField
              label="This photo is page"
              value={String(chosen.slot)}
              options={slots.filter((slot) => slot === chosen.slot || !entries.some((entry) => entry.slot === slot) || shots.some((shot) => shot.slot === slot)).map((slot) => ({ value: String(slot), label: `Page ${slot}` }))}
              onValue={(value) => move(chosen.slot, Number(value))}
            />
          )}
        </section>
      )}
      {beingRead && <Notice role="status">{asleep ? 'Waiting for the marking computer to wake up. You can leave this page and come back.' : 'Reading the photos…'}</Notice>}
      {offline && beingRead && <Notice role="status">No internet just now. The marks will be fetched when it is back.</Notice>}
      {countdown !== null && (
        <p className={styles.soft} role="status" data-photo-countdown={countdown}>
          Marking in {countdown} s… add another photo to wait
        </p>
      )}
      {(error ?? reading?.error) && <Notice role="alert">{error ?? reading?.error}</Notice>}
    </div>
  );
}
