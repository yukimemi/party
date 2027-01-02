import type { PlayerView } from "./protocol.ts";

/** What to show for a human whose phone is gone: reconnecting, or already played by the CPU. */
export function awayNote(player: PlayerView): string {
  return player.auto ? "CPU代行中" : "通信中…";
}
