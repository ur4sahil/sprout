import type { ColourSum } from '../../../app/paperPractice';
import type { ColorName } from '../../../content/data/colors';
import type { ColourPicture } from '../../../content/data/colourPictures';
import { PALETTE } from '../../../visuals/palette';
import styles from '../Worksheet.module.css';
import ColourPictureView from './ColourPictureView';
import PaperHow from './PaperHow';

// Colour by number (plan section 21, W5): work out the sum in each shape, find that number in the key, and
// colour the shape that colour.
export default function ColourByNumber({ picture, sums, colourKey }: { picture: ColourPicture; sums: readonly ColourSum[]; colourKey: readonly { number: number; colour: ColorName }[] }) {
  return (
    <>
      <section className={styles.practiceBlock} aria-label="The colour key" data-practice-block="key">
        <PaperHow picture="crayon" words="Work out each sum. Find the answer in the key, and colour the shape that colour." />
        <ul className={styles.swatches} data-colour-key="">
          {colourKey.map(({ number, colour }) => (
            <li key={colour} className={styles.swatchItem} data-key-number={number} data-key-colour={colour}>
              <strong className={styles.swatchNumber}>{number}</strong>
              <svg className={styles.swatch} viewBox="0 0 10 10" aria-hidden="true">
                <rect x="0.5" y="0.5" width="9" height="9" rx="2" fill={PALETTE.crayons[colour]} className={styles.swatchEdge} />
              </svg>
              {colour}
            </li>
          ))}
        </ul>
      </section>
      <section className={styles.practiceBlock} aria-label={picture.title} data-practice-block="picture">
        <PaperHow picture="colour" words={`${picture.title} to colour.`} />
        <ColourPictureView picture={picture} sums={sums} coloured={false} />
      </section>
    </>
  );
}
