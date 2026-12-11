import type { Layer, Theme, Voice } from './themes';

/** Where the fight is: which layers of the theme should be heard. */
export interface Situation {
  boss: boolean;
  /** The boss's current stage (0-based); ignored for warm-ups. */
  stage: number;
  finalStage: boolean;
}

/**
 * Warm-ups: drums and bass. The boss adds chords, its second stage the lead, and its final stage
 * the extra layer.
 */
export function layersFor(s: Situation): readonly Layer[] {
  if (!s.boss) return ['drums', 'bass'];
  const out: Layer[] = ['drums', 'bass', 'chords'];
  if (s.stage >= 1 || s.finalStage) out.push('lead');
  if (s.finalStage) out.push('extra');
  return out;
}

/** Length of the loop in seconds. */
export function loopSeconds(bpm: number, bars = 8, beatsPerBar = 4): number {
  return (bars * beatsPerBar * 60) / bpm;
}

export interface TimedNote {
  time: number;
  dur: number;
  voice: Voice;
  /** Hz (0 for drums). */
  freq: number;
  vel: number;
}

const midiToHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** One layer of a theme as notes in seconds at `bpm`, sorted by time. */
export function notesFor(theme: Theme, layer: Layer, bpm: number): TimedNote[] {
  const beat = 60 / bpm;
  return theme.layers[layer]
    .map((n) => ({ time: n.at * beat, dur: n.dur * beat, voice: n.voice, freq: n.pitch > 0 ? midiToHz(n.pitch) : 0, vel: n.vel }))
    .sort((a, b) => a.time - b.time);
}
