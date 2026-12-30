import { logError } from './errorLog';

// Errors nothing else catches (inside a tap, or in work left running in the background) go into the grown-ups' error
// list too. Returns a function that stops listening (for tests).
export function logUncaught(target: Window = window): () => void {
  const onError = (event: ErrorEvent): void => logError(event.error ?? event.message);
  const onRejection = (event: PromiseRejectionEvent): void => logError(event.reason);
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
  };
}
