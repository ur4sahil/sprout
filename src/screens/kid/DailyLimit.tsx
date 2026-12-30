import { LINES } from '../../audio/lines';
import { useEffect, useState } from 'react';
import { endPass, hasPass } from '../../app/pin';
import { useAppStore } from '../../app/store';
import { speak, stop } from '../../audio/speech';
import BigButton from '../../components/BigButton';
import FullScreenCard from '../../components/FullScreenCard';
import LinkButton from '../../components/LinkButton';
import Notice from '../../components/Notice';
import { localDay, now } from '../../lib/clock';
import { logError } from '../../lib/errorLog';
import { openRepo } from '../../storage/index';
import type { Child } from '../../storage/schema';
import Gate from '../parent/Gate';

interface Props {
  child: Child;
  onDone: () => void;
}

export const EXTRA_MINUTES = 10;

// Shown when the parent's daily minutes are used up. It speaks, so a child who cannot read knows why.
// A grown-up can add 10 minutes for today through the PIN gate.
export default function DailyLimit({ child, onDone }: Props) {
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void speak(LINES.dailyLimit, child.settings.speechRate);
    return () => stop();
  }, [child]);

  async function addTime(): Promise<void> {
    const today = localDay();
    // Only the minutes change, on the record as it is saved now: the copy in use may be days old.
    const more = (current: Child): Child => {
      const already = current.settings.extraMinutes.day === today ? current.settings.extraMinutes.minutes : 0;
      return { ...current, settings: { ...current.settings, extraMinutes: { day: today, minutes: already + EXTRA_MINUTES } }, updatedAt: now().toISOString() };
    };
    setFailed(false);
    try {
      const next = await (await openRepo()).repo.updateChild(child.id, more);
      if (!next) throw new Error('The child to give more time to could not be read');
      endPass(); // the iPad goes back to the child
      // Home reads the child again and opens with the extra time.
      useAppStore.getState().setChild(next);
    } catch (error) {
      logError(error);
      setFailed(true);
    }
    setAsking(false);
  }

  if (asking && !hasPass()) return <Gate onPass={() => void addTime()} onCancel={() => setAsking(false)} />;
  return (
    <FullScreenCard emoji="🌙" title="All done for today" line="Great work. See you tomorrow!" name="limit">
      {failed && <Notice role="alert">The extra minutes could not be saved. Try again.</Notice>}
      <BigButton size="kid" onClick={onDone}>
        <span aria-hidden="true">👋 </span>Bye for now
      </BigButton>
      <LinkButton onClick={() => (hasPass() ? void addTime() : setAsking(true))}>Grown-ups: add {EXTRA_MINUTES} minutes</LinkButton>
    </FullScreenCard>
  );
}
