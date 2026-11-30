// Commands to act out (plan section 22, level 1: "commands to act out"). The child hears one and does it;
// nothing is read. All are in the तुम form, the way a grown-up speaks to a child, so the child hears the
// same words at home. `action` names what the body does, for a drawn friend or an animation to act out;
// `emoji` is a picture when one shows the action, for "which one did you hear?".
// Two commands change when a girl is spoken to (खड़े becomes खड़ी): `girl` holds her words.

import { sayLine } from './lexicon';
import type { Form } from './words';

export interface HindiCommand {
  id: string;
  hi: string;
  say: string;
  en: string;
  emoji: string | null;
  action: string;
  level: 1 | 2;
  girl?: Form;
}

type Row = [id: string, hi: string, en: string, emoji: string | null, level: 1 | 2, girl?: string];

const ROWS: Row[] = [
  ['sit', 'बैठो।', 'Sit down.', null, 1],
  ['stand', 'खड़े हो जाओ।', 'Stand up.', '🧍', 1, 'खड़ी हो जाओ।'],
  ['get-up', 'उठो।', 'Get up.', null, 1],
  ['clap', 'ताली बजाओ।', 'Clap your hands.', '👏', 1],
  ['touch-nose', 'नाक छुओ।', 'Touch your nose.', '👃', 1],
  ['touch-ear', 'कान छुओ।', 'Touch your ear.', '👂', 1],
  ['touch-head', 'सिर छुओ।', 'Touch your head.', null, 1],
  ['touch-tummy', 'पेट छुओ।', 'Touch your tummy.', null, 1],
  ['touch-feet', 'पैर छुओ।', 'Touch your feet.', '🦶', 1],
  ['look-up', 'ऊपर देखो।', 'Look up.', '⬆️', 1],
  ['look-down', 'नीचे देखो।', 'Look down.', '⬇️', 1],
  ['hands-up', 'हाथ ऊपर करो।', 'Put your hands up.', '🙌', 1],
  ['hands-down', 'हाथ नीचे करो।', 'Put your hands down.', null, 1],
  ['jump', 'कूदो।', 'Jump.', null, 1],
  ['turn-round', 'घूमो।', 'Turn round and round.', '🔄', 1],
  ['close-eyes', 'आँखें बंद करो।', 'Close your eyes.', '😌', 1],
  ['open-eyes', 'आँखें खोलो।', 'Open your eyes.', '👀', 1],
  ['open-mouth', 'मुँह खोलो।', 'Open your mouth.', '😮', 1],
  ['wave', 'हाथ हिलाओ।', 'Wave your hand.', '👋', 1],
  ['laugh', 'हँसो।', 'Laugh.', '😄', 1],
  ['run', 'दौड़ो।', 'Run.', '🏃', 1],
  ['stop', 'रुको।', 'Stop.', '🛑', 1],
  ['come-here', 'यहाँ आओ।', 'Come here.', null, 1],
  ['drink-water', 'पानी पियो।', 'Drink some water.', '💧', 1],
  ['sleep', 'सो जाओ।', 'Go to sleep.', '😴', 1],
  ['dance', 'नाचो।', 'Dance.', '💃', 1],
  ['sing', 'गाना गाओ।', 'Sing a song.', '🎤', 1],
  ['wash-hands', 'हाथ धोओ।', 'Wash your hands.', '🧼', 1],
  ['shake-head', 'सिर हिलाओ।', 'Shake your head.', null, 2],
  ['walk-slowly', 'धीरे चलो।', 'Walk slowly.', '🚶', 2],
  ['open-door', 'दरवाज़ा खोलो।', 'Open the door.', '🚪', 2],
  ['bring-book', 'किताब लाओ।', 'Bring a book.', '📖', 2],
  ['one-foot', 'एक पैर पर खड़े हो जाओ।', 'Stand on one foot.', null, 2, 'एक पैर पर खड़ी हो जाओ।'],
  ['turn-back', 'पीछे मुड़ो।', 'Turn to face the back.', null, 2],
  ['quiet', 'चुप हो जाओ।', 'Be quiet.', '🤫', 2],
  ['say-loudly', 'ज़ोर से बोलो।', 'Say it loudly.', '📣', 2],
  ['say-softly', 'धीरे बोलो।', 'Say it softly.', null, 2],
  ['show-finger', 'उँगली दिखाओ।', 'Show me a finger.', '☝️', 2],
  ['show-tongue', 'जीभ दिखाओ।', 'Show me your tongue.', '👅', 2],
  ['give-me', 'मुझे दो।', 'Give it to me.', '🤲', 2],
  ['hug', 'गले लगाओ।', 'Give a hug.', '🤗', 2],
];

export const HINDI_COMMANDS: readonly HindiCommand[] = ROWS.map(([id, hi, en, emoji, level, girl]) => {
  const command: HindiCommand = { id, hi, say: sayLine(hi), en, emoji, action: id, level };
  if (girl !== undefined) command.girl = { hi: girl, say: sayLine(girl) };
  return command;
});
