import type { Track } from "../game/protocol.ts";

/** Order matters: with fewer phones than parts, neighbours share a phone. */
export const PARTS = ["lead", "drums", "chords", "bass", "arp"] as const;
export type Part = (typeof PARTS)[number];

export type Voice =
  | { drum: "kick" | "snare" | "hat" | "open" | "crash" | "taiko" }
  | { midi: number; steps: number };

export interface Song {
  /** Length of a sixteenth note. */
  stepMs: number;
  /** Loop length in sixteenths. */
  steps: number;
  parts: Record<Part, Voice[][]>;
  /** Harsher lead and bass. */
  heavy: boolean;
}

const NOTES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function midi(name: string): number {
  const [, letter, accidental, octave] = /^([A-G])([#b]?)(\d)$/.exec(name)!;
  const shift = accidental === "#" ? 1 : accidental === "b" ? -1 : 0;
  return NOTES[letter] + shift + (Number(octave) + 1) * 12;
}

/** "A4:3 -:2 C5:3" — note names with lengths in sixteenths, "-" rests. */
function melody(steps: number, score: string): Voice[][] {
  const out: Voice[][] = Array.from({ length: steps }, () => []);
  let at = 0;
  for (const token of score.trim().split(/\s+/)) {
    const [name, length] = token.split(":");
    if (name !== "-") out[at % steps].push({ midi: midi(name), steps: Number(length) });
    at += Number(length);
  }
  if (at !== steps) throw new Error(`melody is ${at} steps, expected ${steps}`);
  return out;
}

/** Bars of sixteen characters: k kick, s snare, h hat, o open hat, c crash, t taiko. */
function drums(bars: string[][]): Voice[][] {
  const kinds = { k: "kick", s: "snare", h: "hat", o: "open", c: "crash", t: "taiko" } as const;
  return bars.flatMap((lines) =>
    Array.from({ length: 16 }, (_, i) =>
      lines.flatMap((line): Voice[] => {
        const kind = kinds[line[i] as keyof typeof kinds];
        return kind ? [{ drum: kind }] : [];
      }),
    ),
  );
}

/** One entry per bar, root first. */
type Chord = [root: string, ...rest: string[]];

const perBar = (chords: Chord[], bar: (notes: number[], step: number) => Voice[]) =>
  chords.flatMap((chord) => {
    const notes = chord.map(midi);
    return Array.from({ length: 16 }, (_, step) => bar(notes, step));
  });

const Dm: Chord = ["D3", "F3", "A3", "C4"];
const D: Chord = ["D3", "F#3", "A3", "E4"];
const F: Chord = ["F3", "A3", "C4", "E4"];
const Gm: Chord = ["G3", "Bb3", "D4", "F4"];
const G: Chord = ["G3", "B3", "D4", "E4"];
const A7: Chord = ["A3", "C#4", "E4", "G4"];
const Am: Chord = ["A3", "C4", "E4", "G4"];
const Bb: Chord = ["Bb3", "D4", "F4", "A4"];
const Bm: Chord = ["B3", "D4", "F#4", "A4"];
const C: Chord = ["C3", "E3", "G3", "Bb3"];

/* A hand can take minutes, so the table music keeps its voice down. */
const battleChords = [Dm, Bb, F, C, Dm, Gm, A7, A7, Bb, C, Am, Dm, Gm, Dm, A7, A7];
const stroll = ["h...h.h.h...h.h.", "k......k..k.....", "....s.......s...", "t.............t."];
const strollFill = ["h...h.h.........", "k......k..k.k...", "....s.......s.ss", "t.......t.t.t.t."];

const battle: Song = {
  stepMs: 60_000 / 116 / 4,
  steps: 256,
  heavy: false,
  parts: {
    lead: melody(
      256,
      `D5:6 E5:2 F5:4 A5:4          Bb5:6 A5:2 F5:8
       A5:4 C6:4 A5:2 F5:6          G5:6 E5:2 C5:4 -:4
       D5:4 F5:4 A5:4 D6:4          Bb5:4 D6:4 Bb5:2 G5:6
       A5:6 C#6:2 E6:8              A5:8 -:8
       D6:6 C6:2 Bb5:8              C6:6 Bb5:2 G5:8
       A5:4 C6:4 E6:4 C6:4          D6:10 -:6
       Bb5:4 A5:2 G5:2 D5:8         F5:4 A5:4 D6:4 A5:4
       E5:4 G5:4 C#6:4 E6:4         D6:4 C#6:4 A5:4 -:4`,
    ),
    drums: drums([
      stroll, stroll, stroll, stroll, stroll, stroll, stroll, strollFill,
      stroll, stroll, stroll, stroll, stroll, stroll, stroll, strollFill,
    ]),
    chords: perBar(battleChords, (notes, step) =>
      [0, 7, 10].includes(step) ? notes.map((n) => ({ midi: n + 12, steps: step === 0 ? 5 : 2 })) : [],
    ),
    bass: perBar(battleChords, ([root], step) => {
      const jump = { 0: -12, 7: -12, 10: -5, 12: 0 }[step];
      return jump === undefined ? [] : [{ midi: root + jump, steps: step === 0 ? 6 : 2 }];
    }),
    // A koto wandering up and down the chord.
    arp: perBar(battleChords, (notes, step) =>
      step % 2 ? [] : [{ midi: notes[[0, 2, 3, 1, 2, 3, 1, 2][step >> 1]] + 12, steps: 2 }],
    ),
  },
};

/* Somebody has declared riichi. */
const pinchChords = [Dm, Dm, Bb, C, Dm, F, Gm, A7];
const pinchBeat = ["ohohohohohohohoh", "k...k...k...k...", "....s..s....s..s", "t..t..t.t..t..t."];

const pinch: Song = {
  stepMs: 60_000 / 162 / 4,
  steps: 128,
  heavy: true,
  parts: {
    lead: melody(
      128,
      `D5:2 D5:2 F5:2 D5:2 A5:4 G5:4    F5:2 F5:2 G5:2 F5:2 D5:8
       Bb5:4 A5:4 F5:4 D5:4            E5:4 G5:4 C6:6 -:2
       D5:2 D5:2 F5:2 D5:2 A5:4 C6:4    C6:2 A5:2 F5:2 A5:2 C6:8
       Bb5:4 D6:4 Bb5:4 G5:4           C#6:4 E6:4 A5:2 A5:2 C#6:2 E6:2`,
    ),
    drums: drums([
      ["c.h.h.h.h.h.h.h.", ...pinchBeat.slice(1)], pinchBeat, pinchBeat, pinchBeat,
      pinchBeat, pinchBeat, pinchBeat,
      ["o.h.o.h.........", "k...k...k.k.k.k.", "....s...ssssssss", "t..t..t.t.t.t.t."],
    ]),
    chords: perBar(pinchChords, (notes, step) =>
      step % 8 === 0 ? notes.map((n) => ({ midi: n, steps: 7 })) : [],
    ),
    bass: perBar(pinchChords, ([root], step) => [
      { midi: root - (step % 8 === 6 ? 12 : 24), steps: 1 },
    ]),
    arp: perBar(pinchChords, (notes, step) => [
      { midi: notes[3 - (step % 4)] + (step % 8 < 4 ? 12 : 24), steps: 1 },
    ]),
  },
};

const lobbyChords = [D, Bm, G, A7, D, Bm, G, D];
const lobbyBeat = ["..h...h...h...h.", "k.........k.....", "....s.......s..."];

const lobby: Song = {
  stepMs: 60_000 / 100 / 4,
  steps: 128,
  heavy: false,
  parts: {
    lead: melody(
      128,
      `D5:4 E5:2 F#5:4 A5:6     B5:4 A5:4 F#5:8
       E5:3 F#5:3 A5:2 B5:8     A5:12 -:4
       D6:4 B5:2 A5:4 F#5:6     B5:4 A5:2 F#5:2 E5:8
       D5:4 E5:4 F#5:4 E5:4     D5:10 -:6`,
    ),
    drums: drums(Array.from({ length: 8 }, () => lobbyBeat)),
    chords: perBar(lobbyChords, (notes, step) =>
      [0, 6, 10].includes(step) ? notes.map((n) => ({ midi: n + 12, steps: 3 })) : [],
    ),
    bass: perBar(lobbyChords, ([root], step) =>
      step === 0 || step === 10
        ? [{ midi: root - 12, steps: 5 }]
        : step === 6
          ? [{ midi: root - 5, steps: 3 }]
          : [],
    ),
    arp: perBar(lobbyChords, (notes, step) =>
      step % 2 ? [{ midi: notes[(step >> 1) % 4] + 24, steps: 1 }] : [],
    ),
  },
};

const resultChords = [G, A7, D, Bm, G, A7, D, D];
const parade = ["h.h.h.h.h.h.h.h.", "k...k...k...k...", "....s.......s..."];

const result: Song = {
  stepMs: 60_000 / 132 / 4,
  steps: 128,
  heavy: false,
  parts: {
    lead: melody(
      128,
      `B4:4 D5:4 G5:6 F#5:2     E5:4 A5:4 C#6:6 -:2
       D6:4 A5:4 F#5:4 A5:4     B5:6 F#5:2 D5:8
       B5:4 A5:4 G5:4 D5:4      C#6:4 B5:4 A5:4 E5:4
       D6:3 D6:3 D6:2 A5:4 F#5:4   D6:12 -:4`,
    ),
    drums: drums([
      ["c.h.h.h.h.h.h.h.", ...parade.slice(1)], parade, parade, parade, parade, parade, parade,
      ["h.h.h.h.h.......", "k...k...k...k...", "....s...s.sss.ss"],
    ]),
    chords: perBar(resultChords, (notes, step) =>
      step % 4 === 2 ? notes.map((n) => ({ midi: n + 12, steps: 2 })) : [],
    ),
    bass: perBar(resultChords, ([root], step) =>
      step % 4 === 0 ? [{ midi: root - (step % 8 ? 12 : 24), steps: 3 }] : [],
    ),
    arp: perBar(resultChords, (notes, step) => [{ midi: notes[step % 4] + 24, steps: 1 }]),
  },
};

export const SONGS: Record<Track, Song> = { lobby, battle, pinch, result };
