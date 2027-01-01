import type { Claim, Discarded, GameEvent, Move, Outcome, Refusal, TurnOptions } from "./engine.ts";
import type { Rules } from "./rules.ts";
import type { Kind, Tile } from "./tiles.ts";
import type { Meld } from "./yaku.ts";

export const NAME_LENGTH = 8;
export const AVATARS = [
  "🦁", "🐯", "🐼", "🦊", "🐸", "🐙", "🦄", "🐲",
  "🐧", "🐰", "🐻", "🦖", "👑", "🥷", "🤖", "👻",
] as const;
export const TURN_LIMITS = [0, 15, 30] as const;
/** Seconds to answer a discard, when there is a turn limit at all. */
export const ANSWER_LIMIT = 10;
export const BGM_MODES = ["ensemble", "unison", "host"] as const;

export type TurnLimit = (typeof TURN_LIMITS)[number];
export type BgmMode = (typeof BGM_MODES)[number];
/** `pinch` takes over once somebody has declared riichi. */
export type Track = "lobby" | "battle" | "pinch" | "result";

export interface Profile {
  name: string;
  avatar: string;
}

export interface PlayerView extends Profile {
  id: string;
  bot: boolean;
  connected: boolean;
  /** The CPU is covering for a disconnected human. */
  auto: boolean;
  /** Final points over every game so far, in tenths. */
  points: number;
  /** The same for the game just finished. */
  earned: number;
  /** 1-based place once the game is over. */
  place: number | null;
}

/** What everybody can see of one seat. */
export interface SeatView {
  id: string;
  wind: Kind;
  score: number;
  /** Concealed tiles, the one just drawn aside. */
  count: number;
  melds: Meld[];
  river: Discarded[];
  norths: Tile[];
  riichi: boolean;
}

export type ClaimView = Pick<Claim, "ron" | "pon" | "chi" | "kan"> & { tile: Tile };

export interface TableView {
  /** In turn order, the first dealer first. */
  seats: SeatView[];
  hand: Tile[];
  drawn: Tile | null;
  /** 0 for the east round, 1 for the south. */
  wind: number;
  dealer: string;
  honba: number;
  sticks: number;
  /** Tiles still to be drawn. */
  left: number;
  indicators: Tile[];
  turn: string;
  /** Whose last discard is the newest tile on the table. */
  latest: string | null;
  /** What you can do with your turn, if it is yours. */
  options: TurnOptions | null;
  /** What you can do with somebody else's tile. */
  claim: ClaimView | null;
  furiten: boolean;
  quiet: boolean;
  /** Who the table is waiting for, as far as you may know. */
  waitingFor: string[];
  /** Server time your current choice times out. */
  deadline: number | null;
  /** Set while a finished hand is on show. */
  outcome: (Outcome & { done: string[]; nextAt: number }) | null;
}

export interface RoomView {
  code: string;
  you: string;
  host: string;
  phase: "lobby" | "play" | "result";
  round: number;
  players: PlayerView[];
  rules: Rules;
  turnLimit: TurnLimit;
  bgmMode: BgmMode;
  bgm: { track: Track; startAt: number };
  /** Set while the game is on hold. */
  paused: { by: string } | null;
  /** Your place in the phone orchestra; `size` 0 means you are silent. */
  orchestra: { index: number; size: number };
  table: TableView | null;
}

export type TimedEvent = GameEvent & { at: number };

/** One phone's turn to chirp for the listener. */
export interface TuningSlot {
  id: string;
  at: number;
}

/** Why the listener could not place a phone. */
export type TuningFault = "unheard" | "unsteady";

export type ClientMessage =
  | { t: "hello"; token: string; name: string; avatar: string }
  | { t: "ping"; c: number }
  | { t: "sound"; on: boolean }
  | { t: "settings"; rules?: Partial<Rules>; turnLimit?: TurnLimit; bgmMode?: BgmMode }
  | { t: "addBot" }
  | { t: "remove"; id: string }
  | { t: "start" }
  /** Back to the lobby, abandoning the game if one is running. */
  | { t: "lobby" }
  | { t: "pause" }
  | { t: "resume" }
  | Move
  /** Only ask about wins from now on, or about every call again. */
  | { t: "quiet"; on: boolean }
  /** Seen enough of the finished hand. */
  | { t: "next" }
  | { t: "soundcheck" }
  /** This phone's microphone is open; have everyone chirp in turn. */
  | { t: "tune" }
  /** What the listener worked out: ms each phone should play earlier. */
  | { t: "tuned"; shifts: Record<string, number>; faults: Record<string, TuningFault> }
  | { t: "leave" };

export type Denial =
  | Refusal
  | "roomFull"
  | "noRoom"
  | "removed"
  | "notHost"
  | "tooFew"
  | "tooMany"
  | "paused"
  | "playing"
  | "tuning"
  | "badMessage";

export type ServerMessage =
  | { t: "pong"; c: number; s: number }
  /** Run each event at its `at`, then show `view` at `applyAt`. */
  | { t: "state"; view: RoomView; events: TimedEvent[]; applyAt: number }
  | { t: "soundcheck"; at: number }
  | { t: "tune"; listener: string; slots: TuningSlot[]; endsAt: number }
  /** `shift` is null when this phone could not be compared; `fault` is set if it was the reason. */
  | {
      t: "tuned";
      shift: number | null;
      fault: TuningFault | null;
      faults: { name: string; fault: TuningFault }[];
      /** Names only, for tabs that still run the previous client after a deploy. */
      missed: string[];
    }
  | { t: "denied"; reason: Denial };

/** Head start that lets every phone hear about an event before it plays. */
export const LEAD_MS = 280;

/** How long each event holds the stage before the next one starts. */
const EVENT_MS: Record<GameEvent["type"], number> = {
  deal: 1700,
  draw: 120,
  riichi: 1500,
  discard: 300,
  call: 800,
  kan: 900,
  north: 650,
  dora: 700,
  win: 1400,
  value: 2200,
  drawn: 1700,
  over: 900,
};
/** A limit hand may come once in years. */
const YAKUMAN_MS = 4200;

export const holdOf = (event: GameEvent): number =>
  event.type === "value" && event.grade === "yakuman" ? YAKUMAN_MS : EVENT_MS[event.type];
