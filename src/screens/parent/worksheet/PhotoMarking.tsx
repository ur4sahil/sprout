import { useEffect, useRef, useState } from 'react';
import { markPhotoApi, photoTiming } from '../../../app/markPhotoApi';
import type { Marking } from '../../../app/paperMarking';
import { markFromPhoto, photoResultSchema } from '../../../app/photoMarking';
import { MAX_SHEET_PHOTOS, autoMark, itemsOnPage, jobForSlot, legacyEntry, mergedReadings, nextSlot, pageCount, pendingEntries, readEnough, withEntry } from '../../../app/photoPages';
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
import { openRepo } from '../../../storage/index';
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
  const [asleep, setAsleep] = useState(false);
  const [offline, setOffline] = useState(false);
  const [marking, setMarking] = useState(false);
  const [adding, setAdding] = useState(0); // photos being got ready, not on a tile yet
  const [countdown, setCountdown] = useState<number | null>(null); // seconds until the sheet marks itself
  // The printed sheet as this keeps it: changed only here, so two changes made close together both stay.
  const [current, setCurrent] = useState(record);
  const latest = useRef(record);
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

  const layout = current.pageLayout;
  const total = pageCount(layout);
  const entries = current.photoPages;

  // Keeps the photos' jobs on the printed sheet, worked out from the newest copy, so two answers arriving together
  // both stay.
  async function keepEntries(change: (entries: PhotoPage[]) => PhotoPage[]): Promise<PrintedSheet> {
    const next: PrintedSheet = { ...latest.current, photoPages: change(latest.current.photoPages), photoJob: null, updatedAt: now().toISOString() };
    latest.current = next;
    setCurrent(next);
    onRecord(next);
    try {
      const { repo } = await openRepo();
      await repo.savePrintedSheet(next);
    } catch (problem) {
      logError(problem);
      if (alive.current) setError('This iPad could not note the photos sent. Stay on this page until the marks arrive.');
    }
    return next;
  }

  // A job of the whole sheet sent before Dec 4, 2026 is followed like any photo.
  useEffect(() => {
    const old = legacyEntry(latest.current);
    if (old && latest.current.photoPages.length === 0) void keepEntries(() => [old]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page opens
  }, []);

  const setShot = (id: number, change: Partial<Shot>): void => setShots((all) => all.map((shot) => (shot.id === id ? { ...shot, ...change } : shot)));

  // Sends the photos one at a time, in page order, in the background.
  useEffect(() => {
    if (shots.some((shot) => shot.stage === 'sending')) return;
    const due = shots.filter((shot) => shot.stage === 'waiting').sort((a, b) => a.slot - b.slot)[0];
    if (!due) return;
    const job = jobForSlot(latest.current, sheet, latest.current.pageLayout, due.slot);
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
      const page = latest.current.pageLayout ? due.slot : null;
      await keepEntries((all) => withEntry(all, due.slot, { slot: due.slot, page, job: id, sentAt: now().toISOString(), readings: null, failed: false, whole: false }));
      if (alive.current) setShot(due.id, { stage: 'sent' });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the photos change
  }, [shots]);

  // Marks the sheet from every photo read so far. False when it could not be saved.
  async function markNow(): Promise<boolean> {
    setMarking(true);
    try {
      const { repo } = await openRepo();
      const saved = (await repo.listPrintedSheets(child.id)).find((each) => each.id === latest.current.id);
      if (saved && saved.markedAt !== null) {
        onRecord(saved);
        return true;
      }
      const printed = { ...(saved ?? latest.current), photoPages: latest.current.photoPages, photoJob: null };
      const result = markFromPhoto({ child, printed, built: sheet, states: await repo.getSkillStates(child.id), readings: mergedReadings(printed.photoPages), at: now() });
      await repo.saveMarking(result);
      if (alive.current) setError(null);
      onMarked(result);
      return true;
    } catch (problem) {
      logError(problem);
      if (alive.current) setError('The marks from the photos could not be saved. Trying again.');
      return false;
    } finally {
      if (alive.current) setMarking(false);
    }
  }

  // Asks about the photos being read, a few at a time (the oldest first: they are read in that order), and keeps
  // each reading as it arrives. Stops on leaving the page; the jobs are on the printed sheet, so it picks up again.
  const pendingKey = pendingEntries(entries)
    .map((entry) => entry.job)
    .join(',');
  useEffect(() => {
    if (pendingKey === '' && !readEnough(latest.current.photoPages, sheet, latest.current.pageLayout)) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    async function look(): Promise<void> {
      for (const [place, entry] of pendingEntries(latest.current.photoPages).slice(0, 3).entries()) {
        let readings: Record<string, string> | null = null;
        let failed = false;
        try {
          const state = await markPhotoApi().check(entry.job);
          if (stop) return;
          setOffline(false);
          if (state.status === 'done') {
            const read = photoResultSchema.safeParse(state.result);
            if (read.success) readings = read.data.readings;
            else failed = true;
          } else if (state.status === 'failed') failed = true;
          else if (place === 0) {
            // The oldest photo still waiting a minute: the marking computer is asleep.
            const since = Date.parse(state.created);
            setAsleep(state.status === 'waiting' && !Number.isNaN(since) && now().getTime() - since >= photoTiming().asleepMs);
          }
        } catch (problem) {
          if (stop) return;
          if (problem instanceof ServerError && problem.status === 404) failed = true;
          else {
            if (!(problem instanceof OfflineError)) logError(problem);
            setOffline(true);
            break;
          }
        }
        if (readings !== null || failed) {
          const found = { ...entry, readings, failed };
          await keepEntries((all) => all.map((each) => (each.job === entry.job ? found : each)));
        }
      }
      if (stop) return;
      const ready = readEnough(latest.current.photoPages, sheet, latest.current.pageLayout);
      if (ready && (await markNow())) return;
      if (stop) return;
      if (ready || pendingEntries(latest.current.photoPages).length > 0) timer = setTimeout(() => void look(), photoTiming().pollMs);
    }
    void look();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the jobs still being read
  }, [pendingKey]);

  const taken = new Set([...shots.map((shot) => shot.slot), ...entries.map((entry) => entry.slot)]);
  const full = nextSlot(taken, last, total) === null;

  // New photos: each to the next page without one (or to `target`, taking that page again), made smaller and queued.
  async function addPhotos(files: File[], target: number | null): Promise<void> {
    setError(null);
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
      if (latest.current.photoPages.some((entry) => entry.slot === slot)) await keepEntries((all) => withEntry(all, slot, null));
      if (target !== null) break;
    }
    setLast(after);
  }

  function remove(slot: number): void {
    for (const shot of shots) if (shot.slot === slot) sending.current.delete(shot.id);
    setShots((all) => all.filter((shot) => shot.slot !== slot));
    if (latest.current.photoPages.some((entry) => entry.slot === slot)) void keepEntries((all) => withEntry(all, slot, null));
    setSelected(null);
  }

  function tryAgain(slot: number): void {
    const shot = shots.find((each) => each.slot === slot);
    if (!shot) return;
    if (latest.current.photoPages.some((entry) => entry.slot === slot)) void keepEntries((all) => withEntry(all, slot, null));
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
  const reading = pendingEntries(entries).length > 0;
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

  // A sheet with no page layout marks itself from its photos: at once when every counted question has a clear reading,
  // else after a wait in which another photo may be added. Any photo added, taken again or removed starts it afresh,
  // and nothing happens while a photo is going up, being read or failed. A save that fails is tried again.
  const unsettled = adding > 0 || busy || shots.some((shot) => shot.stage === 'unsent');
  const auto = autoMark(entries, sheet, layout, unsettled);
  const readKey = entries.map((entry) => entry.job).join(',');
  useEffect(() => {
    setCountdown(null);
    if (auto === 'no') return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    async function mark(): Promise<void> {
      if (stop || (await markNow()) || stop) return;
      timer = setTimeout(() => void mark(), photoTiming().pollMs);
    }
    let left = auto === 'now' ? 0 : photoTiming().autoMarkMs;
    function tick(): void {
      if (left <= 0) {
        setCountdown(null);
        void mark();
        return;
      }
      setCountdown(Math.ceil(left / 1000));
      const step = Math.min(1000, left);
      timer = setTimeout(() => {
        left -= step;
        tick();
      }, step);
    }
    tick();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the photos read
  }, [auto, readKey]);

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
      {reading && <Notice role="status">{asleep ? 'Waiting for the marking computer to wake up. You can leave this page and come back.' : 'Reading the photos…'}</Notice>}
      {offline && reading && <Notice role="status">No internet just now. The marks will be fetched when it is back.</Notice>}
      {countdown !== null && (
        <p className={styles.soft} role="status" data-photo-countdown={countdown}>
          Marking in {countdown} s… add another photo to wait
        </p>
      )}
      {error && <Notice role="alert">{error}</Notice>}
    </div>
  );
}
