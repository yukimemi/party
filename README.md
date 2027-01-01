<h1 align="center">
  <img src="assets/logo.svg" alt="yukimemi.party — 集まったら、とりあえずこれ。" width="600">
</h1>

<p align="center">
  <img src="assets/demo.gif" alt="2台のスマホでお絵かき伝言を遊ぶ様子。踊るサボテンの絵が「逃げるきゅうり」に化け、富士山は「伝わった!」。" width="792">
</p>

スマホを持ち寄って遊ぶ、パーティーゲーム集の PWA。1人が部屋をつくり、残りは QR コードか4桁の番号で参加する。一度集まれば、同じ部屋のままゲームを替えられる。

- 2〜10人。途中から来た人は、次のゲームから入れる
- 効果音も BGM も、全員の端末で同じ瞬間に鳴る。「合奏」にすると1台ずつ違う楽器を担当する
- 音がずれて聞こえるときは「自動で合わせる」。1台のマイクで全員の音を聞き比べて直す
- 途中で切れても同じ席に戻れる。1分戻らないときは CPU が代わりに進める
- ゲームは中断できる。アプリを閉じても、3日以内なら続きから遊べる

## ゲーム

| | 人数 | 遊び方 |
|---|---|---|
| 🎨 お絵かき伝言 | 2〜10人 | お題を絵にして、次の人が当て、その答えをまた絵にする。最後に全員で見返して、気に入ったページにハートをつける。ハートの数と、最後まで伝わった本の2点が得点になる |
| 🐺 ワードウルフ | 3〜10人 | 1人だけ違うお題を、会話で探す。自分がその1人かどうかは、だれにもわからない。見破られたオオカミは、みんなのお題を言い当てれば逆転できる |
| 👑 革命 | 2〜8人 | 大富豪。手札を早くなくした人から順に偉くなり、次の勝負は身分に応じたカード交換から始まる。8切りや都落ちなどのルールは親が選べる。足りない席は CPU が座る |
| ☝️ ラスイチ | 2〜8人 | 場のカードと色か数字が同じカードを出し、先に手札をなくす。残り1枚で「ラスイチ!」と言い忘れると、指摘されて2枚引く。ほかの人の手札に残った点数が、あがった人に入る。足りない席は CPU が座る |
| 🀄 一発 | 4人か3人 | リーチ麻雀。1局、東風戦、半荘から選ぶ。空いた席には CPU が座り、途中から来た人は CPU と交代できる。待ち牌や「今の役」、役の早見表が出るので、覚えていなくても打てる。赤ドラやローカル役は部屋ごとに決める |
| ⚡ 早押しクイズ | 2〜10人 | 問題文が1文字ずつ全員の画面に出る。わかった瞬間にボタンを押し、いちばん早かった人が4つの中から答える。正解で10点、まちがえるとその問題はお休み。通信の速さではなく、押した時刻で決まる。問題はやさしいものから大人向けまで200問以上 |
| 🌕 人狼 | 4〜10人 | 村にまぎれた人狼を、昼の話し合いと投票で追放する。夜は人狼が1人をおそい、占い師や騎士が動く。だれが何をしたかわからないように、夜は全員が同じ画面で1人を選ぶ。進行はスマホがするので、司会はいらない。追放された人は霊界から全部を見られる |

## 遊ぶ

```sh
pnpm install
pnpm play      # ビルドして http://<PCのIP>:8787 で公開
```

同じ Wi-Fi のスマホから開ける。`http` では PWA のインストールと画面の消灯防止が効かないので、普段使いには公開する。

## 公開する

`main` に入ると GitHub Actions が https://yukimemi.party に公開する。リポジトリのシークレット `CLOUDFLARE_API_TOKEN` が必要。

Cloudflare Workers と Durable Objects で動く。手元から公開するなら:

```sh
pnpm exec wrangler login   # 初回だけ
pnpm release
```

## 開発

```sh
pnpm dev:worker   # 部屋サーバー
pnpm dev          # 画面 (/api は上に中継)
pnpm lint && pnpm build && pnpm test
```

上の GIF は `pnpm build && pnpm demo` で撮り直せる(ffmpeg が必要。ブラウザがなければ先に `pnpm exec playwright-core install chromium`)。`main` の画面やルールが変わると、GitHub Actions が撮り直して PR を出す。

| 場所 | 中身 |
|---|---|
| `src/games/<ゲーム>/rules.ts` | ルールと進行。画面とサーバーの両方が使う |
| `src/games/<ゲーム>/Screen.tsx`、`stage.ts` | 画面と、演出・効果音 |
| `src/game/module.ts` | ゲームが満たす約束 |
| `worker/room.ts` | 部屋の状態遷移。席、持ち時間、切断、中断はどのゲームも共通 |
| `worker/index.ts` | 通信、保存、アラーム |
| `src/net/` | 接続と時計合わせ |
| `src/audio/`、`src/fx/` | 合成音源と BGM、演出の部品 |
| `scripts/demo/` | README の GIF の録画。`story.ts` が台本 |

### ゲームを足す

1. `src/games/<ゲーム>/rules.ts` に `GameRules` を実装し、`src/games/registry.ts` に登録する
2. `Screen.tsx` と `stage.ts`、`style.css` を書き、`src/games/screens.ts` に登録する
3. 専用の曲があれば `songs.ts` に書き、`src/games/songs.ts` に足す

[kakumei](https://github.com/yukimemi/kakumei)、[rasuichi](https://github.com/yukimemi/rasuichi)、[ippatsu](https://github.com/yukimemi/ippatsu) は、もとは別々のアプリだった。
