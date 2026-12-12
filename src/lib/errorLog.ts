import { nowIso } from './clock';

export interface LoggedError {
  at: string;
  message: string;
  stack: string | null;
}

const MAX_ERRORS = 20;
const errors: LoggedError[] = [];
// Set once storage is open: saves the list in the device record. Never throws.
let persist: ((list: LoggedError[]) => void) | null = null;

export function logError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error && error.stack ? error.stack : null;
  errors.push({ at: nowIso(), message, stack });
  if (errors.length > MAX_ERRORS) errors.splice(0, errors.length - MAX_ERRORS);
  persist?.(errors.slice());
}

// Puts back the errors saved by earlier launches, and says where to save new ones.
export function connectErrorLog(saved: LoggedError[], save: ((list: LoggedError[]) => void) | null): void {
  const fresh = errors.slice();
  errors.length = 0;
  errors.push(...[...saved, ...fresh].slice(-MAX_ERRORS));
  persist = save;
}

// Newest last. Read by the parent data screen.
export function recentErrors(): LoggedError[] {
  return errors.slice();
}

export function clearErrors(): void {
  errors.length = 0;
  persist = null;
}

// The words shown when an answer cannot be saved, with the error's name and the start of its message, so a photo
// of the screen says why (Dec 12, 2026: a save failed on the iPad and the reason was only in the error list).
export function answerNotSaved(error: unknown): string {
  const name = error instanceof Error || (typeof error === 'object' && error !== null && 'name' in error) ? String((error as { name: unknown }).name) : 'Error';
  const message = error instanceof Error || (typeof error === 'object' && error !== null && 'message' in error) ? String((error as { message: unknown }).message) : String(error);
  const reason = `${name}: ${message}`.slice(0, 90);
  return `Your answer could not be saved. Tap again to try once more. (${reason})`;
}
