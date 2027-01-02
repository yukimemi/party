import type { ComponentType } from "react";
import type { Position } from "../audio/effects.ts";
import type { Audio } from "../audio/engine.ts";
import type { Banner } from "../fx/director.ts";
import type { RoomView, TableOf, TimedEvent } from "../game/protocol.ts";
import type { RoomClient, Snapshot } from "../net/roomClient.ts";
import { DareRecap, DareScreen } from "./dare/Screen.tsx";
import { DARE_REFUSALS, DARE_SHOUTS, soundDare, stageDare } from "./dare/stage.ts";
import { reduceDice } from "./dice/reduce.ts";
import { DiceScreen } from "./dice/Screen.tsx";
import { DiceRecap } from "./dice/Showdown.tsx";
import { DICE_SHOUTS, soundDice, stageDice } from "./dice/stage.ts";
import { reduceBaba } from "./baba/reduce.ts";
import { reduceBlackjack } from "./blackjack/reduce.ts";
import { BlackjackRecap, BlackjackScreen } from "./blackjack/Screen.tsx";
import { BLACKJACK_REFUSALS, BLACKJACK_SHOUTS, soundBlackjack, stageBlackjack } from "./blackjack/stage.ts";
import { BabaRecap, BabaScreen } from "./baba/Screen.tsx";
import { BABA_SHOUTS, placeBaba, soundBaba, stageBaba } from "./baba/stage.ts";
import { DrawScreen } from "./draw/Screen.tsx";
import { DRAW_SHOUTS, soundDraw, stageDraw } from "./draw/stage.ts";
import { KakumeiScreen } from "./kakumei/Screen.tsx";
import { KAKUMEI_SHOUTS, placeKakumei, reduceKakumei, soundKakumei, stageKakumei } from "./kakumei/stage.ts";
import { QuizRecap, QuizScreen } from "./quiz/Screen.tsx";
import { QUIZ_SHOUTS, soundQuiz, stageQuiz } from "./quiz/stage.ts";
import { reduceRasuichi } from "./rasuichi/reduce.ts";
import { RasuichiScreen } from "./rasuichi/Screen.tsx";
import { RASUICHI_SHOUTS, soundRasuichi, stageRasuichi } from "./rasuichi/stage.ts";
import { RelayRecap, RelayScreen } from "./relay/Screen.tsx";
import { RELAY_SHOUTS, soundRelay, stageRelay } from "./relay/stage.ts";
import { IppatsuRecap } from "./ippatsu/Recap.tsx";
import { reduceIto } from "./ito/reduce.ts";
import { ItoRecap, ItoScreen } from "./ito/Screen.tsx";
import { ITO_REFUSALS, ITO_SHOUTS, placeIto, soundIto, stageIto } from "./ito/stage.ts";
import { IppatsuScreen } from "./ippatsu/Screen.tsx";
import { IppatsuSettings } from "./ippatsu/Settings.tsx";
import { IPPATSU_REFUSALS, IPPATSU_SHOUTS, reduceIppatsu, scoreIppatsu, soundIppatsu, stageIppatsu } from "./ippatsu/stage.ts";
import { YakuGuide } from "./ippatsu/YakuGuide.tsx";
import { RoleGuide } from "./jinrou/Guide.tsx";
import { JinrouRecap } from "./jinrou/Recap.tsx";
import { JinrouScreen } from "./jinrou/Screen.tsx";
import { JINROU_SHOUTS, reduceJinrou, soundJinrou, stageJinrou } from "./jinrou/stage.ts";
import { reduceMinority } from "./minority/reduce.ts";
import { MinorityRecap, MinorityScreen } from "./minority/Screen.tsx";
import { MINORITY_REFUSALS, MINORITY_SHOUTS, soundMinority, stageMinority } from "./minority/stage.ts";
import { LikelyRecap, LikelyScreen } from "./likely/Screen.tsx";
import { LIKELY_REFUSALS, LIKELY_SHOUTS, reduceLikely, soundLikely, stageLikely } from "./likely/stage.ts";
import { NgwordRecap, NgwordScreen } from "./ngword/Screen.tsx";
import { NGWORD_SHOUTS, soundNgword, stageNgword } from "./ngword/stage.ts";
import type { Events, GameId } from "./registry.ts";
import { reduceSevens } from "./sevens/reduce.ts";
import { SevensScreen } from "./sevens/Screen.tsx";
import { SEVENS_REFUSALS, SEVENS_SHOUTS, soundSevens, stageSevens } from "./sevens/stage.ts";
import { TapRecap, TapScreen } from "./tap/Screen.tsx";
import { soundTap, stageTap, TAP_SHOUTS } from "./tap/stage.ts";
import { WolfRecap, WolfScreen } from "./wolf/Screen.tsx";
import { soundWolf, stageWolf, WOLF_SHOUTS } from "./wolf/stage.ts";

export interface ScreenProps<Id extends GameId> {
  client: RoomClient;
  snapshot: Snapshot;
  view: RoomView;
  table: TableOf<Id>;
}

export interface HelpProps {
  view: RoomView;
  onClose: () => void;
}

/** The half of a game that only phones need. */
export interface GameScreen<Id extends GameId> {
  Screen: ComponentType<ScreenProps<Id>>;
  /** What to look back on above the standings. */
  Recap?: ComponentType<Pick<ScreenProps<Id>, "view" | "table">>;
  /** Fires the visuals of one event and returns what to shout about it. */
  stage(event: Events[Id], view: RoomView): Banner | null;
  /** Places the sounds of one event; returns how long the music should make room, in seconds. */
  sound(audio: Audio, event: Events[Id], at: number, position: Position, you: string): number;
  /**
   * The table once `event` has played, for what should move before the new
   * state arrives. Left out, the table waits for that.
   */
  reduce?(table: TableOf<Id>, event: TimedEvent<Id>, you: string): TableOf<Id>;
  /** Writes a score the way this game counts. Plain points, when left out. */
  score?(points: number): string;
  /** What a 1-based place is called in the standings. 1位, 2位 and so on, when left out. */
  placeName?(place: number, table: TableOf<Id>): string;
  /** What to say about a refused move, by reason. */
  refusals?: Partial<Record<string, string>>;
  /** What its banners say. The display font arrives in pieces, too late for a first shout. */
  shouts: string;
  /**
   * A page to look things up in, behind a button in the header. It opens in the
   * lobby too, where `.room` has no `data-game`, so it needs that on its own root.
   */
  help?: { label: string; Page: ComponentType<HelpProps> };
  /** Rows of its own for the settings dialog, about this phone only. */
  Settings?: ComponentType;
}

export const SCREENS: { [Id in GameId]: GameScreen<Id> } = {
  draw: { Screen: DrawScreen, stage: stageDraw, sound: soundDraw, shouts: DRAW_SHOUTS },
  wolf: { Screen: WolfScreen, Recap: WolfRecap, stage: stageWolf, sound: soundWolf, shouts: WOLF_SHOUTS },
  ito: {
    Screen: ItoScreen,
    Recap: ItoRecap,
    stage: stageIto,
    sound: soundIto,
    reduce: reduceIto,
    placeName: placeIto,
    refusals: ITO_REFUSALS,
    shouts: ITO_SHOUTS,
  },
  ngword: {
    Screen: NgwordScreen,
    Recap: NgwordRecap,
    stage: stageNgword,
    sound: soundNgword,
    refusals: { tooLate: "もう間に合いません", badMove: "その操作はできません" },
    shouts: NGWORD_SHOUTS,
  },
  minority: {
    Screen: MinorityScreen,
    Recap: MinorityRecap,
    stage: stageMinority,
    sound: soundMinority,
    reduce: reduceMinority,
    refusals: MINORITY_REFUSALS,
    shouts: MINORITY_SHOUTS,
  },
  likely: {
    Screen: LikelyScreen,
    Recap: LikelyRecap,
    stage: stageLikely,
    sound: soundLikely,
    reduce: reduceLikely,
    score: (points) => `${points}票`,
    refusals: LIKELY_REFUSALS,
    shouts: LIKELY_SHOUTS,
  },
  dare: {
    Screen: DareScreen,
    Recap: DareRecap,
    stage: stageDare,
    sound: soundDare,
    refusals: DARE_REFUSALS,
    shouts: DARE_SHOUTS,
  },
  kakumei: {
    Screen: KakumeiScreen,
    stage: stageKakumei,
    sound: soundKakumei,
    reduce: reduceKakumei,
    placeName: placeKakumei,
    refusals: { tooLate: "時間切れです" },
    shouts: KAKUMEI_SHOUTS,
  },
  rasuichi: {
    Screen: RasuichiScreen,
    stage: stageRasuichi,
    sound: soundRasuichi,
    reduce: reduceRasuichi,
    refusals: { tooLate: "ひと足遅かった!" },
    shouts: RASUICHI_SHOUTS,
  },
  ippatsu: {
    Screen: IppatsuScreen,
    Recap: IppatsuRecap,
    stage: stageIppatsu,
    sound: soundIppatsu,
    reduce: reduceIppatsu,
    score: scoreIppatsu,
    refusals: IPPATSU_REFUSALS,
    shouts: IPPATSU_SHOUTS,
    help: { label: "役", Page: YakuGuide },
    Settings: IppatsuSettings,
  },
  quiz: { Screen: QuizScreen, Recap: QuizRecap, stage: stageQuiz, sound: soundQuiz, shouts: QUIZ_SHOUTS },
  jinrou: {
    Screen: JinrouScreen,
    Recap: JinrouRecap,
    stage: stageJinrou,
    sound: soundJinrou,
    reduce: reduceJinrou,
    shouts: JINROU_SHOUTS,
    help: { label: "役", Page: RoleGuide },
  },
  dice: {
    Screen: DiceScreen,
    Recap: DiceRecap,
    stage: stageDice,
    sound: soundDice,
    reduce: reduceDice,
    refusals: { tooLate: "ひと足遅かった!" },
    shouts: DICE_SHOUTS,
  },
  baba: {
    Screen: BabaScreen,
    Recap: BabaRecap,
    stage: stageBaba,
    sound: soundBaba,
    reduce: reduceBaba,
    placeName: placeBaba,
    refusals: { mixed: "シャッフルされた! 選びなおそう" },
    shouts: BABA_SHOUTS,
  },
  sevens: {
    Screen: SevensScreen,
    stage: stageSevens,
    sound: soundSevens,
    reduce: reduceSevens,
    refusals: SEVENS_REFUSALS,
    shouts: SEVENS_SHOUTS,
  },
  relay: {
    Screen: RelayScreen,
    Recap: RelayRecap,
    stage: stageRelay,
    sound: soundRelay,
    refusals: {
      tooLate: "ひと足遅かった!",
      alreadyGuessed: "この手番はもう答えました",
    },
    shouts: RELAY_SHOUTS,
  },
  tap: {
    Screen: TapScreen,
    Recap: TapRecap,
    stage: stageTap,
    sound: soundTap,
    refusals: { tooLate: "時間切れ!" },
    shouts: TAP_SHOUTS,
  },
  blackjack: {
    Screen: BlackjackScreen,
    Recap: BlackjackRecap,
    stage: stageBlackjack,
    sound: soundBlackjack,
    reduce: reduceBlackjack,
    refusals: BLACKJACK_REFUSALS,
    shouts: BLACKJACK_SHOUTS,
  },
};
