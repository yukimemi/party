import { type Chord, drums, melody, perBar, type Song } from "../../audio/score.ts";

const F: Chord = ["F3", "A3", "C4", "E4"];
const G: Chord = ["G3", "B3", "D4", "F4"];
const Em: Chord = ["E3", "G3", "B3", "D4"];
const Am: Chord = ["A3", "C4", "E4", "G4"];
const Dm: Chord = ["D3", "F3", "A3", "C4"];
const E7: Chord = ["E3", "G#3", "B3", "D4"];
const Bb: Chord = ["Bb3", "D4", "F4", "A4"];

const driving = ["h.h.h.h.h.h.h.h.", "k...k...k...k...", "....s.......s..."];
const drivingCrash = ["c.h.h.h.h.h.h.h.", "k...k...k...k...", "....s.......s..."];
const drivingFill = ["h.h.h.h.h.......", "k...k...k...k...", "....s...s.sss.ss"];

const battleChords = [F, G, Em, Am, F, G, Am, Am, Dm, Em, F, G, F, G, E7, E7];

const battle: Song = {
  stepMs: 60_000 / 158 / 4,
  steps: 256,
  heavy: false,
  parts: {
    lead: melody(
      256,
      `A4:3 C5:3 E5:2 D5:4 C5:4   B4:3 D5:3 G5:2 F5:4 D5:4
       E5:6 G5:2 B4:4 D5:4        C5:6 B4:2 A4:8
       A4:3 C5:3 E5:2 F5:4 E5:4   B4:3 D5:3 G5:2 A5:4 G5:4
       E5:3 C5:3 A4:2 C5:4 E5:4   A5:12 -:4
       F5:4 E5:2 D5:2 A4:4 D5:4   G5:4 E5:2 D5:2 B4:4 E5:4
       A5:4 G5:2 F5:2 C5:4 F5:4   B5:4 A5:2 G5:2 D5:4 G5:4
       A5:6 G5:2 F5:4 C5:4        B5:6 A5:2 G5:4 D5:4
       G#5:8 B5:8                 E5:4 G#5:4 B5:4 D6:4`,
    ),
    drums: drums([
      drivingCrash, driving, driving, driving, driving, driving, driving, drivingFill,
      drivingCrash, driving, driving, driving, driving, driving, drivingFill, drivingFill,
    ]),
    chords: perBar(battleChords, (notes, step) =>
      [0, 3, 6, 10, 12].includes(step) ? notes.map((n) => ({ midi: n, steps: 2 })) : [],
    ),
    bass: perBar(battleChords, ([root], step) =>
      step % 2 ? [] : [{ midi: root - (step % 4 ? 12 : 24), steps: 2 }],
    ),
    arp: perBar(battleChords, (notes, step) => [
      { midi: notes[[0, 1, 2, 3, 2, 1, 2, 3][step % 8]] + 12, steps: 1 },
    ]),
  },
};

const revoltChords = [Am, Am, F, E7, Am, Am, Bb, E7];
const revoltBeat = ["ohohohohohohohoh", "k.kk..k.k.kk..k.", "....s.......s...", "t.....t...t....."];

const revolution: Song = {
  stepMs: 60_000 / 176 / 4,
  steps: 128,
  heavy: true,
  parts: {
    lead: melody(
      128,
      `A5:2 A5:2 G5:2 A5:4 E5:2 G5:4    A5:2 A5:2 C6:2 B5:4 A5:2 G5:4
       F5:4 A5:4 C6:4 A5:4             B5:6 G#5:6 E5:4
       A5:2 A5:2 G5:2 A5:4 E5:2 G5:4    A5:2 C6:2 E6:2 D6:4 C6:2 A5:4
       Bb5:4 D6:4 F6:4 D6:4            E6:8 G#5:4 B5:4`,
    ),
    drums: drums([
      ["c.h.h.h.h.h.h.h.", ...revoltBeat.slice(1)], revoltBeat, revoltBeat, revoltBeat,
      revoltBeat, revoltBeat, revoltBeat,
      ["o.h.o.h.........", "k.kk..k.k.k.k.k.", "....s...ssssssss", "t.....t...t.t.t."],
    ]),
    chords: perBar(revoltChords, (notes, step) =>
      step % 8 === 0 ? notes.map((n) => ({ midi: n, steps: 7 })) : [],
    ),
    bass: perBar(revoltChords, ([root], step) => [
      { midi: root - (step % 8 === 6 ? 12 : 24), steps: 1 },
    ]),
    arp: perBar(revoltChords, (notes, step) => [
      { midi: notes[3 - (step % 4)] + (step % 8 < 4 ? 12 : 24), steps: 1 },
    ]),
  },
};

export const KAKUMEI_SONGS = {
  "kakumei.battle": battle,
  "kakumei.revolution": revolution,
};
