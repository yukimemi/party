import { chirp } from "./chirp.ts";
import type { Audio } from "./engine.ts";
import { hiss, midiToHz, tone } from "./synth.ts";

/** Which phone this is, so a run of notes can travel around the table. */
export interface Position {
  index: number;
  size: number;
}

export function bell(audio: Audio, out: AudioNode, midi: number, at: number, gain: number, length = 0.6) {
  const hz = midiToHz(midi);
  tone(audio, out, { type: "triangle", from: hz, at, length, gain });
  tone(audio, out, { from: hz * 2.76, at, length: length * 0.5, gain: gain * 0.35 });
}

export function boom(audio: Audio, at: number, gain: number) {
  tone(audio, audio.se, { from: 210, to: 32, at, length: 0.9, gain });
  tone(audio, audio.hall, { type: "sawtooth", from: 95, to: 40, at, length: 0.5, gain: gain * 0.5, cutoff: 600 });
  hiss(audio, audio.hall, { at, length: 0.5, gain: gain * 0.6, filter: "lowpass", from: 3500, to: 150 });
}

export function slash(audio: Audio, at: number, gain: number) {
  hiss(audio, audio.se, { at, length: 0.26, gain, filter: "bandpass", from: 900, to: 9000, q: 1.6, attack: 0.05 });
  for (const hz of [3140, 4480, 6210])
    tone(audio, audio.hall, { type: "triangle", from: hz, at: at + 0.12, length: 0.7, gain: gain * 0.14 });
}

/** Brass-ish chord stab. */
export function stab(audio: Audio, notes: number[], at: number, length: number, gain: number) {
  for (const note of notes)
    for (const detune of [-9, 9])
      tone(audio, audio.hall, {
        type: "sawtooth",
        from: midiToHz(note),
        at,
        length,
        gain: gain / notes.length,
        attack: 0.015,
        cutoff: 3200,
        detune,
      });
}

/**
 * Plays notes one by one around the table: each phone is loud on its own turn
 * and faint on the others, so the run seems to move through the room.
 */
export function travel(audio: Audio, notes: number[], at: number, gap: number, position: Position) {
  notes.forEach((note, i) => {
    const mine = position.size < 2 || i % position.size === position.index;
    bell(audio, mine ? audio.se : audio.hall, note, at + i * gap, mine ? 0.42 : 0.05);
  });
}

/** Only on the phone whose turn it is. */
export function playMyTurn(audio: Audio) {
  const at = audio.ctx.currentTime + 0.01;
  bell(audio, audio.se, 81, at, 0.35, 0.35);
  bell(audio, audio.se, 88, at + 0.09, 0.35, 0.5);
}

export function playTap(audio: Audio) {
  tone(audio, audio.se, { type: "triangle", from: 900, to: 1500, at: audio.ctx.currentTime, length: 0.045, gain: 0.16 });
}

/** Skips the volume setting: a muted phone still has to be heard once. */
export function playChirp({ ctx }: Audio, at: number) {
  const wave = chirp(ctx.sampleRate);
  const buffer = ctx.createBuffer(1, wave.length, ctx.sampleRate);
  buffer.copyToChannel(wave, 0);
  const source = new AudioBufferSourceNode(ctx, { buffer });
  source.connect(new GainNode(ctx, { gain: 0.8 })).connect(ctx.destination);
  source.start(at);
}

/** Four clicks everyone should hear as one. */
export function playSoundcheck(audio: Audio, at: number) {
  for (let i = 0; i < 4; i++) {
    hiss(audio, audio.se, { at: at + i * 0.5, length: 0.02, gain: 0.7, filter: "highpass", from: 2500 });
    tone(audio, audio.se, { type: "square", from: i === 3 ? 1760 : 880, at: at + i * 0.5, length: 0.05, gain: 0.3 });
  }
}
