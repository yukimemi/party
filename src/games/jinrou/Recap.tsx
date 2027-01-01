import type { ScreenProps } from "../screens.ts";
import { Chronicle } from "./Chronicle.tsx";
import { ROLE_INFO, ROLES, sideOf } from "./roles.ts";
import { nameOf } from "./story.ts";

/** Who everybody was, and the tale of the village, above the standings. */
export function JinrouRecap({ view, table: { truth, winner, fallen } }: Pick<ScreenProps<"jinrou">, "view" | "table">) {
  if (!truth || !winner) return null;
  const { roles } = truth;
  const ids = Object.keys(roles).sort((a, b) => ROLES.indexOf(roles[a]) - ROLES.indexOf(roles[b]));
  return (
    <section className="recap-jinrou" data-winner={winner}>
      <h2>{winner === "village" ? "🌅 村の勝ち" : "🌕 人狼の勝ち"}</h2>
      <ul className="recap-roles">
        {ids.map((id) => {
          const end = fallen.find((f) => f.id === id);
          return (
            <li key={id} data-side={sideOf(roles[id])} data-gone={end !== undefined}>
              <span>{view.players.find((p) => p.id === id)?.avatar ?? "🍃"}</span>
              <p>
                <b>{nameOf(view, id)}</b>
                <small>
                  {ROLE_INFO[roles[id]].icon} {ROLE_INFO[roles[id]].name}
                </small>
                <small>{end ? `${end.day}日目 ${end.how === "exiled" ? "追放" : "おそわれた"}` : "生き残り"}</small>
              </p>
            </li>
          );
        })}
      </ul>
      <Chronicle view={view} truth={truth} />
    </section>
  );
}
