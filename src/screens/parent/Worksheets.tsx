import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { listSkills } from '../../app/awardsRun';
import { SUBJECT_NAMES } from '../../content/catalogue';
import { loadChildDay } from '../../app/childDay';
import { GRADE_NAME, troubleSpots } from '../../app/parentData';
import { isPhoto, unmarkedSheets } from '../../app/photoPages';
import { sheetNeeds } from '../../app/sheetNeeds';
import { newSheetSeed } from '../../app/planSheet';
import { printTodaysPlan } from '../../app/printPlan';
import { shownSheets } from '../../app/sheetLists';
import { scoreLine } from '../../app/sheetMarks';
import { adopt, followAll, liveSheet, readingOf, useSheetReading } from '../../app/sheetReading';
import { useAppStore } from '../../app/store';
import BigButton from '../../components/BigButton';
import ActionButton from '../../components/parent/ActionButton';
import Icon from '../../components/Icon';
import Notice from '../../components/Notice';
import SelectField from '../../components/SelectField';
import ToggleField from '../../components/ToggleField';
import { addDays, now } from '../../lib/clock';
import { logError } from '../../lib/errorLog';
import { openRepo } from '../../storage/index';
import type { Child, PrintedSheet } from '../../storage/schema';
import ParentArea from './ParentArea';
import PaperPracticeChooser from './worksheet/PaperPracticeChooser';
import UndoMarking from './worksheet/UndoMarking';
import styles from './Parent.module.css';

// How many lately marked sheets the Mark a finished sheet card shows.
const RESULTS_SHOWN = 3;

type Source = 'pack' | 'picks' | 'trouble' | 'choose';
const SOURCES: { value: Source; label: string; hint?: string }[] = [
  { value: 'pack', label: "This week's pack", hint: "Today's picks and trouble spots." },
  { value: 'picks', label: "Today's picks" },
  { value: 'trouble', label: 'Trouble spots' },
  { value: 'choose', label: 'Choose skills' },
];
const SUBJECT_WORD: Record<string, string> = SUBJECT_NAMES;

// /parent/worksheets/:childId: one child's worksheets (plan section 21, W2), opened from the Worksheets item in that
// child's own home menu, behind the PIN. Print today's plan, make a sheet from chosen skills, and the child's printed
// sheets, newest first, each to mark or print again. Done goes back to the child's home.
export default function Worksheets() {
  const navigate = useNavigate();
  const { childId = '' } = useParams();
  const setChild = useAppStore((s) => s.setChild);
  const dataVersion = useAppStore((s) => s.dataVersion);
  const [loaded, setLoaded] = useState<Child | null | 'missing'>(null);
  const [source, setSource] = useState<Source>('pack');
  const [count, setCount] = useState('10');
  const [shift, setShift] = useState('0');
  const [found, setFound] = useState<{ picks: string[]; trouble: string[] } | null>(null);
  const [printed, setPrinted] = useState<PrintedSheet[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [group, setGroup] = useState('');
  const [busy, setBusy] = useState(false);
  const [earlier, setEarlier] = useState(false); // the Earlier sheets list is open
  const [message, setMessage] = useState<{ alert: boolean; text: string } | null>(null);
  const skills = listSkills(loaded === 'missing' ? null : loaded);
  const groups = [...new Set(skills.map((skill) => `${skill.subject}|${skill.grade}`))];

  useEffect(() => {
    let alive = true;
    void (async () => {
      const { repo } = await openRepo();
      const mine = (await repo.listChildren()).find((each) => each.id === childId);
      if (!alive) return;
      if (!mine) {
        setLoaded('missing');
        return;
      }
      setLoaded(mine);
      const own = listSkills(mine);
      setGroup(own.some((skill) => skill.subject === 'math' && skill.grade === mine.grade) ? `math|${mine.grade}` : (own[0] ? `${own[0].subject}|${own[0].grade}` : ''));
      const [day, states, recent, sheets] = await Promise.all([loadChildDay(mine), repo.getSkillStates(mine.id), repo.listAttempts(mine.id, { since: addDays(now().toISOString(), -14) }), repo.listPrintedSheets(mine.id)]);
      if (!alive) return;
      setFound({ picks: day.picks.map((each) => each.skillId), trouble: troubleSpots(own, states, recent).map((spot) => spot.skill.id) });
      setPrinted(sheets);
      // Photos being read are followed from here too, so their progress and the marks show on this page.
      followAll(mine, sheets);
    })().catch((error: unknown) => {
      logError(error);
      if (alive) setMessage({ alert: true, text: "This child's worksheets could not be read. Close the app and open it again." });
    });
    return () => {
      alive = false;
    };
    // Once for each child, and again when records arrive.
  }, [childId, dataVersion]);

  const child = loaded && loaded !== 'missing' ? loaded : null;
  // Back to the child's own home: the child chosen there is this one.
  const home = (): void => {
    if (child && useAppStore.getState().child?.id !== child.id) setChild(child);
    void navigate(child ? '/home' : '/', { replace: true });
  };
  const open = (sheetId: string): void => {
    void navigate(`/parent/worksheet?child=${encodeURIComponent(childId)}&sheet=${encodeURIComponent(sheetId)}`, { replace: true });
  };

  async function printPlan(me: Child): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      // The sheet already kept for today when the plan is the same, a new one when it has changed (`printTodaysPlan`).
      const record = await printTodaysPlan(me);
      if (!record) {
        setMessage({ alert: false, text: `Nothing is left in ${me.name}'s plan for today.` });
        setBusy(false);
        return;
      }
      open(record.id);
    } catch (error) {
      logError(error);
      setMessage({ alert: true, text: "Today's plan could not be saved as a printed sheet. Try again." });
      setBusy(false);
    }
  }

  // The sheets a grown-up is shown: one plan sheet a day, and nothing unmarked from over a week ago.
  // Each sheet as the shared reader of its photos has it now (app/sheetReading.ts), so a reading that arrives, or a
  // sheet that marks itself, shows without loading the page again.
  useSheetReading();
  const shown = printed ? shownSheets(printed.map(liveSheet), now().toISOString()) : [];
  const newest = unmarkedSheets(shown)[0];
  // Sheets with photos sent and not marked yet, and the sheets marked in the last day (three at most).
  const inFlight = shown.filter((sheet) => sheet.markedAt === null && sheet.photoPages.length > 0);
  const dayAgo = addDays(now().toISOString(), -1);
  const results = shown
    .filter((sheet) => sheet.markedAt !== null && sheet.markedAt >= dayAgo)
    .sort((a, b) => (b.markedAt ?? '').localeCompare(a.markedAt ?? ''))
    .slice(0, RESULTS_SHOWN);
  const undone = (kept: PrintedSheet): void => {
    adopt(kept);
    setPrinted((all) => (all ? all.map((each) => (each.id === kept.id ? kept : each)) : all));
  };
  const markPage = (sheet: PrintedSheet, fix?: string): void => void navigate(`/parent/worksheets/${encodeURIComponent(childId)}/mark/${encodeURIComponent(sheet.id)}${fix ? `?fix=${fix}` : ''}`, { replace: true });

  const picked = !found ? [] : source === 'pack' ? [...new Set([...found.picks, ...found.trouble])] : source === 'picks' ? found.picks : source === 'trouble' ? found.trouble : chosen;
  const make = (): void => {
    if (!child || picked.length === 0) return;
    const n = source === 'pack' ? '20' : count;
    void navigate(`/parent/worksheet?child=${encodeURIComponent(child.id)}&skills=${picked.map(encodeURIComponent).join(',')}&n=${n}&shift=${shift}&seed=${newSheetSeed()}`, { replace: true });
  };
  const groupLabel = (id: string): string => {
    const [subject = '', grade = ''] = id.split('|');
    return grade === 'all' ? (SUBJECT_WORD[subject] ?? subject) : `${SUBJECT_WORD[subject] ?? subject}, ${GRADE_NAME[grade] ?? grade}`;
  };

  return (
    <ParentArea page="worksheets" title={child ? `Worksheets for ${child.name}` : 'Worksheets'} done={home}>
      {loaded === 'missing' && <Notice role="alert">This child could not be found.</Notice>}
      {message && <Notice role={message.alert ? 'alert' : 'status'}>{message.text}</Notice>}
      {child && printed && (
        // Marking first (the owner's choice of Dec 4, 2026): one button, for the newest sheet not marked yet, which
        // opens straight on its photos. Every other sheet is under "Earlier sheets" at the bottom.
        <section className={styles.panel} aria-label="Mark a sheet" data-mark-finished="">
          {newest ? (
            <>
              <BigButton onClick={() => markPage(newest)} data-mark-newest={newest.id}>
                <Icon name="camera" />
                Mark a finished sheet
              </BigButton>
              {inFlight.length === 0 && (
                <p className={styles.soft}>
                  Opens {newest.title} · {newest.day} · sheet {newest.request.seed}, ready for photos.
                </p>
              )}
            </>
          ) : (
            <p className={styles.soft} data-nothing-to-mark="">
              Every printed sheet is marked. Print one below; when it is done, mark it here from photos.
            </p>
          )}
          {inFlight.map((sheet) => {
            // The photos a grown-up took: not the cut-outs of handwriting sent on from them.
            const photos = sheet.photoPages.filter(isPhoto);
            const read = photos.filter((photo) => photo.readings !== null).length;
            const countdown = readingOf(sheet.id)?.countdown ?? null;
            // Everything that needs the grown-up, each with its count; the button goes to where it is fixed.
            const needs = sheetNeeds(liveSheet(sheet));
            return (
              <div key={sheet.id} className={styles.line} data-sheet-progress={sheet.id} data-photos-read={read} data-photos={photos.length} data-sheet-needs={needs.map((need) => `${need.kind}:${need.count}`).join(' ')}>
                <span>
                  {sheet.title} · sheet {sheet.request.seed} — {read} of {photos.length} {photos.length === 1 ? 'photo' : 'photos'} read
                  {needs.map((need) => ` · ${need.words}`).join('')}
                  {countdown !== null ? ` · marking in ${countdown} s` : ''}
                  <progress className={styles.thinBar} value={read} max={photos.length} aria-label={`Photos of sheet ${sheet.request.seed} read`} />
                </span>
                <ActionButton size="small" onClick={() => markPage(sheet, needs[0]?.kind)}>
                  {needs.length > 0 ? 'Fix' : 'Open'}
                </ActionButton>
              </div>
            );
          })}
          {results.map((sheet) => (
            <div key={sheet.id} className={styles.line} data-sheet-result={sheet.id}>
              <span>
                {sheet.title} · sheet {sheet.request.seed} — {scoreLine(sheet, sheet.photoPages.some((photo) => photo.readings !== null) ? 'from photos' : '')}
              </span>
              <span>
                <ActionButton size="small" onClick={() => markPage(sheet)}>
                  Open
                </ActionButton>{' '}
                <UndoMarking child={child} sheet={sheet} look="row" label="Undo" onUndone={undone} />
              </span>
            </div>
          ))}
        </section>
      )}
      {child && found && (
        <section className={styles.panel} aria-label="Today's plan on paper">
          <p className={styles.soft}>The whole of {child.name}'s plan for today on one sheet, with its answer key: reviews, practice, the new skill and the Mixed bag. Parts already done are left off.</p>
          <BigButton disabled={busy} onClick={() => void printPlan(child)} data-print-plan="">
            <Icon name="printer" />
            Print today's plan
          </BigButton>
        </section>
      )}
      {child && found && (
        <section className={styles.panel} aria-label="Make a worksheet">
          <p className={styles.soft}>A worksheet and its answer key, ready to print on Letter paper. A question a child answers by listening goes on the sheet with only pictures, and the words for a grown-up to read aloud are printed with it.</p>
          <SelectField label="What to practise" value={source} options={SOURCES} onValue={(value) => setSource(value as Source)} />
          {source === 'choose' && (
            <>
              <SelectField label="Subject and grade" value={group} options={groups.map((id) => ({ value: id, label: groupLabel(id) }))} onValue={setGroup} />
              <div className={styles.facts} data-skill-choices="">
                {skills
                  .filter((skill) => `${skill.subject}|${skill.grade}` === group)
                  .map((skill) => (
                    <ToggleField key={skill.id} label={`${skill.code} ${skill.name}`} checked={chosen.includes(skill.id)} onChange={(on) => setChosen((list) => (on ? [...list, skill.id] : list.filter((id) => id !== skill.id)))} />
                  ))}
              </div>
            </>
          )}
          {source !== 'pack' && (
            <SelectField
              label="Questions"
              value={count}
              options={[
                { value: '10', label: '10 questions' },
                { value: '20', label: '20 questions' },
              ]}
              onValue={setCount}
            />
          )}
          <SelectField
            label="Level"
            value={shift}
            options={[
              { value: '0', label: `${child.name}'s level` },
              { value: '-1', label: 'One easier' },
              { value: '1', label: 'One harder' },
            ]}
            onValue={setShift}
          />
          {picked.length === 0 ? (
            <Notice role="status">{source === 'trouble' ? `${child.name} has no trouble spots right now.` : source === 'choose' ? 'Choose at least one skill.' : 'Nothing to put on a worksheet today.'}</Notice>
          ) : (
            <p className={styles.soft} data-sheet-skills={picked.length}>
              {picked.length} {picked.length === 1 ? 'skill' : 'skills'} on the sheet.
            </p>
          )}
          <BigButton tone="quiet" disabled={picked.length === 0} onClick={make}>
            <Icon name="printer" />
            Make the worksheet
          </BigButton>
        </section>
      )}
      {child && <PaperPracticeChooser key={child.id} child={child} />}
      {child && printed && (
        // Every sheet shown (`shownSheets`), newest first, closed until asked for (the owner's choice, Dec 4, 2026).
        <section className={styles.panel} aria-label="Printed sheets" data-earlier-sheets={earlier ? 'open' : 'closed'}>
          {shown.length === 0 ? (
            <Notice role="status">No sheets printed yet. A sheet is kept here when it is printed, so it can be marked.</Notice>
          ) : (
            <ActionButton icon={earlier ? 'close' : 'next'} aria-expanded={earlier} onClick={() => setEarlier(!earlier)}>
              Earlier sheets ({shown.length})
            </ActionButton>
          )}
          {earlier &&
            shown.map((sheet) => (
              <div key={sheet.id} className={styles.line} data-printed-sheet={sheet.id} data-marked={sheet.markedAt ? '' : undefined}>
                <span>
                  {sheet.title} · {sheet.day} · sheet {sheet.request.seed}
                  <span className={styles.soft} data-sheet-score="">
                    {' '}
                    · {sheet.markedAt ? scoreLine(sheet) : 'Not marked yet'}
                  </span>
                </span>
                <span>
                  <ActionButton size="small" onClick={() => markPage(sheet)}>
                    {sheet.markedAt ? 'Marked' : 'Mark'}
                  </ActionButton>{' '}
                  <ActionButton size="small" onClick={() => open(sheet.id)}>
                    Print again
                  </ActionButton>
                  {sheet.markedAt !== null && (
                    <>
                      {' '}
                      <UndoMarking child={child} sheet={sheet} look="row" onUndone={undone} />
                    </>
                  )}
                </span>
              </div>
            ))}
        </section>
      )}
    </ParentArea>
  );
}
