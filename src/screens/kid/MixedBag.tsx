import { Navigate, useNavigate } from 'react-router-dom';
import { useChildDay } from '../../app/childDay';
import { useAppStore } from '../../app/store';
import DailyLimit from './DailyLimit';
import DayFailed from './DayFailed';
import MixedBagSession from './MixedBagSession';

// /mixed. The Mixed bag (plan section 17): questions from several topics in progress, mixed together.
export default function MixedBag() {
  const navigate = useNavigate();
  const child = useAppStore((s) => s.child);
  const { day, failed } = useChildDay(child);
  if (!child) return <Navigate to="/" replace />;
  const goHome = (): void => {
    void navigate('/home', { replace: true });
  };
  if (!day) return failed ? <DayFailed onHome={goHome} /> : null;
  if (day.limitReached) return <DailyLimit child={child} onDone={() => void navigate('/', { replace: true })} />;
  // Its Hindi topic is today's plan's (the owner's choice, Dec 5, 2026).
  const bagHindi = day.plan.flatMap((part) => (part.kind === 'mixed' ? (part.hindiSkills ?? []) : []));
  // A bag left part-way asks only what is left of it, so the card's count and the bag agree. A finished one, opened
  // again, is a whole new bag.
  const part = day.plan.find((each) => each.kind === 'mixed');
  const left = part && part.answered > 0 && part.answered < part.size ? part.size - part.answered : null;
  return <MixedBagSession child={child} onDone={goHome} onLeave={goHome} bagHindi={bagHindi} left={left} />;
}

