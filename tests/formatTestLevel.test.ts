import { describe, expect, it } from 'vitest';
import { isListed, listedLevelIds, loadLevel } from '../src/app/levels';
import type { GameEvent, GameState, LevelDefinition } from '../src/game/contracts';
import { createInitialState, transition } from '../src/game/engine';

// The third level, written by a blind author in the format test (docs/FORMAT-TEST.md). It reuses
// the vending machine's scene and fights; its first phase is a menu with two skill checks.

const ID = 'morning-coffee';

function level(): LevelDefinition {
  const r = loadLevel(ID);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.value;
}

function play(events: GameEvent[]): GameState {
  const l = level();
  return events.reduce((s, e) => transition(l, s, e), createInitialState(l));
}

describe('the format-test level (早八冰美式)', () => {
  it('is unlisted but loads by id', () => {
    expect(isListed(level())).toBe(false);
    expect(listedLevelIds()).not.toContain(ID);
  });

  it('a successful QR scan skips the coin fight and wins perfectly', () => {
    const s = play([
      { type: 'ACT', actionId: 'scan', skill: 'success' },
      { type: 'FIGHT_WON' },
      { type: 'FIGHT_WON' },
    ]);
    expect(s.outcome).toBe('perfect');
    expect(s.turns.map((t) => t.phaseId)).toEqual(['checkout', 'change', 'boss']);
  });

  it('paying with coins goes through every fight; a hit makes it a normal ending', () => {
    const s = play([
      { type: 'ACT', actionId: 'coin' },
      { type: 'HIT', attack: 'coins' },
      { type: 'FIGHT_WON' },
      { type: 'FIGHT_WON' },
      { type: 'FIGHT_WON' },
    ]);
    expect(s.outcome).toBe('normal');
    expect(s.patience).toBe(4);
  });

  it('a failed scan costs 1 patience and sends you to the coin fight', () => {
    const s = play([{ type: 'ACT', actionId: 'scan', skill: 'fail' }]);
    expect(s.phaseId).toBe('swallow');
    expect(s.patience).toBe(4);
  });

  it('failing the card read five times runs out of patience', () => {
    const fail: GameEvent = { type: 'ACT', actionId: 'card', skill: 'fail' };
    const s = play([fail, fail, fail, fail, fail]);
    expect(s.phaseId).toBe('checkout');
    expect(s.outcome).toBe('failure');
  });
});
