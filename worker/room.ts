import { actForSeat, chooseAnswer, idleForSeat } from "../src/game/bot.ts";
import {
  answer,
  type CallType,
  finalPoints,
  type Game,
  type GameEvent,
  isFuriten,
  nextHand,
  play,
  type Refusal,
  setQuiet,
  startGame,
  tilesLeft,
  turnOptions,
  waitingSeats,
} from "../src/game/engine.ts";
import {
  ANSWER_LIMIT,
  AVATARS,
  BGM_MODES,
  type BgmMode,
  type ClientMessage,
  type Denial,
  holdOf,
  LEAD_MS,
  NAME_LENGTH,
  type PlayerView,
  type RoomView,
  type TableView,
  type TimedEvent,
  type Track,
  type TuningFault,
  type TuningSlot,
  TURN_LIMITS,
  type TurnLimit,
} from "../src/game/protocol.ts";
import { DEFAULT_RULES, mergeRules, type Rules } from "../src/game/rules.ts";
import { EAST } from "../src/game/tiles.ts";

/** How long the table waits for someone who dropped before the CPU steps in. */
const DROPPED_MS = 20_000;
/** After a riichi there is nothing to decide, but the tile should still be seen. */
const AUTO_MS = 650;
/** A finished hand moves on by itself, in case somebody put their phone down. */
const OUTCOME_MS = 30_000;
/** Room for one late chirp before the next phone's. */
const TUNING_SLOT_MS = 1300;
/** Two rounds have to agree; the third is for whatever drowned one out. */
const TUNING_ROUNDS = 3;
/** How long the listener may take to work out the result. */
const TUNING_GRACE_MS = 10_000;
const BOT_NAMES = ["タロウ", "ハナコ", "ゴン", "モモ", "キング"];

interface Player {
  id: string;
  /** Null for bots. Never leaves the server. */
  token: string | null;
  name: string;
  avatar: string;
  connected: boolean;
  droppedAt: number;
  auto: boolean;
  /** Left mid-game; the seat goes away when the game ends. */
  leaving: boolean;
  sound: boolean;
  points: number;
}

/** Plain JSON, stored whole after every change. */
export interface RoomState {
  code: string;
  nextId: number;
  host: string | null;
  players: Player[];
  rules: Rules;
  turnLimit: TurnLimit;
  bgmMode: BgmMode;
  bgm: { track: Track; startAt: number };
  round: number;
  game: Game | null;
  /** When the last scheduled event finishes on every phone. */
  busyUntil: number;
  /** When the current choice opened, and how long a CPU mulls it over. */
  openedAt: number;
  thinkMs: number;
  paused: { by: string; at: number } | null;
  /** The tuning run in progress; only its listener may report a result. */
  tuning: { listener: string; phones: string[]; endsAt: number } | null;
}

export interface Update {
  events: TimedEvent[];
  applyAt: number;
}

export const createRoom = (code: string, now: number): RoomState => ({
  code,
  nextId: 1,
  host: null,
  players: [],
  rules: DEFAULT_RULES,
  turnLimit: 0,
  bgmMode: "ensemble",
  bgm: { track: "lobby", startAt: now },
  round: 0,
  game: null,
  busyUntil: 0,
  openedAt: 0,
  thinkMs: 0,
  paused: null,
  tuning: null,
});

const seatOf = (room: RoomState, id: string) =>
  room.game?.seats.findIndex((s) => s.id === id) ?? -1;

const isRunning = (room: RoomState) =>
  room.game !== null && room.game.phase !== "over";

/** Whoever can press the host's buttons right now. */
const actingHost = (room: RoomState) =>
  room.players.find((p) => p.id === room.host && p.connected) ??
  room.players.find((p) => p.connected);

/** Puts events on the shared clock, one after another. */
function schedule(room: RoomState, events: readonly GameEvent[], now: number): Update {
  let at = Math.max(now + LEAD_MS, room.busyUntil);
  const timed = events.map((event) => {
    const entry = { ...event, at };
    at += holdOf(event);
    return entry;
  });
  room.busyUntil = at;
  // A lone event and the state it leads to land together; a chain holds the
  // new state back until its last beat.
  return { events: timed, applyAt: timed.at(-1)?.at ?? now };
}

function setTrack(room: RoomState, track: Track, startAt: number) {
  if (room.bgm.track !== track) room.bgm = { track, startAt };
}

function newPlayer(room: RoomState, who: Pick<Player, "token" | "name" | "avatar">): Player {
  const player: Player = {
    id: `p${room.nextId++}`,
    ...who,
    connected: false,
    droppedAt: 0,
    auto: false,
    leaving: false,
    sound: who.token !== null,
    points: 0,
  };
  room.players.push(player);
  return player;
}

export function join(
  room: RoomState,
  token: string,
  name: unknown,
  avatar: unknown,
): Player | Denial {
  const cleanName =
    (typeof name === "string" ? [...name.trim()].slice(0, NAME_LENGTH).join("") : "") || "ななし";
  const cleanAvatar = AVATARS.find((a) => a === avatar) ?? AVATARS[0];
  let player = room.players.find((p) => p.token === token);
  if (!player) {
    const places = isRunning(room) ? room.game!.seats.length : room.rules.seats;
    if (room.players.length >= places) {
      // A CPU gives up its chair, tiles and all, even in the middle of a game.
      const bot = room.players.find((p) => p.token === null);
      if (!bot) return "roomFull";
      player = Object.assign(bot, { token, sound: true, points: 0 });
    } else {
      player = newPlayer(room, { token, name: cleanName, avatar: cleanAvatar });
    }
    room.host ??= player.id;
  }
  Object.assign(player, {
    name: cleanName,
    avatar: cleanAvatar,
    connected: true,
    auto: false,
    leaving: false,
  });
  return player;
}

export function drop(room: RoomState, id: string, now: number) {
  const player = room.players.find((p) => p.id === id);
  if (player) Object.assign(player, { connected: false, droppedAt: now });
}

function removePlayer(room: RoomState, id: string) {
  const player = room.players.find((p) => p.id === id);
  if (!player) return;
  if (isRunning(room) && seatOf(room, id) >= 0) {
    // The seat has to stay until the round ends, so the CPU plays it out.
    Object.assign(player, { leaving: true, connected: false, auto: true, token: null });
  } else {
    room.players = room.players.filter((p) => p !== player);
  }
  if (room.host === id)
    room.host = room.players.find((p) => p.token !== null && !p.leaving)?.id ?? null;
}

function addBot(room: RoomState) {
  const used = new Set(room.players.map((p) => p.name));
  const usedAvatars = new Set(room.players.map((p) => p.avatar));
  newPlayer(room, {
    token: null,
    name: BOT_NAMES.find((n) => !used.has(n)) ?? "CPU",
    avatar: AVATARS.findLast((a) => !usedAvatars.has(a)) ?? "🤖",
  });
}

function start(room: RoomState, now: number, rng: () => number): Update | Denial {
  const { seats } = room.rules;
  const people = room.players.filter((p) => p.token !== null);
  if (people.length > seats) return "tooMany";
  const bots = room.players.filter((p) => p.token === null).slice(0, seats - people.length);
  room.players = room.players.filter((p) => p.token !== null || bots.includes(p));
  while (room.players.length < seats) addBot(room);

  const { game, events } = startGame(room.players.map((p) => p.id), room.rules, rng);
  room.game = game;
  room.round++;
  return advance(room, game, events, now, rng);
}

const isBot = (room: RoomState, id: string) => {
  const player = room.players.find((p) => p.id === id);
  return !player || player.token === null || player.auto;
};

/** Has CPUs that want nothing say so at once, rather than hold up the table. */
function skipBots(room: RoomState, game: Game, events: GameEvent[]) {
  for (const claim of [...game.claims]) {
    if (!game.claims.includes(claim) || claim.answer || !isBot(room, game.seats[claim.seat].id)) continue;
    if (chooseAnswer(game, claim).type !== "pass") continue;
    const more = answer(game, claim.seat, "pass", []);
    if (typeof more !== "string") events.push(...more);
  }
}

/** These put new tiles on the table straight away; the rest of their chain is show. */
const SETTING: readonly GameEvent["type"][] = ["deal", "call", "kan", "north"];

function advance(
  room: RoomState,
  game: Game,
  moved: readonly GameEvent[],
  now: number,
  rng: () => number,
): Update {
  const events = [...moved];
  skipBots(room, game, events);
  const update = schedule(room, events, now);
  if (!events.length) return update;
  if (SETTING.includes(events[0].type)) update.applyAt = update.events[0].at;
  const pinch = game.phase !== "scored" && game.seats.some((s) => s.riichi !== "none");
  setTrack(room, pinch ? "pinch" : "battle", update.applyAt);
  if (game.phase === "scored") {
    // Let the fanfare breathe before the sums take over.
    update.applyAt = room.busyUntil;
  } else if (game.phase === "over") {
    const points = finalPoints(game);
    game.seats.forEach(({ id }, seat) => {
      const player = room.players.find((p) => p.id === id);
      if (player) player.points += points[seat];
    });
    update.applyAt = room.busyUntil;
    setTrack(room, "result", update.applyAt);
    room.players = room.players.filter((p) => !p.leaving);
  }
  room.openedAt = room.busyUntil;
  room.thinkMs = 500 + rng() * 800;
  return update;
}

const isTiles = (value: unknown): value is number[] =>
  Array.isArray(value) && value.length <= 2 && value.every(Number.isInteger);
const ANSWERS: readonly (CallType | "pass")[] = ["ron", "pon", "kan", "chi", "pass"];

/** One move at the table, from whoever sits at `seat`. */
function move(
  room: RoomState,
  game: Game,
  seat: number,
  message: ClientMessage,
  rng: () => number,
): GameEvent[] | Refusal | "badMessage" {
  switch (message.t) {
    case "discard":
    case "tsumo":
    case "kan":
    case "north":
    case "nine":
      return play(game, seat, message);
    case "answer":
      if (!ANSWERS.includes(message.type) || !isTiles(message.tiles ?? [])) return "badMessage";
      return play(game, seat, message);
    case "quiet": {
      setQuiet(game, seat, message.on === true);
      const claim = game.claims.find((c) => c.seat === seat);
      return message.on === true && claim && !claim.answer && !claim.ron ? answer(game, seat, "pass", []) : [];
    }
    case "next":
      if (game.phase !== "scored") return [];
      if (!game.done.includes(seat)) game.done.push(seat);
      return game.seats.every(({ id }, i) => game.done.includes(i) || isAway(room, id)) ? (nextHand(game, rng) as GameEvent[]) : [];
    default:
      return "badMessage";
  }
}

const isAway = (room: RoomState, id: string) => isBot(room, id) || !room.players.find((p) => p.id === id)?.connected;

const QUIET: Update = { events: [], applyAt: 0 };

/** Applies one message from a seated player. */
export function handle(
  room: RoomState,
  id: string,
  message: ClientMessage,
  now: number,
  rng: () => number,
): Update | Denial {
  const isHost = actingHost(room)?.id === id;
  const { game } = room;
  const seat = seatOf(room, id);
  // Card sounds would drown out the phones still waiting to be measured.
  if ((message.t === "start" || message.t === "resume") && room.tuning && now < room.tuning.endsAt)
    return "tuning";

  switch (message.t) {
    case "sound": {
      const player = room.players.find((p) => p.id === id);
      if (player) player.sound = message.on === true;
      return QUIET;
    }
    case "settings":
      if (!isHost) return "notHost";
      // The game being played keeps the rules it was dealt with.
      room.rules = mergeRules(room.rules, message.rules);
      room.turnLimit = TURN_LIMITS.find((v) => v === message.turnLimit) ?? room.turnLimit;
      room.bgmMode = BGM_MODES.find((v) => v === message.bgmMode) ?? room.bgmMode;
      return QUIET;
    case "addBot":
      if (!isHost) return "notHost";
      if (isRunning(room) || room.players.length >= room.rules.seats) return "roomFull";
      addBot(room);
      return QUIET;
    case "remove":
      if (!isHost) return "notHost";
      removePlayer(room, String(message.id));
      return QUIET;
    case "leave":
      removePlayer(room, id);
      return QUIET;
    case "start":
      if (!isHost) return "notHost";
      return isRunning(room) ? QUIET : start(room, now, rng);
    case "lobby":
      if (!isHost) return "notHost";
      if (isRunning(room)) {
        // An abandoned game never happened, so nobody gets points.
        room.round--;
        room.players = room.players.filter((p) => !p.leaving);
      }
      room.paused = null;
      room.game = null;
      setTrack(room, "lobby", Math.max(now + LEAD_MS, room.busyUntil));
      return QUIET;
    case "pause":
      if (isRunning(room)) room.paused ??= { by: id, at: now };
      return QUIET;
    case "resume":
      if (room.paused) {
        // Nobody's clock ran while the table was on hold.
        room.openedAt += now - room.paused.at;
        for (const player of room.players) if (!player.connected) player.droppedAt = now;
        room.paused = null;
      }
      return QUIET;
    default: {
      if (room.paused) return "paused";
      if (!game || seat < 0) return "notYourTurn";
      const events = move(room, game, seat, message, rng);
      if (typeof events === "string") return events;
      return advance(room, game, events, now, rng);
    }
  }
}

export interface NextAction {
  /** Null when the table moves on from a finished hand. */
  seat: number | null;
  at: number;
  /** `auto` is a CPU or a player gone for good, `late` out of time or choices. */
  why: "auto" | "late" | "dropped";
}

/** After a riichi, drawing a useless tile leaves nothing to decide. */
function mustThrow(game: Game, seat: number): boolean {
  if (game.seats[seat].riichi === "none") return false;
  const options = turnOptions(game, seat);
  return options !== null && !options.tsumo && !options.north && !options.kans.length;
}

const limitOf = (room: RoomState) =>
  1000 * (room.game?.phase === "claim" ? Math.min(ANSWER_LIMIT, room.turnLimit) : room.turnLimit);

/** The next moment the server has to move for somebody, and for which seat. */
export function nextAction(room: RoomState): NextAction | null {
  const { game } = room;
  // With every phone gone there is nobody to play for.
  if (!game || room.paused || !room.players.some((p) => p.connected)) return null;
  if (game.phase === "scored") return { seat: null, at: room.openedAt + OUTCOME_MS, why: "late" };
  let soonest: NextAction | null = null;
  for (const seat of waitingSeats(game)) {
    const { id } = game.seats[seat];
    let action: NextAction = { seat, at: Infinity, why: "late" };
    if (mustThrow(game, seat)) action.at = room.openedAt + AUTO_MS;
    else if (isBot(room, id)) action = { seat, at: room.openedAt + room.thinkMs, why: "auto" };
    else {
      if (room.turnLimit) action.at = room.openedAt + limitOf(room);
      const player = room.players.find((p) => p.id === id)!;
      if (!player.connected) {
        // The grace period runs from disconnection, not from each new choice.
        const limit = Math.max(room.openedAt, player.droppedAt + DROPPED_MS);
        if (limit <= action.at) action = { seat, at: limit, why: "dropped" };
      }
    }
    if (action.at < (soonest?.at ?? Infinity)) soonest = action;
  }
  return soonest;
}

/** Moves for a bot, a timed-out player or a dropped one, if anyone is due. */
export function tick(room: RoomState, now: number, rng: () => number): Update | null {
  const action = nextAction(room);
  const { game } = room;
  if (!game || !action || action.at > now) return null;
  const { seat, why } = action;
  if (seat === null) return advance(room, game, nextHand(game, rng) as GameEvent[], now, rng);
  if (why === "dropped") {
    const player = room.players.find((p) => p.id === game.seats[seat].id);
    if (player) player.auto = true;
  }
  return advance(room, game, why === "late" ? idleForSeat(game, seat) : actForSeat(game, seat, rng), now, rng);
}

/** Has every connected phone chirp alone, in rounds, while `listener` records. */
export function planTuning(
  room: RoomState,
  listener: string,
  now: number,
): { slots: TuningSlot[]; endsAt: number } | Denial {
  if (isRunning(room) && !room.paused) return "playing";
  if (room.tuning && now < room.tuning.endsAt + TUNING_GRACE_MS) return "tuning";
  const phones = room.players.filter((p) => p.connected).map((p) => p.id);
  if (phones.length < 2) return "tooFew";
  const start = now + 1200;
  const slots = Array.from({ length: phones.length * TUNING_ROUNDS }, (_, i) => ({
    id: phones[i % phones.length],
    at: start + i * TUNING_SLOT_MS,
  }));
  const endsAt = start + slots.length * TUNING_SLOT_MS;
  room.tuning = { listener, phones, endsAt };
  return { slots, endsAt };
}

/** Closes the run. Only a phone with a `fault` is to blame for a missing `shift`. */
export function finishTuning(
  room: RoomState,
  id: string,
  { shifts, faults }: { shifts?: unknown; faults?: unknown },
  now: number,
): Map<string, { shift: number | null; fault: TuningFault | null }> | Denial {
  const { tuning } = room;
  if (tuning?.listener !== id || now > tuning.endsAt + TUNING_GRACE_MS) return "badMessage";
  room.tuning = null;
  const reported = new Map<string, unknown>(Object.entries(shifts ?? {}));
  const blamed = new Map<string, unknown>(Object.entries(faults ?? {}));
  return new Map(
    tuning.phones.map((phone) => {
      const shift = reported.get(phone);
      const fault = blamed.get(phone);
      return [
        phone,
        {
          shift: typeof shift === "number" && Number.isFinite(shift) ? shift : null,
          fault: fault === "unheard" || fault === "unsteady" ? fault : null,
        },
      ];
    }),
  );
}

/** What one player is allowed to see. */
export function viewFor(room: RoomState, id: string): RoomView {
  const { game } = room;
  const over = game?.phase === "over";
  const earned = over ? finalPoints(game) : null;
  const players = room.players.map((p): PlayerView => {
    const place = over ? game.order!.indexOf(p.id) : -1;
    return {
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      bot: p.token === null && !p.leaving,
      connected: p.connected,
      auto: p.auto,
      points: p.points,
      earned: earned?.[seatOf(room, p.id)] ?? 0,
      place: place >= 0 ? place + 1 : null,
    };
  });

  const host = actingHost(room)?.id ?? id;
  const orchestra =
    room.bgmMode === "host"
      ? [host]
      : room.players.filter((p) => p.connected && p.sound).map((p) => p.id);
  const index = orchestra.indexOf(id);

  return {
    code: room.code,
    you: id,
    host,
    phase: !game ? "lobby" : over ? "result" : "play",
    round: room.round,
    players,
    rules: isRunning(room) ? game!.rules : room.rules,
    turnLimit: room.turnLimit,
    bgmMode: room.bgmMode,
    bgm: room.bgm,
    paused: room.paused ? { by: room.paused.by } : null,
    orchestra: { index, size: index < 0 ? 0 : orchestra.length },
    table: game && tableFor(room, game, id),
  };
}

function tableFor(room: RoomState, game: Game, id: string): TableView {
  const { seats, phase, turn, drawn, offer, outcome, dealer } = game;
  const seat = seatOf(room, id);
  const mine = seats.at(seat >= 0 ? seat : seats.length);
  const claim = game.claims.find((c) => c.seat === seat && c.answer === null);
  const acting = claim !== undefined || (phase === "turn" && turn === seat);
  const before = (turn + seats.length - 1) % seats.length;
  const newest =
    phase === "claim" ? (offer?.kan ? null : offer!.by) : phase === "turn" && drawn !== null && !game.replaced ? before : null;
  return {
    seats: seats.map((s, i) => ({
      id: s.id,
      wind: EAST + ((i - dealer + seats.length) % seats.length),
      score: s.score,
      count: s.hand.length,
      melds: s.melds,
      river: s.river,
      norths: s.norths,
      riichi: s.riichi !== "none",
    })),
    hand: mine?.hand ?? [],
    drawn: turn === seat ? drawn : null,
    wind: game.wind,
    dealer: seats[dealer].id,
    honba: game.honba,
    sticks: game.sticks,
    left: tilesLeft(game),
    indicators: game.indicators.slice(0, game.shown),
    turn: seats[turn].id,
    latest: newest === null ? null : seats[newest].id,
    options: seat >= 0 ? turnOptions(game, seat) : null,
    claim: claim ? { ron: claim.ron, pon: claim.pon, chi: claim.chi, kan: claim.kan, tile: offer!.tile } : null,
    furiten: mine !== undefined && mine.waits.length > 0 && isFuriten(mine),
    quiet: mine?.quiet ?? false,
    // Who is thinking about a call says something about their hand.
    waitingFor: phase === "claim" ? (claim ? [id] : []) : waitingSeats(game).map((s) => seats[s].id),
    deadline: acting && room.turnLimit && !room.paused ? room.openedAt + limitOf(room) : null,
    outcome: outcome && { ...outcome, done: game.done.map((s) => seats[s].id), nextAt: room.openedAt + OUTCOME_MS },
  };
}
