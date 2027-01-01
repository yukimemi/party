import type { OptionInfo, Options } from "../../game/module.ts";

/** The switches, as the engine reads them. */
export interface Rules {
  call: boolean;
  playDrawn: boolean;
  multi: boolean;
  stack: boolean;
  stackMix: boolean;
  jumpIn: boolean;
  sevenZero: boolean;
  drawUntil: boolean;
  challenge: boolean;
  symbolFinish: boolean;
  playOn: boolean;
}

export type RuleFlag = keyof Rules;

const CLASSIC = "定番";
const WILD = "もっと荒れるルール";
const FINISH = "勝敗";

const SWITCHES: readonly (OptionInfo & { key: RuleFlag })[] = [
  { group: CLASSIC, key: "call", name: "ラスイチ宣言", hint: "残り1枚で言い忘れて、指摘されたら2枚引く", initial: 1 },
  { group: CLASSIC, key: "stack", name: "ドロー重ね", hint: "+2には+2、+4には+4を重ねて次の人へ回せる", initial: 1 },
  {
    group: CLASSIC,
    key: "stackMix",
    name: "+2と+4をまぜて重ねる",
    hint: "+2に+4も、+4に+2も重ねられる",
    initial: 0,
    needs: (o) => o.stack === 1,
  },
  { group: CLASSIC, key: "multi", name: "まとめ出し", hint: "同じ数字や記号を何枚でも一度に出せる", initial: 1 },
  { group: CLASSIC, key: "playDrawn", name: "引いてすぐ出し", hint: "引いたカードが出せるなら、その場で出せる", initial: 1 },
  { group: WILD, key: "jumpIn", name: "割り込み", hint: "色も数字も同じカードなら、自分の番でなくても出せる", initial: 0 },
  { group: WILD, key: "sevenZero", name: "7で交換、0で回す", hint: "7は誰かと、0は全員で手札を入れかえる", initial: 0 },
  { group: WILD, key: "drawUntil", name: "出せるまで引く", hint: "出せるカードが来るまで引き続ける", initial: 0 },
  {
    group: WILD,
    key: "challenge",
    name: "チャレンジ",
    hint: "場の色を持っているのに出した+4を見破れる。外すと2枚追加",
    initial: 0,
  },
  { group: FINISH, key: "symbolFinish", name: "記号あがり禁止", hint: "最後の1枚は数字でないと出せない", initial: 0 },
  { group: FINISH, key: "playOn", name: "最後まで勝負", hint: "1人あがっても、順位が決まるまで続ける", initial: 0 },
];

export const OPTIONS: readonly OptionInfo[] = [
  ...SWITCHES,
  { key: "limit", name: "持ち時間", initial: 0, choices: [[0, "なし"], [15, "15秒"], [30, "30秒"]] },
];

export const rulesOf = (options: Options) =>
  Object.fromEntries(SWITCHES.map(({ key }) => [key, options[key] === 1])) as unknown as Rules;
