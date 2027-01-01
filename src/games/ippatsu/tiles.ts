/** 0–135 by kind, four of each; 136–138 are the red fives. */
export type Tile = number;
/** 0–8 characters, 9–17 circles, 18–26 bamboo, 27–30 winds, 31–33 dragons. */
export type Kind = number;

export const KINDS = 34;
export const EAST = 27;
export const NORTH = 30;
export const WHITE = 31;
export const GREEN = 32;
export const RED = 33;

const RED_FIVES: readonly Kind[] = [4, 13, 22];
const FIRST_RED = 136;

export const isRed = (tile: Tile) => tile >= FIRST_RED;
export const kindOf = (tile: Tile): Kind => (isRed(tile) ? RED_FIVES[tile - FIRST_RED] : tile >> 2);

export const isHonor = (kind: Kind) => kind >= EAST;
/** 1–9 for suited tiles. */
export const rankOf = (kind: Kind) => (kind % 9) + 1;
export const suitOf = (kind: Kind) => (isHonor(kind) ? 3 : Math.floor(kind / 9));
export const isTerminal = (kind: Kind) => !isHonor(kind) && (kind % 9 === 0 || kind % 9 === 8);
/** Terminals and honours. */
export const isOrphan = (kind: Kind) => isHonor(kind) || isTerminal(kind);

/** Every tile in the box. Three players leave the 2–8 of characters in it. */
export function tileSet(players: number, red: boolean): Tile[] {
  const tiles: Tile[] = [];
  for (let kind = 0; kind < KINDS; kind++) {
    if (players === 3 && kind > 0 && kind < 8) continue;
    const five = RED_FIVES.indexOf(kind);
    for (let i = 0; i < 4; i++) tiles.push(red && five >= 0 && i === 0 ? FIRST_RED + five : kind * 4 + i);
  }
  return tiles;
}

export const byKind = (a: Tile, b: Tile) => kindOf(a) - kindOf(b) || a - b;

/** The kind an indicator points at. */
export function doraOf(indicator: Tile, players: number): Kind {
  const kind = kindOf(indicator);
  if (kind >= WHITE) return WHITE + ((kind - WHITE + 1) % 3);
  if (kind >= EAST) return EAST + ((kind - EAST + 1) % 4);
  if (players === 3 && kind < 9) return kind === 0 ? 8 : 0;
  return kind - (kind % 9) + ((kind % 9) + 1) % 9;
}

const DIGITS = "一二三四五六七八九";
const HONORS = ["東", "南", "西", "北", "白", "發", "中"] as const;
export const WINDS = HONORS.slice(0, 4);

export const kindName = (kind: Kind) =>
  isHonor(kind) ? HONORS[kind - EAST] : `${DIGITS[kind % 9]}${["萬", "筒", "索"][suitOf(kind)]}`;
export const tileName = (tile: Tile) => (isRed(tile) ? `赤${kindName(kindOf(tile))}` : kindName(kindOf(tile)));

/** "123m 55p 東" style shorthand to kinds: m, p, s, and z for the seven honours. */
export function parseKinds(text: string): Kind[] {
  return [...text.matchAll(/(\d+)([mpsz])/g)].flatMap(([, digits, suit]) =>
    [...digits].map((d) => "mpsz".indexOf(suit) * 9 + Number(d) - 1),
  );
}

/** "東一局": `hand` is 1 for the first dealer. */
export const handTitle = (wind: number, hand: number) => `${WINDS[wind]}${DIGITS[hand - 1]}局`;
