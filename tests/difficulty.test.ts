import { describe, expect, it } from 'vitest';
import { getArenaFight } from '../src/game/arenaFights';
import { HARD_VARIANTS, fightIdFor, fightKind, hasHardVariant } from '../src/game/fightCatalog';
import { getFight } from '../src/game/fights';
import { LEVEL_SOURCES, loadLevel } from '../src/app/levels';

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

  it("every level's boss fight has a hard version, and no level names one directly", () => {
    for (const levelId of Object.keys(LEVEL_SOURCES)) {
      const r = loadLevel(levelId);
      if (!r.ok) throw new Error(levelId);
      const fights = r.value.phases.flatMap((p) => (p.fight ? [{ id: p.fight.id, boss: p.intensity === 'critical' }] : []));
      expect(fights.filter((f) => f.boss && hasHardVariant(f.id)), levelId).toHaveLength(1);
      for (const f of fights) expect(Object.values(HARD_VARIANTS)).not.toContain(f.id);
    }
  });
});
