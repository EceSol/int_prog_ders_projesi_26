import { expect, test } from './support';

test('arşivdeki oyun tarayıcıda oynanır ve telefonda taşmaz', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await page.goto('/etkinlik/ornek-jam-kiyi/oyunlar');
  await page
    .getByRole('link', { name: /Çekilen Sular/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: 'Çekilen Sular', level: 1 })).toBeVisible();
  const game = page.frameLocator('iframe');
  if (!(await page.locator('iframe').count())) await page.getByRole('button', { name: /oyna/i }).click();
  await game.getByRole('button', { name: 'Oyna' }).click();
  await expect(game.getByRole('status')).toContainText('Toplanan kabuk: 0/8');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});
