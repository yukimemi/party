import type { GameRules } from "../game/module.ts";
import { draw, type DrawEvent, type DrawView } from "./draw/rules.ts";
import { wolf, type WolfEvent, type WolfView } from "./wolf/rules.ts";

export const GAMES = {
  draw,
  wolf,
} as const;

export type GameId = keyof typeof GAMES;
export const GAME_IDS = Object.keys(GAMES) as GameId[];

/** What each game puts on the table, and what it announces. */
export interface Tables {
  draw: DrawView;
  wolf: WolfView;
}
export type GameEvent =
  | DrawEvent
  | WolfEvent;

/** A game whose state only it can read. */
export type AnyGame = GameRules<unknown, object, GameEvent>;
export const gameOf = (id: GameId): AnyGame => GAMES[id];
