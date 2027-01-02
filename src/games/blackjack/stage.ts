import { bell, boom, type Position, slash, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { hiss, tone } from "../../audio/synth.ts";
import { seatCenter } from "../../cards/fly.ts";
import { type Banner, banner, buzz, CRIMSON, flash, GOLD, middleOf, PARTY, shake, VIOLET } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView } from "../../game/protocol.ts";
import type { BlackjackEvent, Outcome } from "./rules.ts";

export const BLACKJACK_SHOUTS =
  "ブラックジャック!21回勝負シャッフルダブルスタンドバースト勝ち引き分け負け…ディーラーの決着戦0123456789+-";
export const BLACKJACK_REFUSALS = { badMove: "その操作はできません", tooLate: "時間切れです" };

const GREEN = ["#7dff9b", "#eafff0", "#38e8ff"];

const dealerCenter = () => middleOf(document.querySelector(".dealer")) ?? seatCenter();

const OUTCOMES: Record<Outcome, { text: string; tone: Banner["tone"] }> = {
  blackjack: { text: "ブラックジャック!", tone: "gold" },
  win: { text: "勝ち!", tone: "green" },
  push: { text: "引き分け", tone: "steel" },
  lose: { text: "負け…", tone: "crimson" },
  bust: { text: "負け…", tone: "crimson" },
};

export const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export function stageBlackjack(event: BlackjackEvent, view: RoomView): Banner | null {
  const name = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";
  const mine = "by" in event && event.by === view.you;

  switch (event.type) {
    case "begin":
      return banner("slam", "green", "ブラックジャック", `${event.of}回勝負`, 1600);
    case "bet":
      if (mine) buzz([18]);
      return null;
    case "shuffle":
      return banner("strip", "steel", "シャッフル", undefined, 1200);
    case "deal":
      return null;
    case "natural": {
      const at = seatCenter(event.by);
      particles.burst({ ...at, count: 90, colors: GOLD, speed: 800 });
      if (mine) buzz([40, 40, 140]);
      return banner("slam", "gold", "ブラックジャック!", name(event.by), 1200);
    }
    case "hit":
      if (mine) buzz([18]);
      return null;
    case "double":
      flash("#c78bff", 0.35, 400);
      particles.burst({ ...seatCenter(event.by), count: 40, colors: VIOLET, speed: 600 });
      return banner("strip", "violet", "ダブル!", name(event.by), 1000);
    case "stand":
      return banner("strip", "steel", "スタンド", name(event.by), 420);
    case "bust":
      shake(14, 450);
      particles.burst({ ...seatCenter(event.by), count: 70, colors: CRIMSON, speed: 700, gravity: 1000 });
      if (mine) buzz([200]);
      return banner("slam", "crimson", "バースト!", name(event.by), 1100);
    case "reveal":
      particles.ring(dealerCenter().x, dealerCenter().y, 80, GREEN[0], 6, 0.4);
      return null;
    case "draw":
      return null;
    case "settle": {
      const result = event.results[view.you];
      const dealer = event.dealer > 21 ? "ディーラーはバースト" : `ディーラーは${event.dealer}`;
      if (!result) return banner("strip", event.dealer > 21 ? "green" : "steel", dealer, undefined, 2400);
      const { text, tone } = OUTCOMES[result.outcome];
      if (result.net > 0) {
        buzz([40, 40, 40, 40, 140]);
        for (const x of [0, innerWidth])
          particles.burst({ x, y: innerHeight * 0.7, count: 70, colors: PARTY, speed: 1400, shape: "paper", size: 5, life: 2.4, spread: 0.7, gravity: 620 });
      }
      return banner("slam", tone, text, `${dealer} / ${signed(result.net)}`, 2400);
    }
    case "next":
      return banner("strip", "cyan", `${event.hand}回戦`, undefined, 1200);
    case "over":
      return banner("slam", "gold", "決着", undefined, 1000);
  }
}

export function soundBlackjack(audio: Audio, event: BlackjackEvent, at: number, position: Position, you: string): number {
  const { se, hall } = audio;
  const land = (when: number, gain: number) => {
    hiss(audio, se, { at: when, length: 0.06, gain, filter: "bandpass", from: 1900, to: 800, q: 0.7 });
    tone(audio, se, { from: 180, to: 70, at: when, length: 0.13, gain });
  };
  switch (event.type) {
    case "begin":
      stab(audio, [60, 64, 67, 72], at + 0.2, 0.7, 0.9);
      return 1;
    case "bet":
      for (let i = 0; i < 3; i++) bell(audio, se, 96 - i * 2, at + i * 0.05, 0.15, 0.12);
      return 0;
    case "shuffle":
      for (let i = 0; i < 14; i++) hiss(audio, se, { at: at + i * 0.07, length: 0.05, gain: 0.3, filter: "bandpass", from: 2600, q: 0.8 });
      return 0;
    case "deal": {
      const count = 2 * (Object.keys(event.cards).length + 1);
      for (let i = 0; i < count; i++) land(at + 0.2 + i * 0.14, position.size < 2 || i % position.size === position.index ? 0.5 : 0.15);
      return 0;
    }
    case "natural":
      travel(audio, [72, 76, 79, 84, 88], at, 0.07, position);
      stab(audio, [60, 64, 67, 72, 76], at + 0.4, 0.9, 1.1);
      return 0.9;
    case "hit":
      land(at + 0.1, 0.6);
      return 0;
    case "double":
      slash(audio, at, 0.6);
      land(at + 0.4, 0.7);
      return 0.6;
    case "stand":
      tone(audio, se, { type: "triangle", from: 330, to: 220, at, length: 0.16, gain: 0.24 });
      return 0;
    case "bust":
      tone(audio, se, { type: "sawtooth", from: 600, to: 60, at, length: 0.7, gain: 0.3, cutoff: 1800 });
      boom(audio, at + 0.6, 0.8);
      return 1;
    case "reveal":
      land(at + 0.15, 0.7);
      bell(audio, hall, 79, at + 0.2, 0.3, 0.5);
      return 0;
    case "draw":
      land(at + 0.1, 0.6);
      return 0;
    case "settle": {
      const result = event.results[you];
      if (result && result.net > 0) {
        travel(audio, [72, 76, 79, 84, 88, 91], at, 0.08, position);
        stab(audio, [60, 64, 67, 72, 76], at + 0.5, 1.1, 1.2);
      } else if (result && result.net < 0) {
        stab(audio, [57, 60, 63], at, 0.8, 0.6);
      } else {
        stab(audio, [60, 64, 67], at, 0.6, 0.6);
      }
      return 1.2;
    }
    case "next":
      bell(audio, se, 84, at, 0.25, 0.4);
      return 0;
    case "over":
      stab(audio, [60, 64, 67, 72], at, 0.25, 0.8);
      stab(audio, [67, 71, 74, 79], at + 0.22, 1.2, 1.2);
      return 1;
  }
}
