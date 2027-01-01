import { type Chord, drums, melody, perBar, type Song } from "../../audio/score.ts";

const Dm: Chord = ["D3", "F3", "A3", "E4"];
const Gm: Chord = ["G3", "Bb3", "D4", "F4"];
const Bb: Chord = ["Bb3", "D4", "F4", "A4"];
const A7: Chord = ["A3", "C#4", "E4", "G4"];
const F: Chord = ["F3", "A3", "C4", "E4"];
const C: Chord = ["C3", "E3", "G3", "D4"];
const Am: Chord = ["A3", "C4", "E4", "G4"];
const Bbmaj: Chord = ["Bb3", "D4", "F4", "C5"];

const nightChords = [Dm, Dm, Bb, A7, Gm, Dm, A7, Dm];

/** A music box somebody left running. Nothing in it covers a whisper, or gives a tap away. */
const night: Song = {
  stepMs: 60_000 / 76 / 4,
  steps: 128,
  heavy: false,
  parts: {
    lead: melody(
      128,
      `D5:6 F5:2 A5:6 -:2      G5:4 F5:2 E5:2 D5:6 -:2
       F5:6 D5:2 Bb4:6 -:2     E5:4 C#5:4 A4:6 -:2
       Bb4:4 D5:4 G5:6 -:2     F5:4 E5:2 D5:2 A4:6 -:2
       C#5:4 E5:4 G5:4 E5:4    D5:10 -:6`,
    ),
    drums: drums(Array.from({ length: 8 }, (_, i) => [i % 2 ? "......h......h.." : "t.....h.......h."])),
    chords: perBar(nightChords, (notes, step) => (step === 0 ? notes.map((n) => ({ midi: n, steps: 14 })) : [])),
    bass: perBar(nightChords, ([root], step) => (step === 0 || step === 10 ? [{ midi: root - 12, steps: 5 }] : [])),
    arp: perBar(nightChords, (notes, step) =>
      step % 4 === 2 ? [{ midi: notes[[1, 2, 3, 2][step >> 2]] + 24, steps: 2 }] : [],
    ),
  },
};

const dayChords = [F, C, Bbmaj, F, Am, Bbmaj, C, F];

/** Village life: quiet enough to argue over. */
const day: Song = {
  stepMs: 60_000 / 100 / 4,
  steps: 128,
  heavy: false,
  parts: {
    lead: melody(
      128,
      `A4:4 C5:2 F5:6 E5:4       G5:4 E5:4 C5:6 -:2
       D5:4 F5:4 Bb5:4 A5:4      A5:4 F5:4 C5:6 -:2
       C5:4 E5:4 A5:6 G5:2       F5:4 D5:4 Bb4:6 -:2
       E5:4 G5:4 C6:4 Bb5:4      A5:4 F5:8 -:4`,
    ),
    drums: drums(
      Array.from({ length: 8 }, (_, i) =>
        i % 4 === 3 ? ["h...h.h.h...h.hh", "k.......k.k....."] : ["h...h.h.h...h.h.", "k.......k......."],
      ),
    ),
    chords: perBar(dayChords, (notes, step) =>
      step === 4 || step === 12 ? notes.map((n) => ({ midi: n + 12, steps: 2 })) : [],
    ),
    bass: perBar(dayChords, ([root], step) =>
      step === 0 ? [{ midi: root - 12, steps: 4 }] : step === 8 ? [{ midi: root - 5, steps: 4 }] : [],
    ),
    arp: perBar(dayChords, (notes, step) =>
      step % 4 === 2 ? [{ midi: notes[(step >> 2) % 4] + 24, steps: 1 }] : [],
    ),
  },
};

export const JINROU_SONGS = { "jinrou.night": night, "jinrou.day": day };
