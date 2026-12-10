import { getArenaFight } from '../game/arenaFights';
import type { ActionDefinition, ActionTarget, LevelDefinition, PhaseDefinition } from '../game/contracts';
import { getPhaseIntensity } from '../game/engine';
import { getFight } from '../game/fights';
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
  const lines = [`通过：${level.id}（${level.title}），协议 ${level.schemaVersion}`, ...summary(level)];
  if (fileName !== undefined) {
    const base = fileName.replace(/^.*[\\/]/, '').replace(/\.json$/i, '');
    if (base !== level.id) {
      lines.push(`[invalid-value] id: 文件名 "${fileName}" 应与关卡 id "${level.id}" 一致。`);
      return { ok: false, levelId: level.id, lines };
    }
  }
  return { ok: true, levelId: level.id, lines };
}

const targetName = (t: ActionTarget) => (t.type === 'resolve' ? '结算' : t.id);

/** Every distinct place a phase can lead to, in order: action targets, skill failures, the fight's. */
function targetsOf(phase: PhaseDefinition): string[] {
  const all: ActionTarget[] = phase.fight
    ? [phase.fight.target]
    : phase.actions.flatMap((a) => (a.skill ? [a.target, a.skill.onFail.target] : [a.target]));
  return [...new Set(all.map(targetName))];
}

const cost = (n: number) => (n > 0 ? `，耐心 -${n}` : '');

/** Where one action leads; a skill check shows both outcomes. */
function actionLine(a: ActionDefinition): string {
  if (!a.skill) return `  · ${a.label} → ${targetName(a.target)}${cost(a.patienceCost)}`;
  const fail = a.skill.onFail;
  return (
    `  · ${a.label}（技巧 ${a.skill.type}）：成功 → ${targetName(a.target)}${cost(a.patienceCost)}` +
    `；失败 → ${targetName(fail.target)}${cost(fail.patienceCost)}`
  );
}

/**
 * One line per phase (cue, fight or number of actions, branches). Under it: the boss bar above the
 * machine in a critical phase (named after the level), where each action goes, and the text each
 * fight shows on screen. That text belongs to the fight, so an author sees it before writing around it.
 */
function summary(level: LevelDefinition): string[] {
  return level.phases.flatMap((phase) => {
    const what = phase.fight ? `战斗 ${phase.fight.id}` : `行动 ${phase.actions.length} 个`;
    const targets = targetsOf(phase);
    const branch = targets.length > 1 ? ` 分支：${targets.join('、')}` : '';
    const lines = [`- ${phase.id}（${phase.title}）cue=${phase.cue} ${what}${branch}`];
    // The game treats a fight in a critical phase as a boss fight (GameShell's isBossFight).
    const critical = getPhaseIntensity(level, phase.id) === 'critical';
    if (critical) {
      lines.push(`  Boss 血条（机器上方）：${level.title}（取自关卡的 title）`);
    }
    lines.push(...phase.actions.map(actionLine));
    if (phase.fight) {
      const fight = getFight(phase.fight.id) ?? getArenaFight(phase.fight.id);
      if (fight) {
        // A boss fight never shows its progress label; only screen readers announce it.
        const label = critical ? `${fight.copy.progress}（Boss 战里画面上看不到，只给读屏软件）` : fight.copy.progress;
        lines.push(
          `  战斗说明：${fight.copy.briefing}`,
          `  血条：${label}`,
          `  形态：${fight.stages.map((s) => s.title).join('、')}`,
          '  （以上文字属于战斗本身，关卡 JSON 改不了）',
        );
      }
      // A started fight covers the window, and its top bar names the opponent after the level.
      lines.push(`  对手名（战斗画面顶部）：${level.title}（取自关卡的 title）`);
    }
    return lines;
  });
}
