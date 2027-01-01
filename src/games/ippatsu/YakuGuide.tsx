import type { HelpProps } from "../screens.ts";
import { type Rules, rulesFrom } from "./options.ts";
import { TileFace, TileSheet } from "./Tile.tsx";
import { parseKinds } from "./tiles.ts";

interface Entry {
  name: string;
  /** Worth this much closed, and this much after a call; null when it has to be closed. */
  closed: string;
  open: string | null;
  how: string;
  example?: string;
  when?: (rules: Rules) => boolean;
}

const GUIDE: { title: string; entries: Entry[] }[] = [
  {
    title: "まずはこの5つ",
    entries: [
      { name: "リーチ", closed: "1翻", open: null, how: "鳴かずにテンパイしたら宣言。1000点を出す。一巡以内にあがると「一発」で+1翻" },
      { name: "タンヤオ", closed: "1翻", open: "1翻", how: "2〜8だけでそろえる", example: "234m 567p 678s 444s 55p" },
      { name: "役牌", closed: "1翻", open: "1翻", how: "白・發・中、場の風、自分の風を3枚そろえる", example: "777z" },
      { name: "平和", closed: "1翻", open: null, how: "ぜんぶ順番の3枚組で、頭は役牌以外、最後は両側で待つ", example: "123m 456p 789s 345s 88m" },
      { name: "門前清自摸和", closed: "1翻", open: null, how: "鳴かずに、自分で引いてあがる" },
    ],
  },
  {
    title: "ねらってみよう",
    entries: [
      { name: "一盃口", closed: "1翻", open: null, how: "まったく同じ順番の組を2つ", example: "223344m" },
      { name: "三色同順", closed: "2翻", open: "1翻", how: "萬子・筒子・索子で同じ並び", example: "345m 345p 345s" },
      { name: "一気通貫", closed: "2翻", open: "1翻", how: "同じ色で1から9まで", example: "123456789s" },
      { name: "七対子", closed: "2翻", open: null, how: "2枚組を7つ", example: "1133m 2266p 3388s 55z" },
      { name: "対々和", closed: "2翻", open: "2翻", how: "ぜんぶ同じ牌の3枚組", example: "222m 555p 888s 111z 99p" },
      { name: "三暗刻", closed: "2翻", open: "2翻", how: "自分で引いてそろえた3枚組を3つ", example: "333m 666p 999s" },
      { name: "混全帯幺九", closed: "2翻", open: "1翻", how: "どの組にも1・9・字牌が入っている", example: "123m 789p 999s 111z 99m" },
      { name: "混一色", closed: "3翻", open: "2翻", how: "1色と字牌だけ", example: "123p 456p 888p 222z 77z" },
      { name: "二盃口", closed: "3翻", open: null, how: "一盃口を2組", example: "223344m 667788p" },
      { name: "純全帯幺九", closed: "3翻", open: "2翻", how: "どの組にも1か9が入っている", example: "123m 789p 999s 123s 11p" },
      { name: "清一色", closed: "6翻", open: "5翻", how: "1色だけ。字牌もなし", example: "11123455678999s" },
    ],
  },
  {
    title: "めったに出ない",
    entries: [
      { name: "三色同刻", closed: "2翻", open: "2翻", how: "3色で同じ数字の3枚組", example: "555m 555p 555s" },
      { name: "三槓子", closed: "2翻", open: "2翻", how: "カンを3回" },
      { name: "小三元", closed: "2翻", open: "2翻", how: "白・發・中のうち2つが3枚組、残りが頭。役牌の2翻もつく", example: "555z 666z 77z" },
      { name: "混老頭", closed: "2翻", open: "2翻", how: "1・9・字牌だけ", example: "111m 999p 111s 444z 99m" },
      { name: "嶺上開花・槍槓・海底・河底", closed: "1翻", open: "1翻", how: "カンのあとの牌であがる、カンされた牌であがる、最後の牌であがる" },
    ],
  },
  {
    title: "ローカル役(この部屋でオン)",
    entries: [
      { name: "人和", closed: "満貫", open: null, how: "最初の自分の番が来る前にロン", when: (r) => r.renhou },
      { name: "燕返し", closed: "1翻", open: "1翻", how: "リーチ宣言牌でロン", when: (r) => r.swallow },
      { name: "五門斉", closed: "2翻", open: "2翻", how: "萬子・筒子・索子・風牌・三元牌が全部ある", example: "123m 456p 789s 111z 55z", when: (r) => r.fiveGates },
      { name: "三連刻", closed: "2翻", open: "2翻", how: "同じ色で、続いた数字の3枚組を3つ", example: "333444555p", when: (r) => r.threeInARow },
      { name: "大車輪", closed: "役満", open: null, how: "筒子の2〜8を2枚ずつ", example: "22334455667788p", when: (r) => r.wheels },
    ],
  },
  {
    title: "役満",
    entries: [
      { name: "国士無双", closed: "役満", open: null, how: "1・9・字牌13種類と、そのどれかをもう1枚", example: "19m 19p 19s 12345677z" },
      { name: "四暗刻", closed: "役満", open: null, how: "自分でそろえた3枚組を4つ", example: "222m 555p 888s 111z 99p" },
      { name: "大三元", closed: "役満", open: "役満", how: "白・發・中を3枚ずつ", example: "555z 666z 777z" },
      { name: "小四喜・大四喜", closed: "役満", open: "役満", how: "東南西北をそろえる。1つは2枚でもよい", example: "111z 222z 333z 44z" },
      { name: "字一色", closed: "役満", open: "役満", how: "字牌だけ", example: "111z 333z 555z 666z 77z" },
      { name: "緑一色", closed: "役満", open: "役満", how: "緑の牌だけ", example: "223344s 666s 888s 66z" },
      { name: "清老頭", closed: "役満", open: "役満", how: "1と9だけ", example: "111m 999m 111p 999s 11s" },
      { name: "九蓮宝燈", closed: "役満", open: null, how: "1色で1112345678999と、もう1枚", example: "11123455678999m" },
      { name: "四槓子", closed: "役満", open: "役満", how: "カンを4回" },
      { name: "天和・地和", closed: "役満", open: null, how: "配られたとき、または最初に引いた牌であがっている" },
    ],
  },
];

export function YakuGuide({ view, onClose }: HelpProps) {
  const rules = rulesFrom(view.options);
  return (
    <dialog
      className="settings guide"
      data-game="ippatsu"
      ref={(el) => el?.showModal()}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
    >
      {/* Without a table there is nobody else to bring the faces. */}
      {view.phase !== "play" && <TileSheet />}
      <div>
        <h2>役の早見表</h2>
        <p className="hint">3枚組を4つと、頭(同じ牌2枚)でできあがり。あがるには、役が1つは必要です。ドラは役になりません。</p>
        {GUIDE.map(({ title, entries }) => {
          const shown = entries
            .filter((e) => e.when?.(rules) ?? true)
            .map((e) => (e.name === "タンヤオ" && !rules.openTanyao ? { ...e, open: null } : e));
          return (
            shown.length > 0 && (
              <section key={title}>
                <h3>{title}</h3>
                <ul>
                  {shown.map((e) => (
                    <li key={e.name}>
                      <p>
                        <b>{e.name}</b>
                        <span className="tag">{e.closed}</span>
                        <small>{e.open === null ? "鳴いたらダメ" : e.open === e.closed ? "" : `鳴くと${e.open}`}</small>
                      </p>
                      <p>{e.how}</p>
                      {e.example && (
                        <span className="shown">
                          {e.example.split(" ").map((group) => (
                            <span key={group} className="meld">
                              {parseKinds(group).map((kind, i) => (
                                <TileFace key={i} tile={kind * 4 + 1} />
                              ))}
                            </span>
                          ))}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )
          );
        })}
        <form method="dialog" className="dock">
          <button type="submit" className="btn btn-go">
            閉じる
          </button>
        </form>
      </div>
    </dialog>
  );
}
