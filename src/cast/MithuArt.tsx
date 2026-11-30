import { PALETTE } from '../visuals/palette';
import styles from './Character.module.css';
import Eye from './Eye';
import Mouth from './Mouth';
import { pivot } from './types';
import type { ArtProps } from './types';

// Mithu: a parrot (plan section 22), Hindi's friend. A leaf-green egg-shaped body with a pale tummy, a long tail
// behind, a rose ring round the neck, white eye patches and a big curved red beak. Its arms are wings. The crest of
// three feathers on top of the head is the signature part: it always flicks a little.
export default function MithuArt({ mouth, talkLoop, eyes, look }: ArtProps) {
  return (
    <g data-art="mithu">
      {/* the long tail, behind everything */}
      <path d="M44 100 L36 119 L50 113 L64 119 L56 100 Z" fill={PALETTE.mithuDark} stroke={PALETTE.mithuDark} strokeWidth="2" strokeLinejoin="round" />
      <ellipse data-part="foot" cx="39" cy="116.500" rx="8" ry="3.5" fill={PALETTE.mithuFeet} />
      <ellipse data-part="foot" cx="61" cy="116.500" rx="8" ry="3.5" fill={PALETTE.mithuFeet} />
      <g data-part="signature" fill={PALETTE.mithuDark} stroke={PALETTE.mithuDark} strokeWidth="2.4" strokeLinejoin="round">
        <path className={styles.signLeft} style={pivot(44, 30)} d="M40 32 L33 12 L48 27 Z" />
        <path d="M45 30 L50 7 L55 30 Z" />
        <path className={styles.signRight} style={pivot(56, 30)} d="M60 32 L67 12 L52 27 Z" />
      </g>
      <ellipse data-part="body" cx="50" cy="72" rx="33" ry="44" fill={PALETTE.mithuBody} />
      <ellipse cx="50" cy="98" rx="19" ry="16" fill={PALETTE.mithuTummy} />
      {/* the rose ring round the neck */}
      <path d="M24 78 Q50 91 76 78" fill="none" stroke={PALETTE.mithuRing} strokeWidth="3.6" strokeLinecap="round" />
      <g data-part="head">
        <circle cx="36" cy="52" r="13.5" fill={PALETTE.paper} />
        <circle cx="64" cy="52" r="13.5" fill={PALETTE.paper} />
        <g className={styles.brow} data-part="brows" fill="none" stroke={PALETTE.mithuDark} strokeWidth="3" strokeLinecap="round">
          <path d="M26 44 Q36 34 46 44" />
          <path d="M54 44 Q64 34 74 44" />
        </g>
        <Eye cx={36} cy={53} rx={8} ry={9} state={eyes} look={look} lid={PALETTE.paper} line={PALETTE.mithuDark} />
        <Eye cx={64} cy={53} rx={8} ry={9} state={eyes} look={look} lid={PALETTE.paper} line={PALETTE.mithuDark} />
        <circle cx="25" cy="66" r="4" fill={PALETTE.hostCheek} opacity="0.7" />
        <circle cx="75" cy="66" r="4" fill={PALETTE.hostCheek} opacity="0.7" />
        {/* the top of the beak: wide at the face and hooked down to a point */}
        <path d="M42 62 Q50 57 58 62 Q57 70 50 74 Q43 70 42 62 Z" fill={PALETTE.mithuBeak} stroke={PALETTE.mithuBeak} strokeWidth="1.6" strokeLinejoin="round" />
        <Mouth cx={50} cy={79} shape={mouth} talkLoop={talkLoop} line={PALETTE.mithuDark} fill={PALETTE.hostMouth} wide={0.8} />
      </g>
      <g className={styles.armLeft} data-part="arm-left" style={pivot(18, 74)}>
        <path d="M18 74 C8 82 9 99 17 106 C25 99 27 83 18 74 Z" fill={PALETTE.mithuDark} />
        <path d="M13 92 Q17 99 21 92" fill="none" stroke={PALETTE.mithuWing} strokeWidth="2" strokeLinecap="round" />
      </g>
      <g className={styles.armRight} data-part="arm-right" style={pivot(82, 74)}>
        <path d="M82 74 C72 82 73 99 83 106 C91 99 92 83 82 74 Z" fill={PALETTE.mithuDark} />
        <path d="M79 92 Q83 99 87 92" fill="none" stroke={PALETTE.mithuWing} strokeWidth="2" strokeLinecap="round" />
      </g>
    </g>
  );
}
