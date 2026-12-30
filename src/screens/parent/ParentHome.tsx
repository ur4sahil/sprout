import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { HINDI_RECORD_PATH, hindiOn, placePath, placesFor, voiceLeftWords, worksheetsPath } from '../../app/parentPlaces';
import type { Place } from '../../app/parentPlaces';
import { GRADE_NAME } from '../../app/parentData';
import type { Summary } from '../../app/parentSummary';
import { countOf, dayWords, homeTodo, summarise } from '../../app/parentSummary';
import { markPath, printTodaysPlan, sheetPath } from '../../app/printPlan';
import { needsLine } from '../../app/sheetNeeds';
import { liveSheet, readingLine, useSheetReading } from '../../app/sheetReading';
import { changeText, levelText } from '../../app/topicLevels';
import { useVoiceNeeded } from '../../app/useVoiceNeeded';
import Notice from '../../components/Notice';
import ActionButton from '../../components/parent/ActionButton';
import ChildSwitch from '../../components/parent/ChildSwitch';
import Chip from '../../components/parent/Chip';
import JobTile from '../../components/parent/JobTile';
import ListRow from '../../components/parent/ListRow';
import PageColumn from '../../components/parent/PageColumn';
import SectionCard from '../../components/parent/SectionCard';
import Segmented from '../../components/parent/Segmented';
import { logError } from '../../lib/errorLog';
import { TABLET_UP, useMediaQuery } from '../../lib/useMediaQuery';
import ParentArea from './ParentArea';
import styles from './ParentHome.module.css';
import SignInBanner from './SignInBanner';
import { useChildren } from './useChildren';

type Unit = 'questions' | 'minutes';
const UNITS: { id: Unit; label: string }[] = [
  { id: 'questions', label: 'Questions' },
  { id: 'minutes', label: 'Minutes' },
];
// Home shows the topics a child has started, at most this many. The Dashboard has them all.
const TOPICS_SHOWN = 4;


// /parent/home: where Grown-ups opens (the redesign of Dec 4, 2026). What is waiting for a grown-up first (sheets
// to mark, today's plan to print, trouble spots: only what is real, and no card when there is nothing), then the
// five jobs as tiles on a phone (from tablet width they are the sidebar), then today, the last 14 days and the
// levels of the topics the child has started.
export default function ParentHome() {
  const navigate = useNavigate();
  const wide = useMediaQuery(TABLET_UP);
  const { children, child, pick } = useChildren();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);
  const [unit, setUnit] = useState<Unit>('questions');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ alert: boolean; text: string } | null>(null);
  const voiceLeft = useVoiceNeeded();

  useEffect(() => {
    if (!child) return;
    let alive = true;
    setSummary(null);
    setFailed(false);
    setMessage(null);
    void summarise(child)
      .then((found) => {
        if (alive) setSummary(found);
      })
      .catch((error: unknown) => {
        logError(error);
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [child]);

  const go = (path: string): void => void navigate(path, { replace: true });
  const open = (place: Place): void => {
    const path = placePath(place, child);
    if (path !== null) go(path);
  };

  async function printPlan(): Promise<void> {
    if (!child) return;
    setBusy(true);
    setMessage(null);
    try {
      const sheet = await printTodaysPlan(child);
      if (sheet) {
        go(sheetPath(sheet));
        return;
      }
      setMessage({ alert: false, text: `Nothing is left in ${child.name}'s plan for today.` });
    } catch (error) {
      logError(error);
      setMessage({ alert: true, text: "Today's plan could not be saved as a printed sheet. Try again." });
    }
    setBusy(false);
  }

  // Re-drawn as photos of a sheet are read (app/sheetReading.ts), for the To do row.
  useSheetReading();
  const todo = summary ? homeTodo(summary) : null;
  // The Hindi words no computer voice says well, while any is unrecorded and Hindi is on (Dec 5, 2026).
  const hindiLeft = hindiOn(children ?? []) ? voiceLeft : 0;
  const todoRows = (todo?.rows ?? 0) + (hindiLeft > 0 ? 1 : 0);
  const today = summary?.bars.at(-1);
  const started = summary ? summary.topics.filter((row) => row.level.kind !== 'notTried') : [];
  const value = (bar: { questions: number; minutes: number }): number => (unit === 'questions' ? bar.questions : bar.minutes);
  const most = Math.max(1, ...(summary?.bars ?? []).map(value));
  const total = (summary?.bars ?? []).reduce((sum, bar) => sum + value(bar), 0);
  const onPaper = (summary?.bars ?? []).reduce((sum, bar) => sum + bar.paper, 0);
  const kids = (children ?? []).map((each) => ({ id: each.id, name: each.name, avatar: each.avatar, detail: GRADE_NAME[each.grade] ?? each.grade }));
  const jobs = placesFor(children ?? [], voiceLeft).filter((place) => place.id !== 'home');
  const says = (place: Place): string => {
    if (place.id === 'settings' && child) return `${child.name}, family, this device, data`;
    if (place.id === 'hindi') return voiceLeftWords(voiceLeft);
    return place.says;
  };

  return (
    <ParentArea page="home" title="Home" columns="two">
      <PageColumn>
        <SignInBanner />
        {children !== null && children.length === 0 && <Notice role="status">No children yet. Add one from Settings.</Notice>}
        {failed && <Notice role="alert">This child's progress could not be read. Close the app and open it again.</Notice>}
        {message && <Notice role={message.alert ? 'alert' : 'status'}>{message.text}</Notice>}
        {/* On a phone the child switch is here; from tablet width it is in the sidebar. */}
        {!wide && kids.length > 1 && child && (
          <ChildSwitch current={child.id} onPick={pick}>
            {kids}
          </ChildSwitch>
        )}
        {child && todo && todoRows > 0 && (
          <SectionCard title={`To do for ${child.name}`} label="To do" tone="todo" kind="rows" aside={<Chip tone="count">{todoRows}</Chip>} data-todo={todoRows}>
            {todo.toMark.length > 0 && (
              <ListRow
                name="mark"
                icon="pencil"
                iconTone="warn"
                title={needsLine(todo.toMark.map(liveSheet)) ?? readingLine(todo.toMark) ?? `${countOf(todo.toMark.length, 'sheet')} to mark`}
                detail={[...new Set(todo.toMark.map((sheet) => sheet.title))].join(' · ')}
                end={
                  <ActionButton tone="main" size="small" data-todo-mark={todo.toMark.length} onClick={() => go(todo.toMark.length === 1 && todo.toMark[0] ? markPath(todo.toMark[0]) : worksheetsPath(child.id))}>
                    Mark
                  </ActionButton>
                }
              />
            )}
            {todo.planLeft > 0 && (
              <ListRow
                name="print"
                icon="printer"
                title="Today's plan on paper"
                detail={`${countOf(todo.planLeft, 'question')} left`}
                end={
                  <ActionButton size="small" disabled={busy} data-todo-print="" onClick={() => void printPlan()}>
                    Print
                  </ActionButton>
                }
              />
            )}
            {hindiLeft > 0 && (
              <ListRow name="hindi-voice" icon="mic" title={`${hindiLeft} Hindi ${hindiLeft === 1 ? 'word' : 'words'} to record`} detail="No computer voice says them well" onOpen={() => go(HINDI_RECORD_PATH)} />
            )}
            {todo.trouble.length > 0 && (
              <ListRow
                name="trouble"
                icon="warn"
                iconTone="warn"
                title={countOf(todo.trouble.length, 'trouble spot')}
                detail={todo.trouble.map((spot) => `${spot.skill.code} ${spot.skill.name}`).join(' · ')}
                onOpen={() => go('/parent/trouble')}
              />
            )}
          </SectionCard>
        )}
        {/* The jobs. On a phone these tiles are the menu. */}
        {!wide && children !== null && (
          <div className={styles.tiles} role="group" aria-label="Jobs">
            {jobs.map((place) => (
              <JobTile
                key={place.id}
                name={place.id}
                icon={place.icon}
                title={place.label}
                detail={says(place)}
                across={place.id === 'settings'}
                count={place.id === 'worksheets' && todo && todo.toMark.length > 0 ? <Chip tone="count">{todo.toMark.length}</Chip> : undefined}
                onClick={() => open(place)}
              />
            ))}
          </div>
        )}
      </PageColumn>
      {child && summary && (
        <PageColumn>
          <SectionCard title="Today" aside={<Chip data-home-goal="">{summary.goal.goal > 0 ? `${summary.goal.done} of ${summary.goal.goal}` : 'No plan'}</Chip>} data-home-today="">
            <div className={styles.progress} role="img" aria-label={summary.goal.goal > 0 ? `Today's plan: ${summary.goal.done} of ${summary.goal.goal} questions` : 'No plan today'}>
              <i style={{ '--set-share': summary.goal.goal > 0 ? Math.min(1, summary.goal.done / summary.goal.goal) : 0 } as CSSProperties} />
            </div>
            <dl className={styles.stats}>
              <div data-home-stat="questions">
                <dd>{today?.questions ?? 0}</dd>
                <dt>{(today?.questions ?? 0) === 1 ? 'question' : 'questions'}</dt>
              </div>
              <div data-home-stat="minutes">
                <dd>{today?.minutes ?? 0}</dd>
                <dt>
                  {(today?.minutes ?? 0) === 1 ? 'minute' : 'minutes'}
                  {(today?.paper ?? 0) > 0 ? ' on screen' : ''}
                </dt>
              </div>
              <div data-home-stat="mastered">
                <dd>{summary.mastered}</dd>
                <dt>{summary.mastered === 1 ? 'skill mastered' : 'skills mastered'}</dt>
              </div>
            </dl>
          </SectionCard>
          <SectionCard title="Last 14 days" aside={<Segmented label="Show" options={UNITS} value={unit} onPick={setUnit} />} data-home-days={unit}>
            <div className={styles.bars} role="img" aria-label={`${unit === 'questions' ? 'Questions' : 'Minutes'} each day for the last 14 days. ${total} in all.`}>
              {summary.bars.map((bar, index) => (
                <i key={bar.day} data-day={bar.day} data-value={value(bar)} data-today={index === summary.bars.length - 1 ? '' : undefined} style={{ '--set-share': value(bar) / most } as CSSProperties} />
              ))}
            </div>
            <div className={styles.axis}>
              <span>{dayWords(summary.bars[0]?.day ?? '')}</span>
              <span data-home-total="">
                {countOf(total, unit === 'questions' ? 'question' : 'minute')}
                {onPaper === 0 ? '' : unit === 'questions' ? `, ${onPaper} on paper` : ' on screen'}
              </span>
              <span>Today</span>
            </div>
          </SectionCard>
          {/* Only the topics started: a row that says "not tried yet" says nothing. */}
          {started.length > 0 && (
            <SectionCard
              title="Levels by topic"
              kind="rows"
              aside={
                <ActionButton size="small" onClick={() => go('/parent/dashboard')}>
                  See all
                </ActionButton>
              }
              data-home-levels={started.length}
            >
              {started.slice(0, TOPICS_SHOWN).map((row) => (
                <ListRow key={row.ladderId} name={row.ladderId} wrap title={row.name} detail={[levelText(row), changeText(row.change)].filter((each) => each !== null).join(' · ')} />
              ))}
            </SectionCard>
          )}
        </PageColumn>
      )}
    </ParentArea>
  );
}
