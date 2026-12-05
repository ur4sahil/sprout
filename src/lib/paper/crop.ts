import type { PageMap } from './geometry';
import type { Gray } from './image';
import type { Box, PaperQuestion } from './layout';
import { around, grown } from './layout';
import { cutPatch } from './patch';

// A piece of the page cut out of the photo, straightened and evenly lit, as a picture: what a grown-up is shown to
// settle an unclear answer with one tap, and what goes to the vision model when the answer is handwriting (the only
// thing that leaves the phone).

export const CROP_SCALE = 3; // pixels to a point: a written digit is about 60 pixels high

// Where a question's handwriting is: its answer boxes with a little room round them, or the whole question when it
// has none (a line drawn between things, a clock's hands).
export function writingArea(question: PaperQuestion): Box {
  return question.writes.length > 0 ? grown(around(question.writes), 6) : grown(question.box, 4);
}

export function cutPicture(gray: Gray, map: PageMap, box: Box, scale = CROP_SCALE): Gray {
  const patch = cutPatch(gray, map, box, scale);
  const data = new Uint8Array(patch.width * patch.height);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.max(0, Math.min(255, Math.round((patch.light[i] ?? 1) * 240)));
  return { width: patch.width, height: patch.height, data };
}
