import type { Repo } from '../storage/repo';
import { withHindi } from '../storage/schema';

// Hindi is on by default (the owner's choice, Nov 30, 2026). A child saved before that day has it turned on here,
// once: the switch, the "Hindi practice" part of today's plan (withHindi), and the note that it has been done
// (hindiDefaulted), which stays true on every device (mergeChild). After that only the switch in Grown-ups → Settings
// changes Hindi, and a child turned off there stays off.
// The record keeps its updatedAt: this is not a grown-up's change, so a copy a grown-up has changed since, on any
// device, still wins the merge. Gives how many children were turned on.
export async function runHindiDefault(repo: Repo): Promise<number> {
  let turnedOn = 0;
  for (const child of await repo.listChildren()) {
    if (child.hindiDefaulted) continue;
    await repo.saveChild({ ...child, settings: withHindi(child.settings, true), hindiDefaulted: true });
    turnedOn += 1;
  }
  return turnedOn;
}
