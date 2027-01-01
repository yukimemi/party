import { defaultsOf, type OptionInfo, type Options } from "../../game/module.ts";

export interface Rules {
  jokers: number;
  revolution: boolean;
  stairs: boolean;
  stairRevolution: boolean;
  suitLock: boolean;
  numberLock: boolean;
  eightCut: boolean;
  elevenBack: boolean;
  spade3: boolean;
  fiveSkip: boolean;
  sevenGive: boolean;
  nineReverse: boolean;
  tenDiscard: boolean;
  miyakoOchi: boolean;
  gekokujo: boolean;
  exchange: boolean;
  forbiddenFinish: boolean;
  passLock: boolean;
}

interface Flag extends OptionInfo {
  key: Exclude<keyof Rules, "jokers">;
}

const FLAGS: readonly Flag[] = [
  { group: "定番", key: "revolution", name: "革命", hint: "同じ数字4枚以上で強さが逆転", initial: 1 },
  { group: "定番", key: "stairs", name: "階段", hint: "同じマークの連番3枚以上をまとめて出せる", initial: 1 },
  {
    group: "定番",
    key: "stairRevolution",
    name: "階段革命",
    hint: "4枚以上の階段でも革命",
    initial: 1,
    needs: (o) => o.stairs === 1 && o.revolution === 1,
  },
  { group: "定番", key: "eightCut", name: "8切り", hint: "8を出すと場が流れて、続けて出せる", initial: 1 },
  { group: "定番", key: "suitLock", name: "しばり", hint: "同じマークが続いたら、流れるまでそのマークだけ", initial: 1 },
  {
    group: "定番",
    key: "spade3",
    name: "スペ3返し",
    hint: "1枚出しのジョーカーに ♠3 で勝てる",
    initial: 1,
    needs: (o) => o.jokers > 0,
  },
  {
    group: "カードの特殊効果",
    key: "elevenBack",
    name: "11バック",
    hint: "Jを出すと、場が流れるまで強さが逆転",
    initial: 0,
  },
  { group: "カードの特殊効果", key: "numberLock", name: "数しばり", hint: "連番が続いたら、次も連番だけ", initial: 0 },
  { group: "カードの特殊効果", key: "fiveSkip", name: "5飛ばし", hint: "5の枚数だけ次の人を飛ばす", initial: 0 },
  {
    group: "カードの特殊効果",
    key: "sevenGive",
    name: "7渡し",
    hint: "7の枚数まで次の人にカードを渡せる",
    initial: 0,
  },
  { group: "カードの特殊効果", key: "nineReverse", name: "9リバース", hint: "9を出すと順番が逆回りに", initial: 0 },
  { group: "カードの特殊効果", key: "tenDiscard", name: "10捨て", hint: "10の枚数まで手札を捨てられる", initial: 0 },
  {
    group: "勝敗と進行",
    key: "miyakoOchi",
    name: "都落ち",
    hint: "大富豪が1位を逃すと、その場で大貧民(3人以上)",
    initial: 1,
  },
  {
    group: "勝敗と進行",
    key: "gekokujo",
    name: "下剋上",
    hint: "大貧民が1位になると即決着。前回の順位が全員ひっくり返る(3人以上)",
    initial: 1,
  },
  {
    group: "勝敗と進行",
    key: "exchange",
    name: "カード交換",
    hint: "2戦目から、貧民は強いカードを富豪に渡す",
    initial: 1,
  },
  {
    group: "勝敗と進行",
    key: "forbiddenFinish",
    name: "反則上がり",
    hint: "ジョーカー・8・一番強い数字で上がると最下位",
    initial: 0,
  },
  {
    group: "勝敗と進行",
    key: "passLock",
    name: "パスしたらお休み",
    hint: "一度パスすると、場が流れるまで出せない",
    initial: 1,
  },
];

export const OPTIONS: readonly OptionInfo[] = [
  ...FLAGS,
  { key: "jokers", name: "ジョーカー", initial: 2, choices: [[0, "なし"], [1, "1枚"], [2, "2枚"]] },
  { key: "seconds", name: "持ち時間", initial: 0, choices: [[0, "なし"], [20, "20秒"], [40, "40秒"]] },
];

export const rulesOf = (options: Options): Rules => ({
  ...(Object.fromEntries(FLAGS.map(({ key }) => [key, options[key] === 1])) as Record<Flag["key"], boolean>),
  jokers: options.jokers,
});

export const DEFAULT_RULES = rulesOf(defaultsOf(OPTIONS));
