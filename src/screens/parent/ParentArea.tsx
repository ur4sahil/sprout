import { useEffect, useState } from 'react';
import { followAll, watchReading } from '../../app/sheetReading';
import type { ReactNode } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { GRADE_NAME } from '../../app/parentData';
import type { Place } from '../../app/parentPlaces';
import { placeOf, placePath, placesFor, worksheetsPath } from '../../app/parentPlaces';
import { sheetsToMark } from '../../app/parentSummary';
import { endVisit, setThroughHub, throughHub } from '../../app/parentVisit';
import { endPass, hasPass } from '../../app/pin';
import { useAppStore } from '../../app/store';
import { useVoiceNeeded } from '../../app/useVoiceNeeded';
import Tabs from '../../components/Tabs';
import ActionButton from '../../components/parent/ActionButton';
import Chip from '../../components/parent/Chip';
import ChildSwitch from '../../components/parent/ChildSwitch';
import PageHeader from '../../components/parent/PageHeader';
import PageShell from '../../components/parent/PageShell';
import SideItem from '../../components/parent/SideItem';
import { localDay } from '../../lib/clock';
import { logError } from '../../lib/errorLog';
import { TABLET_UP, useMediaQuery } from '../../lib/useMediaQuery';
import { openRepo } from '../../storage/index';
import type { Child } from '../../storage/schema';
import Gate from './Gate';
import styles from './Parent.module.css';
import { useChildren } from './useChildren';

interface Props {
  page: string; // the page's name: it decides which place is lit, and is kept as data-parent-page
  title: string;
  children: ReactNode;
  done?: () => void; // a page that was opened from somewhere: where Done (or the way back) goes
  columns?: 'one' | 'two';
}

// How many of a child's sheets wait to be marked, for the sidebar. Read only while there is a sidebar to show it.
function useWaiting(child: Child | null, place: string): number {
  const dataVersion = useAppStore((s) => s.dataVersion);
  const [waiting, setWaiting] = useState(0);
  const childId = child?.id ?? null;
  useEffect(() => {
    if (childId === null) return;
    let alive = true;
    void openRepo()
      .then(({ repo }) => repo.listPrintedSheets(childId))
      .then((sheets) => {
        // Photos being read are followed on every grown-ups page, so the readings arrive and the sheet is marked
        // wherever the grown-up is (app/sheetReading.ts).
        if (alive && child) followAll(child, sheets);
        if (alive) setWaiting(sheetsToMark(sheets, localDay()).length);
      })
      .catch(logError);
    return () => {
      alive = false;
    };
    // Again on each page, and when records arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the child by its id
  }, [childId, place, dataVersion]);
  return childId === null ? 0 : waiting;
}

// Every grown-up screen sits inside this: the PIN gate first, then the page in the grown-ups' frame (the redesign
// of Dec 4, 2026). On a phone: a top bar with the way back to Home and Done, and the page. From tablet width: a
// sidebar with the child switch, Home and the five jobs, and Done. A place with several pages (Progress, Settings)
// shows them as tabs in its top bar.
// Worksheets has two doors. Through the grown-ups' own pages it is one of the jobs. Opened from a child's own menu
// (plan section 21) it stands alone: no menu, and Done and Cancel go back to where it was opened (`done`).
export default function ParentArea({ page, title, children, done, columns = 'one' }: Props) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const params = useParams();
  const [, setPassed] = useState(0);
  const wide = useMediaQuery(TABLET_UP);
  const family = useChildren();
  // Done closes the gate (`close`). This page stays as it is for the moment until the next one is drawn, so the PIN pad
  // never flashes up on the way out.
  const [leaving, setLeaving] = useState(false);
  const passed = hasPass() || leaving;
  const alone = done !== undefined && !throughHub();
  const withSide = wide && !alone && passed;
  // On a child's worksheets the child is the one in the address.
  const inAddress = page === 'worksheets' ? (params.childId ?? null) : null;
  const child = family.children?.find((each) => each.id === inAddress) ?? family.child;
  const place = placeOf(page);
  const waiting = useWaiting(withSide ? child : null, pathname);
  const voiceLeft = useVoiceNeeded();
  const { pick } = family;

  // A page of the grown-ups' own is inside the hub, however it was reached.
  useEffect(() => {
    if (passed && done === undefined) setThroughHub(true);
  }, [passed, done]);
  // While a grown-ups page is open, photos being read are asked about often (app/sheetReading.ts).
  useEffect(() => (passed ? watchReading() : undefined), [passed]);
  // The child whose worksheets are open stays the child on the pages opened next.
  useEffect(() => {
    if (passed && !alone && inAddress !== null) pick(inAddress);
  }, [passed, alone, inAddress, pick]);

  const go = (path: string): void => void navigate(path, { replace: true });
  const close = (): void => {
    if (hasPass()) setLeaving(true);
    endPass();
  };
  const leave = (): void => {
    close();
    endVisit();
    go('/');
  };
  // Marking one sheet, opened from a child's worksheets, goes back to them: the visit is not over.
  const inner = done !== undefined && pathname.includes('/mark/');
  const finish = !alone
    ? leave
    : inner
      ? done
      : () => {
          close();
          done();
        };
  if (!passed) return <Gate onPass={() => setPassed((n) => n + 1)} onCancel={finish} />;

  const open = (to: Place): void => {
    const path = placePath(to, child);
    if (path === null) return;
    setThroughHub(true);
    go(path);
  };
  const pickChild = (id: string): void => {
    pick(id);
    if (page === 'worksheets') go(worksheetsPath(id));
  };
  const kids = (family.children ?? []).map((each) => ({ id: each.id, name: each.name, avatar: each.avatar, detail: GRADE_NAME[each.grade] ?? each.grade }));
  // A page inside a page (marking one sheet) goes back to the page it came from; every other page, to Home.
  const back = wide || alone || page === 'home' ? undefined : inner ? { label: 'Back to Worksheets', onClick: done } : { label: 'Back to Home', onClick: () => go('/parent/home') };

  return (
    <PageShell
      page={page}
      columns={columns}
      side={
        withSide ? (
          <>
            <div className={styles.brand}>
              <span className={styles.eyebrow}>Sprout</span>
              <b>Grown-ups</b>
            </div>
            {kids.length > 0 && (
              <div className={styles.sideKids}>
                <ChildSwitch stacked current={child?.id ?? null} onPick={pickChild}>
                  {kids}
                </ChildSwitch>
              </div>
            )}
            {placesFor(family.children ?? [], voiceLeft).map((each) => (
              <SideItem key={each.id} icon={each.icon} label={each.label} current={each.id === place.id} end={each.id === 'worksheets' && waiting > 0 ? <Chip tone="count" data-waiting={waiting}>{waiting}</Chip> : each.id === 'hindi' ? <Chip tone="count" data-voice-count={voiceLeft}>{voiceLeft}</Chip> : undefined} onClick={() => open(each)} />
            ))}
            <div className={styles.spacer} />
            <ActionButton wide onClick={leave}>
              Done
            </ActionButton>
          </>
        ) : undefined
      }
      header={
        <PageHeader
          eyebrow={!alone && place.pages.length > 1 && place.label !== title ? place.label : 'Grown-ups'}
          title={title}
          back={back}
          action={
            withSide ? undefined : (
              <ActionButton size="small" onClick={finish}>
                Done
              </ActionButton>
            )
          }
        >
          {!alone && place.pages.length > 1 && (
            <div className={styles.sub}>
              <Tabs look="strip" label={`${place.label} pages`} tabs={place.pages} current={page} onPick={(id) => go(`/parent/${id}`)} />
            </div>
          )}
        </PageHeader>
      }
    >
      {children}
    </PageShell>
  );
}
