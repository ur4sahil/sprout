import { useEffect } from 'react';
import { phraseOfDay, phraseWords } from '../app/hindiSpeaking';
import { DEFAULT_RATE, speak, stop } from '../audio/speech';
import { hi } from '../engine/lang';
import { localDay } from '../lib/clock';
import HindiText from './HindiText';
import Icon from './Icon';
import styles from './DailyPhrase.module.css';

interface Props {
  // The child's Hindi level (hindiLevelOf): the phrase is one of that level's.
  level: number;
  // The child's voice speed.
  rate?: number;
  // For a grown-up page: how the phrase is said and what it means are shown too, so a parent knows what to listen
  // for. A child's screen never shows English letters.
  grownUp?: boolean;
  // The girl's words where a girl says it differently. A child's record holds no gender yet, so this is left out.
  girl?: boolean;
}

// Today's "say this to someone" phrase (plan section 22): one short thing for the child to say to a parent or a
// grandparent, the same all day and a new one tomorrow. It is shown with a speaker to hear it, and that is all:
// never ticked, never scored, nothing saved (the owner's choice).
export default function DailyPhrase({ level, rate = DEFAULT_RATE, grownUp = false, girl = false }: Props) {
  const phrase = phraseOfDay(level, localDay());
  const words = phraseWords(phrase, girl);
  // Leaving the page stops what it was saying, or it carries on over the next one.
  useEffect(() => () => stop(), []);
  return (
    <section className={grownUp ? `${styles.phrase} ${styles.grownUp}` : styles.phrase} aria-label={grownUp ? "Today's Hindi phrase" : 'Say this to someone today'} data-daily-phrase={phrase.id}>
      {!grownUp && (
        <span className={styles.badge} aria-hidden="true">
          <Icon name="chat" />
        </span>
      )}
      <div className={styles.words}>
        <HindiText text={words.hi} size="l" block />
        {grownUp && (
          <>
            <span className={styles.said} data-phrase-say="">
              Said: {words.say}
            </span>
            <span className={styles.means} data-phrase-means="">
              Means: {phrase.en}
            </span>
          </>
        )}
      </div>
      <button type="button" className={styles.hear} aria-label="Hear today's phrase" data-phrase-hear="" onClick={() => void speak([hi(words.hi)], rate, 'normal', 'mithu')}>
        <Icon name="speaker" />
      </button>
    </section>
  );
}
