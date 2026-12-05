import type { PaperForm } from '../../../app/worksheet';
import { DIGIT_ROW, LETTERS, circlesRow, orderRows, orderRowsHow, ordersNumbers, pageWords } from '../../../app/worksheet';
import type { Question } from '../../../engine/types';
import Words from '../../../components/Words';
import VisualView from '../../../visuals/VisualView';
import styles from '../Worksheet.module.css';
import type { HowPicture } from './PaperHow';
import GrownUpSay from './GrownUpSay';
import PaperHow from './PaperHow';
import PaperOwnAnswer from './PaperOwnAnswer';
import PaperEquation from './PaperEquation';
import DigitBoxes from './DigitBoxes';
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

// How many digit boxes a written number answer gets: as many digits as the question takes at the most (what the app's
// number pad allows, or the longest number offered), never the answer's own length.
function digitRoom(question: Question): number {
  if (question.type === 'numberPad') return Math.max(1, question.maxDigits);
  if (question.type === 'choice') return Math.max(1, ...question.options.map((option) => (option.kind === 'text' ? option.value.replace(/[^0-9]/g, '').length : 1)));
  return 1;
}

// One question as it goes on paper: its words, its picture, then a place to answer in its answer form.
// show: 'faint' for Try with me (the answer marked lightly, to do together), 'worked' for Watch me (the answer
// marked in ink). readAloud: a listen question, whose words the grown-up reads from the script, so the page shows
// the drawn listen instruction in their place, with the grown-up's words (script) printed above it.
// The words and what to do with the pencil share one block at the top (the drawing beside both lines), so a
// question takes less paper; a type with a paper form of its own keeps its instruction with its answer.
export default function PaperQuestion({ question, form, prompt, show, readAloud = false, script }: { question: Question; form: PaperForm; prompt: string; show?: 'faint' | 'worked'; readAloud?: boolean; script?: string }) {
  // Circle the right row: three rows of the order's numbers, one of them in order.
  const rows = form === 'circleRow' && circlesRow(question) ? orderRows(question) : null;
  const pictureRows = rows !== null && !ordersNumbers(question);
  const isRight = (i: number): boolean => (rows ? i === rows.right : question.type === 'choice' ? i === question.answerIndex : question.type === 'multiSelect' ? question.answerIndexes.includes(i) : false);
  const ring = show === 'worked' ? styles.ringInk : styles.ringFaint;
  const marked = (i: number): string => (show !== undefined && isRight(i) ? `${styles.option} ${ring}` : (styles.option ?? ''));
  const answerText = writtenAnswer(question);
  // A written answer to a sum goes in the sum's own blank: one box, never a second one underneath.
  const stimulus = question.stimulus;
  const sumToWrite = form === 'write' && stimulus?.kind === 'equation' && stimulus.parts.includes('blank') ? stimulus : null;
  const words = (text: string): string => pageWords(text, question);
  const picks = question.type === 'choice' || question.type === 'multiSelect';
  const how: [HowPicture, string] | null =
    form === 'circle' && picks
      ? ['circle', question.type === 'choice' ? 'Circle the answer.' : 'Circle every answer.']
      : form === 'write'
        ? ['write', 'Write the answer in the box.']
        : form === 'tracePick' && question.type === 'choice'
          ? ['trace', 'Trace the one you choose.']
          : form === 'circleTrace'
            ? ['circleTrace', question.type === 'choice' ? 'Circle the answer. Then trace it in the row.' : 'Find the answer in the row. Circle it, then trace it.']
            : rows
              ? ['circle', orderRowsHow(rows)]
              : null;
  const asked = readAloud ? <PaperHow picture="listen" words={prompt} /> : <p className={styles.prompt}><Words text={prompt} /></p>;
  return (
    <div className={styles.question} data-paper-type={question.type} data-paper-form={form} data-read-aloud={readAloud ? '' : undefined}>
      {readAloud && script !== undefined && <GrownUpSay script={script} />}
      {how ? (
        <div className={readAloud ? `${styles.ask} ${styles.askListen}` : styles.ask} data-ask="">
          {asked}
          <PaperHow picture={how[0]} words={words(how[1])} />
        </div>
      ) : (
        asked
      )}
      {question.stimulus && (sumToWrite ? <PaperEquation visual={sumToWrite} answer={answerText} digits={digitRoom(question)} {...(show ? { show } : {})} /> : <VisualView visual={question.stimulus} />)}
      {question.type === 'columnSum' && <VisualView visual={{ kind: 'text', value: `${question.top} ${question.op === '+' ? '+' : '−'} ${question.bottom}`, size: 'l' }} />}
      {form === 'own' && <PaperOwnAnswer question={question} />}
      {rows && question.type === 'order' && (
        <div className={pictureRows ? `${styles.orderRows} ${styles.pictureRows}` : styles.orderRows} data-order-rows="">
          {rows.orders.map((order, i) => (
            <div key={i} className={`${marked(i)} ${styles.orderRow}`} data-row={LETTERS[i]} data-circled={show !== undefined && isRight(i) ? show : undefined} data-pdf-box={`o${i}`}>
              <span className={styles.letter} data-pdf-box={`o${i}l`}>
                {LETTERS[i]}
              </span>
              {order.map((index, n) => {
                const item = question.items[index];
                if (item === undefined) return null;
                // Shapes by size and standing bars are drawn smaller in a row, all by the same amount, so three rows stay short.
                const smaller = item.kind === 'shape' || (item.kind === 'bar' && item.orientation === 'vertical');
                return pictureRows ? (
                  <span key={n} className={smaller ? styles.rowPictureSmall : styles.rowPicture}>
                    <VisualView visual={item} />
                  </span>
                ) : (
                  <span key={n} className={styles.orderNumber}>
                    {item.kind === 'text' ? item.value : ''}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      )}
      {form === 'circle' && picks && (
        <>
          <div className={styles.options}>
            {question.options.map((option, i) => (
              <div key={i} className={marked(i)} data-pdf-box={`o${i}`}>
                <span className={styles.letter} data-pdf-box={`o${i}l`}>
                  {LETTERS[i]}
                </span>
                <VisualView visual={option} />
              </div>
            ))}
          </div>
        </>
      )}
      {form === 'write' && (
        <>
          {!sumToWrite &&
            (/^\d*$/.test(answerText) ? (
              <DigitBoxes count={digitRoom(question)} answer={answerText} {...(show ? { show } : {})} />
            ) : (
              <span className={styles.writeBox} data-pdf-box="w0">
                {show === 'worked' ? <strong className={styles.inkAnswer}>{answerText}</strong> : show === 'faint' ? <TraceText text={answerText} faint /> : null}
              </span>
            ))}
        </>
      )}
      {form === 'tracePick' && question.type === 'choice' && (
        <>
          <div className={styles.options}>
            {question.options.map((option, i) => (
              <div key={i} className={marked(i)} data-pdf-box={`o${i}`}>
                <TraceText text={option.kind === 'text' ? option.value : ''} />
              </div>
            ))}
          </div>
        </>
      )}
      {form === 'circleTrace' && (
        <>
          {question.type === 'choice' && (
            <div className={styles.options}>
              {question.options.map((option, i) => (
                <div key={i} className={marked(i)} data-pdf-box={`o${i}`}>
                  <VisualView visual={option} />
                </div>
              ))}
            </div>
          )}
          <div className={`${styles.traceRow} ${styles.traceRowTight}`} data-trace-row="">
            {(/^\d$/.test(answerText) ? DIGIT_ROW : answerText === answerText.toUpperCase() ? UPPER : LOWER).map((each, n) => (
              <span key={each} className={show !== undefined && each === answerText ? ring : undefined} data-pdf-box={`t${n}`}>
                <TraceText text={each} small />
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
