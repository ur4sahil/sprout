import type { LoggedError } from '../lib/errorLog';

// The last errors, sent to the server so they outlive a database that will not write (worker/errors.ts keeps the last
// 50 of a family). What goes up is the time, the message and how often: never a stack, a child's name or an email.

export interface ErrorReport {
  at: string;
  message: string;
  count: number;
}

export const MAX_REPORTED = 20;
const MAX_MESSAGE = 300;
const EMAIL = /[^\s@<>()"']+@[^\s@<>()"']+/g;
// Messages the storage layer writes itself. They hold store names, record ids and sizes, so they may go up even when
// the children's names cannot be read to be taken out of the others.
const OWN = /^(Storage refused a save|The server would not take|The server answered|A saved \w+ record could not be read|A \w+ record from the server could not be read|The database connection was closed)/;

export function tidyMessage(message: string, names: readonly string[]): string {
  let text = message.replace(EMAIL, '…');
  for (const name of [...names].filter((each) => each.trim().length > 1).sort((a, b) => b.length - a.length)) text = text.replaceAll(new RegExp(name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '…');
  return text.slice(0, MAX_MESSAGE);
}

// The errors made since `after`, ready to send. `names`: the family's children, or null when they cannot be read.
export function reportsOf(errors: readonly LoggedError[], after: string | null, names: readonly string[] | null): ErrorReport[] {
  return errors
    .filter((error) => after === null || error.at > after)
    .filter((error) => names !== null || OWN.test(error.message))
    .slice(-MAX_REPORTED)
    .map((error) => ({ at: error.at, message: tidyMessage(error.message, names ?? []), count: error.count ?? 1 }));
}
