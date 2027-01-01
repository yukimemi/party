import type { Song } from "../audio/score.ts";
import { SHARED_SONGS } from "../audio/songs.ts";
import { KAKUMEI_SONGS } from "./kakumei/songs.ts";

/**
 * Everything the band can play. `pinch` is for the moments that should make
 * hearts race. A game adds its own under `<game>.<song>`.
 */
const songs = {
  ...SHARED_SONGS,
  ...KAKUMEI_SONGS,
};

export type Track = keyof typeof songs;
export const SONGS: Record<Track, Song> = songs;
