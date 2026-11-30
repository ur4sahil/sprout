import { useCallback, useState } from 'react';
import { turtleRate } from '../audio/speeds';
import type { Child } from '../storage/schema';

export interface VoiceSpeedNow {
  rate: number; // what everything on this screen is said at
  slow: boolean; // the child's turtle is on
  toggle: () => number; // turns the turtle on or off, and gives the rate from now on
}

// The child's own voice speed on a question screen (the owner's choice, Nov 30, 2026). The grown-up's setting is the
// baseline; the turtle button says everything two steps slower while it is on. It is remembered by `scope` (the
// skill, the review, the bag), in memory only: it is gone when the child leaves, and it is never written to the
// child's settings, so it is never synced either.
export function useVoiceSpeed(child: Child, scope = ''): VoiceSpeedNow {
  const own = child.settings.speechRate;
  // Remembered by where it was turned on, so a new skill starts at the child's own speed with nothing to reset.
  const [slowIn, setSlowIn] = useState<string | null>(null);
  const slow = slowIn === scope;
  const toggle = useCallback((): number => {
    setSlowIn(slow ? null : scope);
    return slow ? own : turtleRate(own);
  }, [slow, scope, own]);
  return { rate: slow ? turtleRate(own) : own, slow, toggle };
}
