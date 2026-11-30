import { aksharas } from '../hindi/text';
import styles from './HindiText.module.css';

export type HindiSize = 's' | 'm' | 'l' | 'xl' | 'xxl';

export interface HindiTextProps {
  // The Hindi to draw, as one string. A space separates words.
  text: string;
  // A step of the type scale. Left out, the text takes the size of what it sits in.
  size?: HindiSize;
  // Which aksharas to mark, counted from 0 across the whole text, spaces not counted. Give it (even an empty
  // list) and every akshara is drawn as its own piece; leave it out and the text is drawn as one run.
  highlight?: number | readonly number[];
  // A line of its own, not part of a sentence.
  block?: boolean;
}

// The one component that draws Hindi for a child (plan section 22). It marks the text as Hindi, uses the Hindi
// typeface, and never spaces letters apart. The whole akshara is the smallest piece it will ever wrap or mark:
// a sign is never separated from its letter, because the shaper could then no longer join or reorder them.
export default function HindiText({ text, size, highlight, block = false }: HindiTextProps) {
  const className = [styles.hindi, size ? styles[size] : '', block ? styles.block : ''].filter(Boolean).join(' ');
  if (highlight === undefined) {
    return (
      <span lang="hi" className={className} data-hindi="">
        {text}
      </span>
    );
  }
  const marked = typeof highlight === 'number' ? [highlight] : highlight;
  let place = -1;
  return (
    <span lang="hi" className={className} data-hindi="">
      {aksharas(text).map((akshara, index) => {
        // A space stays plain text: on its own in a box it would collapse to nothing.
        if (akshara.trim() === '') return akshara;
        place += 1;
        const on = marked.includes(place);
        return (
          <span key={index} className={on ? `${styles.akshara} ${styles.on}` : styles.akshara} data-akshara={place} data-on={on ? '' : undefined}>
            {akshara}
          </span>
        );
      })}
    </span>
  );
}
