import { describe, expect, it } from "vitest";
import type { ClientMessage } from "../src/game/protocol.ts";
import { parseKinds } from "../src/game/tiles.ts";
import {
  createRoom,
  drop,
  finishTuning,
  handle,
  join,
  nextAction,
  planTuning,
  type RoomState,
  tick,
  viewFor,
} from "./room.ts";

const rng = Math.random;

function seat(room: RoomState, name: string): string {
  const player = join(room, `token-of-${name}-000000`, name, "🦁");
  if (typeof player === "string") throw new Error(player);
  return player.id;
}

function must(room: RoomState, id: string, message: ClientMessage, now = 0) {
  const update = handle(room, id, message, now, rng);
  if (typeof update === "string") throw new Error(update);
  return update;
}

/** Lets the clock run, and the CPUs and timeouts with it, until `done`. */
function runUntil(room: RoomState, done: () => boolean, now = room.busyUntil) {
  for (let i = 0; i < 20_000 && !done(); i++) {
    const action = nextAction(room);
    if (!action) throw new Error("nobody is due");
    now = Math.max(now, action.at);
    tick(room, now, rng);
  }
  expect(done()).toBe(true);
  return now;
}

/** Makes it `id`'s turn with a tile in hand. */
function giveTurn(room: RoomState, id: string) {
  const game = room.game!;
  Object.assign(game, { phase: "turn", turn: game.seats.findIndex((s) => s.id === id), claims: [], offer: null });
  game.drawn ??= game.wall.pop()!;
  return game;
}

describe("room", () => {
  it("fills the table with CPUs and never shows a player anyone else's tiles", () => {
    const room = createRoom("1234", 0);
    const a = seat(room, "a");
    const b = seat(room, "b");
    must(room, a, { t: "start" });
    expect(room.players).toHaveLength(4);
    giveTurn(room, a);
    const view = viewFor(room, b);
    expect(viewFor(room, a).table).toMatchObject({ drawn: room.game!.drawn, options: { tsumo: false } });
    expect(view.table).toMatchObject({ drawn: null, options: null, outcome: null });
    const seen = JSON.stringify(view);
    expect(seen).not.toContain("token-of");
    expect(seen).not.toContain('"wall"');
    expect(seen).not.toContain("waits");
    for (const s of room.game!.seats)
      if (s.id !== b) expect(seen).not.toContain(JSON.stringify(s.hand));
    expect(seen).toContain(JSON.stringify(room.game!.seats.find((s) => s.id === b)!.hand));
  });

  it("does not tell the table who is thinking about a call", () => {
    const room = createRoom("1234", 0);
    const a = seat(room, "a");
    const b = seat(room, "b");
    must(room, a, { t: "start" });
    const game = giveTurn(room, a);
    const tile = game.drawn!;
    const thinker = game.seats.findIndex((s) => s.id === b);
    Object.assign(game, {
      phase: "claim",
      drawn: null,
      offer: { tile, by: game.turn, kan: false },
      claims: [{ seat: thinker, ron: false, pon: [[1, 2]], chi: [], kan: false, answer: null }],
    });
    expect(viewFor(room, b).table).toMatchObject({ waitingFor: [b], claim: { pon: [[1, 2]], tile } });
    expect(viewFor(room, a).table).toMatchObject({ waitingFor: [], claim: null });
    must(room, b, { t: "quiet", on: true });
    expect(game.phase).toBe("turn");
    expect(viewFor(room, b).table?.quiet).toBe(true);
  });

  it("lets only the host change rules, and keeps bad values out", () => {
    const room = createRoom("1234", 0);
    const a = seat(room, "a");
    const b = seat(room, "b");
    expect(handle(room, b, { t: "settings", rules: { red: false } }, 0, rng)).toBe("notHost");
    must(room, a, { t: "settings", rules: { red: false, bust: 9 as never, seats: 5 as never } });
    expect(room.rules).toMatchObject({ red: false, bust: true, seats: 4 });
  });

  it("survives messages no client would send", () => {
    const room = createRoom("1234", 0);
    const a = seat(room, "a");
    must(room, a, { t: "start" });
    giveTurn(room, a);
    const before = JSON.stringify(room.game);
    for (const message of [
      { t: "discard" }, { t: "discard", tile: "x" }, { t: "kan", kind: 99 }, { t: "answer" },
      { t: "answer", type: "pon", tiles: [null] }, { t: "answer", type: "chi", tiles: "ab" }, { t: "nonsense" }, { t: "north" },
    ])
      expect(typeof handle(room, a, message as never, 0, rng), JSON.stringify(message)).toBe("string");
    expect(JSON.stringify(room.game)).toBe(before);
  });

  it("passes the host's buttons on while the host is away", () => {
    const room = createRoom("1234", 0);
    const a = seat(room, "a");
    const b = seat(room, "b");
    drop(room, a, 0);
    expect(viewFor(room, b).host).toBe(b);
    seat(room, "a");
    expect(viewFor(room, b).host).toBe(a);
  });

  it("gives a latecomer the chair of a CPU, even in mid-game", () => {
    const room = createRoom("1234", 0);
    const a = seat(room, "a");
    for (let i = 0; i < 3; i++) must(room, a, { t: "addBot" });
    must(room, a, { t: "start" });
    const late = seat(room, "late");
    expect(room.players).toHaveLength(4);
    expect(viewFor(room, late).table?.hand).toHaveLength(13);
    seat(room, "c");
    seat(room, "d");
    expect(join(room, "token-of-e-000000", "e", "🦁")).toBe("roomFull");
  });

  it("will not squeeze four people into a game for three", () => {
    const room = createRoom("1234", 0);
    const [a] = ["a", "b", "c", "d"].map((name) => seat(room, name));
    must(room, a, { t: "settings", rules: { seats: 3 } });
    expect(handle(room, a, { t: "start" }, 0, rng)).toBe("tooMany");
  });

  it("puts events on the clock in order, never on top of each other", () => {
    const room = createRoom("1234", 0);
    const a = seat(room, "a");
    must(room, a, { t: "settings", rules: { length: "single" } });
    let last = must(room, a, { t: "start" }, 1000).events.at(-1)!.at;
    expect(last).toBeGreaterThan(1000);
    room.players[0].auto = true;
    for (let now = 1000; room.game?.phase !== "over"; now += 50) {
      for (const event of tick(room, now, rng)?.events ?? []) {
        expect(event.at).toBeGreaterThan(last);
        last = event.at;
      }
    }
  });

  it("throws the drawn tile for a player who ran out of time", () => {
    const room = createRoom("1234", 0);
    const a = seat(room, "a");
    must(room, a, { t: "settings", turnLimit: 15 });
    must(room, a, { t: "start" });
    const game = giveTurn(room, a);
    room.openedAt = room.busyUntil;
    const { drawn } = game;
    const due = nextAction(room)!;
    expect(due).toMatchObject({ at: room.openedAt + 15_000, why: "late" });
    expect(viewFor(room, a).table?.deadline).toBe(due.at);
    const events = tick(room, due.at, rng)!.events;
    expect(events[0]).toMatchObject({ type: "discard", by: a, tile: drawn });
    expect(room.players[0].auto).toBe(false);
  });

  it("covers for someone who drops, and hands the seat back on return", () => {
    const room = createRoom("1234", 0);
    const a = seat(room, "a");
    const b = seat(room, "b");
    must(room, a, { t: "start" });
    giveTurn(room, b);
    drop(room, b, room.busyUntil);
    const due = nextAction(room)!;
    expect(tick(room, due.at - 1, rng)).toBeNull();
    expect(tick(room, due.at, rng)).not.toBeNull();
    expect(viewFor(room, a).players.find((p) => p.id === b)?.auto).toBe(true);
    seat(room, "b");
    expect(viewFor(room, a).players.find((p) => p.id === b)?.auto).toBe(false);
  });

  it.each(["turn", "claim"] as const)("takes over a timed seat after its first %s timeout", (phase) => {
    const room = createRoom("1234", 0);
    const a = seat(room, "a");
    const b = seat(room, "b");
    must(room, a, { t: "settings", turnLimit: 15 });
    must(room, a, { t: "start" });
    const game = giveTurn(room, b);
    const bSeat = game.turn;
    const hand = parseKinds("234m345p22s67888s").map((kind, i, kinds) => kind * 4 + i - kinds.indexOf(kind));
    const drawn = parseKinds("1z")[0] * 4;
    game.seats[bSeat].hand = hand;
    game.drawn = drawn;
    if (phase === "claim") {
      const by = (bSeat + game.seats.length - 1) % game.seats.length;
      const tile = hand.at(-1)! + 1;
      Object.assign(game, {
        phase: "claim",
        turn: by,
        drawn: null,
        offer: { tile, by, kan: false },
        claims: [{ seat: bSeat, ron: false, pon: [hand.slice(-2)], chi: [], kan: true, answer: null }],
      });
    }

    const droppedAt = room.openedAt;
    drop(room, b, droppedAt);
    const timeout = droppedAt + (phase === "turn" ? 15_000 : 10_000);
    expect(nextAction(room)).toMatchObject({ at: timeout, why: "late" });
    expect(tick(room, timeout, rng)?.events[0]).toMatchObject(
      phase === "turn" ? { type: "discard", by: b, tile: drawn } : { type: "draw", by: b },
    );
    expect(viewFor(room, a).players.find((p) => p.id === b)?.auto).toBe(false);

    giveTurn(room, b).drawn = drawn;
    // The next choice can open before or after the grace period has expired.
    room.openedAt = Math.max(room.busyUntil, droppedAt + (phase === "turn" ? 19_000 : 25_000));
    const takeover = phase === "turn" ? droppedAt + 20_000 : room.openedAt;
    expect(nextAction(room)).toMatchObject({ seat: bSeat, at: takeover, why: "dropped" });
    expect(tick(room, takeover - 1, () => 0)).toBeNull();
    expect(tick(room, takeover, () => 0)?.events[0]).toMatchObject({ type: "riichi", by: b });
    expect(viewFor(room, a).players.find((p) => p.id === b)?.auto).toBe(true);

    giveTurn(room, b);
    expect(nextAction(room)!.at).toBeLessThan(room.openedAt + 15_000);
    seat(room, "b");
    expect(viewFor(room, a).players.find((p) => p.id === b)?.auto).toBe(false);
  });

  it("stands still while every phone is gone", () => {
    const room = createRoom("1234", 0);
    const a = seat(room, "a");
    must(room, a, { t: "addBot" });
    must(room, a, { t: "start" });
    drop(room, a, 0);
    expect(nextAction(room)).toBeNull();
  });

  it("shows a finished hand until every person has seen it", () => {
    const room = createRoom("1234", 0);
    const a = seat(room, "a");
    const b = seat(room, "b");
    must(room, a, { t: "start" });
    for (const player of room.players) player.auto = true;
    const now = runUntil(room, () => room.game!.phase === "scored");
    seat(room, "a");
    seat(room, "b");
    const { deals } = room.game!;
    expect(must(room, a, { t: "next" }, now).events).toEqual([]);
    expect(viewFor(room, b).table?.outcome?.done).toEqual([a]);
    must(room, b, { t: "next" }, now);
    expect(room.game!.phase === "over" || room.game!.deals === deals + 1).toBe(true);
  });

  it("finishes the game for a leaver, then clears the seat and books the points", () => {
    const room = createRoom("1234", 0);
    const a = seat(room, "a");
    const b = seat(room, "b");
    must(room, a, { t: "start" });
    must(room, b, { t: "leave" });
    room.players.find((p) => p.id === a)!.auto = true;
    const now = runUntil(room, () => room.game!.phase === "over");
    const view = viewFor(room, a);
    expect(view.phase).toBe("result");
    expect(view.players.map((p) => p.place).toSorted()).toHaveLength(3);
    expect(room.players.some((p) => p.id === b)).toBe(false);
    for (const p of view.players) expect(p.points).toBe(p.earned);
    must(room, a, { t: "start" }, now);
    expect(room.players).toHaveLength(4);
    expect(viewFor(room, a)).toMatchObject({ phase: "play", round: 2 });
  });

  it("holds the clock while paused and picks up where it stopped", () => {
    const room = createRoom("1234", 0);
    const a = seat(room, "a");
    const b = seat(room, "b");
    must(room, a, { t: "settings", turnLimit: 15 });
    must(room, a, { t: "start" });
    giveTurn(room, a);
    room.openedAt = room.busyUntil;
    const due = nextAction(room)!.at;
    must(room, b, { t: "pause" }, 5000);
    expect(nextAction(room)).toBeNull();
    expect(viewFor(room, a).paused).toEqual({ by: b });
    expect(viewFor(room, a).table?.deadline).toBeNull();
    expect(handle(room, a, { t: "tsumo" }, 6000, rng)).toBe("paused");
    // Everybody closes the app overnight and comes back.
    drop(room, a, 7000);
    drop(room, b, 7000);
    seat(room, "a");
    must(room, a, { t: "resume" }, 90_005_000);
    expect(viewFor(room, a).paused).toBeNull();
    expect(nextAction(room)!.at).toBe(due + 90_000_000);
  });

  it("lets only the host abandon a game, which then never counted", () => {
    const room = createRoom("1234", 0);
    const a = seat(room, "a");
    const b = seat(room, "b");
    must(room, a, { t: "start" });
    must(room, b, { t: "pause" });
    expect(handle(room, b, { t: "lobby" }, 0, rng)).toBe("notHost");
    must(room, a, { t: "lobby" });
    expect(viewFor(room, a)).toMatchObject({ phase: "lobby", paused: null, round: 0 });
    expect(room.players.every((p) => p.points === 0)).toBe(true);
    must(room, a, { t: "start" });
    expect(viewFor(room, a)).toMatchObject({ phase: "play", round: 1 });
  });

  it("tunes phones one at a time, and never over a live round", () => {
    const room = createRoom("1234", 0);
    const a = seat(room, "a");
    expect(planTuning(room, a, 0)).toBe("tooFew");
    const b = seat(room, "b");
    must(room, a, { t: "addBot" });
    const plan = planTuning(room, a, 0);
    if (typeof plan === "string") throw new Error(plan);
    expect(plan.slots.map((s) => s.id)).toEqual([a, b, a, b, a, b]);
    // One run at a time, and only its listener has a say in the outcome.
    expect(planTuning(room, b, 1)).toBe("tuning");
    expect(handle(room, a, { t: "start" }, 1, rng)).toBe("tuning");
    expect(finishTuning(room, b, { shifts: { [a]: 99 } }, plan.endsAt)).toBe("badMessage");
    const report = { shifts: { [a]: 5, [b]: "x", p9: 1 }, faults: { [a]: "x", [b]: "unheard" } };
    expect(finishTuning(room, a, report, plan.endsAt)).toEqual(
      new Map([[a, { shift: 5, fault: null }], [b, { shift: null, fault: "unheard" }]]),
    );
    expect(finishTuning(room, a, {}, plan.endsAt)).toBe("badMessage");
    must(room, a, { t: "start" });
    expect(planTuning(room, a, 0)).toBe("playing");
    must(room, a, { t: "pause" });
    expect(planTuning(room, a, 0)).not.toBe("playing");
  });
});
