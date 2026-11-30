import { LETTERS, pageWords } from '../../../app/worksheet';
import type { Question } from '../../../engine/types';
import VisualView from '../../../visuals/VisualView';
import styles from '../Worksheet.module.css';
import PaperHow from './PaperHow';

// The question types with a paper form of their own (plan section 21: the "own" answer form).
export default function PaperOwnAnswer({ question }: { question: Question }) {
  switch (question.type) {
    case 'tapCount':
      return (
        <>
          <PaperHow picture="circle" words={`Circle ${question.answer}.`} />
          <VisualView visual={{ kind: 'emojiGroup', emoji: question.emoji, count: question.shown, layout: 'row' }} />
        </>
      );
    case 'order':
      return (
        <>
          <PaperHow picture="number" words="Write 1, 2, 3 in the boxes to put them in order." />
          <div className={styles.options}>
            {question.items.map((each, i) => (
              <div key={i} className={styles.option}>
                <span className={styles.box} />
                <VisualView visual={each} />
              </div>
            ))}
          </div>
        </>
      );
    case 'sort':
      return (
        <>
          <PaperHow picture="write" words="Write each number in the right group." />
          <div className={styles.options}>
            {question.items.map((each, i) => (
              <div key={i} className={styles.option}>
                <span className={styles.letter}>{i + 1}</span>
                <VisualView visual={each} />
              </div>
            ))}
          </div>
          <div className={styles.bins}>
            {question.bins.map((bin) => (
              <div key={bin.label} className={styles.bin}>
                {bin.label}
              </div>
            ))}
          </div>
        </>
      );
    case 'match':
      return (
        <>
          <PaperHow picture="line" words="Draw a line from each one on the left to its match." />
          <div className={styles.match}>
            <div className={styles.column}>
              {question.left.map((each, i) => (
                <div key={i} className={styles.option}>
                  <span className={styles.letter}>{i + 1}</span>
                  <VisualView visual={each} />
                </div>
              ))}
            </div>
            <div className={styles.column}>
              {question.right.map((each, i) => (
                <div key={i} className={styles.option}>
                  <span className={styles.letter}>{LETTERS[i]}</span>
                  <VisualView visual={each} />
                </div>
              ))}
            </div>
          </div>
        </>
      );
    case 'tiles':
      return (
        <>
          <p className={styles.how}>
            {pageWords('Use these:', question)} <strong>{question.bank.join('  ')}</strong>
          </p>
          <PaperHow picture="write" words={pageWords('Write it on the line.', question)} />
          <span className={styles.writeLine} />
        </>
      );
    case 'fillShape':
      return (
        <>
          <PaperHow picture="write" words="Count the pieces in the shape. Write how many in the box." />
          <VisualView visual={{ kind: 'figure', figure: question.figure, show: 'cut' }} />
          <span className={styles.box} />
        </>
      );
    case 'numberLineTap':
      return (
        <>
          <PaperHow picture="dot" words="Draw a dot on the line at the right place." />
          <VisualView visual={{ kind: 'numberLine', min: question.line.min, max: question.line.max, step: question.line.step, ...(question.line.denominator ? { denominator: question.line.denominator } : {}) }} />
        </>
      );
    case 'setClock':
      return (
        <>
          <PaperHow picture="line" words="Draw the hands." />
          <VisualView visual={{ kind: 'clock', hour: 12, minute: 0, noHands: true }} />
        </>
      );
    case 'buildBar':
      return (
        <>
          <PaperHow picture="colour" words={`Colour the boxes to make each bar${question.scale && question.scale > 1 ? `. Each box is ${question.scale}` : ''}.`} />
          {question.title && (
            <p className={styles.barTitle} data-title="">
              {question.title}
            </p>
          )}
          <div className={styles.bars}>
            {question.categories.map((category) => (
              <div key={category.label} className={styles.option}>
                <span className={styles.letter}>{category.label}</span>
                {Array.from({ length: question.max / (question.scale ?? 1) }, (_, i) => (
                  <span key={i} className={styles.cell} />
                ))}
              </div>
            ))}
          </div>
        </>
      );
    case 'dragWord':
      return (
        <>
          <p className={styles.how}>
            {question.before} <span className={styles.line} /> {question.after}
          </p>
          <PaperHow picture="circle" words="Circle the one that goes in the gap." />
          <div className={styles.options}>
            {question.options.map((option, i) => (
              <div key={i} className={styles.option}>
                <span className={styles.letter}>{LETTERS[i]}</span>
                <VisualView visual={option} />
              </div>
            ))}
          </div>
        </>
      );
    default:
      return null;
  }
}
