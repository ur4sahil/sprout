import type { ColourSum } from '../../../app/paperPractice';
import type { ColourPicture } from '../../../content/data/colourPictures';
import { COLOUR_PICTURE_SIZE } from '../../../content/data/colourPictures';
import { PALETTE } from '../../../visuals/palette';
import styles from '../Worksheet.module.css';

// A colour-by-number picture: blank shapes with a sum in each for the child, or coloured in for the answer key.
export default function ColourPictureView({ picture, sums, coloured }: { picture: ColourPicture; sums: readonly ColourSum[]; coloured: boolean }) {
  return (
    <svg className={styles.colourPicture} viewBox={`0 0 ${COLOUR_PICTURE_SIZE} ${COLOUR_PICTURE_SIZE}`} role="img" aria-label={coloured ? `${picture.title}, coloured in` : `${picture.title} to colour`} data-colour-picture={picture.name}>
      {sums.map(({ region }) => (
        <path key={region.id} d={region.path} className={styles.colourRegion} fill={coloured ? PALETTE.crayons[region.colour] : PALETTE.paper} fillRule="evenodd" data-region={region.id} data-colour={region.colour} />
      ))}
      {picture.details.map((detail, i) => (
        <path key={`detail-${i}`} d={detail} className={styles.colourDetail} />
      ))}
      {!coloured &&
        sums.map(({ region, sum }) => (
          <text key={`sum-${region.id}`} x={region.label[0]} y={region.label[1]} textAnchor="middle" className={styles.regionSum} data-sum={region.id}>
            {sum}
          </text>
        ))}
    </svg>
  );
}
