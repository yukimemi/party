import { defaultsOf, type OptionInfo, type Options } from "../../game/module.ts";

/** One hand, the east round, or east and south. */
const GAME_LENGTHS = ["single", "east", "south"] as const;

export interface Rules {
  seats: 4 | 3;
  length: (typeof GAME_LENGTHS)[number];
  red: boolean;
  openTanyao: boolean;
  bust: boolean;
  manyRon: boolean;
  readyDealer: boolean;
  lastTop: boolean;
  abort: boolean;
  riverMangan: boolean;
  roundUp: boolean;
  renhou: boolean;
  swallow: boolean;
  fiveGates: boolean;
  threeInARow: boolean;
  wheels: boolean;
}

type RuleFlag = Exclude<keyof Rules, "seats" | "length">;

/** Rules that are either on or off. */
const switches = (
  group: string,
  rules: readonly (readonly [key: RuleFlag, name: string, hint: string, initial: 0 | 1])[],
): OptionInfo[] => rules.map(([key, name, hint, initial]) => ({ key, name, hint, initial, group }));

export const OPTIONS: readonly OptionInfo[] = [
  { key: "seats", name: "人数", initial: 4, choices: [[4, "4人打ち"], [3, "3人打ち"]] },
  {
    key: "length",
    name: "長さ",
    hint: "東風戦は全員が1回ずつ親をやって、20〜30分くらい。半荘はその倍",
    initial: 1,
    choices: [[0, "1局"], [1, "東風戦"], [2, "半荘"]],
  },
  { key: "limit", name: "持ち時間", initial: 0, choices: [[0, "なし"], [15, "15秒"], [30, "30秒"]] },
  ...switches("定番", [
    ["red", "赤ドラ", "五萬・五筒・五索に1枚ずつ赤。持っていれば1翻", 1],
    ["openTanyao", "喰いタン", "鳴いてもタンヤオがつく", 1],
    ["manyRon", "ダブロン", "同時のロンは全員あがり。オフなら頭ハネ", 1],
    ["riverMangan", "流し満貫", "捨て牌が全部ヤオ九牌で、鳴かれずに流局したら満貫", 1],
    ["abort", "途中流局", "九種九牌、四風連打、四家立直、四開槓", 1],
    ["roundUp", "切り上げ満貫", "4翻30符と3翻60符を満貫にする", 0],
  ]),
  ...switches("進行", [
    ["bust", "トビ終了", "持ち点が0を割ったら、そこで終わり", 1],
    ["readyDealer", "テンパイ連荘", "流局のとき、親がテンパイなら親を続ける", 1],
    ["lastTop", "あがり止め", "最後の局で親がトップなら、連荘せずに終わる", 1],
  ]),
  ...switches("ローカル役", [
    ["renhou", "人和", "最初の自分の番が来る前にロンすると満貫", 0],
    ["swallow", "燕返し", "リーチ宣言牌でロンすると1翻", 0],
    ["fiveGates", "五門斉", "萬子・筒子・索子・風牌・三元牌が全部そろうと2翻", 0],
    ["threeInARow", "三連刻", "同じ色で数字が続く刻子3つで2翻", 0],
    ["wheels", "大車輪", "門前で、筒子の2〜8を2枚ずつそろえると役満", 0],
  ]),
];

export const FLAGS = OPTIONS.flatMap(({ key, choices }) => (choices ? [] : [key as RuleFlag]));

export const rulesFrom = (options: Options): Rules => ({
  ...(Object.fromEntries(FLAGS.map((key) => [key, options[key] === 1])) as Record<RuleFlag, boolean>),
  seats: options.seats === 3 ? 3 : 4,
  length: GAME_LENGTHS[options.length],
});

export const DEFAULT_RULES = rulesFrom(defaultsOf(OPTIONS));
