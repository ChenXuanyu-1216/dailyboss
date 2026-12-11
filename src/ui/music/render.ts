import { loopSeconds, notesFor, type TimedNote } from './sequence';
import type { Layer, Theme } from './themes';

/**
 * Renders one layer of a theme into a seamless loop, off the main audio graph: an
 * OfflineAudioContext synthesises the notes, then the tail that rings past the loop's end is
 * folded back onto its start, so the loop point never clicks or cuts a note short.
 */

/** Seconds rendered past the loop's end, for release tails; folded back onto the start. */
const TAIL = 1.5;

export async function renderLayer(theme: Theme, layer: Layer, bpm: number, sampleRate: number): Promise<AudioBuffer> {
  const loop = loopSeconds(bpm, theme.bars, theme.beatsPerBar);
  const frames = Math.round(loop * sampleRate);
  const tailFrames = Math.round(TAIL * sampleRate);
  // Mono: no voice is panned, and a stereo copy would double the memory each loop takes.
  const off = new OfflineAudioContext(1, frames + tailFrames, sampleRate);
  const noise = makeNoise(off);
  for (const n of notesFor(theme, layer, bpm)) voice(off, noise, n);
  const rendered = await off.startRendering();

  // Fold the tail onto the start, into a buffer exactly one loop long.
  const out = new AudioBuffer({ length: frames, numberOfChannels: 1, sampleRate });
  for (let ch = 0; ch < 1; ch++) {
    const src = rendered.getChannelData(ch);
    const dst = out.getChannelData(ch);
    dst.set(src.subarray(0, frames));
    for (let i = 0; i < tailFrames; i++) dst[i % frames]! += src[frames + i]!;
  }
  return out;
}

function makeNoise(ctx: BaseAudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 0.5);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  // A fixed generator, so the same theme always renders the same way.
  let x = 0x2545f491;
  for (let i = 0; i < len; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    data[i] = ((x >>> 0) / 0xffffffff) * 2 - 1;
  }
  return buf;
}

/** An envelope: quick attack to `peak`, hold for `hold`, exponential release over `release`. */
function env(g: GainNode, t: number, peak: number, attack: number, hold: number, release: number): number {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.setValueAtTime(Math.max(0.0002, peak), t + attack + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
  return t + attack + hold + release + 0.02;
}

function noiseHit(ctx: BaseAudioContext, noise: AudioBuffer, t: number, type: BiquadFilterType, freq: number, peak: number, decay: number): void {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  const g = ctx.createGain();
  const end = env(g, t, peak, 0.002, 0, decay);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(t);
  src.stop(end);
}

function osc(ctx: BaseAudioContext, type: OscillatorType, freq: number, t: number, detune = 0): OscillatorNode {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.detune.value = detune;
  return o;
}

/** One note through its synth voice. Levels are relative; the player's bus sets the overall volume. */
function voice(ctx: BaseAudioContext, noise: AudioBuffer, n: TimedNote): void {
  const t = n.time;
  const v = n.vel;
  switch (n.voice) {
    case 'kick': {
      const o = osc(ctx, 'sine', 150, t);
      o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
      const g = ctx.createGain();
      const end = env(g, t, 0.9 * v, 0.002, 0.02, 0.25);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(end);
      break;
    }
    case 'snare': {
      noiseHit(ctx, noise, t, 'bandpass', 1800, 0.45 * v, 0.14);
      const o = osc(ctx, 'triangle', 190, t);
      const g = ctx.createGain();
      const end = env(g, t, 0.25 * v, 0.002, 0, 0.08);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(end);
      break;
    }
    case 'hat':
      noiseHit(ctx, noise, t, 'highpass', 7000, 0.18 * v, Math.min(0.05, n.dur));
      break;
    case 'bass': {
      const o = osc(ctx, 'sawtooth', n.freq, t);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = 4;
      f.frequency.setValueAtTime(900, t);
      f.frequency.exponentialRampToValueAtTime(220, t + Math.max(0.05, n.dur));
      const g = ctx.createGain();
      const end = env(g, t, 0.35 * v, 0.005, Math.max(0, n.dur - 0.06), 0.06);
      o.connect(f).connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(end);
      break;
    }
    case 'pad': {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1400;
      const g = ctx.createGain();
      const end = env(g, t, 0.09 * v, 0.25, Math.max(0, n.dur - 0.5), 0.4);
      f.connect(g).connect(ctx.destination);
      for (const d of [-7, 7]) {
        const o = osc(ctx, 'sawtooth', n.freq, t, d);
        o.connect(f);
        o.start(t);
        o.stop(end);
      }
      break;
    }
    case 'square':
    case 'triangle': {
      const o = osc(ctx, n.voice, n.freq, t);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = n.voice === 'square' ? 3200 : 5000;
      const g = ctx.createGain();
      const peak = (n.voice === 'square' ? 0.16 : 0.3) * v;
      const end = env(g, t, peak, 0.006, Math.max(0, n.dur * 0.8 - 0.006), 0.08);
      o.connect(f).connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(end);
      break;
    }
    case 'blip': {
      // A coin-like blip: the pitch jumps up a fourth after a moment.
      const o = osc(ctx, 'square', n.freq, t);
      o.frequency.setValueAtTime(n.freq * 1.335, t + Math.min(0.04, n.dur / 2));
      const g = ctx.createGain();
      const end = env(g, t, 0.12 * v, 0.002, Math.max(0, n.dur - 0.03), 0.05);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(end);
      break;
    }
  }
}
