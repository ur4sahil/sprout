import HindiText from '../components/HindiText';
import Icon from '../components/Icon';
import type { Question, Response, Say } from '../engine/types';
import { hasHindi } from '../hindi/text';
import VisualView from '../visuals/VisualView';
import ItemView from './ItemView';
import styles from './items.module.css';

interface Props {
  question: Question;
  ignored?: number; // goes up when a tap was ignored whole: the answer area starts fresh
  disabled: boolean;
  onChange: (response: Response | null) => void;
  onSpeak: (say: Say) => void;
  right?: boolean; // the answer was just marked right: each kind of question celebrates in its own way
}

// One question: its prompt with a speaker button, its picture, and its answer area.
// A listen question shows a large speaker button where the target would be, and never shows the target.
export default function QuestionView({ question, ignored = 0, disabled, onChange, onSpeak, right = false }: Props) {
  const listen = question.mode === 'listen';
  return (
    <section className={styles.question} aria-label="Question" data-friend-answers="" data-mode={question.mode} data-type={question.type} data-right={right ? '' : undefined}>
      <div className={styles.prompt} data-friend-line="">
        {/* Hindi is drawn only by HindiText (plan section 22). */}
        <p className={styles.promptText}>{hasHindi(question.prompt.text) ? <HindiText text={question.prompt.text} /> : question.prompt.text}</p>
        {!listen && (
          <button type="button" className={styles.speaker} aria-label="Hear the question" onClick={() => onSpeak(question.prompt.speak)}>
            <Icon name="speaker" />
          </button>
        )}
      </div>
      {listen && (
        <button type="button" className={`${styles.speaker} ${styles.bigSpeaker}`} aria-label="Hear it again" onClick={() => onSpeak(question.prompt.speak)}>
          <Icon name="speaker" />
        </button>
      )}
      {question.stimulus && (
        <div className={styles.stimulus} data-friend-target="picture">
          <VisualView visual={question.stimulus} />
        </div>
      )}
      <ItemView key={`${question.key}|${question.seed}|${ignored}`} question={question} disabled={disabled} onChange={onChange} onSpeak={onSpeak} right={right} />
    </section>
  );
}
