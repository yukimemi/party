/** Order matters: with fewer phones than parts, neighbours share a phone. */
export const PARTS = ["lead", "drums", "chords", "bass", "arp"] as const;
export type Part = (typeof PARTS)[number];

export type Voice =
  | { drum: "kick" | "snare" | "hat" | "open" | "crash" | "taiko" }
  | { midi: number; steps: number };

export interface Song {
  /** Length of a sixteenth note. */
  stepMs: number;
  /** Loop length in sixteenths. */
  steps: number;
  parts: Record<Part, Voice[][]>;
  /** Harsher lead and bass. */
  heavy: boolean;
}

const NOTES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function midi(name: string): number {
  const [, letter, accidental, octave] = /^([A-G])([#b]?)(\d)$/.exec(name)!;
  const shift = accidental === "#" ? 1 : accidental === "b" ? -1 : 0;
  return NOTES[letter] + shift + (Number(octave) + 1) * 12;
}

/** "A4:3 -:2 C5:3" — note names with lengths in sixteenths, "-" rests. */
export function melody(steps: number, score: string): Voice[][] {
  const out: Voice[][] = Array.from({ length: steps }, () => []);
  let at = 0;
  for (const token of score.trim().split(/\s+/)) {
    const [name, length] = token.split(":");
    if (name !== "-") out[at % steps].push({ midi: midi(name), steps: Number(length) });
    at += Number(length);
  }
  if (at !== steps) throw new Error(`melody is ${at} steps, expected ${steps}`);
  return out;
}

/** Bars of sixteen characters: k kick, s snare, h hat, o open hat, c crash, t taiko. */
export function drums(bars: string[][]): Voice[][] {
  const kinds = { k: "kick", s: "snare", h: "hat", o: "open", c: "crash", t: "taiko" } as const;
  return bars.flatMap((lines) =>
    Array.from({ length: 16 }, (_, i) =>
      lines.flatMap((line): Voice[] => {
        const kind = kinds[line[i] as keyof typeof kinds];
        return kind ? [{ drum: kind }] : [];
      }),
    ),
  );
}

/** One entry per bar, root first. */
export type Chord = [root: string, ...rest: string[]];

export const perBar = (chords: Chord[], bar: (notes: number[], step: number) => Voice[]) =>
  chords.flatMap((chord) => {
    const notes = chord.map(midi);
    return Array.from({ length: 16 }, (_, step) => bar(notes, step));
  });

