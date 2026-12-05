import { useEffect, useMemo } from 'react';
import type { CardTap, CheckCard } from '../../../app/paperSession';
import BigButton from '../../../components/BigButton';
import CenterRow from '../../../components/CenterRow';
import Icon from '../../../components/Icon';
import Words from '../../../components/Words';
import styles from '../Parent.module.css';

// "Check these" (the owner's design of Dec 4, 2026): the answers the phone could not read, each as the piece of the
// photo it is in, with the right answer beside it. One tap settles each: Right or Wrong. A question left blank says
// so (the grown-up may take that page again instead). Nothing here is ever marked wrong by itself.
export default function CheckCards({ cards, onTap }: { cards: readonly CheckCard[]; onTap: (number: number, tap: CardTap) => void }) {
  // Each cut-out as an address the page can show, let go of when the card goes.
  const pictures = useMemo(() => new Map(cards.flatMap((card) => (card.cut && typeof URL.createObjectURL === 'function' ? [[card.number, URL.createObjectURL(card.cut)] as const] : []))), [cards]);
  useEffect(
    () => () => {
      for (const address of pictures.values()) URL.revokeObjectURL(address);
    },
    [pictures],
  );
  if (cards.length === 0) return null;
  return (
    <section className={styles.panel} aria-label="Check these" data-check-cards={cards.length}>
      <h3>Check these</h3>
      <p className={styles.soft}>These could not be read for sure. Look at each one and tap Right or Wrong. Any you leave stay not marked.</p>
      <ul className={styles.checkList}>
        {cards.map((card) => (
          <li key={card.number} className={styles.checkCard} data-check-card={card.number} data-check-why={card.why}>
            <p className={styles.prompt}>
              {card.number}. <Words text={card.words} />
            </p>
            {pictures.has(card.number) ? <img className={styles.checkCut} src={pictures.get(card.number)} alt={`Question ${card.number} as photographed`} /> : null}
            <p className={styles.soft}>{card.why === 'blank' ? 'Nothing seems to be marked here. If the page was not finished, take its photo again later.' : 'The mark here is not clear.'}</p>
            <p>
              Right answer: <strong>{card.answer}</strong>
            </p>
            <CenterRow>
              <BigButton tone="quiet" onClick={() => onTap(card.number, 'right')} aria-label={`Question ${card.number}: right`}>
                <Icon name="check" />
                Right
              </BigButton>
              <BigButton tone="quiet" onClick={() => onTap(card.number, 'wrong')} aria-label={`Question ${card.number}: wrong`}>
                <Icon name="close" />
                Wrong
              </BigButton>
            </CenterRow>
          </li>
        ))}
      </ul>
    </section>
  );
}
