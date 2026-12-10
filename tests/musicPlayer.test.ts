import { describe, expect, it } from 'vitest';
import { music, nextAction, type PlayerState, type PlayRequest } from '../src/ui/music/music';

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
