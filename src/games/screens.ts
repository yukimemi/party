import type { ComponentType } from "react";
import type { Position } from "../audio/effects.ts";
import type { Audio } from "../audio/engine.ts";
import type { Banner } from "../fx/director.ts";
import type { RoomView, TableOf } from "../game/protocol.ts";
import type { RoomClient, Snapshot } from "../net/roomClient.ts";
import { DrawScreen } from "./draw/Screen.tsx";
import { DRAW_SHOUTS, soundDraw, stageDraw } from "./draw/stage.ts";
import type { GameEvent, GameId } from "./registry.ts";

export interface ScreenProps<Id extends GameId> {
  client: RoomClient;
  snapshot: Snapshot;
  view: RoomView;
  table: TableOf<Id>;
}

/** The half of a game that only phones need. */
export interface GameScreen<Id extends GameId> {
  Screen: ComponentType<ScreenProps<Id>>;
  /** Fires the visuals of one event and returns what to shout about it. */
  stage(event: GameEvent, view: RoomView): Banner | null;
  /** Places the sounds of one event; returns how long the music should make room, in seconds. */
  sound(audio: Audio, event: GameEvent, at: number, position: Position): number;
  /** What its banners say. The display font arrives in pieces, too late for a first shout. */
  shouts: string;
}

export const SCREENS: { [Id in GameId]: GameScreen<Id> } = {
  draw: { Screen: DrawScreen, stage: stageDraw, sound: soundDraw, shouts: DRAW_SHOUTS },
};
