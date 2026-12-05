import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { Marking } from '../../app/paperMarking';
import { countedItems, markSheet } from '../../app/paperMarking';
import { keyAnswer, readingIsRight } from '../../app/photoMarking';
import { mergedReadings } from '../../app/photoPages';
import { requestSkills } from '../../app/planSheet';
import { adopt } from '../../app/sheetReading';
import type { Sheet } from '../../app/worksheet';
import { buildSheet } from '../../app/worksheet';
import BigButton from '../../components/BigButton';
import Icon from '../../components/Icon';
import Notice from '../../components/Notice';
import ToggleField from '../../components/ToggleField';
import { now } from '../../lib/clock';
import { logError } from '../../lib/errorLog';
import { openRepo } from '../../storage/index';
import type { Child, PrintedSheet } from '../../storage/schema';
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
export default function MarkSheet() {
  const navigate = useNavigate();
  const { childId = '', sheetId = '' } = useParams();
  const [found, setFound] = useState<Found | null | 'missing'>(null);
  const [wrong, setWrong] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [fromPhoto, setFromPhoto] = useState<number[] | null>(null); // the questions the photos showed wrong
  // The questions whose switch has been set from a reading, or by the grown-up: a later reading leaves them alone.
  const settled = useRef<Set<number>>(new Set());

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
      settled.current = new Set();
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
    const fresh = countedItems(found.sheet).filter((item) => !settled.current.has(item.number) && readings[String(item.number)] !== undefined);
    if (fresh.length === 0) return;
    for (const item of fresh) settled.current.add(item.number);
    setWrong((was) => {
      const next = new Set(was);
      for (const item of fresh) {
        if (readingIsRight(item, readings[String(item.number)])) next.delete(item.number);
        else next.add(item.number);
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the readings
  }, [photoPages]);

  const photoMarked = (marking: Marking): void => {
    setFound((was) => (was === null || was === 'missing' ? was : { ...was, record: marking.sheet }));
    setWrong(new Set(marking.sheet.wrong));
    setFromPhoto(marking.sheet.wrong);
  };

  const unmarked = (record: PrintedSheet): void => {
    setFound((was) => (was === null || was === 'missing' ? was : { ...was, record }));
    setWrong(new Set());
    setFromPhoto(null);
    settled.current = new Set();
  };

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
      // The reader of the sheet's photos stops: it is marked.
      adopt(marking.sheet);
      setFound({ ...found, record: marking.sheet });
    } catch (error) {
      logError(error);
      setSaveError(true);
    }
    setSaving(false);
  }

  const marked = found !== null && found !== 'missing' && found.record.markedAt !== null;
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
                Marked from the photos: {found.record.right} of {found.record.counted} right. These answers count for {found.record.day}.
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
                Marked: {found.record.right} of {found.record.counted} right. These answers count for {found.record.day}.
              </Notice>
              <UndoMarking child={found.child} sheet={found.record} onUndone={unmarked} />
            </div>
          )}
          {!marked && <PhotoMarking key={found.record.id} child={found.child} record={found.record} sheet={found.sheet} onRecord={(record) => setFound((was) => (was === null || was === 'missing' ? was : { ...was, record }))} onMarked={photoMarked} />}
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
