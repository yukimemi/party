import type { HelpProps } from "../screens.ts";
import { Cast } from "./parts.tsx";
import { castOf, MAX_PLAYERS, MIN_PLAYERS, ROLE_INFO, ROLES } from "./roles.ts";
import "./style.css";

const SIZES = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);

/** What every role does, and which are about for how many players. */
export function RoleGuide({ view, onClose }: HelpProps) {
  const { table, options } = view;
  // The round on the table may have started with fewer than are here now.
  const size = view.phase === "play" && table?.game === "jinrou" ? table.cast.length : view.players.filter((p) => !p.bot).length;
  return (
    <dialog
      className="settings guide"
      data-game="jinrou"
      ref={(el) => el?.showModal()}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
    >
      <div>
        <h2>人狼のあそびかた</h2>
        <ol className="guide-steps">
          <li>🌙 夜は、人狼がこっそり1人をおそう。ほかの人も、あやしい人を1人選ぶ</li>
          <li>☀️ 昼は、声を出して話し合い。人狼はだれだ?</li>
          <li>🗳️ 投票でいちばん票を集めた人を、村から追放する</li>
          <li>🏁 人狼がいなくなれば村の勝ち。人狼とほかの人が同じ数になれば人狼の勝ち</li>
        </ol>
        <h3>役目</h3>
        <ul className="guide-roles">
          {ROLES.map((role) => {
            const { icon, name, kana, duty } = ROLE_INFO[role];
            return (
              <li key={role}>
                <span>{icon}</span>
                <p>
                  <b>{name}</b> <small>{kana}</small>
                  <br />
                  {duty}
                </p>
              </li>
            );
          })}
        </ul>
        <h3>人数と役目</h3>
        <ul className="guide-sizes">
          {SIZES.map((n) => (
            <li key={n} data-now={n === size}>
              <b>{n}人</b>
              <Cast cast={castOf(n, options.madman === 1)} />
            </li>
          ))}
        </ul>
        <form method="dialog" className="dock">
          <button type="submit" className="btn btn-go">
            閉じる
          </button>
        </form>
      </div>
    </dialog>
  );
}
