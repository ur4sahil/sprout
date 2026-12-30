import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useChildDay } from '../../app/childDay';
import { interleave, mixShares, runTurns } from '../../app/hindiMix';
import { useAppStore } from '../../app/store';
import { isHindiMix } from '../../app/todaysPlan';
import { subjectOffered } from '../../engine/grades';
import DailyLimit from './DailyLimit';
import DayFailed from './DayFailed';
import MixedBagSession from './MixedBagSession';

// /hindi-practice. Hindi practice as a mix (the owner's choice, Dec 5, 2026; hindiMix.ts): one run across the 2 or 3
// Hindi skills of today's plan, each asked its share of the part's 10, interleaved so no skill comes twice running
// where another can come between. ?run=N: a step of a run through today's plan, which goes on at /play afterwards.
// Opened again once the part is done, it asks a fresh 10 by the same shares.
export default function HindiPractice() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const child = useAppStore((s) => s.child);
  const { day, failed } = useChildDay(child);
  const inRun = Number(params.get('run')) > 0;
  // The order is made once, from the plan as it was when the screen opened, so the run never changes under the child.
  const [run, setRun] = useState<{ order: string[]; more: boolean } | null>(null);
  if (!child) return <Navigate to="/" replace />;
  if (!subjectOffered('hindi', child)) return <Navigate to="/home" replace />;
  const goHome = (): void => void navigate('/home', { replace: true });
  if (!day) return failed ? <DayFailed onHome={goHome} /> : null;
  const part = day.plan.find(isHindiMix);
  if (!part) return <Navigate to="/home" replace />;
  if (day.limitReached) return <DailyLimit child={child} onDone={() => void navigate('/', { replace: true })} />;
  if (!run) {
    const turns = part.done ? part.mix.map((each, i) => ({ skillId: each.skillId, turns: mixShares(part.mix.length)[i] ?? 0 })) : runTurns(part.mix);
    const more = inRun && day.plan.some((other) => other !== part && !other.done && other.kind !== 'mixed');
    setRun({ order: interleave(turns), more });
    return null;
  }
  const done = (): void => void navigate(inRun ? '/play' : '/home', { replace: true });
  return <MixedBagSession key={child.id} child={child} onDone={done} onLeave={goHome} run={run} />;
}
