import { type CSSProperties, useEffect, useState } from "react";
import type { ClaimView, ClientMessage, RoomView, SeatView, TableView } from "../game/protocol.ts";
import { countKinds, shantenOf, waitsOf } from "../game/shape.ts";
import { doraOf, EAST, kindName, kindOf, type Tile } from "../game/tiles.ts";
import { evaluate, isConcealed } from "../game/yaku.ts";
import type { RoomClient, Snapshot } from "../net/roomClient.ts";
import { usePrefs } from "../prefs.ts";
import { Board } from "./Board.tsx";
import { Hand } from "./Hand.tsx";
import { OutcomeSheet } from "./Outcome.tsx";
import { TileFace } from "./Tile.tsx";

export function Table({ client, snapshot }: { client: RoomClient; snapshot: Snapshot }) {
  const { assist } = usePrefs();
  const [chosen, setPicked] = useState<Tile | null>(null);
  const [declaring, setDeclaring] = useState(false);
  const { view, busy } = snapshot;
  const table = view?.table;
  if (!view || !table) return null;

  const { hand, drawn, options, claim } = table;
  const held = drawn === null ? hand : [...hand, drawn];
  const picked = chosen !== null && held.includes(chosen) ? chosen : null;
  const acting = !busy && options !== null;
  const me = table.seats.find((s) => s.id === view.you);
  const canDeclare = acting && options.riichi.length > 0;
  if (declaring && !canDeclare) setDeclaring(false);

  const usable = acting
    ? new Set(
        me?.riichi ? [drawn!] : declaring ? options.riichi : held.filter((t) => !options.barred.includes(kindOf(t))),
      )
    : null;

  const send = (message: ClientMessage) => {
    client.send(message);
    setPicked(null);
    setDeclaring(false);
  };
  const tap = (tile: Tile) => {
    if (!usable?.has(tile)) return setPicked(picked === tile ? null : tile);
    if (picked !== tile) return setPicked(tile);
    send({ t: "discard", tile, riichi: declaring });
  };
  const dora = assist ? table.indicators.map((t) => doraOf(t, table.seats.length)) : [];
  const deal = `${view.round}:${table.wind}:${table.dealer}:${table.honba}`;

  return (
    <div className="table" data-finished={table.outcome !== null}>
      <Board view={view} table={table} spotlight={picked === null ? null : kindOf(picked)} />
      <section className="mine" data-active={!busy && (acting || claim !== null)}>
        {table.deadline !== null && !busy && (
          <Fuse key={table.deadline} ms={table.deadline - client.clock.now()} />
        )}
        {assist && me && <Hint view={view} table={table} me={me} held={held} picked={picked} />}
        <div className="actions">
          {claim && !busy ? (
            <Claims key={claim.tile} claim={claim} onSend={send} />
          ) : acting && declaring ? (
            <>
              <p className="prompt">リーチ! 光っている牌を捨てよう</p>
              <button type="button" className="btn btn-pass" onClick={() => setDeclaring(false)}>
                やめる
              </button>
            </>
          ) : acting ? (
            <Turn table={table} picked={picked !== null && (usable?.has(picked) ?? false)} riichi={me?.riichi ?? false} onDeclare={() => setDeclaring(true)} onSend={send} />
          ) : (
            <Waiting table={table} busy={busy} names={new Map(view.players.map((p) => [p.id, p.name]))} you={view.you} />
          )}
        </div>
        <Hand tiles={hand} drawn={drawn} picked={picked} usable={usable} numbered={assist} dora={dora} deal={deal} onTap={tap} />
        <button
          type="button"
          className="quiet"
          aria-pressed={table.quiet}
          onClick={() => client.send({ t: "quiet", on: !table.quiet })}
        >
          {table.quiet ? "鳴きなし(ロンだけ聞く)" : "鳴きあり"}
        </button>
      </section>
      {table.outcome && !busy && <OutcomeSheet client={client} view={view} table={table} outcome={table.outcome} />}
    </div>
  );
}

function Waiting({
  table,
  busy,
  names,
  you,
}: {
  table: TableView;
  busy: boolean;
  names: Map<string, string>;
  you: string;
}) {
  const [other] = table.waitingFor.filter((id) => id !== you);
  return <p className="prompt prompt-quiet">{other ? `${names.get(other)} の番` : table.waitingFor.length || busy ? "…" : "だれかが考え中…"}</p>;
}

function Turn({
  table: { options, drawn },
  picked,
  riichi,
  onDeclare,
  onSend,
}: {
  table: TableView;
  /** A tile is up and one more tap throws it. */
  picked: boolean;
  riichi: boolean;
  onDeclare: () => void;
  onSend: (message: ClientMessage) => void;
}) {
  if (!options) return null;
  const { tsumo, kans, north, nine } = options;
  const canRiichi = options.riichi.length > 0;
  return (
    <>
      {tsumo && (
        <button type="button" className="btn btn-go btn-win" onClick={() => onSend({ t: "tsumo" })}>
          ツモ!
        </button>
      )}
      {canRiichi && (
        <button type="button" className="btn btn-riichi" onClick={onDeclare}>
          リーチ!
        </button>
      )}
      {kans.map((kind) => (
        <button type="button" key={kind} className="btn" onClick={() => onSend({ t: "kan", kind })}>
          カン {kans.length > 1 && kindName(kind)}
        </button>
      ))}
      {north && (
        <button type="button" className="btn" onClick={() => onSend({ t: "north" })}>
          北を抜く
        </button>
      )}
      {nine && (
        <button type="button" className="btn" onClick={() => onSend({ t: "nine" })}>
          九種九牌
        </button>
      )}
      {riichi ? (
        <button type="button" className="btn btn-pass" onClick={() => onSend({ t: "discard", tile: drawn! })}>
          そのまま捨てる
        </button>
      ) : (
        !tsumo &&
        !canRiichi &&
        !kans.length &&
        !north &&
        !nine && <p className="prompt">{picked ? "もう一度タップで捨てる" : "あなたの番! 1枚捨てよう"}</p>
      )}
    </>
  );
}

function Claims({ claim, onSend }: { claim: ClaimView; onSend: (message: ClientMessage) => void }) {
  const [choosing, setChoosing] = useState<"pon" | "chi" | null>(null);
  const pick = (type: "pon" | "chi") => {
    const [first, ...others] = claim[type];
    if (others.length) setChoosing(type);
    else onSend({ t: "answer", type, tiles: first });
  };
  if (choosing)
    return (
      <>
        {claim[choosing].map((pair) => (
          <button
            type="button"
            key={pair.join()}
            className="btn btn-pair"
            aria-label={pair.map((t) => kindName(kindOf(t))).join("と")}
            onClick={() => onSend({ t: "answer", type: choosing, tiles: pair })}
          >
            {pair.map((tile) => (
              <TileFace key={tile} tile={tile} />
            ))}
          </button>
        ))}
        <button type="button" className="btn btn-pass" onClick={() => setChoosing(null)}>
          戻る
        </button>
      </>
    );
  return (
    <>
      <span className="offered">
        <TileFace tile={claim.tile} />
      </span>
      {claim.ron && (
        <button type="button" className="btn btn-go btn-win" onClick={() => onSend({ t: "answer", type: "ron" })}>
          ロン!
        </button>
      )}
      {claim.pon.length > 0 && (
        <button type="button" className="btn btn-call" onClick={() => pick("pon")}>
          ポン
        </button>
      )}
      {claim.chi.length > 0 && (
        <button type="button" className="btn btn-call" onClick={() => pick("chi")}>
          チー
        </button>
      )}
      {claim.kan && (
        <button type="button" className="btn btn-call" onClick={() => onSend({ t: "answer", type: "kan" })}>
          カン
        </button>
      )}
      <button type="button" className="btn btn-pass" onClick={() => onSend({ t: "answer", type: "pass" })}>
        スルー
      </button>
    </>
  );
}

/** What the hand is waiting for, or would be once the picked tile is gone. */
function Hint({
  view,
  table,
  me,
  held,
  picked,
}: {
  view: RoomView;
  table: TableView;
  me: SeatView;
  held: readonly Tile[];
  picked: Tile | null;
}) {
  const { hand, drawn, seats, indicators } = table;
  const calls = me.melds.length;
  const full = held.length % 3 === 2;
  const gone = full ? (me.riichi ? drawn : picked) : null;
  const rest = gone === null ? hand : held.filter((t) => t !== gone);
  const waits = rest.length % 3 === 1 ? waitsOf(rest, calls, me.melds.flatMap((m) => m.tiles)) : [];
  if (!waits.length) {
    const shanten = shantenOf(countKinds(held), calls);
    return (
      <p className="hint-line">
        {shanten > 0 ? `あと${shanten}枚でテンパイ` : shanten < 0 ? "あがりの形!" : gone === null ? "テンパイ!" : "これを捨てるとテンパイがくずれる"}
      </p>
    );
  }

  const seen = countKinds([
    ...held,
    ...indicators,
    ...seats.flatMap((s) => [
      ...s.norths,
      ...s.melds.flatMap((m) => m.tiles),
      ...s.river.filter((d) => !d.taken).map((d) => d.tile),
    ]),
  ]);
  const spoiled =
    full && !me.riichi
      ? [...me.river.map((d) => d.tile), ...(gone === null ? [] : [gone])].some((t) => waits.includes(kindOf(t)))
      : table.furiten;
  const worthless = waits.every((kind) => {
    const tile = kind * 4 + 1;
    return !evaluate({
      hand: [...rest, tile],
      melds: me.melds,
      tile,
      tsumo: false,
      seatWind: me.wind,
      roundWind: EAST + table.wind,
      riichi: me.riichi ? "riichi" : "none",
      ippatsu: false,
      rinshan: false,
      chankan: false,
      last: false,
      first: false,
      onRiichiTile: false,
      dora: [],
      ura: [],
      norths: 0,
      rules: view.rules,
    });
  });
  return (
    <p className="hint-line">
      <b>{gone !== null && !me.riichi ? "捨てると待ち" : "待ち"}</b>
      {waits.map((kind) => (
        <span key={kind} className="hint-wait">
          <TileFace tile={kind * 4 + 1} />
          <small>{Math.max(0, 4 - seen[kind])}枚</small>
        </span>
      ))}
      {spoiled && <em>フリテン</em>}
      {worthless && <em>{isConcealed(me.melds) ? "役なし(リーチかツモで)" : "役なし"}</em>}
    </p>
  );
}

/** Burns down to the turn limit. */
function Fuse({ ms }: { ms: number }) {
  const [length] = useState(Math.max(0, ms));
  const [urgent, setUrgent] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setUrgent(true), Math.max(0, length - 6000));
    return () => clearTimeout(timer);
  }, [length]);
  return (
    <div className="fuse" data-urgent={urgent} style={{ "--ms": `${length}ms` } as CSSProperties} />
  );
}
