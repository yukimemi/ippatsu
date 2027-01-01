import type { CSSProperties } from "react";
import type { RoomView } from "../game/protocol.ts";
import type { RoomClient } from "../net/roomClient.ts";

/** Tenths to "+12.3". */
const signed = (tenths: number) => `${tenths > 0 ? "+" : tenths < 0 ? "−" : "±"}${(Math.abs(tenths) / 10).toFixed(1)}`;

export function Result({ client, view }: { client: RoomClient; view: RoomView }) {
  const ranked = view.players
    .filter((p) => p.place !== null)
    .sort((a, b) => (a.place ?? 0) - (b.place ?? 0));
  const isHost = view.host === view.you;
  const scoreOf = (id: string) => view.table?.seats.find((s) => s.id === id)?.score ?? 0;
  return (
    <div className="result">
      <h1>第{view.round}戦 終局</h1>
      <ol>
        {ranked.map((p, i) => (
          <li
            key={p.id}
            data-me={p.id === view.you}
            data-first={i === 0}
            // Bottom of the table first, the crown last.
            style={{ "--i": ranked.length - 1 - i } as CSSProperties}
          >
            <span className="result-title">{p.place}位</span>
            <span className="result-face">{p.avatar}</span>
            <span className="result-name">
              {p.name}
              <small>{scoreOf(p.id).toLocaleString()}点</small>
            </span>
            <span className="result-points">
              {signed(p.earned)}
              {view.round > 1 && <small>通算 {signed(p.points)}</small>}
            </span>
          </li>
        ))}
      </ol>
      <div className="dock">
        {isHost ? (
          <>
            <button type="button" className="btn btn-pass" onClick={() => client.send({ t: "lobby" })}>
              ルール変更
            </button>
            <button type="button" className="btn btn-go" onClick={() => client.send({ t: "start" })}>
              もう1戦!
            </button>
          </>
        ) : (
          <p className="prompt">親が次を始めるのを待っています…</p>
        )}
      </div>
    </div>
  );
}
