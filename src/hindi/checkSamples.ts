import { HALANT, NUKTA } from './text';

// The Hindi shown on the development check page (/dev/hindi), to look at on the iPad: every kind of shaping the
// app relies on. Each line is drawn as page text, as SVG text and on a canvas.
export const CHECK_SAMPLES: readonly { label: string; text: string }[] = [
  { label: 'First letters', text: 'क ब स म प न ल बस नल काम' },
  { label: 'Vowel signs (the sign of कि is drawn first)', text: 'का कि की कु कू के कै को कौ कं कः किताब' },
  { label: 'Nukta', text: ['ज', 'फ', 'ड', 'ढ', 'क', 'ख', 'ग'].map((letter) => letter + NUKTA).join(' ') + ` ज${NUKTA}मीन पढ${NUKTA}ना` },
  { label: 'Joined letters', text: `क${HALANT}ष त${HALANT}र ज${HALANT}ञ श${HALANT}र प${HALANT}र र${HALANT}म द${HALANT}द` },
  { label: 'Joined letters in words', text: 'नमस्ते विद्यालय धर्म स्त्री राष्ट्र शक्ति' },
  { label: 'Chandrabindu and anusvara', text: 'माँ चाँद हूँ आँख हिंदी नहीं' },
  { label: 'Half letter and halant', text: `क${HALANT}\u200D क${HALANT}\u200Cष महान${HALANT}` },
];

// Pixel sizes for the SVG and canvas copies: the type scale's m, xl and xxl at the usual 16 pixel base.
export const CHECK_SIZES: readonly number[] = [18, 36, 56];
