import { describe, expect, it } from 'vitest';
import { getArenaFight } from '../src/game/arenaFights';
import { HARD_VARIANTS, fightIdFor, fightKind, hasHardVariant } from '../src/game/fightCatalog';
import { getFight } from '../src/game/fights';
import { LEVEL_SOURCES, listedLevelIds, loadLevel } from '../src/app/levels';
import { validateLevel } from '../src/game/validateLevel';
import { SCENE_CATALOG } from '../src/scenes/catalog';
import unlistedJson from './fixtures/unlisted-v0.5.json';

describe('hard variants (iteration 7)', () => {
  it('each hard variant is registered, of the same kind as its boss, with the same abilities', () => {
    for (const [id, hardId] of Object.entries(HARD_VARIANTS)) {
      expect(fightKind(hardId)).toBe(fightKind(id));
      const base = getFight(id) ?? getArenaFight(id);
      const hard = getFight(hardId) ?? getArenaFight(hardId);
      expect(base && hard).toBeTruthy();
      expect(hard!.abilities).toEqual(base!.abilities);
      expect(hard!.id).toBe(hardId);
    }
  });

  it('picks the hard version only on hard, and only for fights that have one', () => {
    expect(fightIdFor('printer-boss', 'hard')).toBe('printer-boss-hard');
    expect(fightIdFor('printer-boss', 'normal')).toBe('printer-boss');
    expect(fightIdFor('printer-offline', 'hard')).toBe('printer-offline');
    expect(fightIdFor('vending-boss', 'hard')).toBe('vending-boss-hard');
    expect(hasHardVariant('toString')).toBe(false);
    expect(fightIdFor('toString', 'hard')).toBe('toString');
  });

  // Listed levels are the campaign, so each offers hard mode. An unlisted level may have a boss with
  // no hard version (or no boss fight at all): the game then simply doesn't offer hard mode.
  it("every listed level's boss fight has a hard version", () => {
    for (const levelId of listedLevelIds()) {
      const r = loadLevel(levelId);
      if (!r.ok) throw new Error(levelId);
      const fights = r.value.phases.flatMap((p) => (p.fight ? [{ id: p.fight.id, boss: p.intensity === 'critical' }] : []));
      expect(fights.filter((f) => f.boss && hasHardVariant(f.id)), levelId).toHaveLength(1);
    }
  });

  it('no level file names a hard version directly, listed or not', () => {
    for (const levelId of Object.keys(LEVEL_SOURCES)) {
      const r = loadLevel(levelId);
      if (!r.ok) throw new Error(levelId);
      for (const p of r.value.phases) if (p.fight) expect(Object.values(HARD_VARIANTS), levelId).not.toContain(p.fight.id);
    }
  });

  it('a level whose boss has no hard version still loads', () => {
    const r = validateLevel(structuredClone(unlistedJson), SCENE_CATALOG);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.phases.some((p) => p.fight && hasHardVariant(p.fight.id))).toBe(false);
  });
});
