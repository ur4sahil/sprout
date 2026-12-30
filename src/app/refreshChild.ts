import { canonicalJson } from '../engine/canonical';
import { logError } from '../lib/errorLog';
import { openRepo } from '../storage/index';
import { useAppStore } from './store';

// The child in use is a copy taken when their card was tapped, perhaps days ago. Home reads the saved record again, so
// a setting changed on another device takes effect without picking the child again. Only ever from home: a new child
// record starts a practice, a review or a bag over. `wanted` is asked last, so a child who has left home is left alone.
export async function refreshChild(childId: string, wanted: () => boolean): Promise<void> {
  try {
    const saved = (await (await openRepo()).repo.listChildren()).find((child) => child.id === childId);
    const { child, setChild } = useAppStore.getState();
    if (!saved || !wanted() || child?.id !== childId || canonicalJson(saved) === canonicalJson(child)) return;
    setChild(saved);
  } catch (error) {
    logError(error);
  }
}
