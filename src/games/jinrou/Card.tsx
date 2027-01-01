import type { RoomView, TableOf } from "../../game/protocol.ts";
import type { Peek } from "./peek.ts";
import { ROLE_INFO, sideOf } from "./roles.ts";
import type { Self } from "./rules.ts";
import { nameOf } from "./story.ts";

type Table = TableOf<"jinrou">;

/** A phone's own secrets. Shut, it is the same on every phone; open, it is the same size. */
export function PrivateCard({ view, table, self, peek, label }: { view: RoomView; table: Table; self: Self; peek: Peek; label: string }) {
  // On every phone alike, whether or not there is anything new on the card.
  const fresh = !peek.seen && table.phase !== "vote" && table.phase !== "verdict";
  const { icon, name, kana, duty } = ROLE_INFO[self.role];
  const full = table.phase === "role";
  return (
    <button type="button" className="card" data-open={peek.open} data-full={full} data-fresh={fresh} aria-live="polite" onClick={peek.toggle}>
      {peek.open ? (
        <>
          <span className="card-role">
            <i>{icon}</i>
            <small>{kana}</small>
            <b>{name}</b>
          </span>
          <span className="card-notes">
            {full && <span>{duty}</span>}
            {notesFor(view, table, self).map((note) => (
              <span key={note}>{note}</span>
            ))}
            {full && <span className="card-side">{sideOf(self.role) === "wolves" ? "人狼の数が、ほかの人と並べば勝ち" : "人狼が1人もいなくなれば勝ち"}</span>}
          </span>
        </>
      ) : (
        <span className="card-back">
          <b>{label}</b>
          <small>タップで見る。まわりに見せないで</small>
        </span>
      )}
    </button>
  );
}

function notesFor(view: RoomView, { phase, alive }: Table, { role, mates, mateAims, findings, lastAim, barred }: Self): string[] {
  const name = (id: string) => nameOf(view, id);
  const night = phase === "night";
  const notes: string[] = [];
  switch (role) {
    case "wolf": {
      if (night) notes.push(mates.some((id) => alive.includes(id)) ? "おそう人を、仲間とそろえて選ぶ" : "おそう人を選ぶ");
      for (const id of mates) {
        const mate = view.players.find((p) => p.id === id);
        if (!alive.includes(id)) notes.push(`仲間の ${name(id)} は、もういない`);
        else if (!night) notes.push(`仲間は ${name(id)}`);
        else if (!mate || mate.auto) notes.push(`仲間の ${name(id)} は留守。1人で決めよう`);
        else notes.push(mateAims[id] ? `仲間の ${name(id)} は ${name(mateAims[id])} をねらっている` : `仲間の ${name(id)} は迷っている`);
      }
      if (!mates.length) notes.push("仲間はいない。1人でがんばろう");
      if (!night && lastAim) notes.push(`ゆうべねらったのは ${name(lastAim)}`);
      break;
    }
    case "seer":
      if (night) notes.push("占う人を選ぶ。結果は朝にわかる");
      for (const { day, who, wolf } of findings.toReversed())
        notes.push(`${day ? `${day}日目の夜` : "はじめの夜"}：${name(who)} は${wolf ? "人狼!" : "人狼ではない"}`);
      if (!night && !findings.length) notes.push("夜になったら占える");
      break;
    case "medium":
      if (night) notes.push("いちばんあやしい人を選ぶ");
      for (const { day, who, wolf } of findings.toReversed())
        notes.push(`${day}日目に追放された ${name(who)} は${wolf ? "人狼だった!" : "人狼ではなかった"}`);
      if (!findings.length) notes.push("追放された人がいれば、夜にわかる");
      break;
    case "knight":
      notes.push(night ? "守る人を選ぶ" : lastAim ? `ゆうべは ${name(lastAim)} を守った` : "夜になったら守りにいく");
      if (night && barred) notes.push(`ゆうべ守った ${name(barred)} は、今夜は選べない`);
      break;
    case "madman":
      notes.push(night ? "いちばんあやしい人を選ぶ" : "うそをついて、村を迷わせよう");
      if (!night && lastAim) notes.push(`ゆうべあやしんだのは ${name(lastAim)}`);
      if (night) notes.push("人狼に力は貸せない。見つかりませんように");
      break;
    case "villager":
      notes.push(night ? "いちばんあやしい人を選ぶ" : lastAim ? `ゆうべあやしんだのは ${name(lastAim)}` : "みんなの話をよく聞こう");
      if (night) notes.push("当たっていたかは、さいごにわかる");
      break;
  }
  return notes;
}
