// What the README GIF shows. The recorder itself knows nothing about the game.
import { chooseMove } from "../../src/game/bot.ts";
import type { Game, GameEvent } from "../../src/game/engine.ts";
import type { ClientMessage, TableView, TimedEvent } from "../../src/game/protocol.ts";
import type { Rules } from "../../src/game/rules.ts";
import type { Phone } from "./record.ts";
import type { Step, Take } from "./rehearse.ts";

export const PHONES = [
  { name: "パパ", avatar: "🦁" },
  { name: "ママ", avatar: "🐰" },
] as const;
export const CPUS = 2;
export const BACKDROP = "radial-gradient(120% 90% at 50% 0%, #7a1420, #04130e)";
/** One hand is enough to film. */
export const RULES: Partial<Rules> = { length: "single" };

/** Sets `RULES` up in the lobby. */
export const prepare = (host: Phone) => host.tap('.segments button:text-is("1局")');

/** The people play like the CPU would. */
export const decide = (game: Game, seat: number, rng: () => number): ClientMessage =>
  game.phase === "scored" ? { t: "next" } : chooseMove(game, seat, rng);

/** Tells one decision from the next, to notice a replay going astray. */
export const situation = ({ hand, drawn, claim, outcome }: TableView) =>
  JSON.stringify([hand, drawn, claim?.tile ?? null, outcome !== null]);

const findBy = <T extends GameEvent["type"]>(events: readonly TimedEvent[], type: T, by: string) =>
  events.find((e) => e.type === type && "by" in e && e.by === by) as (Extract<GameEvent, { type: T }> & { at: number }) | undefined;

/** Lower is better; null when the hand is not worth filming. */
export function rate({ events, ids, steps }: Take): number | null {
  const [hero] = ids;
  const riichi = findBy(events, "riichi", hero);
  const win = findBy(events, "win", hero);
  const value = findBy(events, "value", hero);
  if (!riichi || !win?.ippatsu || !value || value.grade === "plain") return null;
  // Rare enough that nobody has to learn to tap them.
  if (steps.some(({ message: { t } }) => t === "kan" || t === "north" || t === "nine")) return null;
  return events[events.length - 1].at - events[0].at;
}

/** The parts to keep, in server time. */
export function scenes(events: readonly TimedEvent[], hero: string): [from: number, to: number][] {
  const riichi = findBy(events, "riichi", hero)!;
  const over = events[events.length - 1];
  return [
    [events[0].at - 2200, events[0].at + 6000],
    [riichi.at - 3200, over.at + 4200],
  ];
}

/** Does with taps what the step says. */
export async function act(phone: Phone, { message, choice }: Step) {
  switch (message.t) {
    case "discard": {
      if (message.riichi) await phone.tap(".actions .btn-riichi");
      const tile = `.hand-tile[data-tile="${message.tile}"]`;
      await phone.tap(tile);
      return phone.tap(tile);
    }
    case "tsumo":
      return phone.tap(".actions .btn-win");
    case "next":
      return phone.tap(".outcome .btn-go");
    case "answer": {
      const { type } = message;
      if (type === "ron") return phone.tap(".actions .btn-win");
      if (type === "pass") return phone.tap(".actions .btn-pass");
      await phone.tap(`.actions .btn-call:text-is("${{ pon: "ポン", chi: "チー", kan: "カン" }[type]}")`);
      if (choice !== null) await phone.tap(".actions .btn-pair", choice);
      return;
    }
    default:
      throw new Error(`cannot act out ${message.t}`);
  }
}
