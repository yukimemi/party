/** In the order they are listed, so a list of them gives no seat away. */
export const ROLES = ["wolf", "madman", "seer", "medium", "knight", "villager"] as const;
export type Role = (typeof ROLES)[number];
export type Side = "village" | "wolves";

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 10;

/** For people who know the game, and for a six-year-old who does not. */
export const ROLE_INFO: Record<Role, { name: string; kana: string; icon: string; duty: string }> = {
  wolf: { name: "人狼", kana: "じんろう", icon: "🐺", duty: "夜に1人をおそう。昼は、人間のふりをしよう" },
  madman: { name: "狂人", kana: "きょうじん", icon: "🃏", duty: "人間だけど人狼の味方。人狼が勝てば勝ち。だれが人狼かは知らない" },
  seer: { name: "占い師", kana: "うらないし", icon: "🔮", duty: "夜に1人選んで、人狼かどうかを知る" },
  medium: { name: "霊媒師", kana: "れいばいし", icon: "🕯️", duty: "追放された人が人狼だったかどうか、夜にわかる" },
  knight: { name: "騎士", kana: "きし", icon: "🛡️", duty: "夜に1人選んで、人狼から守る。自分は守れない" },
  villager: { name: "村人", kana: "むらびと", icon: "🌾", duty: "特別な力はない。話し合いで人狼を見つけよう" },
};

export const sideOf = (role: Role): Side => (role === "wolf" || role === "madman" ? "wolves" : "village");

/**
 * Who is in the village besides plain villagers. A village of `n` gets at most
 * `(n - 1) / 2` votes before it is overrun, rounded down; the madman joins only
 * where that leaves a vote to waste.
 */
const SPECIALS: Record<number, readonly Role[]> = {
  4: ["wolf", "seer"],
  5: ["wolf", "madman", "seer"],
  6: ["wolf", "madman", "seer", "knight"],
  7: ["wolf", "wolf", "seer", "medium", "knight"],
  8: ["wolf", "wolf", "madman", "seer", "medium", "knight"],
  9: ["wolf", "wolf", "madman", "seer", "medium", "knight"],
  10: ["wolf", "wolf", "madman", "seer", "medium", "knight"],
};

export function castOf(players: number, madman: boolean): Role[] {
  const specials = SPECIALS[players].filter((role) => madman || role !== "madman");
  return [...specials, ...Array.from({ length: players - specials.length }, (): Role => "villager")];
}

/** `cast` with equals put together. */
export const tallyRoles = (cast: readonly Role[]) =>
  ROLES.map((role) => ({ role, count: cast.filter((r) => r === role).length })).filter(({ count }) => count > 0);
