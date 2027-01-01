import type { GameEvent, Grade } from "../game/engine.ts";
import type { RoomView } from "../game/protocol.ts";
import { handTitle, tileName } from "../game/tiles.ts";
import { particles } from "./particles.ts";

export interface Banner {
  key: number;
  text: string;
  sub?: string;
  tone: "crimson" | "gold" | "jade" | "violet" | "steel";
  /** `slam` owns the screen; `strip` is a passing remark. */
  size: "slam" | "strip";
  ms: number;
}

const GOLD = ["#ffd75e", "#fff3c4", "#ff9f1c"];
const CRIMSON = ["#ff2e55", "#ff7b3d", "#ffd1a8"];
const PARTY = ["#ff2e55", "#ffd75e", "#38e8ff", "#7dff9b", "#c78bff", "#ffffff"];
const JADE = ["#3de2a0", "#d6ffe9", "#1fa97a"];
/** How hard each size of win hits. */
const FORCE: Record<Grade, number> = { plain: 0, mangan: 1, haneman: 2, baiman: 3, yakuman: 5 };
const GRADES: Record<Grade, string> = {
  plain: "",
  mangan: "どんと満貫!",
  haneman: "でかい!",
  baiman: "とんでもない!",
  yakuman: "一生に何度かの役満!!",
};

const calm = matchMedia("(prefers-reduced-motion: reduce)");

function shake(power: number, ms: number) {
  if (calm.matches) return;
  const stage = document.getElementById("stage");
  const frames = Array.from({ length: 9 }, (_, i) => {
    const left = 1 - i / 8;
    const x = (Math.random() * 2 - 1) * power * left;
    const y = (Math.random() * 2 - 1) * power * left;
    return { transform: `translate(${x}px, ${y}px) rotate(${x * 0.04}deg)` };
  });
  stage?.animate(frames, { duration: ms, easing: "linear" });
}

function flash(color: string, peak: number, ms: number) {
  if (calm.matches) return;
  document
    .getElementById("flash")
    ?.animate(
      [
        { background: color, opacity: peak },
        { background: color, opacity: 0 },
      ],
      { duration: ms, easing: "ease-out" },
    );
}

function buzz(pattern: number[]) {
  navigator.vibrate?.(pattern);
}

const middleOf = (element: Element | null | undefined) => {
  const rect = element?.getBoundingClientRect();
  return rect && { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
};

const tableCenter = () =>
  middleOf(document.getElementById("core")) ?? { x: innerWidth / 2, y: innerHeight * 0.42 };

const seatCenter = (id: string) =>
  middleOf(document.querySelector(`[data-seat="${id}"]`)) ?? tableCenter();

let nextKey = 1;

function banner(
  size: Banner["size"],
  tone: Banner["tone"],
  text: string,
  sub?: string,
  ms = size === "slam" ? 1200 : 750,
): Banner {
  return { key: nextKey++, size, tone, text, sub, ms };
}

/** Paper from both edges of the screen, on the winner's own phone. */
function shower(count: number) {
  for (const x of [0, innerWidth])
    particles.burst({ x, y: innerHeight * 0.7, count, colors: PARTY, speed: 1500, shape: "paper", size: 5, life: 2.6, spread: 0.7, gravity: 620 });
}

const CALLS = { chi: "チー!", pon: "ポン!", kan: "カン!" } as const;

/** Fires the visuals of one event and returns what to shout about it. */
export function stageEvent(event: GameEvent, view: RoomView): Banner | null {
  const who = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";
  const mine = "by" in event && event.by === view.you;
  const center = tableCenter();

  switch (event.type) {
    case "deal": {
      const title = handTitle(event.wind, event.hand);
      const notes = [event.last && "オーラス", event.honba > 0 && `${event.honba}本場`, `親 ${who(event.dealer)}`];
      return banner("slam", event.last ? "crimson" : "jade", title, notes.filter(Boolean).join(" ・ "), 1550);
    }

    case "draw":
      return null;

    case "discard": {
      if (mine) buzz([14]);
      if (!event.riichi) return null;
      const at = seatCenter(event.by);
      particles.ring(center.x, center.y, innerWidth * 0.6, GOLD[0], 14, 0.6);
      particles.burst({ ...at, count: 40, colors: GOLD, speed: 700 });
      shake(8, 250);
      return null;
    }

    case "riichi": {
      const at = seatCenter(event.by);
      flash("#ffe9a8", 0.7, 500);
      particles.cut("#ffffff", -0.5);
      setTimeout(() => particles.cut(GOLD[0], 0.45), 110);
      setTimeout(() => {
        shake(20, 500);
        particles.ring(center.x, center.y, innerHeight * 0.7, GOLD[2], 24, 0.8);
        particles.burst({ ...at, count: 130, colors: [...GOLD, ...CRIMSON], speed: 1200 });
      }, 200);
      buzz([30, 40, 120]);
      return banner("slam", "gold", event.double ? "ダブルリーチ!" : "リーチ!", who(event.by), 1450);
    }

    case "call": {
      const at = seatCenter(event.by);
      particles.ring(at.x, at.y, 200, JADE[0], 12);
      particles.burst({ ...at, count: 34, colors: JADE, speed: 600 });
      shake(5, 200);
      if (mine) buzz([30]);
      return banner("strip", "jade", CALLS[event.kind], `${who(event.by)} ← ${who(event.from)}`, 760);
    }

    case "kan":
      flash("#3de2a0", 0.35, 400);
      shake(14, 400);
      particles.ring(center.x, center.y, innerWidth * 0.7, JADE[0], 18, 0.7);
      return banner("slam", "jade", "カン!", who(event.by), 860);

    case "north":
      particles.ring(center.x, center.y, 180, "#9fc8ff", 10);
      return banner("strip", "steel", "北", `${who(event.by)} が抜いた`, 620);

    case "dora":
      particles.burst({ ...center, count: 40, colors: GOLD, speed: 500 });
      return banner("strip", "gold", "新ドラ", `表示牌 ${tileName(event.tile)}`, 660);

    case "win": {
      const at = seatCenter(event.by);
      const ron = event.from !== null;
      flash(ron ? "#ff1744" : "#fff1c2", 0.75, 600);
      particles.cut("#ffffff", -0.5);
      particles.cut(ron ? CRIMSON[0] : GOLD[0], 0.4);
      shake(event.ippatsu ? 30 : 22, 600);
      particles.burst({ ...at, count: event.ippatsu ? 220 : 130, colors: event.ippatsu ? PARTY : ron ? CRIMSON : GOLD, speed: 1300, life: 1.3 });
      if (mine) buzz([40, 40, 40, 40, 160]);
      else if (event.from === view.you) buzz([260]);
      const how = ron ? `${who(event.by)} ← ${who(event.from!)}` : who(event.by);
      // The moment the whole app is named after.
      if (event.ippatsu) return banner("slam", "violet", "一発!!", `${ron ? "ロン" : "ツモ"} ${how}`, 1350);
      return banner("slam", ron ? "crimson" : "gold", ron ? "ロン!" : "ツモ!", how, 1350);
    }

    case "value": {
      const force = FORCE[event.grade];
      const ms = event.grade === "yakuman" ? 4050 : 2050;
      for (let i = 0; i <= force; i++)
        setTimeout(() => {
          particles.ring(center.x, center.y, innerHeight * (0.35 + i * 0.12), GOLD[i % 3], 18, 0.9);
          particles.burst({ ...center, count: 50 + force * 22, colors: force > 2 ? PARTY : GOLD, speed: 800 + force * 160, life: 1.4 });
          shake(5 + force * 5, 350);
        }, i * 260);
      if (force > 2) flash("#ffffff", 0.9, 900);
      if (mine) shower(50 + force * 30);
      return banner(
        "slam",
        event.grade === "yakuman" ? "violet" : force ? "gold" : "jade",
        event.title,
        [`${event.points.toLocaleString()}点`, GRADES[event.grade]].filter(Boolean).join(" ・ "),
        ms,
      );
    }

    case "drawn":
      return banner("slam", event.reason === "流し満貫" ? "gold" : "steel", event.reason, undefined, 1550);

    case "over":
      return banner("slam", "gold", "終局", undefined, 900);
  }
}

/** Confetti for the standings screen. */
export function celebrate() {
  for (const [x, delay] of [[0, 0], [innerWidth, 160], [innerWidth / 2, 420]] as const)
    setTimeout(
      () =>
        particles.burst({ x, y: innerHeight * 0.65, count: 80, colors: PARTY, speed: 1500, shape: "paper", size: 5, life: 3, spread: 0.8, gravity: 520 }),
      delay,
    );
}
