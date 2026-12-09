import { expect, test } from './fixtures';

// The format test's third level (早八冰美式): unlisted, so it opens only by link, shows in the
// picker only while it is open, and is never remembered as the last pick.

const SIMPLE = './?render=simple&fx=0';
const LINK = './?level=morning-coffee&render=simple&fx=0';

test.describe('format-test level (link-only)', () => {
  test('opens by link with its own title and tagline', async ({ game, page }) => {
    await page.goto(LINK);
    await expect(game.titleScreen.getByRole('heading', { level: 1 })).toHaveText('早八冰美式');
    await expect(game.titleScreen).toContainText('早八前 8 分钟，你只想要一瓶冰美式。');
  });

  test('the picker shows it only while it is open', async ({ page }) => {
    await page.goto(SIMPLE);
    const radios = page.getByRole('radiogroup', { name: '选择副本' }).getByRole('radio');
    await expect(radios).toHaveText([/地狱打印机/, /吞币售货机/]);

    await page.goto(LINK);
    await expect(radios).toHaveText([/地狱打印机/, /吞币售货机/, /早八冰美式/]);
    await expect(radios.nth(2)).toHaveAttribute('aria-checked', 'true');

    await radios.nth(2).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('radio', { name: /吞币售货机/ })).toHaveAttribute('aria-checked', 'true');
    expect(new URL(page.url()).searchParams.get('level')).toBe('vending-machine');

    await page.goto(SIMPLE);
    await expect(radios).toHaveText([/地狱打印机/, /吞币售货机/]);
    await expect(page.getByRole('radio', { name: /吞币售货机/ })).toHaveAttribute('aria-checked', 'true');
  });

  test('a remembered unlisted level is ignored on a plain visit', async ({ game, page }) => {
    await page.addInitScript(() => localStorage.setItem('dailyboss:level', 'morning-coffee'));
    await page.goto(SIMPLE);
    await expect(game.titleScreen.getByRole('heading', { level: 1 })).toHaveText('地狱打印机');
    await expect(page.getByRole('radiogroup', { name: '选择副本' }).getByRole('radio')).toHaveCount(2);
  });

  test('starts on the payment menu and paying with coins leads to the coin fight', async ({ game, page }) => {
    await page.goto(LINK);
    await game.enterGame();
    await expect(game.phaseTitle).toHaveText('请选择付款方式');
    await expect(page.locator('.btn--action')).toHaveCount(3);
    await page.getByRole('button', { name: /投币/ }).click();
    await expect(game.phaseTitle).toHaveText('吞币');
    await expect(game.fight).toHaveAttribute('data-fight-id', 'vending-pay');
  });
});
