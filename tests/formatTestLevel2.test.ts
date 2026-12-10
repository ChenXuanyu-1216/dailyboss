import { describe, expect, it } from 'vitest';
import { checkLevelSource } from '../src/app/checkLevel';
import { isListed, LEVEL_SOURCES, listedLevelIds, loadLevel } from '../src/app/levels';
import type { GameEvent, GameState, LevelDefinition } from '../src/game/contracts';
import { createInitialState, getBossHealth, transition } from '../src/game/engine';

// The fourth level, written by the second blind author in the format test (docs/FORMAT-TEST.md,
// round 2). It uses the printer and all three printer fights; the menu phase has a timing check.

const ID = 'manual-duplex';

function level(): LevelDefinition {
  const r = loadLevel(ID);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.value;
}

function play(events: GameEvent[]): GameState {
  const l = level();
  return events.reduce((s, e) => transition(l, s, e), createInitialState(l));
}

const won: GameEvent = { type: 'FIGHT_WON' };

describe('the round 2 format-test level (请手动翻面)', () => {
  it('is unlisted but loads by id, and passes check-level', () => {
    expect(isListed(level())).toBe(false);
    expect(listedLevelIds()).not.toContain(ID);
    expect(checkLevelSource(LEVEL_SOURCES[ID]!, `${ID}.json`).ok).toBe(true);
  });

  it('a timing success skips the queue fight and wins perfectly', () => {
    const s = play([won, { type: 'ACT', actionId: 'follow-icon', skill: 'success' }, won]);
    expect(s.outcome).toBe('perfect');
    expect(s.turns.map((t) => t.phaseId)).toEqual(['offline', 'flip', 'jam']);
  });

  it('a timing failure costs 1 patience and goes to the queue fight', () => {
    const s = play([won, { type: 'ACT', actionId: 'follow-icon', skill: 'fail' }]);
    expect(s.phaseId).toBe('queue');
    expect(s.patience).toBe(4);
  });

  it('folding a corner is safe but costs the perfect ending', () => {
    const s = play([won, { type: 'ACT', actionId: 'fold-corner' }, won]);
    expect(s.outcome).toBe('normal');
  });

  it('printing again is free and runs through all three fights', () => {
    const s = play([won, { type: 'ACT', actionId: 'print-again' }, won, won]);
    expect(s.outcome).toBe('perfect');
    expect(s.turns.map((t) => t.phaseId)).toEqual(['offline', 'flip', 'queue', 'jam']);
  });

  it('folding a corner, then four hits in the final fight, runs out of patience', () => {
    const hit: GameEvent = { type: 'HIT', attack: 'paper' };
    const s = play([won, { type: 'ACT', actionId: 'fold-corner' }, hit, hit, hit, hit]);
    expect(s.phaseId).toBe('jam');
    expect(s.outcome).toBe('failure');
  });

  it('the engine counts only the final fight as a boss round', () => {
    const l = level();
    expect(getBossHealth(l, play([won]))).toBeNull();
    expect(getBossHealth(l, play([won, { type: 'ACT', actionId: 'fold-corner' }]))).toBe(1);
  });
});
