import { type Chord, drums, melody, perBar, type Song } from "../../audio/score.ts";

const Am: Chord = ["A3", "C4", "E4", "G4"];
const Dm: Chord = ["D3", "F3", "A3", "C4"];
const E7: Chord = ["E3", "G#3", "B3", "D4"];
const F: Chord = ["F3", "A3", "C4", "E4"];

const chords = [Am, Am, Dm, E7, Am, F, Dm, E7];
const tiptoe = ["h...h...h...h.h.", "k.........k.....", "............s..."];

/** On tiptoe, looking over your shoulder. */
const sneak: Song = {
  stepMs: 60_000 / 116 / 4,
  steps: 128,
  heavy: false,
  parts: {
    lead: melody(
      128,
      `A4:2 -:2 C5:2 -:2 E5:2 -:2 D#5:2 E5:2     A4:2 -:2 C5:2 -:2 B4:3 -:1 A4:3 -:1
       D5:2 -:2 F5:2 -:2 A5:2 -:2 G#5:2 A5:2     G#5:3 -:1 E5:3 -:1 B4:4 -:4
       A4:2 -:2 C5:2 -:2 E5:2 -:2 D#5:2 E5:2     F5:2 -:2 E5:2 -:2 C5:3 -:1 A4:3 -:1
       D5:3 E5:3 F5:2 D5:3 -:1 B4:3 -:1          E5:2 -:2 D5:2 -:2 G#4:2 -:2 B4:2 -:2`,
    ),
    drums: drums([
      tiptoe, tiptoe, tiptoe, ["h...h...h...h.h.", "k.........k.....", "....s.......s.ss"],
      tiptoe, tiptoe, tiptoe, ["h...h...h.......", "k.........k.k...", "....s...s.s.ssss"],
    ]),
    chords: perBar(chords, (notes, step) =>
      step === 4 || step === 12 ? notes.map((n) => ({ midi: n + 12, steps: 1 })) : [],
    ),
    bass: perBar(chords, ([root, , fifth], step) =>
      step === 0 || step === 6
        ? [{ midi: root - 12, steps: 2 }]
        : step === 8
          ? [{ midi: fifth - 24, steps: 2 }]
          : step === 14
            ? [{ midi: root - 13, steps: 1 }]
            : [],
    ),
    arp: perBar(chords, (notes, step) => (step % 4 === 2 ? [{ midi: notes[(step >> 2) % 4] + 24, steps: 1 }] : [])),
  },
};

export const BABA_SONGS = { "baba.sneak": sneak };
