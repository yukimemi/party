import type { Song } from "../audio/score.ts";
import { SHARED_SONGS } from "../audio/songs.ts";
import { BABA_SONGS } from "./baba/songs.ts";
import { KAKUMEI_SONGS } from "./kakumei/songs.ts";
import { IPPATSU_SONGS } from "./ippatsu/songs.ts";
import { QUIZ_SONGS } from "./quiz/songs.ts";
import { JINROU_SONGS } from "./jinrou/songs.ts";
import { TAP_SONGS } from "./tap/songs.ts";

/**
 * Everything the band can play. `pinch` is for the moments that should make
 * hearts race. A game adds its own under `<game>.<song>`.
 */
const songs = {
  ...SHARED_SONGS,
  ...KAKUMEI_SONGS,
  ...IPPATSU_SONGS,
  ...QUIZ_SONGS,
  ...JINROU_SONGS,
  ...BABA_SONGS,
  ...TAP_SONGS,
};

export type Track = keyof typeof songs;
export const SONGS: Record<Track, Song> = songs;
