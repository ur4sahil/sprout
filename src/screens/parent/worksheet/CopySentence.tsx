import styles from '../Worksheet.module.css';
import PaperHow from './PaperHow';
import WritingRow from './WritingRow';

// Copy a sentence (plan section 21, W5): the sentence printed large, then writing lines to copy it on.
export default function CopySentence({ number, sentence }: { number: number; sentence: string }) {
  return (
    <section className={styles.practiceBlock} aria-label={`Sentence ${number}`} data-practice-block={`sentence-${number}`}>
      <PaperHow picture="write" words="Copy the sentence. Start with a capital letter and end with its mark." />
      <p className={styles.copySentence} data-sentence={sentence}>
        {sentence}
      </p>
      <WritingRow mode="dots" label={`Copy sentence ${number}`} />
      <WritingRow mode="dots" label={`Copy sentence ${number}, more room`} />
    </section>
  );
}
