import type { ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useScreenArrival } from '../app/screenChange';
import { watchFrames } from '../lib/frameWatch';
import { KidBandContext, readKidBand, type KidBand } from './kidBand';
import styles from './KidScreen.module.css';
import './screenChange.css';

interface Props {
  bar?: ReactNode; // a row across the top
  // The buttons at the far end of the bar (voice speed, hint, lesson...). On a phone they take a row of their own
  // under the title, so the bar never runs off the side however many there are.
  tools?: ReactNode;
  side?: ReactNode; // a panel beside the main area, or a strip above it on a phone
  // A menu: a column before the main area on an iPad; elsewhere its head is the bar across the top and its
  // places are behind the Menu button (KidMenu reads the band from here).
  nav?: ReactNode;
  children: ReactNode;
}

// The frame of every kid screen: a flex column that never scrolls sideways.
// Scrolling happens inside the main area. Double-tap zoom, the long-press menu and text selection are off.
// As it opens it arrives the way the child moved (game feel, phase 8): into a skill it grows in from the middle,
// back to home it settles in from a little larger. The new screen plays that entrance by itself, in plain CSS, on
// every browser. The browser's own view transitions are not used (Nov 21, 2026): in Safari's engine each one kept
// about 450 MB of screen pictures that were never given back, and after a few skills the page crashed. Nothing
// waits or holds a tap.
export default function KidScreen({ bar, tools, side, nav, children }: Props) {
  const arrival = useScreenArrival();
  // Each kid screen is a moment to check the device keeps up with the movement (the old-device fallback).
  useEffect(() => {
    if (import.meta.env.MODE !== 'test') watchFrames();
  }, []);
  // The band the frame is in, read from its own style each time its size changes (a phone turned, the Duo opened).
  const body = useRef<HTMLDivElement>(null);
  const [band, setBand] = useState<KidBand | null>(null);
  useLayoutEffect(() => {
    const element = body.current;
    if (!element) return;
    const read = (): void => setBand(readKidBand(element));
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(read);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  return (
    <KidBandContext.Provider value={band}>
    <div className={styles.screen} data-screen-in={arrival !== 'none' ? arrival : undefined}>
      {bar && (
        <header className={styles.bar} data-tools={tools ? '' : undefined}>
          {bar}
          {tools && <div className={styles.tools}>{tools}</div>}
        </header>
      )}
      <div ref={body} className={styles.body} data-menu={nav ? '' : undefined}>
        <main className={styles.main}>{children}</main>
        {nav && <nav className={styles.nav}>{nav}</nav>}
        {side && <aside className={styles.side}>{side}</aside>}
      </div>
    </div>
    </KidBandContext.Provider>
  );
}
