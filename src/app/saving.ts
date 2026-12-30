import { now } from '../lib/clock';
import { logError } from '../lib/errorLog';
import { openRepo } from '../storage/index';
import type { Session } from '../storage/schema';

// What the three answer screens (practice, a review, the Mixed bag) share about saving.

// Waits for a save, but not for ever: storage that never answers would leave every control on the screen disabled with
// nothing said. After `ms` it counts as not saved, and the child is asked to tap again. The answer itself is the same
// one (its id is kept), so a save that lands late and the retry make one answer, not two.
export function withinTime<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The save took too long')), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

// Closes a sitting's sessions as the child leaves. An answer still being saved at that moment is waited for, so the
// session keeps the count that answer gave it rather than writing over it with one less. `inFlight` gives the session
// that save wrote, or null when it failed. Nothing is lost if this write does not land: every answer is saved already.
export function closeSessions(sessions: readonly Session[], inFlight: Promise<Session | null> | null): void {
  const endedAt = now().toISOString();
  void (async () => {
    const saved = inFlight ? await inFlight : null;
    const all = saved ? [...sessions.filter((session) => session.id !== saved.id), saved] : sessions;
    const { repo } = await openRepo();
    for (const session of all) if (session.questions > 0) await repo.saveSession({ ...session, endedAt });
  })().catch(logError);
}
