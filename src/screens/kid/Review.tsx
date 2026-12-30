import { useMemo } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useChildDay } from '../../app/childDay';
import { useAppStore } from '../../app/store';
import { skillById } from '../../content/catalogue';
import type { Skill } from '../../content/catalogue';
import DailyLimit from './DailyLimit';
import DayFailed from './DayFailed';
import ReviewSession from './ReviewSession';

// /review. A review session for the mastered skills that are due, up to 7.
export default function Review() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // ?run=: one part of a run through today's plan; when the review is done the run goes on.
  const inRun = params.get('run') !== null;
  const child = useAppStore((s) => s.child);
  const { day, failed } = useChildDay(child);
  const due = day?.reviewsDue;
  const skills = useMemo(() => (due ?? []).map((id) => skillById(id)).filter((skill): skill is Skill => skill !== undefined), [due]);
  if (!child) return <Navigate to="/" replace />;
  const goHome = (): void => {
    void navigate('/home', { replace: true });
  };
  if (!day) return failed ? <DayFailed onHome={goHome} /> : null;
  if (day.limitReached) return <DailyLimit child={child} onDone={() => void navigate('/', { replace: true })} />;
  const onDone = inRun ? () => void navigate('/play', { replace: true }) : goHome;
  // "Next one" only when the run has another part to go to (nextPart: the Mixed bag aside).
  const more = inRun && day.plan.some((part) => !part.done && part.kind !== 'review' && part.kind !== 'mixed');
  return <ReviewSession child={child} skills={skills} doneLabel={more ? 'Next one' : 'All done'} onDone={onDone} onLeave={goHome} />;
}
