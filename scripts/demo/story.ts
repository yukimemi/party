// What the README GIF shows. The recorder itself knows nothing about the game.
import { setTimeout as wait } from "node:timers/promises";
import type { Phone } from "./record.ts";

export const PHONES = [
  { name: "パパ", avatar: "🦁" },
  { name: "ママ", avatar: "🐰" },
] as const;
export const BACKDROP = "radial-gradient(120% 90% at 50% 0%, #6b2346, #0b0a1c)";

type Line = (readonly [x: number, y: number])[];
/** Follows a curve; `t` runs from 0 to 1. */
const trace = (n: number, curve: (t: number) => readonly [number, number]): Line =>
  Array.from({ length: n + 1 }, (_, i) => curve(i / n));
const turn = 2 * Math.PI;
const arc = (x: number, y: number, rx: number, ry: number, from = 0, to = 1, n = 16) =>
  trace(n, (t) => [x + rx * Math.cos(turn * (from + (to - from) * t)), y + ry * Math.sin(turn * (from + (to - from) * t))]);

const [BLACK, RED, GREEN, BLUE] = [1, 2, 5, 6];

/** A cactus, dancing. */
async function cactus(phone: Phone) {
  await phone.tap(".palette button", GREEN);
  await phone.tap(".pens [role=radio]", 2);
  await phone.draw([
    [[50, 84], [49, 60], [51, 40], [50, 22]],
    [[49, 62], [34, 60], [27, 52], [25, 36]],
    [[51, 54], [66, 52], [74, 58], [76, 72]],
  ], 60);
  await phone.tap(".palette button", BLACK);
  await phone.tap(".pens [role=radio]", 0);
  await phone.draw([arc(46, 32, 0.8, 1, 0, 1, 5), arc(54, 32, 0.8, 1, 0, 1, 5), arc(50, 37, 5, 5, 0.04, 0.46, 8)]);
  await phone.tap(".palette button", RED);
  await phone.draw([arc(50, 15, 4, 3.5, 0, 1, 10), [[12, 24], [14, 12], [20, 15]], [[84, 40], [86, 28], [92, 31]]], 25);
}

/** Mount Fuji, under the sun. */
async function fuji(phone: Phone) {
  await phone.tap(".palette button", BLUE);
  await phone.tap(".pens [role=radio]", 1);
  await phone.draw([[[6, 80], [26, 56], [40, 30], [60, 30], [74, 56], [94, 80], [6, 80]], [[31, 47], [40, 54], [47, 46], [54, 55], [61, 46], [69, 48]]], 50);
  await phone.tap(".palette button", RED);
  await phone.draw([arc(80, 19, 7, 7)]);
}

async function write(phone: Phone, text: string) {
  await phone.find(".answer input").pressSequentially(text, { delay: 90 });
  await phone.tap(".answer button");
}

/** Plays one game. Only what happens inside `keep` ends up in the GIF. */
export async function play([papa, mama]: readonly Phone[], keep: (scene: () => Promise<void>) => Promise<void>) {
  await keep(async () => {
    await wait(1600);
    await papa.tap(".dock .btn-go");
    await papa.find(".ideas").waitFor();
    await wait(1900);
    await write(papa, "踊るサボテン");
    await write(mama, "富士山");
  });
  await papa.find(".sketch").waitFor();
  await keep(async () => {
    await wait(1700);
    await cactus(papa);
    await papa.tap(".draw > .btn-go");
    await fuji(mama);
    await mama.tap(".draw > .btn-go");
  });
  await papa.find(".guess .paper").waitFor();
  await keep(async () => {
    await wait(2000);
    await write(papa, "富士山");
    await write(mama, "逃げるきゅうり");
    await wait(4200);
  });
  // Books come in any order; whoever owns the one on show turns its pages.
  for (let page = 0; page < 6; page++)
    await keep(async () => {
      const owner = (await papa.find(".reveal .dock .btn-go").count()) ? papa : mama;
      await owner.tap(".reveal .dock .btn-go");
      // A drawing, a guess with its verdict, and then the next book.
      await wait([3300, 3600, 1900][page % 3]);
      if (page % 3 === 0) await (owner === papa ? mama : papa).tap(".heart:not([disabled])", 1);
    });
  await papa.find(".result").waitFor();
  await keep(() => wait(3200));
}
