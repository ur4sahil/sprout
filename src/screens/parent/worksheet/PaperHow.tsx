import styles from '../Worksheet.module.css';

// What to do with a pencil, as a little drawing beside the words, so a child who cannot read yet still knows
// (plan section 21: below grade 1 the instructions are drawn pictures).
export type HowPicture = 'circle' | 'write' | 'trace' | 'circleTrace' | 'line' | 'number' | 'dot' | 'colour' | 'listen' | 'scissors' | 'glue' | 'crayon';

// Circle, write and trace had a little drawn 3, which read as part of the question (the owner, Dec 1, 2026): they
// are words alone now. The other pictures show something a 3 cannot be mistaken for.
const WORDS_ONLY: ReadonlySet<HowPicture> = new Set(['circle', 'write', 'trace', 'circleTrace', 'number']);

function drawing(picture: HowPicture) {
  switch (picture) {
    case 'circle':
    case 'write':
    case 'trace':
    case 'circleTrace':
    case 'number':
      return null;
    case 'line':
      return (
        <>
          <circle cx="4" cy="12" r="2.5" className={styles.howFill} />
          <path d="M6 12h12" className={styles.howPen} />
          <circle cx="20" cy="12" r="2.5" className={styles.howFill} />
        </>
      );
    case 'dot':
      return (
        <>
          <path d="M2 16h20M5 13v6M12 13v6M19 13v6" className={styles.howInk} />
          <circle cx="12" cy="8" r="3" className={styles.howFill} />
        </>
      );
    case 'listen':
      // An ear: its outer curve, the fold inside, and two sound lines coming in.
      return (
        <>
          <path d="M9 20c2 0 3-1.5 3.5-3 .6-1.8 3.5-3 3.5-7a5 5 0 0 0-10 0" className={styles.howInk} />
          <path d="M9 10a2 2 0 0 1 4 0c0 1.5-1.5 2-1.5 3.5" className={styles.howInk} />
          <path d="M19 6a6 6 0 0 1 0 8M21.5 4a9 9 0 0 1 0 12" className={styles.howPen} />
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
    case 'scissors':
      return (
        <>
          <circle cx="6" cy="18" r="3.2" className={styles.howInk} />
          <circle cx="18" cy="18" r="3.2" className={styles.howInk} />
          <path d="M8 15.5 17 3M16 15.5 7 3" className={styles.howPen} />
          <path d="M1 22h3M7 22h3M14 22h3M20 22h3" className={styles.howInk} />
        </>
      );
    case 'glue':
      return (
        <>
          <rect x="7" y="9" width="10" height="13" rx="2" className={styles.howFill} />
          <path d="M9 9V6h6v3M12 6V2" className={styles.howInk} />
        </>
      );
    case 'crayon':
      return (
        <>
          <path d="M4 20 15 9l4 4L8 24z" className={styles.howFill} />
          <path d="M15 9l3-5 3 3-2 6" className={styles.howInk} />
        </>
      );
  }
}

export default function PaperHow({ picture, words }: { picture: HowPicture; words: string }) {
  return (
    <p className={styles.how} data-how={picture}>
      {!WORDS_ONLY.has(picture) && (
        <svg className={styles.howPicture} viewBox="0 0 24 24" aria-hidden="true">
          {drawing(picture)}
        </svg>
      )}
      <span className={styles.howWords}>{words}</span>
    </p>
  );
}
