import { sfx } from '../audio';
import { renderLayer } from './render';
import { layersFor, type Situation } from './sequence';
import { LAYERS, tempoFor, THEMES, type Layer, type ThemeId } from './themes';

/**
 * The battle-music player (docs/superpowers/specs/2026-12-10-battle-music-design.md). Each layer of
 * a theme is rendered once into a seamless loop (render.ts) and the last two are kept; during a
 * fight all five loops start together and layers fade in and out with the fight. Playback then
 * runs on the audio thread, so a busy main thread (the 3D arena on a phone) cannot make it stutter.
 *
 * Shares the sound effects' AudioContext and on/off switch (audio.ts). Presentation only.
 */

export interface PlayRequest {
  theme: ThemeId;
  hard: boolean;
  situation: Situation;
}

export type PlayerStatus = 'idle' | 'waiting' | 'playing' | 'stopped';

export interface PlayerState {
  status: PlayerStatus;
  request: PlayRequest | null;
  /** What the last event asks the player to do. */
  action: 'none' | 'start' | 'reuse' | 'stop';
}

export type PlayerEvent =
  | { type: 'play'; request: PlayRequest; ready: boolean }
  | { type: 'ready'; theme: ThemeId; hard: boolean }
  | { type: 'stop' }
  | { type: 'soundOff' };

const sameLoops = (a: PlayRequest | null, theme: ThemeId, hard: boolean) => a !== null && a.theme === theme && a.hard === hard;

/**
 * The player's decisions, pure: a play request waits for its render; a render that lands after
 * the fight stopped is ignored; playing again with the same loops only updates the layers.
 */
export function nextAction(st: PlayerState, ev: PlayerEvent): PlayerState {
  switch (ev.type) {
    case 'play':
      if (st.status === 'playing' && sameLoops(st.request, ev.request.theme, ev.request.hard)) {
        return { status: 'playing', request: ev.request, action: 'reuse' };
      }
      return ev.ready
        ? { status: 'playing', request: ev.request, action: 'start' }
        : { status: 'waiting', request: ev.request, action: st.status === 'playing' ? 'stop' : 'none' };
    case 'ready':
      if (st.status === 'waiting' && sameLoops(st.request, ev.theme, ev.hard)) {
        return { status: 'playing', request: st.request, action: 'start' };
      }
      return { ...st, action: 'none' };
    case 'stop':
    case 'soundOff':
      return { status: 'stopped', request: null, action: st.status === 'playing' ? 'stop' : 'none' };
  }
}

/**
 * The mix: the whole music bus sits well under the sound effects (the master is at 0.5), and each
 * warning dips it a further 12 dB, so warnings always cut through (an anti-goal in the spec).
 */
export const MIX = { bus: 0.3, duck: 0.25 } as const;
const BUS = MIX.bus;
const DUCK = MIX.duck;
const FADE_S = 0.3;

/** A small most-recently-used cache: rendered loops are large, so only a couple are kept. */
export class LoopCache<V> {
  private map = new Map<string, V>();
  constructor(private readonly max: number) {}
  has(key: string): boolean {
    return this.map.has(key);
  }
  get(key: string): V | undefined {
    const v = this.map.get(key);
    if (v !== undefined) {
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }
  set(key: string, v: V): void {
    this.map.delete(key);
    this.map.set(key, v);
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
  }
}

const PROBE = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('probe') === '1';

interface Live {
  sources: AudioBufferSourceNode[];
  gains: Record<Layer, GainNode>;
  bus: GainNode;
  filter: BiquadFilterNode;
}

class Music {
  private state: PlayerState = { status: 'idle', request: null, action: 'none' };
  /** The current theme and the one before (about 13 MB each at 48 kHz, mono). */
  private cache = new LoopCache<Record<Layer, AudioBuffer>>(2);
  private pending = new Set<string>();
  private live: Live | null = null;
  /** Sets of loops currently sounding (for the probe: never more than one). */
  private sets = 0;

  constructor() {
    if (typeof window === 'undefined') return;
    sfx.setDuckHandler(() => this.duck());
    sfx.subscribe(() => {
      if (!sfx.on) this.dispatch({ type: 'soundOff' });
    });
  }

  get playing(): boolean {
    return this.live !== null;
  }

  /** Starts rendering the theme's loops (the last two themes stay cached). Does nothing while sound is off or locked. */
  prepare(theme: ThemeId, hard: boolean): void {
    const audio = sfx.audio();
    const key = keyOf(theme, hard);
    if (!audio || this.cache.has(key) || this.pending.has(key)) return;
    if (typeof OfflineAudioContext === 'undefined') return;
    this.pending.add(key);
    const t = THEMES[theme];
    const bpm = tempoFor(t, hard);
    const rate = audio.ctx.sampleRate;
    Promise.all(LAYERS.map((l) => renderLayer(t, l, bpm, rate)))
      .then((buffers) => {
        this.cache.set(key, Object.fromEntries(LAYERS.map((l, i) => [l, buffers[i]!])) as Record<Layer, AudioBuffer>);
        this.pending.delete(key);
        this.dispatch({ type: 'ready', theme, hard });
      })
      .catch(() => this.pending.delete(key));
  }

  play(theme: ThemeId, hard: boolean, situation: Situation): void {
    if (!sfx.audio()) return;
    this.prepare(theme, hard);
    this.dispatch({ type: 'play', request: { theme, hard, situation }, ready: this.cache.has(keyOf(theme, hard)) });
  }

  /** Fades layers in and out for the fight's new situation, without restarting the loops. */
  setSituation(situation: Situation): void {
    if (!this.state.request) return;
    this.state = { ...this.state, request: { ...this.state.request, situation } };
    this.applyLayers(0.1);
    this.publish();
  }

  stop(): void {
    this.dispatch({ type: 'stop' });
  }

  /** Dips the music for a moment so a warning sound cuts through. */
  duck(): void {
    const audio = sfx.audio();
    if (!this.live || !audio) return;
    const g = this.live.bus.gain;
    const now = audio.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(BUS * DUCK, now, 0.02);
    g.setTargetAtTime(BUS, now + 0.4, 0.12);
  }

  private dispatch(ev: PlayerEvent): void {
    this.state = nextAction(this.state, ev);
    switch (this.state.action) {
      case 'start':
        this.fadeOut();
        this.start();
        break;
      case 'reuse':
        this.applyLayers(0.1);
        break;
      case 'stop':
        this.fadeOut();
        break;
      default:
        break;
    }
    this.publish();
  }

  private start(): void {
    const audio = sfx.audio();
    const req = this.state.request;
    const buffers = req && this.cache.get(keyOf(req.theme, req.hard));
    if (!audio || !req || !buffers) return;
    const { ctx, out } = audio;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, ctx.currentTime);
    bus.gain.setTargetAtTime(BUS, ctx.currentTime, FADE_S / 3);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 4500;
    filter.connect(bus).connect(out);
    const at = ctx.currentTime + 0.05;
    const gains = {} as Record<Layer, GainNode>;
    const sources: AudioBufferSourceNode[] = [];
    for (const layer of LAYERS) {
      const g = ctx.createGain();
      g.gain.value = 0;
      const src = ctx.createBufferSource();
      src.buffer = buffers[layer];
      src.loop = true;
      src.connect(g).connect(filter);
      src.start(at);
      gains[layer] = g;
      sources.push(src);
    }
    this.live = { sources, gains, bus, filter };
    this.sets += 1;
    this.applyLayers(0.05);
    sfx.setMusicPlaying(true);
  }

  private applyLayers(tc: number): void {
    const audio = sfx.audio();
    const req = this.state.request;
    if (!this.live || !audio || !req) return;
    const on = new Set(layersFor(req.situation));
    const now = audio.ctx.currentTime;
    for (const layer of LAYERS) this.live.gains[layer].gain.setTargetAtTime(on.has(layer) ? 1 : 0, now, tc);
    // The final stage opens the filter: brighter, more urgent.
    this.live.filter.frequency.setTargetAtTime(req.situation.finalStage ? 14000 : 4500, now, 0.3);
  }

  private fadeOut(): void {
    const live = this.live;
    if (!live) return;
    this.live = null;
    this.sets -= 1;
    sfx.setMusicPlaying(false);
    const audio = sfx.audio();
    if (!audio) {
      for (const s of live.sources) s.stop();
      return;
    }
    const now = audio.ctx.currentTime;
    live.bus.gain.cancelScheduledValues(now);
    live.bus.gain.setTargetAtTime(0.0001, now, FADE_S / 4);
    for (const s of live.sources) s.stop(now + FADE_S + 0.05);
    setTimeout(() => live.bus.disconnect(), (FADE_S + 0.2) * 1000);
  }

  private publish(): void {
    if (!PROBE) return;
    const req = this.state.request;
    (window as unknown as { __musicProbe?: unknown }).__musicProbe = {
      theme: req?.theme ?? null,
      hard: req?.hard ?? false,
      layers: this.live && req ? [...layersFor(req.situation)] : [],
      playing: this.live !== null,
      sets: this.sets,
      channels: this.live?.sources[0]?.buffer?.numberOfChannels ?? 0,
    };
  }
}

function keyOf(theme: ThemeId, hard: boolean): string {
  return `${theme}@${hard ? 'hard' : 'normal'}`;
}

export const music = new Music();
