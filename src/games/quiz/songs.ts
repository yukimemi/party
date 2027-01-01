import { type Chord, drums, melody, perBar, type Song } from "../../audio/score.ts";

const Am: Chord = ["A3", "C4", "E4", "G4"];
const Dm: Chord = ["D3", "F3", "A3", "C4"];
const E7: Chord = ["E3", "G#3", "B3", "D4"];
const F: Chord = ["F3", "A3", "C4", "E4"];

const thinkChords = [Am, Am, Dm, Dm, F, Dm, E7, E7];
const tiptoe = ["h...h.h.h...h.h.", "k.........k.....", "............s..."];

/** Thinking time: on tiptoe, with room for the ticking letters. */
const think: Song = {
  stepMs: 60_000 / 116 / 4,
  steps: 128,
  heavy: false,
  parts: {
    lead: melody(
      128,
      `A4:1 -:3 C5:1 -:1 E5:1 -:5 D#5:1 E5:1 -:2    A5:1 -:3 E5:1 -:1 C5:1 -:9
       F4:1 -:3 A4:1 -:1 D5:1 -:5 C#5:1 D5:1 -:2    F5:1 -:3 D5:1 -:1 A4:1 -:9
       C5:1 -:3 A4:1 -:1 F4:1 -:5 E4:1 F4:1 -:2     D5:1 -:3 A4:1 -:1 F4:1 -:9
       E5:1 -:3 D5:1 -:1 B4:1 -:5 A#4:1 B4:1 -:2    G#4:1 -:3 B4:1 -:3 E5:1 -:7`,
    ),
    drums: drums(Array.from({ length: 8 }, () => tiptoe)),
    chords: perBar(thinkChords, (notes, step) =>
      step === 4 || step === 12 ? notes.map((n) => ({ midi: n + 12, steps: 1 })) : [],
    ),
    bass: perBar(thinkChords, ([root], step) => {
      const jump = { 0: -12, 6: -5, 8: -12, 14: -17 }[step];
      return jump === undefined ? [] : [{ midi: root + jump, steps: 1 }];
    }),
    arp: perBar(thinkChords, (notes, step) =>
      step % 4 === 2 ? [{ midi: notes[(step >> 2) % 4] + 24, steps: 1 }] : [],
    ),
  },
};

export const QUIZ_SONGS = { "quiz.think": think };
