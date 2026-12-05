import { createContext, useContext } from 'react';

// Which band a child screen's frame is in (KidScreen.module.css names them): read from the frame itself, so it
// follows the room the frame really has (the closed Duo's strip taken off), never the whole glass.
export type KidBand = 'narrow' | 'medium' | 'wide' | 'wide-short';

const BANDS: readonly KidBand[] = ['narrow', 'medium', 'wide', 'wide-short'];

// The places to go (home's menu) are a column beside the page only on a frame that is wide AND tall: an iPad
// (the owner kept the iPad's list). Everywhere else they are behind the Menu button (the owner's choice, Dec 5,
// 2026): phones, the closed Duo, the Duo open upright, and the Duo open on its side, whose column was too short
// to show every place.
export function menuIsBurger(band: KidBand | null): boolean {
  // A frame whose band cannot be read keeps the column: every place stays in view, nothing hides behind a button.
  if (band === null) return false;
  return band !== 'wide';
}

// The band the frame's style gives it (`--kid-band`), or null where the browser cannot say (no container rules).
export function readKidBand(element: Element): KidBand | null {
  if (forced !== undefined) return forced;
  const value = getComputedStyle(element).getPropertyValue('--kid-band').trim();
  return (BANDS as readonly string[]).includes(value) ? (value as KidBand) : null;
}

// Unit tests run where no style is worked out: a test that wants a band says so. null: as the browser says.
let forced: KidBand | null | undefined;
export function setKidBandForTests(band: KidBand | null | undefined): void {
  forced = band;
}

export const KidBandContext = createContext<KidBand | null>(null);

export function useKidBand(): KidBand | null {
  return useContext(KidBandContext);
}
