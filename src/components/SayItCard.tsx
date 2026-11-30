import { useEffect, useState } from 'react';
import type { SayItWord } from '../app/hindiSpeaking';
import { heardWords, sayItWords } from '../app/hindiSpeaking';
import { Character } from '../cast';
import { addDays, localDay, now } from '../lib/clock';
import { logError } from '../lib/errorLog';
import { openRepo } from '../storage/index';
import type { Child } from '../storage/schema';
import BigButton from './BigButton';
import Icon from './Icon';
import SayIt from './SayIt';
import styles from './SayItCard.module.css';

const LOOK_BACK_DAYS = 14;

// "Say it with Mithu", on the Hindi page (plan section 22): five words the child has practised lately by ear, or
// level 1 words with pictures before there are any, said one at a time with record and compare. It reads the
// child's recent answers and writes nothing: no score, no attempt, no recording kept.
export default function SayItCard({ child }: { child: Child }) {
  const [words, setWords] = useState<SayItWord[] | null>(null);
  const [at, setAt] = useState<number | null>(null); // the word on show, or null while the card is closed
  const [rounds, setRounds] = useState(0);

  useEffect(() => {
    let alive = true;
    const today = localDay();
    void openRepo()
      .then(({ repo }) => repo.listAttempts(child.id, { since: addDays(now().toISOString(), -LOOK_BACK_DAYS) }))
      .then((attempts) => heardWords(attempts))
      .catch((error: unknown) => {
        // Answers that cannot be read leave the starter words: there is still something to say.
        logError(error);
        return [] as string[];
      })
      .then((heard) => {
        if (alive) setWords(sayItWords(heard, today));
      });
    return () => {
      alive = false;
    };
  }, [child.id, rounds]);

  const word = at !== null ? words?.[at] : undefined;
  return (
    <section className={styles.card} aria-label="Say it with Mithu" data-say-it-card={word ? 'open' : 'closed'}>
      <div className={styles.head}>
        <span className={styles.mithu} aria-hidden="true">
          <Character who="mithu" mood={word ? 'listen' : 'greet'} />
        </span>
        <h2 className={styles.heading}>Say it with Mithu</h2>
      </div>
      {word && at !== null ? (
        <SayIt
          key={`${rounds}-${at}`}
          word={word}
          rate={child.settings.speechRate}
          onDone={() => {
            if (words && at + 1 < words.length) setAt(at + 1);
            else {
              setAt(null);
              setRounds((n) => n + 1);
            }
          }}
        />
      ) : (
        <BigButton size="kid" disabled={!words || words.length === 0} data-say-it-start="" onClick={() => setAt(0)}>
          <Icon name="mic" />
          Say it
        </BigButton>
      )}
    </section>
  );
}
