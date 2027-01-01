// Plays whole rounds against the real rules, without a server or a browser, to
// find a deal worth filming. `record.ts` then replays it move by move.
import { waitingSeats } from "../../src/game/engine.ts";
import type { ClientMessage, TimedEvent } from "../../src/game/protocol.ts";
import {
  createRoom,
  handle,
  join,
  nextAction,
  tick,
  type Update,
  viewFor,
} from "../../worker/room.ts";
import { seeded } from "./seeded.ts";
import { CPUS, decide, PHONES, RULES, situation } from "./story.ts";

export interface Step {
  /** Index into `PHONES`. */
  phone: number;
  /** What the player sees when they move, to notice a replay going astray. */
  situation: string;
  message: ClientMessage;
  /** Which pair to call with, when there is a choice. */
  choice: number | null;
}

export interface Take {
  seed: number;
  steps: Step[];
  events: TimedEvent[];
  /** Player ids in `PHONES` order. */
  ids: string[];
}

/** Roughly how long a filmed turn takes once the table is free. */
const TURN_MS = 1300;

export function rehearse(seed: number): Take {
  const dice = seeded(seed);
  const rng = () => dice() / 2 ** 32;
  const whim = seeded(~seed);
  // The worker spends its first number on the room code.
  rng();

  const room = createRoom("0000", 0);
  const ids = PHONES.map(({ name, avatar }, i) => {
    const player = join(room, `phone-${i}`, name, avatar);
    if (typeof player === "string") throw new Error(player);
    return player.id;
  });
  const events: TimedEvent[] = [];
  const commit = (update: Update | string | null) => {
    if (update === null || typeof update === "string") throw new Error(`rehearsal stopped: ${update}`);
    events.push(...update.events);
  };
  commit(handle(room, ids[0], { t: "settings", rules: RULES }, 0, rng));
  for (let i = 0; i < CPUS; i++) commit(handle(room, ids[0], { t: "addBot" }, 0, rng));
  commit(handle(room, ids[0], { t: "start" }, 0, rng));

  const steps: Step[] = [];
  const game = room.game!;
  while (game.phase !== "over") {
    // Everybody looks at a finished hand; otherwise the CPUs go before the people.
    const finished = game.phase === "scored";
    const action = finished ? null : nextAction(room);
    if (action) {
      commit(tick(room, action.at, rng));
      continue;
    }
    const waiting = finished ? [...game.seats.keys()].filter((s) => !game.done.includes(s)) : waitingSeats(game);
    const phone = ids.findIndex((id) => waiting.some((s) => game.seats[s].id === id));
    const seat = game.seats.findIndex((s) => s.id === ids[phone]);
    const message = decide(game, seat, () => whim() / 2 ** 32);
    const table = viewFor(room, ids[phone]).table!;
    let choice: number | null = null;
    if (message.t === "answer" && (message.type === "pon" || message.type === "chi") && table.claim![message.type].length > 1)
      choice = table.claim![message.type].findIndex((pair) => pair === message.tiles);
    steps.push({ phone, situation: situation(table), message, choice });
    commit(handle(room, ids[phone], message, room.busyUntil + TURN_MS, rng));
  }
  return { seed, steps, events, ids };
}
