import type { Page } from '@playwright/test';
import { expect, test, type GamePage } from './fixtures';

/**
 * Iteration 7: hard mode. Unlocked by beating the boss on normal; it swaps the boss fight for its
 * hard version (warm-ups unchanged), keeps its bests apart and says so on the results.
 */

const CLOCK_START = new Date('2026-01-01T09:00:00Z').getTime();
const PRINTER_RECORDS = 'dailyboss:records:printer-from-hell';

/** A normal boss-practice win, as left by an earlier visit: unlocks practice and hard mode. */
async function seedNormalWin(page: Page, key = PRINTER_RECORDS) {
  await page.addInitScript((k) => {
    if (localStorage.getItem(k) === null) {
      localStorage.setItem(k, JSON.stringify({ reachedBoss: true, boss: { timeMs: 60_000, hits: 0 } }));
    }
  }, key);
}

async function openTitle(page: Page, extra = '') {
  await page.clock.install({ time: CLOCK_START });
  await page.goto(`./?seed=7&render=simple&fx=0${extra}`);
}

async function practise(page: Page, game: GamePage, fightId: string) {
  await page.getByTestId('title-practice').click();
  await page.clock.pauseAt(CLOCK_START + 3_600_000);
  await expect(game.app).toHaveAttribute('data-mode', 'boss');
  await expect(game.fight).toHaveAttribute('data-fight-id', fightId);
}

test.describe('hard mode', () => {
  test('is hidden until the boss has been beaten on normal', async ({ game, page }) => {
    await page.addInitScript((k) => localStorage.setItem(k, JSON.stringify({ reachedBoss: true })), PRINTER_RECORDS);
    await openTitle(page);
    await expect(page.getByTestId('title-practice')).toBeVisible();
    await expect(page.getByTestId('title-hard')).toHaveCount(0);
    await expect(game.app).toHaveAttribute('data-difficulty', 'normal');
  });

  test('a normal win unlocks it; turned on, boss practice runs the hard boss', async ({ game, page }) => {
    await seedNormalWin(page);
    await openTitle(page);
    const toggle = page.getByTestId('title-hard');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(game.app).toHaveAttribute('data-difficulty', 'hard');
    await practise(page, game, 'printer-boss-hard');
    await expect(game.fight).toContainText('困难模式');
  });

  test('warm-ups stay as they are on hard', async ({ game }) => {
    await game.openPaused('render=simple&hard=1');
    await expect(game.app).toHaveAttribute('data-difficulty', 'hard');
    await expect(game.fight).toHaveAttribute('data-fight-id', 'printer-offline');
  });

  test('a hard win is marked, recorded apart from normal, and the results switch back', async ({ game, page }) => {
    test.setTimeout(180_000);
    await seedNormalWin(page);
    await openTitle(page, '&hard=1');
    await expect(page.getByTestId('title-hard')).toHaveAttribute('aria-pressed', 'true');
    await practise(page, game, 'printer-boss-hard');
    await game.installBot();
    await game.fightStart.click();
    await game.runUntil(async () => (await game.app.getAttribute('data-outcome')) !== null, { maxMs: 300_000 });
    await game.expectOutcome('perfect');

    await expect(page.getByTestId('result-hard')).toHaveText('困难');
    await expect(page.getByTestId('result-time')).toContainText('新纪录');
    const stored = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), PRINTER_RECORDS))!);
    expect(stored).toMatchObject({ hardBoss: { hits: 0 }, boss: { timeMs: 60_000, hits: 0 } });
    expect(stored.hardBoss.timeMs).toBeGreaterThan(0);

    // The results' switch plays again on normal.
    await expect(page.getByTestId('switch-difficulty')).toHaveText('回到普通难度');
    await page.getByTestId('switch-difficulty').click();
    await expect(game.app).toHaveAttribute('data-difficulty', 'normal');
    await expect(game.fight).toHaveAttribute('data-fight-id', 'printer-boss');
  });

  test('the vending machine has a hard boss too', async ({ game, page }) => {
    await seedNormalWin(page, 'dailyboss:records:vending-machine');
    await openTitle(page, '&level=vending-machine');
    await page.getByTestId('title-hard').click();
    await practise(page, game, 'vending-boss-hard');
    await game.fightStart.click();
    await page.clock.runFor(100);
    await expect(page.locator('.fight-hud')).toContainText('困难');
  });
});
