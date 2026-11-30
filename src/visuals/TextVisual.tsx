import HindiText from '../components/HindiText';
import type { Visual } from '../engine/types';
import { hasHindi } from '../hindi/text';
import styles from './visuals.module.css';

type Props = { visual: Extract<Visual, { kind: 'text' }> };

const SIZE = { m: styles.textM, l: styles.textL, xl: styles.textXl };

// Three or more words: a sentence, a short story or a schedule such as "Gym 9:00 to 9:20. Art 10:40".
// It may run on to the next line. A numeral, a word or a sum such as 300 + 40 + 2 always stays on one line.
const WORD = /[A-Za-z']{2,}/g;
// A Hindi line of two or more words may wrap too: a big line of three words is wider than a phone.
const wrapsText = (value: string): boolean => /\s/.test(value) && (hasHindi(value) || (value.match(WORD) ?? []).length >= 3);

// A numeral, letter, word or sentence.
export default function TextVisual({ visual }: Props) {
  const wraps = wrapsText(visual.value);
  return (
    <span className={`${styles.text} ${SIZE[visual.size]} ${wraps ? styles.textWraps : ''}`} role="img" aria-label={visual.value} data-visual="text" data-wraps={wraps ? '' : undefined}>
      {/* Hindi is drawn only by HindiText, as one run: never a letter at a time (plan section 22). */}
      {hasHindi(visual.value) ? <HindiText text={visual.value} /> : visual.value}
    </span>
  );
}
