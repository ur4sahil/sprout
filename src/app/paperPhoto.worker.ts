import type { KnownSheet } from './paperPhoto';
import { readHere } from './paperPhoto';

// The worker thread that reads a photo of a worksheet page (src/app/paperPhoto.ts starts it): the photo is made
// into grey numbers, read, and its cut-outs made into JPEGs here, so the page stays live while it happens.
addEventListener('message', (event: MessageEvent<{ id: number; file: Blob; sheets: KnownSheet[] }>) => {
  const { id, file, sheets } = event.data;
  readHere(file, sheets).then(
    (result) => postMessage({ id, result }),
    (error: unknown) => postMessage({ id, error: error instanceof Error ? error.message : 'The photo could not be read' }),
  );
});
