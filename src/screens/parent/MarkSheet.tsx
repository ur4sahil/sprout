import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { Marking } from '../../app/paperMarking';
import { countedItems, markSheet } from '../../app/paperMarking';
import { isRead, keyAnswer, readingIsRight } from '../../app/photoMarking';
import { isPending, isPhoto, mergedReadings } from '../../app/photoPages';
import { requestSkills } from '../../app/planSheet';
import { markedNumbers, notMarkedCount, sheetAnswers } from '../../app/sheetMarks';
import { adopt } from '../../app/sheetReading';
import type { Sheet, SheetItem } from '../../app/worksheet';
import { buildSheet } from '../../app/worksheet';
import BigButton from '../../components/BigButton';
import Icon from '../../components/Icon';
import Notice from '../../components/Notice';
import ToggleField from '../../components/ToggleField';
import { now } from '../../lib/clock';
import { logError } from '../../lib/errorLog';
import { openRepo } from '../../storage/index';
import type { Attempt, Child, PrintedSheet } from '../../storage/schema';
import ParentArea from './ParentArea';
import styles from './Parent.module.css';
import PhotoMarking from './worksheet/PhotoMarking';
import UndoMarking from './worksheet/UndoMarking';

type Found = { child: Child; record: PrintedSheet; sheet: Sheet };

// /parent/worksheets/:childId/mark/:sheetId: marking a printed sheet (plan section 21, W3). Every numbered question
// with its words and the answer from the key. All start as right; the grown-up taps the ones that were wrong, then
// Save. The answers then count like answers in the app, for the day the sheet was printed for. A sheet is marked once.
// Or (W6) "Mark from a photo" (`PhotoMarking`): one photo a page, each sent on its own as soon as it is taken, goes to
// the marking computer at home, which reads what the child wrote; the page compares it with the key and saves the
// marks once every page is read. Tap-to-mark stays throughout, and its switches follow each page's reading as it
// arrives (a question the grown-up has switched already is left as it is). A marked sheet has "Undo marking"
// (`UndoMarking`), right beside the score when photos marked it, because a photo reading can be wrong: the sheet goes
// back to not marked and can be marked again by tapping or from new photos.
// Right, wrong or not marked (the owner's choice, Dec 5, 2026): each counted question also has a "not marked" switch.
// A question left not marked makes no answer and moves no score; on a marked sheet the questions not marked (those
// with no paper answer of its round, app/sheetMarks.ts) can still be marked: switch "not marked" off on them and
// "Save these marks" adds just those answers, without undoing the sheet.
export default function MarkSheet() {
  const navigate = useNavigate();
  const { childId = '', sheetId = '' } = useParams();
  const [found, setFound] = useState<Found | null | 'missing'>(null);
  const [wrong, setWrong] = useState<Set<number>>(new Set());
  const [skipped, setSkipped] = useState<Set<number>>(new Set()); // the questions left not marked
  // For a marked sheet: the paper answers its marking has so far. Their questions are settled; the others can be added.
  const [answers, setAnswers] = useState<Attempt[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [fromPhoto, setFromPhoto] = useState<number[] | null>(null); // the questions the photos showed wrong
  // The questions whose switch has been set from a reading, or by the grown-up: a later reading leaves them alone.
  const settled = useRef<Set<number>>(new Set());
  // What the photos last said of each question, so a switch follows a reading that changes (a second photo makes an
  // unclear one clear) but never one the grown-up set by hand.
  const applied = useRef<Map<number, string>>(new Map());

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
      const sheet = buildSheet(requestSkills(record.request), [], record.request);
      const saved = record.markedAt === null ? [] : sheetAnswers(record, await repo.listAttempts(child.id, {}));
      if (!alive) return;
      const have = markedNumbers(record, saved);
      setFound({ child, record, sheet });
      setAnswers(saved);
      setSkipped(new Set(record.markedAt === null ? [] : countedItems(sheet).flatMap((item) => (have.has(item.number) ? [] : [item.number]))));
      setWrong(new Set(record.wrong));
      settled.current = new Set();
    applied.current = new Map();
      applied.current = new Map();
    })().catch((error: unknown) => {
      logError(error);
      if (alive) setFound('missing');
    });
    return () => {
      alive = false;
    };
  }, [childId, sheetId]);

  // Each reading as it arrives sets the switch of its question, so the grown-up can save at any time with what the
  // photos have shown so far.
  const photoPages = found !== null && found !== 'missing' && found.record.markedAt === null ? found.record.photoPages : null;
  useEffect(() => {
    if (photoPages === null || found === null || found === 'missing') return;
    const readings = mergedReadings(photoPages);
    // Once the photos are all read, a question none of them read is left not marked too: Save marks then keeps only
    // what was read or set by hand (a sheet printed without page marks is never marked by its photos alone).
    const photos = photoPages.filter(isPhoto);
    const allRead = photos.some((photo) => photo.readings !== null) && !photos.some(isPending);
    const NONE = '(none)';
    // A reading taken back (its photo was given up as not believable) leaves its question not marked as well.
    const said = (item: SheetItem): string | undefined => readings[String(item.number)] ?? (allRead || applied.current.has(item.number) ? NONE : undefined);
    const fresh = countedItems(found.sheet).filter((item) => !settled.current.has(item.number) && said(item) !== undefined && applied.current.get(item.number) !== said(item));
    if (fresh.length === 0) return;
    for (const item of fresh) applied.current.set(item.number, said(item) ?? NONE);
    // A question the photos could not make out is left not marked, never wrong.
    const read = fresh.filter((item) => isRead(readings[String(item.number)]));
    setWrong((was) => {
      const next = new Set(was);
      for (const item of read) {
        if (readingIsRight(item, readings[String(item.number)])) next.delete(item.number);
        else next.add(item.number);
      }
      return next;
    });
    setSkipped((was) => {
      const next = new Set(was);
      for (const item of fresh) {
        if (isRead(readings[String(item.number)])) next.delete(item.number);
        else next.add(item.number);
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the readings
  }, [photoPages]);

  // The sheet as marked just now: its answers, and the questions it left not marked.
  const taken = (marking: Marking, sheet: Sheet, before: readonly Attempt[]): void => {
    const all = [...before, ...marking.attempts];
    const have = markedNumbers(marking.sheet, all);
    setAnswers(all);
    setSkipped(new Set(countedItems(sheet).flatMap((item) => (have.has(item.number) ? [] : [item.number]))));
    setWrong(new Set(marking.sheet.wrong));
  };

  const photoMarked = (marking: Marking): void => {
    setFound((was) => (was === null || was === 'missing' ? was : { ...was, record: marking.sheet }));
    if (found !== null && found !== 'missing') taken(marking, found.sheet, []);
    setFromPhoto(marking.sheet.wrong);
  };

  const unmarked = (record: PrintedSheet): void => {
    setFound((was) => (was === null || was === 'missing' ? was : { ...was, record }));
    setWrong(new Set());
    setSkipped(new Set());
    setAnswers([]);
    setFromPhoto(null);
    settled.current = new Set();
    applied.current = new Map();
  };

  const back = (): void => {
    void navigate(`/parent/worksheets/${encodeURIComponent(childId)}`, { replace: true });
  };

  // Save: on a sheet not marked yet, every question but the ones left not marked; on a marked sheet, just the
  // questions that were not marked and now are.
  async function save(): Promise<void> {
    if (found === null || found === 'missing') return;
    const adding = found.record.markedAt !== null;
    const have = markedNumbers(found.record, answers);
    const chosen = new Set(countedItems(found.sheet).flatMap((item) => (have.has(item.number) || skipped.has(item.number) ? [] : [item.number])));
    if (chosen.size === 0) return;
    setSaving(true);
    setSaveError(false);
    try {
      const { repo } = await openRepo();
      const marking = markSheet({ child: found.child, printed: found.record, built: found.sheet, states: await repo.getSkillStates(found.child.id), wrong, at: now(), marked: chosen, already: adding ? answers : [] });
      await repo.saveMarking(marking);
      // The reader of the sheet's photos stops: it is marked.
      adopt(marking.sheet);
      setFound({ ...found, record: marking.sheet });
      taken(marking, found.sheet, adding ? answers : []);
    } catch (error) {
      logError(error);
      setSaveError(true);
    }
    setSaving(false);
  }

  const marked = found !== null && found !== 'missing' && found.record.markedAt !== null;
  const have = found !== null && found !== 'missing' ? markedNumbers(found.record, answers) : new Set<number>();
  const left = found !== null && found !== 'missing' ? notMarkedCount(found.record) : 0;
  // On a marked sheet: the answers on this device are the marking's (they arrive apart from the sheet on a sync).
  const whole = found !== null && found !== 'missing' && (!marked || answers.length === found.record.counted);
  const toAdd = found !== null && found !== 'missing' ? countedItems(found.sheet).filter((item) => !have.has(item.number) && !skipped.has(item.number)).length : 0;
  const leftWords = left > 0 ? ` · ${left} not marked` : '';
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
                Marked from the photos: {found.record.right} of {found.record.counted} right{leftWords}. These answers count for {found.record.day}.
              </Notice>
              <UndoMarking child={found.child} sheet={found.record} onUndone={unmarked} />
              {fromPhoto.length > 0 && (
                <ul className={styles.soft} aria-label="Wrong on the photos">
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
            <div data-sheet-marked="">
              <Notice role="status">
                Marked: {found.record.right} of {found.record.counted} right{leftWords}. These answers count for {found.record.day}.
              </Notice>
              <UndoMarking child={found.child} sheet={found.record} onUndone={unmarked} />
            </div>
          )}
          {!marked && <PhotoMarking key={found.record.id} child={found.child} record={found.record} sheet={found.sheet} onRecord={(record) => setFound((was) => (was === null || was === 'missing' ? was : { ...was, record }))} onMarked={photoMarked} />}
          {!marked && <p className={styles.soft}>Or tap each question that was wrong, then Save. Switch on “not marked” for a question to leave it out: it is not counted right or wrong, and can be marked later. Questions done together are not counted.</p>}
          {marked && left > 0 && whole && (
            <p className={styles.soft} data-not-marked-note="">
              {left} {left === 1 ? 'question is' : 'questions are'} not marked: nothing was counted for {left === 1 ? 'it' : 'them'}. To mark one now, switch off its “not marked”, tap it if it was wrong, then Save these marks.
            </p>
          )}
          {marked && !whole && <Notice role="status">This sheet’s answers are still arriving on this device. Its questions can be marked here once they are all in.</Notice>}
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
                (() => {
                  const settledAlready = marked && (have.has(item.number) || !whole);
                  const none = !have.has(item.number) && (skipped.has(item.number) || (marked && !whole));
                  return (
                    <div data-mark-state={none ? 'none' : wrong.has(item.number) ? 'wrong' : 'right'}>
                      {none && <p className={styles.small}>Not marked: no answer is counted for it.</p>}
                      <ToggleField
                        label={`${item.number} was wrong`}
                        checked={wrong.has(item.number) && !none}
                        disabled={settledAlready || saving || none}
                        onChange={(on) => {
                          settled.current.add(item.number);
                          setWrong((now) => {
                            const next = new Set(now);
                            if (on) next.add(item.number);
                            else next.delete(item.number);
                            return next;
                          });
                        }}
                      />
                      {!settledAlready && (
                        <ToggleField
                          label={`${item.number} not marked`}
                          checked={none}
                          disabled={saving}
                          onChange={(on) => {
                            settled.current.add(item.number);
                            setSkipped((now) => {
                              const next = new Set(now);
                              if (on) next.add(item.number);
                              else next.delete(item.number);
                              return next;
                            });
                          }}
                        />
                      )}
                    </div>
                  );
                })()
              )}
            </div>
          ))}
          {saveError && <Notice role="alert">The marks could not be saved. Tap Save to try again.</Notice>}
          {!marked && (
            <BigButton disabled={saving || toAdd === 0} onClick={() => void save()}>
              <Icon name="check" />
              Save marks
            </BigButton>
          )}
          {marked && whole && toAdd > 0 && (
            <BigButton disabled={saving} onClick={() => void save()} data-add-marks={toAdd}>
              <Icon name="check" />
              Save these marks ({toAdd})
            </BigButton>
          )}
        </section>
      )}
    </ParentArea>
  );
}
