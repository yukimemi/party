import type { GameRules } from "../game/module.ts";
import { baba, type BabaEvent, type BabaView } from "./baba/rules.ts";
import { blackjack, type BlackjackEvent, type BlackjackView } from "./blackjack/rules.ts";
import { dare, type DareEvent, type DareView } from "./dare/rules.ts";
import { dice, type DiceEvent, type DiceView } from "./dice/rules.ts";
import { draw, type DrawEvent, type DrawView } from "./draw/rules.ts";
import { ippatsu, type IppatsuEvent, type IppatsuView } from "./ippatsu/rules.ts";
import { ito, type ItoEvent, type ItoView } from "./ito/rules.ts";
import { jinrou, type JinrouEvent, type JinrouView } from "./jinrou/rules.ts";
import type { KakumeiEvent } from "./kakumei/engine.ts";
import { kakumei, type KakumeiView } from "./kakumei/rules.ts";
import { likely, type LikelyEvent, type LikelyView } from "./likely/rules.ts";
import { minority, type MinorityEvent, type MinorityView } from "./minority/rules.ts";
import { ngword, type NgwordEvent, type NgwordView } from "./ngword/rules.ts";
import { quiz, type QuizEvent, type QuizView } from "./quiz/rules.ts";
import { rasuichi, type RasuichiEvent, type RasuichiView } from "./rasuichi/rules.ts";
import { relay, type RelayEvent, type RelayView } from "./relay/rules.ts";
import { sevens, type SevensEvent, type SevensView } from "./sevens/rules.ts";
import { tap, type TapEvent, type TapView } from "./tap/rules.ts";
import { wolf, type WolfEvent, type WolfView } from "./wolf/rules.ts";

export const GAMES = {
  draw,
  quiz,
  wolf,
  ito,
  ngword,
  minority,
  likely,
  dare,
  jinrou,
  dice,
  baba,
  sevens,
  kakumei,
  rasuichi,
  blackjack,
  ippatsu,
  relay,
  tap,
} as const;

export type GameId = keyof typeof GAMES;
export const GAME_IDS = Object.keys(GAMES) as GameId[];

/** What each game puts on the table. */
export interface Tables {
  draw: DrawView;
  wolf: WolfView;
  ito: ItoView;
  ngword: NgwordView;
  minority: MinorityView;
  likely: LikelyView;
  dare: DareView;
  kakumei: KakumeiView;
  rasuichi: RasuichiView;
  ippatsu: IppatsuView;
  quiz: QuizView;
  jinrou: JinrouView;
  dice: DiceView;
  baba: BabaView;
  sevens: SevensView;
  relay: RelayView;
  tap: TapView;
  blackjack: BlackjackView;
}

/** Two games may well give the same name to different events. */
export interface Events {
  draw: DrawEvent;
  wolf: WolfEvent;
  ito: ItoEvent;
  ngword: NgwordEvent;
  minority: MinorityEvent;
  likely: LikelyEvent;
  dare: DareEvent;
  kakumei: KakumeiEvent;
  rasuichi: RasuichiEvent;
  ippatsu: IppatsuEvent;
  quiz: QuizEvent;
  jinrou: JinrouEvent;
  dice: DiceEvent;
  baba: BabaEvent;
  sevens: SevensEvent;
  relay: RelayEvent;
  tap: TapEvent;
  blackjack: BlackjackEvent;
}
export type GameEvent = Events[GameId];

/** A game whose state only it can read. */
export type AnyGame = GameRules<unknown, object, GameEvent>;
export const gameOf = (id: GameId): AnyGame => GAMES[id];
