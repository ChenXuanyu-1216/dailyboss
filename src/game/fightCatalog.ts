import { ARENA_FIGHT_IDS } from './arenaFights';
import { FIGHT_IDS } from './fights';

/**
 * Every fight a level phase can name in `fight.id`: the three-lane fights (fights.ts, the printer)
 * and the open-arena fights (arenaFights.ts, the vending machine). IDs are unique across both, so
 * the ID alone says which simulation runs the phase.
 */
export type FightKind = 'lane' | 'arena';

export const ALL_FIGHT_IDS: readonly string[] = [...FIGHT_IDS, ...ARENA_FIGHT_IDS];

export function fightKind(id: string): FightKind | undefined {
  if (FIGHT_IDS.includes(id)) return 'lane';
  if (ARENA_FIGHT_IDS.includes(id)) return 'arena';
  return undefined;
}

/**
 * Hard mode (iteration 7): a level's boss fight can be swapped for a harder version of itself.
 * Only boss fights have one; warm-ups stay as they are. The level files never name the hard
 * versions: the presentation layer picks one for the boss phase when the player turns hard on.
 */
export type Difficulty = 'normal' | 'hard';

export const HARD_VARIANTS: Readonly<Record<string, string>> = {
  'printer-boss': 'printer-boss-hard',
  'vending-boss': 'vending-boss-hard',
};

export function hasHardVariant(id: string): boolean {
  return Object.hasOwn(HARD_VARIANTS, id);
}

/** The fight to run for `id` at `difficulty`: its hard version if it has one, else itself. */
export function fightIdFor(id: string, difficulty: Difficulty): string {
  return difficulty === 'hard' && hasHardVariant(id) ? HARD_VARIANTS[id]! : id;
}
