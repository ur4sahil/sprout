import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { onVisitChange, setVisitChild, visitChild } from '../../app/parentVisit';
import { useAppStore } from '../../app/store';
import { logError } from '../../lib/errorLog';
import { openRepo } from '../../storage/index';
import type { Child } from '../../storage/schema';

// The children on this device, and which one the grown-up screens are showing. The choice is one for the whole
// visit (src/app/parentVisit.ts): a child picked on one page is the child on the next.
export function useChildren(): { children: Child[] | null; child: Child | null; pick: (id: string) => void; reload: () => void } {
  const [children, setChildren] = useState<Child[] | null>(null);
  const picked = useSyncExternalStore(onVisitChange, visitChild);
  const [round, setRound] = useState(0);
  const dataVersion = useAppStore((s) => s.dataVersion);
  useEffect(() => {
    let alive = true;
    void openRepo()
      .then(({ repo }) => repo.listChildren())
      .then((list) => {
        if (alive) setChildren(list);
      })
      .catch(logError);
    return () => {
      alive = false;
    };
  }, [round, dataVersion]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  const child = children?.find((candidate) => candidate.id === picked) ?? children?.[0] ?? null;
  return { children, child, pick: setVisitChild, reload };
}
