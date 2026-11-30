import { useCallback, useEffect, useState } from 'react';
import { localDay, now } from '../lib/clock';
import { logError } from '../lib/errorLog';
import { openRepo } from '../storage/index';
import type { Child, DiagnosticProgress } from '../storage/schema';
import type { HindiCheckIn } from './checkIn';
import { hindiCheckIn, startFromBeginning } from './checkIn';

// What the Hindi page offers about the Hindi check-in (plan section 22), and "Start from the beginning".
// `offer` is 'none' until the saved record has been read, and for a child with Hindi off nothing is read at all.
export function useHindiCheckIn(child: Child | null, on: boolean): { offer: HindiCheckIn; skip: () => void; failed: boolean } {
  const [progress, setProgress] = useState<DiagnosticProgress | null | undefined>(undefined); // undefined: not read yet
  const [failed, setFailed] = useState(false);
  const wanted = on && child !== null && child.settings.hindi;
  const childId = child?.id;

  useEffect(() => {
    if (!wanted || childId === undefined) return;
    let alive = true;
    setProgress(undefined);
    void openRepo()
      .then(({ repo }) => repo.getDiagnosticProgress(childId, 'hindi'))
      .then((saved) => {
        if (alive) setProgress(saved);
      })
      .catch((error: unknown) => {
        logError(error);
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [wanted, childId]);

  // Saves a finished record without walking, so Hindi starts at the first skill and the check-in is not offered again.
  const skip = useCallback((): void => {
    if (!wanted || childId === undefined || progress === undefined) return;
    const record = startFromBeginning(childId, progress, now().toISOString());
    void openRepo()
      .then(({ repo }) => repo.saveDiagnosticProgress(record))
      .then(() => {
        setFailed(false);
        setProgress(record);
      })
      .catch((error: unknown) => {
        logError(error);
        setFailed(true);
      });
  }, [wanted, childId, progress]);

  const offer = wanted && child && progress !== undefined ? hindiCheckIn(child, progress, localDay(now())) : 'none';
  return { offer, skip, failed };
}
