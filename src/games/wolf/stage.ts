import { bell, boom, type Position, slash, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { hiss, midiToHz, tone } from "../../audio/synth.ts";
import { type Banner, banner, buzz, CRIMSON, flash, GOLD, PARTY, shake, VIOLET } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView } from "../../game/protocol.ts";
import type { Ending, WolfEvent } from "./rules.ts";

export const WOLF_SHOUTS = "お題を見よう話し合い投票!結果は…オオカミだった!人間だった…票が割れた正解!はずれ!みんなの勝ち大逆転!逃げ切り!";

const ENDINGS: Record<Ending, [text: string, tone: Banner["tone"], sub: string]> = {
  caught: ["みんなの勝ち!", "gold", "オオカミを見破った"],
  comeback: ["大逆転!", "violet", "オオカミがお題を言い当てた"],
  escaped: ["逃げ切り!", "crimson", "オオカミの勝ち"],
};

export function stageWolf(event: WolfEvent, view: RoomView): Banner | null {
  const middle = { x: innerWidth / 2, y: innerHeight * 0.42 };
  switch (event.type) {
    case "deal":
      buzz([30]);
      return banner("slam", "violet", "お題を見よう", "1人だけ違うかも…", 1550);
    case "talk":
      return banner("slam", "cyan", "話し合い", "お題そのものは言っちゃダメ", 1450);
    case "vote":
      buzz([40, 40, 40]);
      shake(8, 300);
      return banner("slam", "crimson", "投票!", "仲間はずれはだれ?", 1450);
    case "count":
      return banner("slam", "steel", "結果は…", undefined, 2150);
    case "accuse": {
      const name = view.players.find((p) => p.id === event.who)?.name;
      if (!name) return banner("slam", "steel", "票が割れた", "だれも選ばれなかった", 2700);
      flash(event.wolf ? "#c78bff" : "#0a0716", 0.6, 600);
      shake(16, 500);
      if (event.who === view.you) buzz([200]);
      if (event.wolf) particles.burst({ ...middle, count: 110, colors: VIOLET, speed: 1000 });
      return banner("slam", event.wolf ? "violet" : "steel", event.wolf ? "オオカミだった!" : "人間だった…", name, 2700);
    }
    case "guess":
      flash(event.right ? "#ffd75e" : "#ff1744", 0.45, 500);
      shake(10, 350);
      return banner("slam", event.right ? "gold" : "steel", event.right ? "正解!" : "はずれ!", event.text ? `「${event.text}」` : "時間切れ", 2500);
    case "end": {
      const [text, tone, sub] = ENDINGS[event.ending];
      const colors = event.ending === "caught" ? GOLD : event.ending === "comeback" ? VIOLET : CRIMSON;
      for (let i = 0; i < 3; i++)
        particles.ring(middle.x, middle.y, innerHeight * (0.3 + i * 0.2), colors[i], 18, 0.8 + i * 0.2);
      for (const x of [0, innerWidth])
        particles.burst({ x, y: innerHeight * 0.7, count: 70, colors: PARTY, speed: 1500, shape: "paper", size: 5, life: 2.6, spread: 0.7, gravity: 620 });
      return banner("slam", tone, text, sub, 2100);
    }
  }
}

export function soundWolf(audio: Audio, event: WolfEvent, at: number, position: Position): number {
  const { se, hall } = audio;
  switch (event.type) {
    case "deal":
      // Something howls, far away.
      for (const [note, detune] of [[57, 0], [57, 9], [64, -6]])
        tone(audio, hall, { type: "triangle", from: midiToHz(note), to: midiToHz(note + 7), at, length: 1.3, gain: 0.3, attack: 0.3, detune });
      travel(audio, [69, 72, 76, 81], at + 0.5, 0.1, position);
      return 1.4;
    case "talk":
      travel(audio, [72, 76, 79, 84], at, 0.08, position);
      stab(audio, [60, 64, 67, 72], at + 0.32, 0.6, 0.8);
      return 0.9;
    case "vote":
      slash(audio, at, 0.9);
      boom(audio, at + 0.15, 0.8);
      stab(audio, [57, 60, 64, 69], at + 0.15, 0.8, 1.1);
      return 1;
    case "count":
      for (let i = 0; i < 26; i++)
        hiss(audio, se, { at: at + i * 0.078, length: 0.06, gain: 0.08 + i * 0.016, filter: "bandpass", from: 1400, q: 0.8 });
      return 2.2;
    case "accuse":
      boom(audio, at, 1);
      if (event.wolf) {
        slash(audio, at, 1);
        stab(audio, [50, 57, 62, 65, 69], at, 1.4, 1.3);
      } else stab(audio, [45, 48, 51, 54], at, 1.6, 1);
      return 1.6;
    case "guess":
      if (event.right) {
        bell(audio, se, 84, at, 0.5, 0.3);
        bell(audio, se, 91, at + 0.12, 0.5, 0.9);
        stab(audio, [65, 69, 72, 77], at + 0.12, 1, 1);
      } else
        for (const offset of [0, 0.3])
          tone(audio, se, { type: "square", from: 150, to: 120, at: at + offset, length: 0.24, gain: 0.22, cutoff: 900 });
      return 1.1;
    case "end":
      stab(audio, [60, 64, 67, 72], at, 0.25, 0.8);
      stab(audio, [65, 69, 72, 77], at + 0.22, 0.25, 0.8);
      stab(audio, event.ending === "caught" ? [67, 71, 74, 79] : [65, 68, 72, 77], at + 0.44, 1.3, 1.3);
      travel(audio, [72, 76, 79, 84, 88, 91], at + 0.5, 0.08, position);
      boom(audio, at + 0.44, 0.7);
      return 1.8;
  }
}
