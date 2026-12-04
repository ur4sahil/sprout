import { useEffect, useState } from 'react';

const ask = (query: string): boolean => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;

// Whether the screen answers a media query now, kept up to date as it is turned or resized. Where the browser
// cannot say (and in unit tests) the answer is no, which is the phone layout.
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => ask(query));
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const list = window.matchMedia(query);
    const update = (): void => setMatches(list.matches);
    update();
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);
  return matches;
}

// From tablet width (768 px with the usual text size) a grown-ups page has room for a sidebar. The style files
// name the same width as 48em.
export const TABLET_UP = '(min-width: 48em)';
