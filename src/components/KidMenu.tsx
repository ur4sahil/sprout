import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { menuIsBurger, useKidBand } from './kidBand';
import styles from './KidMenu.module.css';

interface Props {
  head: ReactNode; // who is playing and Switch child: the bar across the top, or the head of the column
  headClassName?: string;
  placesClassName?: string; // the places as a column on an iPad
  children: ReactNode; // the places to go (NavButtons)
}

const FOCUSABLE = 'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

// Home's menu (the owner's choice, Dec 5, 2026). On an iPad the places to go are the column they always were. On
// every other frame (menuIsBurger) they are behind one button in the bar, "Menu" with its three lines, which opens
// them in a panel that slides in from the right, inside the safe areas (clear of the closed Duo's strip). The panel
// scrolls inside itself; the page under it never does. A tap outside it, the ✕, Escape and the system's Back
// (Android) close it; focus stays inside it while it is open and goes back to the Menu button after. A place opens
// as it always did.
export default function KidMenu({ head, headClassName, placesClassName, children }: Props) {
  const burger = menuIsBurger(useKidBand());
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const close = useCallback((giveBackFocus: boolean): void => {
    setOpen(false);
    if (giveBackFocus) queueMicrotask(() => button.current?.focus());
  }, []);

  // A frame that grows into the column (a Duo opened, a tablet turned) has no panel to keep open.
  useEffect(() => {
    if (!burger) setOpen(false);
  }, [burger]);

  useEffect(() => {
    if (!open) return;
    // Focus goes into the panel as it opens: its first control.
    panel.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
      }
    };
    // The system's Back (an Android phone's button or gesture). The kid lock keeps the screen where it is
    // (App.tsx), so a step back only closes the menu.
    const onBack = (): void => close(true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('popstate', onBack);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('popstate', onBack);
    };
  }, [open, close]);

  // Tab and Shift+Tab go round the panel's controls and never leave it.
  const trap = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Tab' || !panel.current) return;
    const controls = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <>
      <div className={headClassName}>
        {head}
        {burger && (
          <button
            ref={button}
            type="button"
            className={styles.menuButton}
            aria-label="Menu"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            data-menu-button=""
            onClick={() => setOpen(true)}
          >
            <Icon name="menu" />
            <span className={styles.menuWord} aria-hidden="true">
              Menu
            </span>
          </button>
        )}
      </div>
      {!burger && (
        <div className={placesClassName} role="group" aria-label="Places to go">
          {children}
        </div>
      )}
      {burger &&
        open &&
        createPortal(
          <div
            className={styles.layer}
            data-menu-layer=""
            onClick={(event) => {
              if (event.target === event.currentTarget) close(true);
            }}
          >
            <div ref={panel} id={panelId} className={styles.panel} role="dialog" aria-modal="true" aria-label="Menu" data-menu-panel="" onKeyDown={trap}>
              <div className={styles.top}>
                <span className={styles.title} aria-hidden="true">
                  <Icon name="menu" />
                  Menu
                </span>
                <button type="button" className={styles.close} aria-label="Close menu" data-menu-close="" onClick={() => close(true)}>
                  <Icon name="close" />
                </button>
              </div>
              <div className={styles.places} role="group" aria-label="Places to go">
                {children}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
