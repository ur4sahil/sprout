import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../../app/store';
import BigButton from '../../components/BigButton';
import Notice from '../../components/Notice';
import { daysBetween, localDayOf, now } from '../../lib/clock';
import styles from './Parent.module.css';

const REMIND_DAYS = 5;

// From 5 days before the sign-in runs out: sign in again, or the app locks. On the grown-ups' Home and Dashboard.
export default function SignInBanner() {
  const navigate = useNavigate();
  const account = useAppStore((s) => s.account);
  if (account.status !== 'signedIn' || daysBetween(now().toISOString(), account.expiresAt) > REMIND_DAYS) return null;
  return (
    <div className={styles.panel} data-signin-banner="">
      <Notice role="alert">Sign in again by {localDayOf(account.expiresAt)}. After that day the app locks until a grown-up signs in.</Notice>
      <BigButton onClick={() => void navigate('/signin')}>Sign in again now</BigButton>
    </div>
  );
}
