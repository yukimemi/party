import { type Card, isJoker, rankLabel, rankOf, SUIT_MARKS, suitOf } from "./cards.ts";
import "./style.css";

export function CardFace({ card }: { card: Card }) {
  if (isJoker(card))
    return (
      <span className="card card-joker">
        <span className="card-index">
          <b>★</b>
        </span>
        <span className="card-pip">🃏</span>
        <span className="card-joker-name">JOKER</span>
      </span>
    );
  const suit = suitOf(card);
  const mark = SUIT_MARKS[suit];
  return (
    <span className={`card card-suit-${suit}`}>
      <span className="card-index">
        <b>{rankLabel(rankOf(card))}</b>
        <i>{mark}</i>
      </span>
      <span className="card-pip">{mark}</span>
    </span>
  );
}
