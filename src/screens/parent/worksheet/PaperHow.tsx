import styles from '../Worksheet.module.css';

// What to do with a pencil, as a little drawing beside the words, so a child who cannot read yet still knows
// (plan section 21: below grade 1 the instructions are drawn pictures).
export type HowPicture = 'circle' | 'write' | 'trace' | 'circleTrace' | 'line' | 'number' | 'dot' | 'colour';

function drawing(picture: HowPicture) {
  switch (picture) {
    case 'circle':
      return (
        <>
          <ellipse cx="12" cy="12" rx="9" ry="8" className={styles.howPen} />
          <text x="12" y="16" textAnchor="middle" className={styles.howMark}>3</text>
        </>
      );
    case 'write':
      return (
        <>
          <rect x="3" y="3" width="18" height="18" className={styles.howInk} />
          <text x="12" y="17" textAnchor="middle" className={styles.howPenText}>3</text>
        </>
      );
    case 'trace':
      return <text x="12" y="18" textAnchor="middle" className={styles.howDots}>3</text>;
    case 'circleTrace':
      return (
        <>
          <ellipse cx="7" cy="12" rx="6" ry="7" className={styles.howPen} />
          <text x="7" y="16" textAnchor="middle" className={styles.howMark}>3</text>
          <text x="18" y="17" textAnchor="middle" className={styles.howDots}>3</text>
        </>
      );
    case 'line':
      return (
        <>
          <circle cx="4" cy="12" r="2.5" className={styles.howFill} />
          <path d="M6 12h12" className={styles.howPen} />
          <circle cx="20" cy="12" r="2.5" className={styles.howFill} />
        </>
      );
    case 'number':
      return (
        <>
          <rect x="3" y="3" width="18" height="18" className={styles.howInk} />
          <text x="12" y="17" textAnchor="middle" className={styles.howPenText}>1</text>
        </>
      );
    case 'dot':
      return (
        <>
          <path d="M2 16h20M5 13v6M12 13v6M19 13v6" className={styles.howInk} />
          <circle cx="12" cy="8" r="3" className={styles.howFill} />
        </>
      );
    case 'colour':
      return (
        <>
          <rect x="3" y="7" width="6" height="10" className={styles.howFill} />
          <rect x="9" y="7" width="6" height="10" className={styles.howFill} />
          <rect x="15" y="7" width="6" height="10" className={styles.howInk} />
        </>
      );
  }
}

export default function PaperHow({ picture, words }: { picture: HowPicture; words: string }) {
  return (
    <p className={styles.how} data-how={picture}>
      <svg className={styles.howPicture} viewBox="0 0 24 24" aria-hidden="true">
        {drawing(picture)}
      </svg>
      {words}
    </p>
  );
}
