import { useState } from 'react';
import HindiText from '../components/HindiText';
import type { HindiItemProps, MatraBuilderQuestion } from '../hindi/itemTypes';
import { canonical, withMatra } from '../hindi/text';
import { feelSound } from './itemFeel';
import styles from './items.module.css';
import own from './MatraBuilder.module.css';

// A sign shown by itself sits on the dotted circle, the standard stand-in for "any consonant".
const HOLDER = '\u25CC';

// Make one akshara: pick a consonant tile and a sign tile. What is being made is shown large above the tiles as
// ONE string, so the device shapes it as it is written (क and U+093F show कि, with the sign in front). The letter and
// its sign are never drawn as two pieces side by side. A tap on another tile of a row changes the pick; a tap on
// the picked tile takes it back.
export default function MatraBuilder({ question, disabled, onChange, right }: HindiItemProps<MatraBuilderQuestion>) {
  const [consonant, setConsonant] = useState<number | null>(null);
  const [matra, setMatra] = useState<number | null>(null);

  function update(nextConsonant: number | null, nextMatra: number | null): void {
    setConsonant(nextConsonant);
    setMatra(nextMatra);
    const letter = nextConsonant === null ? undefined : question.consonants[nextConsonant];
    const sign = nextMatra === null ? undefined : question.matras[nextMatra];
    onChange(letter !== undefined && sign !== undefined ? { tiles: [canonical(letter), canonical(sign)] } : null);
  }

  const letter = consonant === null ? null : (question.consonants[consonant] ?? null);
  const sign = matra === null ? null : (question.matras[matra] ?? null);
  const done = letter !== null && sign !== null;
  const built = letter !== null && sign !== null ? withMatra(letter, sign) : letter !== null ? canonical(letter) : sign !== null ? HOLDER + sign : '';

  return (
    <div className={styles.column}>
      <div
        className={`${own.built} ${right ? own.right : done ? own.done : ''}`}
        role="status"
        aria-label={built === '' ? 'Nothing made yet' : `You made ${built}`}
        data-built={done ? built : ''}
        data-feel={right ? '' : undefined}
      >
        {built === '' ? '' : <HindiText key={built} text={built} size="xxl" />}
      </div>
      <div className={own.rows}>
        <div className={styles.options} role="group" aria-label="Letters">
          {question.consonants.map((text, index) => (
            <button
              key={index}
              type="button"
              className={`${styles.tile} ${styles.small} ${styles.letter} ${consonant === index ? styles.picked : ''}`}
              aria-label={`Letter ${text}`}
              aria-pressed={consonant === index}
              disabled={disabled}
              data-consonant={index}
              onClick={() => {
                feelSound('tick');
                update(consonant === index ? null : index, matra);
              }}
            >
              <HindiText text={text} />
            </button>
          ))}
        </div>
        <div className={styles.options} role="group" aria-label="Signs">
          {question.matras.map((text, index) => (
            <button
              key={index}
              type="button"
              className={`${styles.tile} ${styles.small} ${styles.letter} ${matra === index ? styles.picked : ''}`}
              aria-label={`Sign ${text}`}
              aria-pressed={matra === index}
              disabled={disabled}
              data-matra={index}
              onClick={() => {
                feelSound('tick');
                update(consonant, matra === index ? null : index);
              }}
            >
              <HindiText text={HOLDER + text} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
