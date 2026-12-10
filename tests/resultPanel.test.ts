import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ResultPanel } from '../src/ui/ResultPanel';

describe('ResultPanel sharing', () => {
  it('offers an independent copy-result action before any native share attempt', () => {
    const html = renderToStaticMarkup(
      createElement(ResultPanel, {
        outcome: 'failure',
        ending: { title: '耐心已耗尽', description: '再试一次' },
        patienceSpent: 5,
        steps: 1,
        printed: '打印成功',
        onRestart: () => {},
        shareTitle: 'DailyBoss',
        shareText: '挑战失败：耐心已耗尽',
      }),
    );
    expect(html).toMatch(/<button[^>]*>复制结果<\/button>/);
  });
});

describe('ResultPanel hard mode (iteration 7)', () => {
  const run = {
    mode: 'full' as const,
    timeMs: 90_000,
    hits: 1,
    previous: { timeMs: null, hits: null },
    newTime: true,
    newHits: true,
    assist: false,
    perfects: 3,
    heavyPulls: 2,
    interrupts: 1,
    tip: '继续',
  };
  const panel = (over: Partial<Parameters<typeof ResultPanel>[0]>) =>
    renderToStaticMarkup(
      createElement(ResultPanel, {
        outcome: 'perfect',
        ending: { title: '打印成功', description: '好了' },
        patienceSpent: 1,
        steps: 1,
        printed: '打印成功',
        onRestart: () => {},
        ...over,
      }),
    );

  it('marks a hard run and offers to go back to normal', () => {
    const html = panel({ run: { ...run, hard: true }, onSwitchDifficulty: () => {} });
    expect(html).toContain('data-testid="result-hard"');
    expect(html).toMatch(/data-testid="switch-difficulty"[^>]*>回到普通难度</);
  });

  it('offers hard mode after a normal run only once it is unlocked', () => {
    const unlocked = panel({ run: { ...run, hard: false }, onSwitchDifficulty: () => {} });
    expect(unlocked).not.toContain('data-testid="result-hard"');
    expect(unlocked).toMatch(/data-testid="switch-difficulty"[^>]*>挑战困难模式</);
    expect(panel({ run: { ...run, hard: false } })).not.toContain('switch-difficulty');
  });
});

describe('ResultPanel moves', () => {
  it('shows 拔掉电源 for pulled plugs, not the printer wording', () => {
    const html = renderToStaticMarkup(
      createElement(ResultPanel, {
        outcome: 'perfect',
        ending: { title: '饮料出来了', description: '好了' },
        patienceSpent: 0,
        steps: 1,
        printed: '出货成功',
        onRestart: () => {},
        run: {
          mode: 'full' as const,
          timeMs: 60_000,
          hits: 0,
          previous: { timeMs: null, hits: null },
          newTime: true,
          newHits: true,
          assist: false,
          perfects: 0,
          heavyPulls: 0,
          interrupts: 0,
          unplugs: 2,
          hard: false,
          tip: '继续',
        },
      }),
    );
    expect(html).toContain('拔掉电源 ×2');
    expect(html).not.toContain('打断更新');
  });
});
