import type { PaperForm } from '../../../app/worksheet';
import { DIGIT_ROW, LETTERS } from '../../../app/worksheet';
import type { Question } from '../../../engine/types';
import VisualView from '../../../visuals/VisualView';
import styles from '../Worksheet.module.css';
import PaperHow from './PaperHow';
import PaperOwnAnswer from './PaperOwnAnswer';
import TraceText from './TraceText';

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const LOWER = 'abcdefghijklmnopqrstuvwxyz'.split('');

// The answer as a child writes or traces it: the right option's number or letter, or the number asked for.
function writtenAnswer(question: Question): string {
  if (question.type === 'choice') {
    const option = question.options[question.answerIndex];
    return option?.kind === 'text' ? option.value : '';
  }
  return question.type === 'numberPad' || question.type === 'columnSum' ? String(question.answer) : '';
}

// One question as it goes on paper: its words, its picture, then a place to answer in its answer form.
// show: 'faint' for Try with me (the answer marked lightly, to do together), 'worked' for Watch me (the answer
// marked in ink).
export default function PaperQuestion({ question, form, prompt, show }: { question: Question; form: PaperForm; prompt: string; show?: 'faint' | 'worked' }) {
  const isRight = (i: number): boolean => (question.type === 'choice' ? i === question.answerIndex : question.type === 'multiSelect' ? question.answerIndexes.includes(i) : false);
  const ring = show === 'worked' ? styles.ringInk : styles.ringFaint;
  const marked = (i: number): string => (show !== undefined && isRight(i) ? `${styles.option} ${ring}` : (styles.option ?? ''));
  const answerText = writtenAnswer(question);
  return (
    <div className={styles.question} data-paper-type={question.type} data-paper-form={form}>
      <p className={styles.prompt}>{prompt}</p>
      {question.stimulus && <VisualView visual={question.stimulus} />}
      {question.type === 'columnSum' && <VisualView visual={{ kind: 'text', value: `${question.top} ${question.op === '+' ? '+' : '−'} ${question.bottom}`, size: 'l' }} />}
      {form === 'own' && <PaperOwnAnswer question={question} />}
      {form === 'circle' && (question.type === 'choice' || question.type === 'multiSelect') && (
        <>
          <PaperHow picture="circle" words={question.type === 'choice' ? 'Circle the answer.' : 'Circle every answer.'} />
          <div className={styles.options}>
            {question.options.map((option, i) => (
              <div key={i} className={marked(i)}>
                <span className={styles.letter}>{LETTERS[i]}</span>
                <VisualView visual={option} />
              </div>
            ))}
          </div>
        </>
      )}
      {form === 'write' && (
        <>
          <PaperHow picture="write" words="Write the answer in the box." />
          <span className={styles.writeBox}>{show === 'worked' ? <strong className={styles.inkAnswer}>{answerText}</strong> : show === 'faint' ? <TraceText text={answerText} faint /> : null}</span>
        </>
      )}
      {form === 'tracePick' && question.type === 'choice' && (
        <>
          <PaperHow picture="trace" words="Trace the one you choose." />
          <div className={styles.options}>
            {question.options.map((option, i) => (
              <div key={i} className={marked(i)}>
                <TraceText text={option.kind === 'text' ? option.value : ''} />
              </div>
            ))}
          </div>
        </>
      )}
      {form === 'circleTrace' && (
        <>
          <PaperHow picture="circleTrace" words={question.type === 'choice' ? 'Circle the answer. Then trace it in the row.' : 'Find the answer in the row. Circle it, then trace it.'} />
          {question.type === 'choice' && (
            <div className={styles.options}>
              {question.options.map((option, i) => (
                <div key={i} className={marked(i)}>
                  <VisualView visual={option} />
                </div>
              ))}
            </div>
          )}
          <div className={styles.traceRow} data-trace-row="">
            {(/^\d$/.test(answerText) ? DIGIT_ROW : answerText === answerText.toUpperCase() ? UPPER : LOWER).map((each) => (
              <span key={each} className={show !== undefined && each === answerText ? ring : undefined}>
                <TraceText text={each} small />
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
