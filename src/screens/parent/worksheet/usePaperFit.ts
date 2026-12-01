import type { CSSProperties } from 'react';
import { useLayoutEffect, useState } from 'react';

// A printable sheet is always a sheet of US Letter, 8.5 inches wide, on the screen as on paper, so the grown-up sees
// the page that prints, whatever the device (the owner's complaint, Dec 1, 2026: the paper changed with the phone).
// On a screen narrower than the page it is drawn smaller, all of it by the same amount, never laid out again. The
// width is the CSS inch, 96 CSS pixels (`--paper-width` in Worksheet.module.css, 8.5in).
export const PAPER_WIDTH_PX = 8.5 * 96;

// How much smaller the page is drawn on a screen of this width (the page's box, less its padding): 1 where it fits.
// A box not laid out yet (width 0) draws it full size.
export function paperZoom(room: number): number {
  if (!(room > 0)) return 1;
  return Math.min(1, Math.floor((room / PAPER_WIDTH_PX) * 1000) / 1000);
}

// Watches the page's box (pass the setter as its ref) and gives the style that draws the sheets to fit it on the
// screen. Print takes no notice of it: on paper a sheet is always its full width.
export function usePaperFit(): { ref: (box: HTMLElement | null) => void; style: CSSProperties } {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const [zoom, setZoom] = useState(1);
  useLayoutEffect(() => {
    if (!box) return;
    const look = (): void => {
      const style = getComputedStyle(box);
      setZoom(paperZoom(box.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)));
    };
    look();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', look);
      return () => window.removeEventListener('resize', look);
    }
    const watch = new ResizeObserver(look);
    watch.observe(box);
    return () => watch.disconnect();
  }, [box]);
  return { ref: setBox, style: { '--set-paper-zoom': zoom } as CSSProperties };
}
