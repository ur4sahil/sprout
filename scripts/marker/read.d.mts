// Types for read.mjs, so the app's tests can import it.
export interface MarkerQuestion {
  number: number;
  how: string;
  page?: number | null;
  options?: { letter?: string; is: string }[];
  groups?: string[];
}
export interface MarkerJob {
  questions: MarkerQuestion[];
  sheetPage?: number | null;
  sheetPages?: number | null;
  crops?: boolean;
}
export const UNCLEAR: 'unclear';
export function buildPrompt(job: MarkerJob, page?: number, pages?: number): string;
export function extractJson(text: string): Record<string, unknown> | unknown[] | null;
export function parseReadings(text: string, job: MarkerJob): Record<string, string>;
export function mergePages(pages: Record<string, string>[], job: MarkerJob): Record<string, string>;
