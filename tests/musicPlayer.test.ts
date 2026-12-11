import { describe, expect, it } from 'vitest';
import { isWarning } from '../src/ui/audio';
import { LoopCache, MIX, music, nextAction, type PlayerState, type PlayRequest } from '../src/ui/music/music';

// The music player's decisions are a pure state machine, so the cases that matter most (a late
// render, a double start, sound turned off) are tested without audio.

const req = (over: Partial<PlayRequest> = {}): PlayRequest => ({
  theme: 'printer',
  hard: false,
  situation: { boss: false, stage: 0, finalStage: false },
  ...over,
});
const IDLE: PlayerState = { status: 'idle', request: null, action: 'none' };

describe('music player decisions', () => {
  it('a play request waits for the render, then plays', () => {
    const waiting = nextAction(IDLE, { type: 'play', request: req(), ready: false });
    expect(waiting).toMatchObject({ status: 'waiting', action: 'none' });
    const playing = nextAction(waiting, { type: 'ready', theme: 'printer', hard: false });
    expect(playing).toMatchObject({ status: 'playing', action: 'start' });
  });

  it('plays at once when the render is ready', () => {
    expect(nextAction(IDLE, { type: 'play', request: req(), ready: true })).toMatchObject({ status: 'playing', action: 'start' });
  });

  it('a render that finishes after stop never plays', () => {
    const waiting = nextAction(IDLE, { type: 'play', request: req(), ready: false });
    const stopped = nextAction(waiting, { type: 'stop' });
    expect(stopped).toMatchObject({ status: 'stopped', request: null });
    expect(nextAction(stopped, { type: 'ready', theme: 'printer', hard: false })).toMatchObject({ status: 'stopped', action: 'none' });
  });

  it('a render for another theme or tempo does not start the waiting one', () => {
    const waiting = nextAction(IDLE, { type: 'play', request: req(), ready: false });
    expect(nextAction(waiting, { type: 'ready', theme: 'vending', hard: false })).toMatchObject({ status: 'waiting', action: 'none' });
    expect(nextAction(waiting, { type: 'ready', theme: 'printer', hard: true })).toMatchObject({ status: 'waiting', action: 'none' });
  });

  it('sound off stops and forgets the request', () => {
    const playing = nextAction(IDLE, { type: 'play', request: req(), ready: true });
    expect(nextAction(playing, { type: 'soundOff' })).toMatchObject({ status: 'stopped', request: null, action: 'stop' });
    const waiting = nextAction(IDLE, { type: 'play', request: req(), ready: false });
    const off = nextAction(waiting, { type: 'soundOff' });
    expect(nextAction(off, { type: 'ready', theme: 'printer', hard: false })).toMatchObject({ status: 'stopped', action: 'none' });
  });

  it('play while playing does not start a second set', () => {
    const playing = nextAction(IDLE, { type: 'play', request: req(), ready: true });
    const boss = req({ situation: { boss: true, stage: 1, finalStage: false } });
    expect(nextAction(playing, { type: 'play', request: boss, ready: true })).toMatchObject({ status: 'playing', action: 'reuse', request: boss });
  });

  it('play while playing another theme restarts with the new one', () => {
    const playing = nextAction(IDLE, { type: 'play', request: req(), ready: true });
    expect(nextAction(playing, { type: 'play', request: req({ theme: 'vending' }), ready: true })).toMatchObject({ status: 'playing', action: 'start' });
  });

  it('stopping while playing fades out', () => {
    const playing = nextAction(IDLE, { type: 'play', request: req(), ready: true });
    expect(nextAction(playing, { type: 'stop' })).toMatchObject({ status: 'stopped', action: 'stop' });
  });
});

describe('the music player without audio', () => {
  it('preparing and playing before audio is unlocked are quiet no-ops', () => {
    expect(() => music.prepare('printer', false)).not.toThrow();
    expect(() => music.play('printer', false, req().situation)).not.toThrow();
    expect(music.playing).toBe(false);
    expect(() => music.setSituation(req().situation)).not.toThrow();
    expect(() => music.duck()).not.toThrow();
    expect(() => music.stop()).not.toThrow();
  });
});

describe('the music stays under the warnings', () => {
  it('sits well below the sound effects, and dips at least 12 dB under a warning', () => {
    expect(MIX.bus).toBeLessThanOrEqual(0.3);
    expect(MIX.duck).toBeLessThanOrEqual(0.25);
  });

  it('every warning sound dips the music, the arena charge included', () => {
    for (const id of ['telegraph', 'toner-warn', 'charge'] as const) expect(isWarning(id), id).toBe(true);
    for (const id of ['launch', 'dodge', 'won'] as const) expect(isWarning(id), id).toBe(false);
  });
});

describe('rendered loops kept in memory', () => {
  it('keeps only the two most recently used themes', () => {
    const c = new LoopCache<string>(2);
    c.set('printer@normal', 'a');
    c.set('vending@normal', 'b');
    expect(c.get('printer@normal')).toBe('a'); // touching it keeps it
    c.set('printer@hard', 'c');
    expect(c.has('vending@normal')).toBe(false);
    expect(c.has('printer@normal')).toBe(true);
    expect(c.has('printer@hard')).toBe(true);
  });
});
