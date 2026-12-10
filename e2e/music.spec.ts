import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';

// Battle music (docs/superpowers/specs/2026-12-10-battle-music-design.md). The page publishes the
// player's state on `window.__musicProbe` with `?probe=1`. Sound is on (no `sfx=0`), and the
// clicks below unlock audio as a player's would.

interface MusicProbe {
  theme: string | null;
  hard: boolean;
  layers: string[];
  playing: boolean;
  sets: number;
  channels: number;
}

const probe = (page: Page) =>
  page.evaluate(() => (window as unknown as { __musicProbe?: MusicProbe }).__musicProbe ?? null);

const PRINTER_RECORDS = 'dailyboss:records:printer-from-hell';

test.describe('battle music', () => {
  test('a warm-up plays its theme with drums and bass', async ({ game, page }) => {
    await game.open('?probe=1&render=simple&fx=0');
    await game.fightStart.click();
    await expect.poll(() => probe(page), { timeout: 10_000 }).toMatchObject({
      playing: true,
      theme: 'printer',
      layers: ['drums', 'bass'],
      sets: 1,
      // Mono loops: half the memory of stereo, and no voice is panned anyway.
      channels: 1,
    });
  });

  test('pausing stops the music and resuming starts it once', async ({ game, page }) => {
    await game.open('?probe=1&render=simple&fx=0');
    await game.fightStart.click();
    await expect.poll(() => probe(page), { timeout: 10_000 }).toMatchObject({ playing: true });

    const toolbar = page.locator('.fight-hud');
    await toolbar.getByRole('button', { name: '暂停' }).click();
    await expect.poll(() => probe(page)).toMatchObject({ playing: false, sets: 0 });
    await toolbar.getByRole('button', { name: '继续' }).click();
    await expect.poll(() => probe(page)).toMatchObject({ playing: true, sets: 1 });

    // Quickly, twice: never two sets of loops at once.
    for (let i = 0; i < 2; i++) {
      await toolbar.getByRole('button', { name: '暂停' }).click();
      await toolbar.getByRole('button', { name: '继续' }).click();
    }
    await expect.poll(() => probe(page)).toMatchObject({ playing: true, sets: 1 });
  });

  test("the boss adds the lead from its second stage", async ({ game, page }) => {
    await page.addInitScript((k) => localStorage.setItem(k, JSON.stringify({ reachedBoss: true })), PRINTER_RECORDS);
    const start = new Date('2026-01-01T09:00:00Z').getTime();
    await page.clock.install({ time: start });
    await page.goto('./?seed=7&probe=1&render=simple&fx=0');
    await page.getByTestId('title-practice').click();
    await page.clock.pauseAt(start + 3_600_000);
    await expect(game.fight).toHaveAttribute('data-fight-id', 'printer-boss');
    await game.installBot();
    await game.fightStart.click();
    await expect.poll(() => probe(page), { timeout: 10_000 }).toMatchObject({
      playing: true,
      layers: ['drums', 'bass', 'chords'],
    });
    await game.runUntil(async () => ((await probe(page))?.layers ?? []).includes('lead'), { stepMs: 1_000, maxMs: 120_000 });
    expect((await probe(page))?.sets).toBe(1);
  });

  test('turning sound off stops it, turning it on resumes it', async ({ game, page }) => {
    await game.open('?probe=1&render=simple&fx=0');
    await game.fightStart.click();
    await expect.poll(() => probe(page), { timeout: 10_000 }).toMatchObject({ playing: true });

    const toolbar = page.locator('.fight-hud');
    const menu = page.locator('.fight__paused');
    await toolbar.getByRole('button', { name: '暂停' }).click();
    await menu.getByRole('button', { name: /^声音/ }).click();
    await expect(menu.getByRole('button', { name: /^声音/ })).toHaveText(/关/);
    await toolbar.getByRole('button', { name: '继续' }).click();
    await page.waitForTimeout(500);
    expect((await probe(page))?.playing).toBe(false);

    await toolbar.getByRole('button', { name: '暂停' }).click();
    await menu.getByRole('button', { name: /^声音/ }).click();
    await toolbar.getByRole('button', { name: '继续' }).click();
    await expect.poll(() => probe(page), { timeout: 10_000 }).toMatchObject({ playing: true, sets: 1 });
  });

  test('with ?sfx=0 nothing plays', async ({ game, page }) => {
    await game.open('?probe=1&sfx=0&render=simple&fx=0');
    await game.fightStart.click();
    await page.waitForTimeout(1_500);
    expect((await probe(page))?.playing ?? false).toBe(false);
  });
});
