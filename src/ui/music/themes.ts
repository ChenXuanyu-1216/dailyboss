import { fightKind, HARD_VARIANTS } from '../../game/fightCatalog';

/**
 * Battle themes as data (docs/superpowers/specs/2026-12-10-battle-music-design.md). Each machine has
 * an 8-bar loop in five layers; `sequence.ts` turns a layer into timed notes and `render.ts` turns
 * those into a seamless audio loop. No audio files: every note here is synthesised.
 */

export type ThemeId = 'printer' | 'vending';
export type Layer = 'drums' | 'bass' | 'chords' | 'lead' | 'extra';
export const LAYERS: readonly Layer[] = ['drums', 'bass', 'chords', 'lead', 'extra'];

export type Voice = 'kick' | 'snare' | 'hat' | 'bass' | 'pad' | 'square' | 'triangle' | 'blip';

/** One note or hit. `at` and `dur` are in beats; `pitch` is a MIDI note (drums ignore it). */
export interface Note {
  at: number;
  dur: number;
  voice: Voice;
  pitch: number;
  vel: number;
}

export interface Theme {
  id: ThemeId;
  bpm: number;
  bars: 8;
  beatsPerBar: 4;
  layers: Record<Layer, readonly Note[]>;
}

// ---------------------------------------------------------------------------
// Little composition helpers (16 steps per bar, a step is a sixteenth note)
// ---------------------------------------------------------------------------

const STEP = 0.25;
const BARS = 8;
const STEPS_PER_BAR = 16;

const NAMES: Record<string, number> = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
/** 'D2' → 38, 'A#4' → 70. */
function midi(name: string): number {
  const m = /^([A-G]#?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`bad note ${name}`);
  return NAMES[m[1]!]! + (Number(m[2]) + 1) * 12;
}

/**
 * A drum line from one-bar patterns: 'x' a full hit, 'o' a soft one, '.' a rest. `bars` lists the
 * pattern for each of the 8 bars (shorter lists repeat).
 */
function hits(voice: Voice, bars: readonly string[], dur = STEP): Note[] {
  const out: Note[] = [];
  for (let b = 0; b < BARS; b++) {
    const p = bars[b % bars.length]!;
    for (let i = 0; i < STEPS_PER_BAR; i++) {
      const c = p[i];
      if (c === 'x' || c === 'o') out.push({ at: (b * STEPS_PER_BAR + i) * STEP, dur, voice, pitch: 0, vel: c === 'x' ? 1 : 0.5 });
    }
  }
  return out;
}

/** A chord: root, third, fifth as MIDI notes. */
type Chord = readonly [number, number, number];
const chord = (root: string, third: string, fifth: string): Chord => [midi(root), midi(third), midi(fifth)];

/** Chord tones by name: 'r' root, '3', '5', '8' octave, '10' the third an octave up, '5-' fifth below. */
function tone(c: Chord, t: string): number {
  switch (t) {
    case 'r':
      return c[0];
    case '3':
      return c[1];
    case '5':
      return c[2];
    case '8':
      return c[0] + 12;
    case '10':
      return c[1] + 12;
    case '5-':
      return c[2] - 12;
    default:
      throw new Error(`bad tone ${t}`);
  }
}

/** A motif over 2 bars: [step, length in steps, chord tone], repeated on each chord, transposed by `oct`. */
type Motif = readonly (readonly [number, number, string])[];
function motifLine(voice: Voice, chords: readonly Chord[], motifs: readonly Motif[], oct: number, vel: number): Note[] {
  const out: Note[] = [];
  chords.forEach((c, i) => {
    const motif = motifs[i % motifs.length]!;
    for (const [step, len, t] of motif) {
      out.push({ at: (i * 32 + step) * STEP, dur: len * STEP, voice, pitch: tone(c, t) + 12 * oct, vel });
    }
  });
  return out;
}

/** Sustained chords, one per 2 bars. */
function pads(chords: readonly Chord[], oct: number, vel: number): Note[] {
  return chords.flatMap((c, i) => c.map((p) => ({ at: i * 8, dur: 8, voice: 'pad' as const, pitch: p + 12 * oct, vel })));
}

/** A bass figure per 2 bars: [step, length in steps, chord tone], played on each chord's tones. */
function bassLine(chords: readonly Chord[], figure: Motif, oct: number, vel: number): Note[] {
  return motifLine('bass', chords, [figure], oct, vel);
}

/** Arpeggio over each chord: one note every `every` steps cycling through `tones`. */
function arp(voice: Voice, chords: readonly Chord[], tones: readonly string[], every: number, oct: number, vel: number, len = every): Note[] {
  const out: Note[] = [];
  chords.forEach((c, i) => {
    for (let s = 0, k = 0; s < 32; s += every, k++) {
      out.push({ at: (i * 32 + s) * STEP, dur: len * STEP, voice, pitch: tone(c, tones[k % tones.length]!) + 12 * oct, vel });
    }
  });
  return out;
}

// ---------------------------------------------------------------------------
// The printer: mechanical and stuttery, D minor, paper-feed 3-3-2 rhythms
// ---------------------------------------------------------------------------

const PRINTER_CHORDS: readonly Chord[] = [chord('D2', 'F2', 'A2'), chord('A#1', 'D2', 'F2'), chord('C2', 'E2', 'G2'), chord('A1', 'C#2', 'E2')];

const PRINTER: Theme = {
  id: 'printer',
  bpm: 138,
  bars: 8,
  beatsPerBar: 4,
  layers: {
    drums: [
      ...hits('kick', ['x..x..x...x..x..', 'x..x..x...x.x...']),
      // A stuttering ghost note every other bar, and a fill into the loop point.
      ...hits('snare', ['....x.......x...', '....x.......x..o', '....x.......x...', '....x.......x..o', '....x.......x...', '....x.......x..o', '....x.......x...', '....x...x.x.xxxx']),
      ...hits('hat', ['xo.xo.xo.xo.xo.x']),
    ],
    bass: bassLine(PRINTER_CHORDS, [[0, 2, 'r'], [3, 2, 'r'], [6, 2, '8'], [8, 2, 'r'], [11, 2, 'r'], [14, 2, '5'], [16, 2, 'r'], [19, 2, 'r'], [22, 2, '8'], [24, 2, 'r'], [27, 2, '5'], [30, 2, '3']], 1, 0.8),
    chords: pads(PRINTER_CHORDS, 2, 0.32),
    lead: motifLine(
      'square',
      PRINTER_CHORDS,
      [
        [[0, 2, 'r'], [3, 2, '3'], [6, 2, '5'], [8, 4, '8'], [12, 2, '5'], [14, 2, '3'], [16, 6, 'r'], [22, 2, '5-'], [24, 4, '3'], [28, 4, 'r']],
        [[0, 2, '5'], [3, 2, '3'], [6, 2, 'r'], [8, 2, '3'], [10, 2, '5'], [12, 4, '8'], [16, 3, '10'], [19, 3, '8'], [22, 2, '5'], [24, 8, '8']],
      ],
      3,
      0.5,
    ),
    extra: arp('blip', PRINTER_CHORDS, ['r', '5', '8', '5', '3', '5', '8', '10'], 1, 4, 0.22, 0.5),
  },
};

// ---------------------------------------------------------------------------
// The vending machine: arcade chiptune, E minor, coin-blip accents
// ---------------------------------------------------------------------------

const VENDING_CHORDS: readonly Chord[] = [chord('E2', 'G2', 'B2'), chord('C2', 'E2', 'G2'), chord('G2', 'B2', 'D3'), chord('D2', 'F#2', 'A2')];

const VENDING: Theme = {
  id: 'vending',
  bpm: 150,
  bars: 8,
  beatsPerBar: 4,
  layers: {
    drums: [
      ...hits('kick', ['x.....x.x.......', 'x.....x.x.....x.']),
      ...hits('snare', ['....x.......x...', '....x.......x...', '....x.......x...', '....x.......xoxo']),
      ...hits('hat', ['x.x.x.x.x.x.x.xo']),
    ],
    bass: bassLine(
      VENDING_CHORDS,
      [[0, 2, 'r'], [2, 2, '8'], [4, 2, 'r'], [6, 2, '8'], [8, 2, 'r'], [10, 2, '8'], [12, 2, '5'], [14, 2, '8'], [16, 2, 'r'], [18, 2, '8'], [20, 2, 'r'], [22, 2, '8'], [24, 2, '5'], [26, 2, '8'], [28, 2, '3'], [30, 2, '5']],
      1,
      0.75,
    ),
    chords: arp('triangle', VENDING_CHORDS, ['r', '3', '5', '8'], 2, 2, 0.3),
    lead: motifLine(
      'square',
      VENDING_CHORDS,
      [
        [[0, 3, '5'], [3, 1, '8'], [4, 2, '5'], [6, 2, '3'], [8, 4, 'r'], [12, 4, '3'], [16, 2, '5'], [18, 2, '8'], [20, 4, '10'], [24, 8, '8']],
        [[0, 2, '8'], [2, 2, '5'], [4, 2, '3'], [6, 2, '5'], [8, 6, '8'], [14, 2, '10'], [16, 4, '8'], [20, 2, '5'], [22, 2, '3'], [24, 8, 'r']],
      ],
      3,
      0.5,
    ),
    // Coin blips: a quick high pair on the offbeats of every second bar.
    extra: Array.from({ length: 4 }, (_, i) => [
      { at: (i * 32 + 22) * STEP, dur: STEP, voice: 'blip' as const, pitch: midi('B6'), vel: 0.35 },
      { at: (i * 32 + 23) * STEP, dur: STEP * 2, voice: 'blip' as const, pitch: midi('E7'), vel: 0.35 },
      { at: (i * 32 + 30) * STEP, dur: STEP, voice: 'blip' as const, pitch: midi('B6'), vel: 0.25 },
    ]).flat(),
  },
};

export const THEMES: Record<ThemeId, Theme> = { printer: PRINTER, vending: VENDING };

/** The lane fights are the printer's, the arena fights the vending machine's. */
export function themeFor(fightId: string): ThemeId {
  return fightKind(fightId) === 'lane' ? 'printer' : 'vending';
}

/** Whether the fight is a boss's hard version (hard mode plays the theme a little faster). */
export function isHardFight(fightId: string): boolean {
  return Object.values(HARD_VARIANTS).includes(fightId);
}

export function tempoFor(theme: Theme, hard: boolean): number {
  return theme.bpm * (hard ? 1.08 : 1);
}
