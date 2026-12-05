import { localDay, nowIso } from '../lib/clock';
import type { Repo } from '../storage/repo';

// A grown-up changed something today's plan is chosen from: a child's settings, or a skill plan. Noted on the day's
// kept plan (changedAt), which every device then reads: a part with no answers yet today is chosen again, a part
// already started stays (planToday). Nothing is chosen here, and the note reaches the other devices like any record.
export async function planChanged(repo: Repo, childIds: readonly string[]): Promise<void> {
  const at = nowIso();
  const day = localDay();
  for (const childId of new Set(childIds)) {
    await repo.saveDayPlan({ childId, day, newSkill: null, practice: {}, hindiMix: null, hindiNew: null, changedAt: at, updatedAt: at });
  }
}
