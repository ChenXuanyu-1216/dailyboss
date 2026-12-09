import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkLevelSource } from '../src/app/checkLevel';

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
});
