import type { RoomView } from "../../game/protocol.ts";
import { ROLE_INFO } from "./roles.ts";
import type { Truth, Votes } from "./rules.ts";

export const nameOf = (view: RoomView, id: string) => view.players.find((p) => p.id === id)?.name ?? "いなくなった人";

export interface Chapter {
  title: string;
  lines: { icon: string; text: string }[];
}

/** Who got how many votes and from whom, most first. The last row is for those who pointed at nobody. */
export function countVotes(votes: Votes): { who: string | null; from: string[] }[] {
  const from = (who: string | null) => Object.keys(votes).filter((id) => votes[id] === who);
  return [...new Set(Object.values(votes))]
    .map((who) => ({ who, from: from(who) }))
    .sort((a, b) => Number(a.who === null) - Number(b.who === null) || b.from.length - a.from.length);
}

/** The whole game, day by day. */
export function tell(view: RoomView, { roles, days, cleared }: Truth): Chapter[] {
  const name = (id: string) => nameOf(view, id);
  const titled = (id: string) => `${name(id)}（${ROLE_INFO[roles[id]].name}）`;
  const list = (ids: string[]) => ids.map(name).join("・");
  const chapters: Chapter[] = [];
  const seer = Object.keys(roles).find((id) => roles[id] === "seer");
  if (cleared && seer)
    chapters.push({ title: "はじめての夜", lines: [{ icon: "🔮", text: `${name(seer)}は、${name(cleared)}が人狼ではないと知った` }] });

  days.forEach(({ ballots, exiled, night }, i) => {
    const day: Chapter["lines"] = ballots.map((votes, round) => ({
      icon: "🗳️",
      text: `${round ? "決選投票" : "投票"}：${countVotes(votes)
        .map(({ who, from }) => `${who ? name(who) : "棄権"} ${from.length}票（${list(from)}）`)
        .join("、")}`,
    }));
    if (ballots.length) day.push({ icon: "🚪", text: exiled ? `${titled(exiled)}が追放された` : "だれも追放されなかった" });
    chapters.push({ title: `${i + 1}日目の昼`, lines: day });
    if (!night) return;

    const { aims, attacked, victim } = night;
    const by = (...wanted: string[]) => Object.keys(aims).filter((id) => wanted.includes(roles[id]));
    const wolves = by("wolf");
    const split = new Set(wolves.map((id) => aims[id])).size > 1;
    const lines: Chapter["lines"] = [
      {
        icon: "🐺",
        text: split
          ? `${wolves.map((id) => `${name(id)}は${name(aims[id])}`).join("、")}をねらい、${name(attacked)}に決まった`
          : `人狼は${name(attacked)}をねらった`,
      },
      ...by("seer").map((id) => ({
        icon: "🔮",
        text: `${name(id)}は${name(aims[id])}を占った。${roles[aims[id]] === "wolf" ? "人狼だ!" : "人狼ではない"}`,
      })),
      ...by("knight").map((id) => ({
        icon: "🛡️",
        text: `${name(id)}は${name(aims[id])}を${victim ? "守った" : "守りぬいた!"}`,
      })),
    ];
    const guesses = by("villager", "medium", "madman");
    if (guesses.length)
      lines.push({ icon: "💭", text: `あやしんだ相手：${guesses.map((id) => `${name(id)}→${name(aims[id])}`).join("、")}` });
    lines.push(
      victim ? { icon: "🌙", text: `${titled(victim)}がおそわれた` } : { icon: "🌼", text: "だれもおそわれなかった" },
    );
    chapters.push({ title: `${i + 1}日目の夜`, lines });
  });
  return chapters;
}
