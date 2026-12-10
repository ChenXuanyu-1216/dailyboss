import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkLevelSource } from '../src/app/checkLevel';
import { getArenaFight } from '../src/game/arenaFights';

const vendingText = readFileSync('content/levels/vending-machine.json', 'utf8');

describe('checkLevelSource', () => {
  it('passes a shipped level', () => {
    const report = checkLevelSource(vendingText, 'vending-machine.json');
    expect(report.ok).toBe(true);
    expect(report.levelId).toBe('vending-machine');
    expect(report.lines[0]).toMatch(/^通过：vending-machine/);
  });

  it('reports invalid JSON', () => {
    const report = checkLevelSource('{ "id": ');
    expect(report.ok).toBe(false);
    expect(report.lines).toHaveLength(1);
    expect(report.lines[0]).toMatch(/^JSON 解析失败：/);
  });

  it('reports each checker issue as "[code] path: message"', () => {
    const raw = JSON.parse(vendingText);
    raw.colour = 1;
    const report = checkLevelSource(JSON.stringify(raw));
    expect(report.ok).toBe(false);
    expect(report.lines.some((l) => /^\[unknown-field\] colour: 未知字段 "colour"/.test(l))).toBe(true);
  });

  it('shows the root path as （根）', () => {
    const report = checkLevelSource('[]');
    expect(report.ok).toBe(false);
    expect(report.lines[0]).toMatch(/^\[invalid-type\] （根）: /);
  });

  it('flags a file name that differs from the id', () => {
    const report = checkLevelSource(vendingText, 'drinks.json');
    expect(report.ok).toBe(false);
    expect(report.lines.some((l) => l.includes('drinks.json') && l.includes('vending-machine'))).toBe(true);
  });

  it('summarises each phase with its cue and fight', () => {
    const { lines } = checkLevelSource(vendingText, 'vending-machine.json');
    expect(lines).toContain('- pay（吞币）cue=pay 战斗 vending-pay');
    expect(lines).toContain('- change（找零中）cue=change 战斗 vending-change');
    expect(lines.some((l) => l.startsWith('- boss（') && l.endsWith('cue=boss 战斗 vending-boss'))).toBe(true);
  });

  it('marks branches', () => {
    const { lines } = checkLevelSource(readFileSync('tests/fixtures/printer-v0.2.json', 'utf8'));
    const jam = lines.find((l) => l.startsWith('- jam（'));
    expect(jam).toMatch(/ 行动 2 个 分支：jam-tug、jam$/);
    expect(lines.find((l) => l.startsWith('- jam-final（'))).toMatch(/分支：结算、jam-final$/);
  });

  it('prints the fixed text each fight shows', () => {
    const { lines } = checkLevelSource(vendingText, 'vending-machine.json');
    expect(lines).toContain(`  战斗说明：${getArenaFight('vending-pay')!.copy.briefing}`);
    expect(lines.some((l) => l.startsWith('  血条：') && l.includes('要回货款'))).toBe(true);
    expect(lines.some((l) => l.startsWith('  形态：') && l.includes('扣款成功'))).toBe(true);
  });

  // Round 2: the bar above the machine is named after the level, not 「Boss 血量」.
  it('names the boss bar above the machine in every critical phase', () => {
    const { lines } = checkLevelSource(vendingText, 'vending-machine.json');
    const title = JSON.parse(vendingText).title as string;
    const bar = `  Boss 血条（机器上方）：${title}（取自关卡的 title）`;
    const boss = lines.findIndex((l) => l.startsWith('- boss（'));
    expect(lines[boss + 1]).toBe(bar);
    expect(lines.filter((l) => l === bar)).toHaveLength(1);
  });

  // Review of round 2: a started fight names the opponent with the level title in every fight,
  // and a boss fight's own progress label is never on screen (only read out by screen readers).
  it('names the opponent in every fight and marks the boss label as screen-reader only', () => {
    const { lines } = checkLevelSource(vendingText, 'vending-machine.json');
    const title = JSON.parse(vendingText).title as string;
    const enemy = `  对手名（战斗画面顶部）：${title}（取自关卡的 title）`;
    expect(lines.filter((l) => l === enemy)).toHaveLength(3);
    expect(lines).toContain('  血条：Boss 血量（Boss 战里画面上看不到，只给读屏软件）');
    expect(lines).toContain('  血条：要回货款');
  });

  // Round 2: 「行动 3 个 分支：…」 didn't say which action goes where.
  it('lists where each action goes, with its cost and skill check', () => {
    const raw = JSON.parse(readFileSync('tests/fixtures/printer-v0.2.json', 'utf8'));
    const { lines } = checkLevelSource(JSON.stringify(raw));
    const jam = raw.phases.find((p: { id: string }) => p.id === 'jam');
    const [open, slap] = jam.actions;
    const at = lines.findIndex((l) => l.startsWith('- jam（'));
    expect(lines.slice(at + 1, at + 4).filter((l) => l.startsWith('  · '))).toEqual([
      `  · ${open.label}（技巧 timing）：成功 → jam-tug；失败 → jam，耐心 -1`,
      `  · ${slap.label} → jam-tug，耐心 -1`,
    ]);
  });
});
