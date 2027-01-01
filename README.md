<h1 align="center">
  <img src="assets/logo.svg" alt="一発 — この一巡に、賭けろ。" width="600">
</h1>

<p align="center">
  <img src="assets/demo.gif" alt="2台のスマホで麻雀を打つ様子。パパがリーチをかけると両方の画面が同時に赤く染まり、一巡以内にあがって「一発!!」。役と点数が自動で並ぶ。" width="792">
</p>

スマホを持ち寄って打つ麻雀の PWA。1人が部屋をつくり、残りは QR コードか4桁の番号で参加する。

- 4人打ちと3人打ち。足りない席は CPU が座り、あとから来た人は CPU と交代できる
- 役、符、点数、フリテンは自動。あがれるときだけ「ロン」「ツモ」が出る
- 初めてでも打てるように、待ち牌と「あと何枚」、手牌についている「今の役」、役の早見表がある。待ち牌と今の役は、端末ごとに別々に消せる
- 効果音も BGM も、全員の端末で同じ瞬間に鳴る。「合奏」にすると1台ずつ違う楽器を担当する
- 音がずれて聞こえるときは「自動で合わせる」。1台のマイクで全員の音を聞き比べて直す
- 途中で切れても同じ席に戻れる。1分戻らないときは CPU が代わりに打つ
- 対局は中断できる。アプリを閉じても、3日以内なら続きから遊べる

## ルール

親がロビーで切り替える。

| 設定 | 選べるもの(太字が初期値) |
|---|---|
| 人数 | **4人打ち**、3人打ち |
| 長さ | 1局、**東風戦**、半荘 |
| 持ち時間 | **なし**、15秒、30秒(鳴くかどうかは最長10秒) |
| 最初からオン | 赤ドラ、喰いタン、ダブロン、流し満貫、途中流局、トビ終了、テンパイ連荘、あがり止め |
| 最初はオフ | 切り上げ満貫、人和、燕返し、五門斉、三連刻、大車輪 |

- 4人打ちは25,000点持ちの30,000点返し、順位点は10-20。3人打ちは35,000点持ちの40,000点返し、順位点は15で、北抜きとツモ損あり
- 一発と裏ドラは常にあり。カンドラは即めくり。喰い替えは禁止
- 役満は重なれば加算する。四暗刻単騎などのダブル扱いと、責任払い(パオ)はない
- 西入はない

## 遊ぶ

```sh
pnpm install
pnpm play      # ビルドして http://<PCのIP>:8787 で公開
```

同じ Wi-Fi のスマホから開ける。`http` では PWA のインストールと画面の消灯防止が効かないので、普段使いには公開する。

## 公開する

`main` に入ると GitHub Actions が https://ippatsu.yukimemi.party に公開する(以前の https://ippatsu.oshilink.workers.dev も使える)。リポジトリのシークレット `CLOUDFLARE_API_TOKEN` が必要。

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
| `src/game/` | 牌、手の形、役と符、進行、CPU。画面とサーバーの両方が使う |
| `worker/room.ts` | 部屋の状態遷移。時刻と乱数は引数で受け取る |
| `worker/index.ts` | 通信、保存、アラーム |
| `src/net/` | 接続と時計合わせ |
| `src/audio/` | 合成音源、BGM、効果音 |
| `src/fx/` | 演出 |
| `scripts/demo/` | README の GIF の録画。`story.ts` が見せ場を決める |

部屋・通信・音の同期は [kakumei](https://github.com/yukimemi/kakumei) と [rasuichi](https://github.com/yukimemi/rasuichi) から移したもの。
