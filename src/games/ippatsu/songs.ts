import { type Chord, drums, melody, perBar, type Song } from "../../audio/score.ts";

const Dm: Chord = ["D3", "F3", "A3", "C4"];
const F: Chord = ["F3", "A3", "C4", "E4"];
const Gm: Chord = ["G3", "Bb3", "D4", "F4"];
const A7: Chord = ["A3", "C#4", "E4", "G4"];
const Am: Chord = ["A3", "C4", "E4", "G4"];
const Bb: Chord = ["Bb3", "D4", "F4", "A4"];
const C: Chord = ["C3", "E3", "G3", "Bb3"];

/* A hand can take minutes, so the table music keeps its voice down. */
const battleChords = [Dm, Bb, F, C, Dm, Gm, A7, A7, Bb, C, Am, Dm, Gm, Dm, A7, A7];
const stroll = ["h...h.h.h...h.h.", "k......k..k.....", "....s.......s...", "t.............t."];
const strollFill = ["h...h.h.........", "k......k..k.k...", "....s.......s.ss", "t.......t.t.t.t."];

const battle: Song = {
  stepMs: 60_000 / 116 / 4,
  steps: 256,
  heavy: false,
  parts: {
    lead: melody(
      256,
      `D5:6 E5:2 F5:4 A5:4          Bb5:6 A5:2 F5:8
       A5:4 C6:4 A5:2 F5:6          G5:6 E5:2 C5:4 -:4
       D5:4 F5:4 A5:4 D6:4          Bb5:4 D6:4 Bb5:2 G5:6
       A5:6 C#6:2 E6:8              A5:8 -:8
       D6:6 C6:2 Bb5:8              C6:6 Bb5:2 G5:8
       A5:4 C6:4 E6:4 C6:4          D6:10 -:6
       Bb5:4 A5:2 G5:2 D5:8         F5:4 A5:4 D6:4 A5:4
       E5:4 G5:4 C#6:4 E6:4         D6:4 C#6:4 A5:4 -:4`,
    ),
    drums: drums([
      stroll, stroll, stroll, stroll, stroll, stroll, stroll, strollFill,
      stroll, stroll, stroll, stroll, stroll, stroll, stroll, strollFill,
    ]),
    chords: perBar(battleChords, (notes, step) =>
      [0, 7, 10].includes(step) ? notes.map((n) => ({ midi: n + 12, steps: step === 0 ? 5 : 2 })) : [],
    ),
    bass: perBar(battleChords, ([root], step) => {
      const jump = { 0: -12, 7: -12, 10: -5, 12: 0 }[step];
      return jump === undefined ? [] : [{ midi: root + jump, steps: step === 0 ? 6 : 2 }];
    }),
    // A koto wandering up and down the chord.
    arp: perBar(battleChords, (notes, step) =>
      step % 2 ? [] : [{ midi: notes[[0, 2, 3, 1, 2, 3, 1, 2][step >> 1]] + 12, steps: 2 }],
    ),
  },
};

/* Somebody has declared riichi. */
const pinchChords = [Dm, Dm, Bb, C, Dm, F, Gm, A7];
const pinchBeat = ["ohohohohohohohoh", "k...k...k...k...", "....s..s....s..s", "t..t..t.t..t..t."];

const pinch: Song = {
  stepMs: 60_000 / 162 / 4,
  steps: 128,
  heavy: true,
  parts: {
    lead: melody(
      128,
      `D5:2 D5:2 F5:2 D5:2 A5:4 G5:4    F5:2 F5:2 G5:2 F5:2 D5:8
       Bb5:4 A5:4 F5:4 D5:4            E5:4 G5:4 C6:6 -:2
       D5:2 D5:2 F5:2 D5:2 A5:4 C6:4    C6:2 A5:2 F5:2 A5:2 C6:8
       Bb5:4 D6:4 Bb5:4 G5:4           C#6:4 E6:4 A5:2 A5:2 C#6:2 E6:2`,
    ),
    drums: drums([
      ["c.h.h.h.h.h.h.h.", ...pinchBeat.slice(1)], pinchBeat, pinchBeat, pinchBeat,
      pinchBeat, pinchBeat, pinchBeat,
      ["o.h.o.h.........", "k...k...k.k.k.k.", "....s...ssssssss", "t..t..t.t.t.t.t."],
    ]),
    chords: perBar(pinchChords, (notes, step) =>
      step % 8 === 0 ? notes.map((n) => ({ midi: n, steps: 7 })) : [],
    ),
    bass: perBar(pinchChords, ([root], step) => [
      { midi: root - (step % 8 === 6 ? 12 : 24), steps: 1 },
    ]),
    arp: perBar(pinchChords, (notes, step) => [
      { midi: notes[3 - (step % 4)] + (step % 8 < 4 ? 12 : 24), steps: 1 },
    ]),
  },
};

export const IPPATSU_SONGS = { "ippatsu.battle": battle, "ippatsu.pinch": pinch };
