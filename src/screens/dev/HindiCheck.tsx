import { useEffect, useRef, useState } from 'react';
import HindiText from '../../components/HindiText';
import type { HindiSize } from '../../components/HindiText';
import { CHECK_SAMPLES, CHECK_SIZES } from '../../hindi/checkSamples';
import type { HindiTilesResponse } from '../../hindi/itemTypes';
import AksharaTiles from '../../items/AksharaTiles';
import MatraBuilder from '../../items/MatraBuilder';
import styles from './HindiCheck.module.css';

const HTML_SIZES: readonly HindiSize[] = ['m', 'xl', 'xxl'];
const WIDTH = 900;
const lineHeight = (size: number): number => Math.round(size * 1.8);
const HEIGHT = CHECK_SIZES.reduce((sum, size) => sum + lineHeight(size), 0);
// Where each size's baseline sits, from the top.
const BASELINES = CHECK_SIZES.map((size, index) => CHECK_SIZES.slice(0, index).reduce((sum, s) => sum + lineHeight(s), 0) + Math.round(size * 1.25));

// Hindi shaping, to check by eye on the iPad (plan section 22, H0). Development builds only.
// The same lines as page text, SVG text and canvas text, at three sizes, then the two answer components.
export default function HindiCheck() {
  const canvases = useRef<(HTMLCanvasElement | null)[]>([]);
  const [word, setWord] = useState<HindiTilesResponse | null>(null);
  const [akshara, setAkshara] = useState<HindiTilesResponse | null>(null);

  useEffect(() => {
    let gone = false;
    const root = getComputedStyle(document.documentElement);
    const family = root.getPropertyValue('--font-hindi').trim();
    const ink = root.getPropertyValue('--color-ink').trim();
    // A canvas draws with whatever is loaded at that moment, so wait for the Hindi typeface first.
    const ready = document.fonts ? document.fonts.load(`${CHECK_SIZES[0]}px ${family}`, CHECK_SAMPLES.map((sample) => sample.text).join(' ')) : Promise.resolve([]);
    void ready
      .catch(() => [])
      .then(() => {
        if (gone) return;
        canvases.current.forEach((canvas, index) => {
          const sample = CHECK_SAMPLES[index];
          const context = canvas?.getContext('2d');
          if (!canvas || !context || !sample) return;
          const scale = window.devicePixelRatio || 1;
          canvas.width = WIDTH * scale;
          canvas.height = HEIGHT * scale;
          context.scale(scale, scale);
          context.fillStyle = ink;
          CHECK_SIZES.forEach((size, row) => {
            context.font = `${size}px ${family}`;
            context.fillText(sample.text, 0, BASELINES[row] ?? 0);
          });
        });
      });
    return () => {
      gone = true;
    };
  }, []);

  return (
    <main className={styles.page}>
      <h1 className={styles.heading}>Hindi text check</h1>
      {CHECK_SAMPLES.map((sample, index) => (
        <section key={sample.label} className={styles.section} data-sample={sample.label}>
          <h2 className={styles.heading}>{sample.label}</h2>
          {HTML_SIZES.map((size) => (
            <div key={size} className={styles.row}>
              <span className={styles.label}>Page {size}</span>
              <HindiText text={sample.text} size={size} />
            </div>
          ))}
          <div className={styles.row}>
            <span className={styles.label}>Marked</span>
            <HindiText text={sample.text} size="xl" highlight={[1, 3]} />
          </div>
          <span className={styles.label}>SVG</span>
          <svg className={styles.drawn} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={WIDTH} height={HEIGHT} role="img" aria-label={`SVG: ${sample.label}`}>
            {CHECK_SIZES.map((size, row) => (
              <text key={size} className={styles.svgText} lang="hi" x={0} y={BASELINES[row]} fontSize={size}>
                {sample.text}
              </text>
            ))}
          </svg>
          <span className={styles.label}>Canvas</span>
          <canvas
            className={styles.drawn}
            ref={(element) => {
              canvases.current[index] = element;
            }}
            lang="hi"
            style={{ width: WIDTH, aspectRatio: `${WIDTH} / ${HEIGHT}` }}
            role="img"
            aria-label={`Canvas: ${sample.label}`}
          />
        </section>
      ))}
      <section className={styles.section} data-sample="Akshara tiles">
        <h2 className={styles.heading}>Akshara tiles: build नमस्ते</h2>
        <AksharaTiles question={{ slots: 3, bank: ['स्ते', 'म', 'न', 'कि', 'र्म'] }} disabled={false} onChange={setWord} />
        <p className={styles.answer}>Answer so far: {word ? <HindiText text={word.tiles.join('')} /> : 'none'}</p>
      </section>
      <section className={styles.section} data-sample="Matra builder">
        <h2 className={styles.heading}>Matra builder</h2>
        <MatraBuilder question={{ consonants: ['क', 'म', 'ब', 'ज़', 'क्ष'], matras: ['ा', 'ि', 'ी', 'ु', 'े', 'ो', '\u0902', '\u0901'] }} disabled={false} onChange={setAkshara} />
        <p className={styles.answer}>Answer so far: {akshara ? <HindiText text={akshara.tiles.join('')} /> : 'none'}</p>
      </section>
    </main>
  );
}
