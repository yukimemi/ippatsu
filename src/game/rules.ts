export const SEAT_COUNTS = [4, 3] as const;
/** One hand, the east round, or east and south. */
export const GAME_LENGTHS = ["single", "east", "south"] as const;

export type SeatCount = (typeof SEAT_COUNTS)[number];
export type GameLength = (typeof GAME_LENGTHS)[number];

export interface Rules {
  seats: SeatCount;
  length: GameLength;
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

export type RuleFlag = Exclude<keyof Rules, "seats" | "length">;

export const DEFAULT_RULES: Rules = {
  seats: 4,
  length: "east",
  red: true,
  openTanyao: true,
  bust: true,
  manyRon: true,
  readyDealer: true,
  lastTop: true,
  abort: true,
  riverMangan: true,
  roundUp: false,
  renhou: false,
  swallow: false,
  fiveGates: false,
  threeInARow: false,
  wheels: false,
};

export interface RuleInfo {
  key: RuleFlag;
  name: string;
  description: string;
}

export const RULE_GROUPS: { title: string; rules: RuleInfo[] }[] = [
  {
    title: "定番",
    rules: [
      { key: "red", name: "赤ドラ", description: "五萬・五筒・五索に1枚ずつ赤。持っていれば1翻" },
      { key: "openTanyao", name: "喰いタン", description: "鳴いてもタンヤオがつく" },
      { key: "manyRon", name: "ダブロン", description: "同時のロンは全員あがり。オフなら頭ハネ" },
      { key: "riverMangan", name: "流し満貫", description: "捨て牌が全部ヤオ九牌で、鳴かれずに流局したら満貫" },
      { key: "abort", name: "途中流局", description: "九種九牌、四風連打、四家立直、四開槓" },
      { key: "roundUp", name: "切り上げ満貫", description: "4翻30符と3翻60符を満貫にする" },
    ],
  },
  {
    title: "進行",
    rules: [
      { key: "bust", name: "トビ終了", description: "持ち点が0を割ったら、そこで終わり" },
      { key: "readyDealer", name: "テンパイ連荘", description: "流局のとき、親がテンパイなら親を続ける" },
      { key: "lastTop", name: "あがり止め", description: "最後の局で親がトップなら、連荘せずに終わる" },
    ],
  },
  {
    title: "ローカル役",
    rules: [
      { key: "renhou", name: "人和", description: "最初の自分の番が来る前にロンすると満貫" },
      { key: "swallow", name: "燕返し", description: "リーチ宣言牌でロンすると1翻" },
      { key: "fiveGates", name: "五門斉", description: "萬子・筒子・索子・風牌・三元牌が全部そろうと2翻" },
      { key: "threeInARow", name: "三連刻", description: "同じ色で数字が続く刻子3つで2翻" },
      { key: "wheels", name: "大車輪", description: "門前で、筒子の2〜8を2枚ずつそろえると役満" },
    ],
  },
];

const FLAGS = RULE_GROUPS.flatMap((g) => g.rules.map((r) => r.key));

/** Applies an untrusted patch, keeping only known keys with valid values. */
export function mergeRules(rules: Rules, patch: unknown): Rules {
  if (typeof patch !== "object" || patch === null) return rules;
  const input = patch as Record<string, unknown>;
  const next = {
    ...rules,
    seats: SEAT_COUNTS.find((v) => v === input.seats) ?? rules.seats,
    length: GAME_LENGTHS.find((v) => v === input.length) ?? rules.length,
  };
  for (const key of FLAGS) {
    const value = input[key];
    if (typeof value === "boolean") next[key] = value;
  }
  return next;
}
