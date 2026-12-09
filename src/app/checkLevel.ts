import { validateLevel } from '../game/validateLevel';
import { SCENE_CATALOG } from '../scenes/catalog';

/**
 * What `npm run check-level` prints for one level file: the real level checker, run on any JSON
 * text, with each issue on its own line as `[code] path: message`.
 */
export interface CheckReport {
  ok: boolean;
  /** The level's id, when the file passed the checker. */
  levelId?: string;
  lines: string[];
}

/** `fileName`, when given, must be `<id>.json`: that is how the game finds the level. */
export function checkLevelSource(text: string, fileName?: string): CheckReport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, lines: [`JSON 解析失败：${err instanceof Error ? err.message : String(err)}`] };
  }

  const result = validateLevel(parsed, SCENE_CATALOG);
  if (!result.ok) {
    return { ok: false, lines: result.errors.map((e) => `[${e.code}] ${e.path || '（根）'}: ${e.message}`) };
  }

  const level = result.value;
  const lines = [`通过：${level.id}（${level.title}），协议 ${level.schemaVersion}`];
  if (fileName !== undefined) {
    const base = fileName.replace(/^.*[\\/]/, '').replace(/\.json$/i, '');
    if (base !== level.id) {
      lines.push(`[invalid-value] id: 文件名 "${fileName}" 应与关卡 id "${level.id}" 一致。`);
      return { ok: false, levelId: level.id, lines };
    }
  }
  return { ok: true, levelId: level.id, lines };
}
