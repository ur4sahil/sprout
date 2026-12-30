import { LINES } from '../cast/lines';
import { newVoicesOn } from './engine';
import { HINDI_PRAISE, MITHU_CHEERS } from './hindiLines';
import { PRAISE } from './say';
import type { Who } from './voice';
import { warmAll } from './voice';

// Fetches everything a right answer may be praised with (praiseFor in usePractice.ts), once, as a sitting starts:
// praise has 2.5 seconds at the most, its fetching included, or the next question cuts it off. It goes after every
// other early ask, and moving on to the next question does not drop it. `friend`: the subject's (castFor).
export function warmPraise(friend: Who): void {
  if (friend === 'mithu') {
    warmAll([...HINDI_PRAISE, ...MITHU_CHEERS], 'normal', friend, true);
    return;
  }
  warmAll(PRAISE.map((each) => each.say), 'normal', newVoicesOn() ? friend : 'sprout', true);
  // Until the server has said it speaks with the new voices, nothing is fetched early in a friend's voice.
  if (newVoicesOn()) warmAll(LINES[friend].cheer, 'normal', friend, true);
}
