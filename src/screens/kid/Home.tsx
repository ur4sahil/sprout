import { localDay } from '../../lib/clock';
import { EPISODES } from '../../stories/episodes';
import { storyForToday } from '../../stories/progress';
import { LINES } from '../../audio/lines';
import Art from '../../visuals/Art';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { stickerFor, syncAwards } from '../../app/awardsRun';
import { useChildDay } from '../../app/childDay';
import { popSkills } from '../../app/games';
import { setThroughHub } from '../../app/parentVisit';
import { planPrintPath } from '../../app/printPlan';
import { refreshChild } from '../../app/refreshChild';
import { useAppStore } from '../../app/store';
import { speak, stop } from '../../audio/speech';
import { gardenMood } from '../../audio/music';
import { useMusic } from '../../audio/useMusic';
import BigButton from '../../components/BigButton';
import DailyPhrase from '../../components/DailyPhrase';
import { hindiLevelOf } from '../../app/hindiSpeaking';
import FullScreenCard from '../../components/FullScreenCard';
import GoalRing from '../../components/GoalRing';
import Icon, { type IconName } from '../../components/Icon';
import IconButton from '../../components/IconButton';
import KidMenu from '../../components/KidMenu';
import KidScreen from '../../components/KidScreen';
import { openSets } from '../../engine/facts';
import NavButton from '../../components/NavButton';
import { nameFit } from '../../components/nameFit';
import TodayPlan, { partSay, partTitle } from '../../components/TodayPlan';
import SproutSays from '../../components/SproutSays';
import GardenStrip from '../../garden/GardenStrip';
import { nextPart, partPath, planProgress } from '../../app/todaysPlan';
import Notice from '../../components/Notice';
import type { Skill, Subject } from '../../content/catalogue';
import { CATALOGUE, SUBJECT_NAMES } from '../../content/catalogue';
import { subjectOffered } from '../../engine/grades';
import type { Child } from '../../storage/schema';
import { allGenerators } from '../../content/registry';
import type { AwardDef } from '../../engine/awards';
import type { Say } from '../../engine/types';
import { now } from '../../lib/clock';
import { logError } from '../../lib/errorLog';
import { openRepo } from '../../storage/index';
import awardStyles from './Awards.module.css';
import DailyLimit from './DailyLimit';
import styles from './Home.module.css';


export const SUBJECTS: { id: Subject; label: string; icon: IconName }[] = [
  { id: 'math', label: SUBJECT_NAMES.math, icon: 'math' },
  { id: 'ela', label: SUBJECT_NAMES.ela, icon: 'book' },
  { id: 'reasoning', label: SUBJECT_NAMES.reasoning, icon: 'shapes' },
  { id: 'hindi', label: SUBJECT_NAMES.hindi, icon: 'chat' },
];

// The subjects a child's home shows: those with a skill ready, and Hindi only while it is on for the child
// (subjectOffered). Home, the garden's signpost and every other menu of subjects read this.
export function subjectsFor(child: Pick<Child, 'grade' | 'settings'>, ready: readonly Pick<Skill, 'subject' | 'retired'>[]): typeof SUBJECTS {
  return SUBJECTS.filter((subject) => subjectOffered(subject.id, child) && ready.some((skill) => skill.subject === subject.id && !skill.retired));
}

export const GRADE_NAME: Record<string, string> = { PK: 'Pre-K', K: 'Kindergarten', '1': 'Grade 1', '2': 'Grade 2', '3': 'Grade 3', all: 'All' };

// The child's home: the menu of places to go (a column on an iPad, behind the Menu button everywhere else: KidMenu), and today's plan (plan section 18) with the daily goal. By default
// (the owner's choice A, Nov 18, 2026) the plan is big picture cards, the next one ringed, with Sprout saying what
// is next and a strip of the garden on top that opens the whole garden (/garden). When a grown-up chose "A list"
// in Settings: the goal card and the plain list.
export default function Home() {
  const navigate = useNavigate();
  // Leaving the screen stops what it was saying, or it carries on over the next one.
  useEffect(() => () => stop(), []);
  const child = useAppStore((s) => s.child);
  const { day, failed } = useChildDay(child, { live: true });
  // The child's own record too, so a setting changed on another device is followed from here.
  const childId = child?.id;
  const dataVersion = useAppStore((s) => s.dataVersion);
  useEffect(() => {
    if (childId === undefined) return;
    let here = true;
    void refreshChild(childId, () => here);
    return () => {
      here = false;
    };
  }, [childId, dataVersion]);
  useMusic(child && child.settings.homeView !== 'list' && day && !day.limitReached && !day.firstVisit ? gardenMood(now()) : null);
  const [fresh, setFresh] = useState<AwardDef[]>([]);
  // Pop is offered when the child has a skill in progress whose next question is a choice.
  const [popOffered, setPopOffered] = useState(false);
  useEffect(() => {
    if (!child) return;
    let alive = true;
    void openRepo()
      .then(async ({ repo }) => popSkills(child, await repo.getSkillStates(child.id)).length > 0)
      .then((found) => {
        if (alive) setPopOffered(found);
      })
      .catch(logError);
    return () => {
      alive = false;
    };
  }, [child]);
  // Whose home is on screen; null once it is left.
  const atHome = useRef<string | null>(null);
  useEffect(() => {
    atHome.current = childId ?? null;
    return () => {
      atHome.current = null;
    };
  }, [childId]);
  // Stickers are worked out each time home opens: after practice, a review, a check-in or a backup from another iPad.
  useEffect(() => {
    if (!child || !day || day.firstVisit) return;
    void openRepo()
      .then(({ repo }) => syncAwards(repo, child, now().toISOString()))
      .then((awards) => {
        // The stickers are saved by now and are never fresh again, so a day read again meanwhile must not lose their
        // card: only leaving home, or another child, does.
        if (atHome.current !== child.id || awards.fresh.length === 0) return;
        setFresh((shown) => [...shown, ...awards.fresh.filter((award) => !shown.some((each) => each.id === award.id))]);
        void speak(awards.fresh.length === 1 ? LINES.newSticker : LINES.newStickers, child.settings.speechRate);
      })
      .catch(logError);
  }, [child, day]);
  // The garden's plants are the skills that are ready to play, as everywhere on home.
  const readySkills = useMemo(() => {
    const ready = new Set(allGenerators().map((generator) => generator.skillId));
    return CATALOGUE.filter((skill) => ready.has(skill.id));
  }, []);
  if (!child) return <Navigate to="/" replace />;

  const go = (path: string): void => {
    void navigate(path, { replace: true });
  };
  // This child's worksheets, by the child's own door: the page stands alone and its Done comes back here.
  const openWorksheets = (childId: string): void => {
    setThroughHub(false);
    go(`/parent/worksheets/${encodeURIComponent(childId)}`);
  };
  const say = (text: Say): void => void speak(text, child.settings.speechRate);
  // Print today's plan (the owner's choice, Dec 5, 2026): a grown-up's job, so it goes through the grown-ups' PIN
  // (skipped while a pass from this visit lasts), then straight to the PDF of what is left of today's plan
  // (`printTodaysPlan`: one plan sheet a day), and back to this child's home after.
  const printPlan = (childId: string): void => {
    setThroughHub(false);
    go(planPrintPath(childId));
  };
  if (day?.limitReached) return <DailyLimit child={child} onDone={() => go('/')} />;
  // A child who has never opened the check-in starts with it.
  if (day?.firstVisit) return <Navigate to="/diagnostic?subject=math" replace />;

  const next = day ? nextPart(day.plan) : null;
  // The day's goal is the plan's questions added up.
  const goal = day ? planProgress(day.plan) : { done: 0, goal: 0 };
  // Today's story (game feel, phase 7): once the plan is done, at most one new story a day.
  const storyWaits = !!day && day.plan.length > 0 && nextPart(day.plan) === null && storyForToday(EPISODES, child.storiesRead, true, localDay()) !== null;
  const subjects = subjectsFor(child, readySkills);
  const factsOpen = openSets(child.grade, child.settings.factSets).length > 0;
  const asGarden = child.settings.homeView !== 'list';
  // What Sprout says over the cards: the next part, or that the plan is done.
  const sproutSay: Say = next ? [...LINES.nextUp, ...partSay(next)] : LINES.planDone;
  const sproutWords = next ? `Next up: ${partTitle(next)}` : day && day.plan.length > 0 ? 'Plan done! Great work.' : null;
  // Beside Start, while something is left to do today.
  const printButton = <IconButton icon="printer" label="Print today's plan" data-print-plan="" onClick={() => printPlan(child.id)} />;

  return (
    <KidScreen
      nav={
        <KidMenu
          headClassName={styles.who}
          placesClassName={styles.places}
          head={
            <>
              <span className={styles.avatar} aria-hidden="true">
                <Art emoji={child.avatar} />
              </span>
              <div className={styles.names}>
                <h1 className={styles.name} data-fit={nameFit(child.name)}>
                  {child.name}
                </h1>
                <span className={styles.grade}>{GRADE_NAME[child.grade] ?? child.grade}</span>
              </div>
              {/* Back to the profile page, where another child can be picked. At the top, where it is easy to find. */}
              {/* On a narrow screen only the picture shows, so the button is named for a screen reader as well. */}
              <BigButton size="kid" tone="quiet" className={styles.switch} aria-label="Switch child" data-switch-child="" onClick={() => go('/')}>
                <Icon name="person" />
                <span className={styles.switchWords}>Switch child</span>
              </BigButton>
            </>
          }
        >
          {day?.checkIn && <NavButton icon="compass" label="Check-in" data-check-in={day.checkIn} onClick={() => go(`/diagnostic?subject=${day.checkIn}`)} />}
          {day && day.reviewsDue.length > 0 && <NavButton icon="repeat" label={`Review (${day.reviewsDue.length})`} onClick={() => go('/review')} />}
          {subjects.map((subject) => (
            <NavButton key={subject.id} icon={subject.icon} label={subject.label} marker={subject.id} onClick={() => go(`/subject/${subject.id}`)} />
          ))}
          {asGarden && <NavButton icon="sprout" label="Garden" onClick={() => go('/garden')} />}
          {factsOpen && <NavButton icon="bolt" label="Fast facts" onClick={() => go('/facts')} />}
          <NavButton icon="star" label="Stickers" onClick={() => go('/awards')} />
          {child.storiesRead.length > 0 && <NavButton icon="book" label="Stories" onClick={() => go('/stories')} />}
          {popOffered && <NavButton icon="balloon" label="Pop" onClick={() => go('/games/pop')} />}
          <NavButton icon="cards" label="Pairs" onClick={() => go('/games/pairs')} />
          {/* Worksheets for this child, behind the PIN (plan section 21, W2). */}
          <NavButton icon="printer" label="Worksheets" data-worksheets="" onClick={() => openWorksheets(child.id)} />
        </KidMenu>
      }
    >
      {failed && <Notice role="alert">Your scores could not be read. Close the app and open it again.</Notice>}
      {day && asGarden && (
        <div className={styles.page} data-home-view="cards">
          <GardenStrip grade={child.grade} hindi={child.settings.hindi} day={day} skills={readySkills} onOpen={() => go('/garden')} />
          {sproutWords && (
            <SproutSays words={sproutWords} mood={next ? 'point' : 'cheer'} onHear={() => say(sproutSay)} />
          )}
          {/* One big button that starts the next part of the plan (the owner's choice, Nov 19, 2026). */}
          {next && (
            <div className={styles.startRow}>
              <BigButton size="kid" className={styles.playButton} data-start-plan="" onClick={() => go('/play?go=1')}>
                <Icon name="play" />
                {day.plan.some((part) => part.done || part.answered > 0) ? 'Continue' : "Start today's plan"}
              </BigButton>
              {printButton}
            </div>
          )}
          {storyWaits && (
            <BigButton size="kid" className={styles.playButton} onClick={() => go('/story')}>
              <Icon name="book" />
              Story time!
            </BigButton>
          )}
          {day.plan.length > 0 ? (
            <TodayPlan look="cards" plan={day.plan} onOpen={(part) => go(partPath(part))} onSpeak={say} />
          ) : (
            <Notice role="status">Pick anything to practice from the menu.</Notice>
          )}
          {/* Today's Hindi phrase to say to someone (plan section 22): shown, never ticked. */}
          {child.settings.hindi && <DailyPhrase level={hindiLevelOf(day.states)} rate={child.settings.speechRate} />}
        </div>
      )}
      {day && !asGarden && (
        <div className={styles.page} data-home-view="list">
          <section className={styles.today} aria-label="Today">
            {goal.goal > 0 && <GoalRing done={goal.done} goal={goal.goal} />}
            <div className={styles.todayText}>
              <span className={styles.eyebrow}>Today</span>
              <span className={styles.todayLine} data-today-line="">
                {goal.goal === 0 ? 'Pick anything to practice' : goal.done >= goal.goal ? 'Goal reached!' : `${goal.done} of ${goal.goal} questions`}
              </span>
            </div>
            {next ? (
              <div className={styles.startRow}>
                <BigButton size="kid" className={styles.playButton} onClick={() => go('/play?go=1')}>
                  <Icon name="play" />
                  {day.plan.some((part) => part.done || part.answered > 0) ? 'Continue' : "Start today's plan"}
                </BigButton>
                {printButton}
              </div>
            ) : day.plan.length > 0 ? (
              <span className={styles.todayLine} data-plan-done="">
                <Icon name="check" />
                Plan done!
              </span>
            ) : null}
          </section>
          {day.plan.length > 0 && (
            <>
              <h2 className={styles.heading}>Today's plan</h2>
              <TodayPlan plan={day.plan} onOpen={(part) => go(partPath(part))} onSpeak={say} />
            </>
          )}
          {child.settings.hindi && <DailyPhrase level={hindiLevelOf(day.states)} rate={child.settings.speechRate} />}
        </div>
      )}
      {fresh.length > 0 && (
        <FullScreenCard emoji={stickerFor(fresh[0]?.id ?? '')} title={fresh.length === 1 ? 'New sticker!' : 'New stickers!'} line="You earned:" name="new-stickers">
          <ul className={awardStyles.fresh}>
            {fresh.map((award) => (
              <li key={award.id} data-new-award={award.id}>
                <Art emoji={stickerFor(award.id)} />{" "}
                {award.label}
              </li>
            ))}
          </ul>
          <BigButton size="kid" onClick={() => setFresh([])}>
            <Icon name="star" />Yay
          </BigButton>
        </FullScreenCard>
      )}
    </KidScreen>
  );
}
