import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { markSheet } from '../../app/paperMarking';
import { requestSkills } from '../../app/planSheet';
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

// /parent/worksheets/:childId/mark/:sheetId: marking a printed sheet (plan section 21, W3). Every numbered question
// with its words and the answer from the key. All start as right; the grown-up taps the ones that were wrong, then
// Save. The answers then count like answers in the app, for the day the sheet was printed for. A sheet is marked once.
export default function MarkSheet() {
  const navigate = useNavigate();
  const { childId = '', sheetId = '' } = useParams();
  const [found, setFound] = useState<{ child: Child; record: PrintedSheet; sheet: Sheet } | null | 'missing'>(null);
  const [wrong, setWrong] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);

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

  const marked = found !== null && found !== 'missing' && found.record.markedAt !== null;
  return (
    <ParentArea page="worksheets" title="Mark a sheet" done={back}>
      {found === 'missing' && <Notice role="alert">This sheet could not be found.</Notice>}
      {found && found !== 'missing' && (
        <section className={styles.panel} aria-label="Marking" data-marking={found.record.id}>
          <p className={styles.soft}>
            {found.record.title} · printed for {found.record.day} · sheet {found.record.request.seed}
          </p>
          {marked ? (
            <Notice role="status">
              Marked: {found.record.right} of {found.record.counted} right. These answers count for {found.record.day}.
            </Notice>
          ) : (
            <p className={styles.soft}>Tap each question that was wrong, then Save. Questions done together are not counted.</p>
          )}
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
