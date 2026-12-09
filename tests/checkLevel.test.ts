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
});
