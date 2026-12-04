// One visit to the grown-ups area, held in memory only: which door it came in by, and which child its pages show.
// Nothing here is saved or synced.

let hub = false;
let childId: string | null = null;
const listeners = new Set<() => void>();
const tell = (): void => listeners.forEach((listener) => listener());

// Worksheets has two doors: the grown-ups' own pages (the hub: Home, the sidebar), and the Worksheets item in a
// child's own menu. Through the hub the page keeps the grown-ups' menu and Done leaves Grown-ups; from a child's
// menu it stands alone and Done goes back to that child's home, as it always has.
export function throughHub(): boolean {
  return hub;
}

export function setThroughHub(value: boolean): void {
  hub = value;
}

// The child the grown-ups pages are showing, the same from page to page. Null means the first child.
export function visitChild(): string | null {
  return childId;
}

export function setVisitChild(id: string | null): void {
  if (id === childId) return;
  childId = id;
  tell();
}

export function onVisitChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Done: the next visit starts fresh.
export function endVisit(): void {
  hub = false;
  setVisitChild(null);
}
