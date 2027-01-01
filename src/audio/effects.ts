import type { GameEvent, Grade } from "../game/engine.ts";
import { chirp } from "./chirp.ts";
import type { Audio } from "./engine.ts";
import { hiss, midiToHz, tone } from "./synth.ts";

/** Which phone this is, so a run of notes can travel around the table. */
export interface Position {
  index: number;
  size: number;
  /** The event is this player's own doing. */
  own: boolean;
}

function bell(audio: Audio, out: AudioNode, midi: number, at: number, gain: number, length = 0.6) {
  const hz = midiToHz(midi);
  tone(audio, out, { type: "triangle", from: hz, at, length, gain });
  tone(audio, out, { from: hz * 2.76, at, length: length * 0.5, gain: gain * 0.35 });
}

function boom(audio: Audio, at: number, gain: number) {
  tone(audio, audio.se, { from: 210, to: 32, at, length: 0.9, gain });
  tone(audio, audio.hall, { type: "sawtooth", from: 95, to: 40, at, length: 0.5, gain: gain * 0.5, cutoff: 600 });
  hiss(audio, audio.hall, { at, length: 0.5, gain: gain * 0.6, filter: "lowpass", from: 3500, to: 150 });
}

function slash(audio: Audio, at: number, gain: number) {
  hiss(audio, audio.se, { at, length: 0.26, gain, filter: "bandpass", from: 900, to: 9000, q: 1.6, attack: 0.05 });
  for (const hz of [3140, 4480, 6210])
    tone(audio, audio.hall, { type: "triangle", from: hz, at: at + 0.12, length: 0.7, gain: gain * 0.14 });
}

/** Brass-ish chord stab. */
function stab(audio: Audio, notes: number[], at: number, length: number, gain: number) {
  for (const note of notes)
    for (const detune of [-9, 9])
      tone(audio, audio.hall, {
        type: "sawtooth",
        from: midiToHz(note),
        at,
        length,
        gain: gain / notes.length,
        attack: 0.015,
        cutoff: 3200,
        detune,
      });
}

/**
 * Plays notes one by one around the table: each phone is loud on its own turn
 * and faint on the others, so the run seems to move through the room.
 */
function travel(audio: Audio, notes: number[], at: number, gap: number, position: Position) {
  notes.forEach((note, i) => {
    const mine = position.size < 2 || i % position.size === position.index;
    bell(audio, mine ? audio.se : audio.hall, note, at + i * gap, mine ? 0.42 : 0.05);
  });
}

/** A tile put down hard on a wooden table. */
function clack(audio: Audio, at: number, gain: number) {
  hiss(audio, audio.se, { at, length: 0.025, gain: gain * 0.9, filter: "bandpass", from: 3800, q: 0.9 });
  tone(audio, audio.se, { type: "triangle", from: 1900, to: 900, at, length: 0.05, gain: gain * 0.5 });
  tone(audio, audio.se, { from: 260, to: 120, at, length: 0.09, gain: gain * 0.7 });
}

/** A struck gong, out of tune with itself. */
function gong(audio: Audio, at: number, gain: number) {
  for (const [hz, share] of [[98, 1], [147, 0.6], [233, 0.5], [311, 0.35], [523, 0.2]])
    tone(audio, audio.hall, { from: hz, to: hz * 0.985, at, length: 2.6, gain: gain * share, attack: 0.01 });
  hiss(audio, audio.hall, { at, length: 1.2, gain: gain * 0.25, filter: "bandpass", from: 2400, to: 500 });
}

const FANFARES: Record<Grade, number[][]> = {
  plain: [[62, 66, 69, 74]],
  mangan: [[62, 66, 69], [67, 71, 74, 79]],
  haneman: [[62, 66, 69], [64, 69, 73], [66, 69, 74, 78, 81]],
  baiman: [[62, 65, 69], [65, 69, 72], [67, 72, 76], [69, 74, 78, 81, 86]],
  yakuman: [[50, 57, 62], [53, 60, 65], [55, 62, 67], [58, 65, 70], [60, 67, 72], [62, 66, 69, 74, 78, 81, 86]],
};

/** `at` is context time. */
export function playEffect(audio: Audio, event: GameEvent, at: number, position: Position) {
  const { se, hall } = audio;
  switch (event.type) {
    case "deal":
      gong(audio, at, 0.28);
      // Tiles being stacked, all over the room.
      for (let i = 0; i < 16; i++) {
        const mine = position.size < 2 || i % position.size === position.index;
        clack(audio, at + 0.35 + i * 0.07, mine ? 0.4 : 0.05);
      }
      break;
    case "draw":
      hiss(audio, se, { at, length: 0.05, gain: position.own ? 0.2 : 0.05, filter: "bandpass", from: 1500, to: 2600, q: 0.8 });
      break;
    case "discard":
      // Loudest from the phone of whoever threw it.
      clack(audio, at, event.riichi ? 1 : position.own ? 0.8 : 0.35);
      if (event.riichi) {
        // The stick rolling out.
        for (let i = 0; i < 5; i++) bell(audio, hall, 86 + i * 2, at + 0.12 + i * 0.05, 0.14, 0.3);
        boom(audio, at, 0.5);
      }
      break;
    case "riichi":
      slash(audio, at, 1);
      slash(audio, at + 0.12, 0.7);
      boom(audio, at + 0.2, 1);
      stab(audio, [50, 57, 62, 65], at + 0.2, 0.25, 1);
      stab(audio, [57, 62, 65, 69, 74], at + 0.48, 1, 1.4);
      if (event.double) gong(audio, at + 0.48, 0.3);
      break;
    case "call":
      clack(audio, at, 0.8);
      clack(audio, at + 0.09, 0.8);
      if (event.kind === "kan") boom(audio, at + 0.09, 0.7);
      stab(audio, event.kind === "chi" ? [69, 74] : [62, 69, 74], at + 0.05, 0.3, 0.6);
      break;
    case "kan":
      for (let i = 0; i < 4; i++) clack(audio, at + i * 0.08, 0.8);
      boom(audio, at + 0.3, 0.9);
      stab(audio, [50, 57, 62, 69], at + 0.3, 0.6, 1);
      break;
    case "north":
      clack(audio, at, 0.7);
      travel(audio, [74, 79, 81], at + 0.08, 0.08, position);
      break;
    case "dora":
      travel(audio, [74, 78, 81, 86, 90], at, 0.07, position);
      break;
    case "win":
      clack(audio, at, 1);
      slash(audio, at + 0.03, 1);
      boom(audio, at + 0.12, 1);
      if (event.from === null) {
        stab(audio, [62, 66, 69, 74], at + 0.12, 0.9, 1.3);
        travel(audio, [74, 78, 81, 86, 90, 93], at + 0.25, 0.08, position);
      } else {
        stab(audio, [50, 56, 62, 65], at + 0.12, 0.9, 1.4);
        slash(audio, at + 0.24, 0.8);
      }
      if (event.ippatsu) {
        for (let i = 0; i < 10; i++) bell(audio, se, 86 + (i % 5) * 2, at + 0.4 + i * 0.06, 0.24, 0.3);
        gong(audio, at + 0.4, 0.35);
      }
      break;
    case "value": {
      const chords = FANFARES[event.grade];
      const gap = event.grade === "yakuman" ? 0.34 : 0.2;
      chords.forEach((notes, i) => {
        const final = i === chords.length - 1;
        stab(audio, notes, at + i * gap, final ? 1.5 : gap, final ? 1.3 : 0.9);
        if (event.grade !== "plain") boom(audio, at + i * gap, final ? 1 : 0.5);
      });
      const end = at + chords.length * gap;
      travel(audio, [74, 78, 81, 86, 90, 93, 98], end, 0.07, position);
      if (event.grade === "yakuman") {
        gong(audio, at, 0.4);
        gong(audio, end, 0.5);
        for (let i = 0; i < 24; i++) bell(audio, hall, 74 + [0, 4, 7, 12, 16][i % 5], end + 0.5 + i * 0.07, 0.14, 0.4);
      }
      break;
    }
    case "drawn":
      gong(audio, at, 0.3);
      [69, 65, 64, 62].forEach((note, i) => bell(audio, hall, note, at + 0.2 + i * 0.2, 0.3, 0.8));
      break;
    case "over":
      stab(audio, [62, 66, 69, 74], at, 0.25, 0.8);
      stab(audio, [67, 71, 74, 79], at + 0.22, 0.25, 0.8);
      stab(audio, [69, 73, 76, 81], at + 0.44, 1.2, 1.2);
      break;
  }
}

/** Only on the phone whose turn it is. */
export function playMyTurn(audio: Audio) {
  const at = audio.ctx.currentTime + 0.01;
  bell(audio, audio.se, 81, at, 0.35, 0.35);
  bell(audio, audio.se, 88, at + 0.09, 0.35, 0.5);
}

export function playTap(audio: Audio) {
  tone(audio, audio.se, { type: "triangle", from: 900, to: 1500, at: audio.ctx.currentTime, length: 0.045, gain: 0.16 });
}

/** Skips the volume setting: a muted phone still has to be heard once. */
export function playChirp({ ctx }: Audio, at: number) {
  const wave = chirp(ctx.sampleRate);
  const buffer = ctx.createBuffer(1, wave.length, ctx.sampleRate);
  buffer.copyToChannel(wave, 0);
  const source = new AudioBufferSourceNode(ctx, { buffer });
  source.connect(new GainNode(ctx, { gain: 0.8 })).connect(ctx.destination);
  source.start(at);
}

/** Four clicks everyone should hear as one. */
export function playSoundcheck(audio: Audio, at: number) {
  for (let i = 0; i < 4; i++) {
    hiss(audio, audio.se, { at: at + i * 0.5, length: 0.02, gain: 0.7, filter: "highpass", from: 2500 });
    tone(audio, audio.se, { type: "square", from: i === 3 ? 1760 : 880, at: at + i * 0.5, length: 0.05, gain: 0.3 });
  }
}
