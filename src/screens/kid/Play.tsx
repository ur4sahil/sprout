import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useChildDay } from '../../app/childDay';
import { useAppStore } from '../../app/store';
import { nextPart, partRunPath } from '../../app/todaysPlan';
import { LINES } from '../../audio/lines';
import { speak } from '../../audio/speech';
import BigButton from '../../components/BigButton';
import FullScreenCard from '../../components/FullScreenCard';
import Icon from '../../components/Icon';
import { localDay } from '../../lib/clock';
import { partSay, partTitle } from '../../components/TodayPlan';
import DayFailed from './DayFailed';

// The part the run last went into, and the answers it had then (in memory: one run). Coming back to the same part with
// no new answer means the part could ask nothing, and going in again would go round for ever, with no way home.
let wentInto: string | null = null;

export const NEXT_UP_MS = 2500; // how long "Next up" shows before the run goes on by itself

// /play: a run through the whole of today's plan (Start on home; the owner's choice, Nov 21, 2026). Each part hands
// back here when it is done; this says what is next and goes on into it, until the plan is done, then home.
// ?go=1 (from Start) goes straight into the first part, with no card.
export default function Play() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const child = useAppStore((s) => s.child);
  const { day, failed } = useChildDay(child);
  const next = day ? nextPart(day.plan) : null;
  const straight = params.get('go') === '1';
  const target = next ? partRunPath(next) : null;
  const step = child && next && target ? `${child.id}|${localDay()}|${target}|${next.answered}` : null;
  const [cameFrom] = useState(() => wentInto); // read once, as the run comes back here
  const stuck = !straight && step !== null && step === cameFrom;
  const goOn = (): void => {
    wentInto = step;
    if (target) void navigate(target, { replace: true });
  };

  useEffect(() => {
    if (straight && step) wentInto = step;
    if (!target || straight || stuck || !child) return;
    if (next) void speak([...LINES.nextUp, ...partSay(next)], child.settings.speechRate);
    const timer = setTimeout(goOn, NEXT_UP_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each part the run reaches
  }, [target, straight]);

  if (!child) return <Navigate to="/" replace />;
  if (!day) return failed ? <DayFailed onHome={() => void navigate('/home', { replace: true })} /> : null;
  if (!next || !target || stuck) return <Navigate to="/home" replace />;
  if (straight) return <Navigate to={target} replace />;
  return (
    <FullScreenCard emoji="🌱" title={`Next up: ${partTitle(next)}`} line="Here we go!" name="next-up">
      <BigButton size="kid" onClick={goOn}>
        <Icon name="play" />
        Go
      </BigButton>
    </FullScreenCard>
  );
}
