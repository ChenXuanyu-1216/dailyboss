import type { LevelDefinition, Result } from '../game/contracts';
import { validateLevel } from '../game/validateLevel';
import { SCENE_CATALOG } from '../scenes/catalog';

export const DEFAULT_LEVEL_ID = 'printer-from-hell';

/**
 * Level content sources: every file in content/levels/, keyed by file name (which must equal the
 * level's id). Adding a level that uses existing scenes and fights = adding one JSON file there.
 * Order: the default level first, then the rest by id.
 */
const FILES = import.meta.glob('../../content/levels/*.json', { eager: true, import: 'default' });

export const LEVEL_SOURCES: Readonly<Record<string, unknown>> = Object.fromEntries(
  Object.entries(FILES)
    .map(([path, json]) => [path.slice(path.lastIndexOf('/') + 1, -'.json'.length), json] as const)
    .sort(([a], [b]) => (a === DEFAULT_LEVEL_ID ? -1 : b === DEFAULT_LEVEL_ID ? 1 : a < b ? -1 : a > b ? 1 : 0)),
);

/** v0.5: a level is in the title-screen picker unless its file says `"listed": false`. */
export function isListed(level: LevelDefinition): boolean {
  return level.listed !== false;
}

export function loadLevel(levelId: string): Result<LevelDefinition> {
  if (!Object.hasOwn(LEVEL_SOURCES, levelId)) {
    return {
      ok: false,
      errors: [
        {
          code: 'invalid-value',
          path: 'level',
          message: `找不到关卡 "${levelId}"。可用关卡：${Object.keys(LEVEL_SOURCES).join('、')}。`,
        },
      ],
    };
  }
  const result = validateLevel(LEVEL_SOURCES[levelId], SCENE_CATALOG);
  if (result.ok && result.value.id !== levelId) {
    return {
      ok: false,
      errors: [
        {
          code: 'invalid-value',
          path: 'id',
          message: `关卡文件登记为 "${levelId}"，但其 id 为 "${result.value.id}"。`,
        },
      ],
    };
  }
  return result;
}

function loadedLevels(): LevelDefinition[] {
  return Object.keys(LEVEL_SOURCES).flatMap((id) => {
    const result = loadLevel(id);
    return result.ok ? [result.value] : [];
  });
}

/** IDs of the levels the picker offers (and that may be remembered as the last pick). */
export function listedLevelIds(): string[] {
  return loadedLevels()
    .filter(isListed)
    .map((l) => l.id);
}

/** The picker's levels: the listed ones, plus the open level at the end if it is unlisted. */
export function pickerLevels(listed: readonly LevelDefinition[], open: LevelDefinition): LevelDefinition[] {
  return isListed(open) || listed.some((l) => l.id === open.id) ? [...listed] : [...listed, open];
}

/**
 * The title screen's level picker: every listed level that loads cleanly, in source order, plus
 * `includeId`'s level when it is open by link but unlisted.
 */
export function listLevels(includeId?: string): LevelDefinition[] {
  const all = loadedLevels();
  const listed = all.filter(isListed);
  const open = includeId === undefined ? undefined : all.find((l) => l.id === includeId);
  return open ? pickerLevels(listed, open) : listed;
}
