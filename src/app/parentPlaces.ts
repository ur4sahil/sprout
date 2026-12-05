import type { IconName } from '../components/Icon';
import type { Child } from '../storage/schema';

// The grown-ups area's places (the redesign of Dec 4, 2026, navigation A): Home, then five jobs. On a phone the
// jobs are tiles on Home; from tablet width they are the sidebar. Each old page belongs to one place, and a place
// with more than one page shows them as its own tabs.

export type PlaceId = 'home' | 'worksheets' | 'progress' | 'plans' | 'hindi' | 'settings';

export interface Place {
  id: PlaceId;
  label: string;
  icon: IconName;
  says: string; // one short line under the job's name on its tile
  path: string | null; // where it opens. Worksheets opens for a child, so its address is made by placePath
  pages: { id: string; label: string }[]; // the pages inside it, by their data-parent-page name
}

export const HINDI_RECORD_PATH = '/parent/hindi-record';

export const PLACES: readonly Place[] = [
  { id: 'home', label: 'Home', icon: 'home', says: '', path: '/parent/home', pages: [{ id: 'home', label: 'Home' }] },
  { id: 'worksheets', label: 'Worksheets', icon: 'printer', says: 'Print and mark', path: null, pages: [{ id: 'worksheets', label: 'Worksheets' }] },
  {
    id: 'progress',
    label: 'Progress',
    icon: 'chart',
    says: 'Scores and answers',
    path: '/parent/dashboard',
    pages: [
      { id: 'dashboard', label: 'Dashboard' },
      { id: 'scores', label: 'Scores' },
      { id: 'trouble', label: 'Trouble spots' },
      { id: 'facts', label: 'Fast facts' },
      { id: 'log', label: 'Question log' },
    ],
  },
  { id: 'plans', label: 'Plans', icon: 'list', says: 'Choose what comes next', path: '/parent/plans', pages: [{ id: 'plans', label: 'Plans' }] },
  { id: 'hindi', label: 'Hindi voice', icon: 'mic', says: 'Words to record', path: HINDI_RECORD_PATH, pages: [{ id: 'hindi', label: 'Hindi voice' }] },
  {
    id: 'settings',
    label: 'Settings',
    icon: 'gear',
    says: 'Family, this device, data',
    path: '/parent/settings',
    pages: [
      { id: 'settings', label: 'Settings' },
      { id: 'data', label: 'Data' },
    ],
  },
];

const HOME = PLACES[0] as Place;

// The place a page belongs to. A page nobody listed belongs to Home.
export function placeOf(page: string): Place {
  return PLACES.find((place) => place.pages.some((each) => each.id === page)) ?? HOME;
}

// The places this family is offered: Worksheets needs a child to print for, and Hindi voice shows only while
// Hindi is on for some child (while it is off for all, nothing about Hindi shows: plan section 22) and some word
// no computer voice says well is still to record (`voiceLeft`, the owner's decision, Dec 5, 2026). Its page
// keeps its address either way.
export function placesFor(children: readonly Child[], voiceLeft: number): Place[] {
  return PLACES.filter((place) => (place.id === 'worksheets' ? children.length > 0 : place.id === 'hindi' ? hindiOn(children) && voiceLeft > 0 : true));
}

export function hindiOn(children: readonly Child[]): boolean {
  return children.some((child) => child.settings.hindi);
}

// "2 words to record", for the Hindi voice job.
export function voiceLeftWords(left: number): string {
  return `${left} ${left === 1 ? 'word' : 'words'} to record`;
}

export function worksheetsPath(childId: string): string {
  return `/parent/worksheets/${encodeURIComponent(childId)}`;
}

// Where a place opens, for the child on show.
export function placePath(place: Place, child: Child | null): string | null {
  if (place.id === 'worksheets') return child ? worksheetsPath(child.id) : null;
  return place.path;
}
