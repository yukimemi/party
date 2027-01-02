import type { Song, Voice } from "../../audio/score.ts";

const rest = (): Voice[][] => Array.from({ length: 16 }, () => []);

/** Nothing at all, so that the only beat to keep is the round's own. */
const hush: Song = {
  stepMs: 250,
  steps: 16,
  heavy: false,
  parts: { lead: rest(), drums: rest(), chords: rest(), bass: rest(), arp: rest() },
};

export const TAP_SONGS = { "tap.hush": hush };
