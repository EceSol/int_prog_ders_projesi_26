import { expect, signIn, test } from './support';

test('jüri üyesi kendi puanlama ekranına gider ve yönetim bağlantılarını görmez', async ({ page }) => {
  await signIn(page, 'juri@ornek.test', process.env.SEED_PASSWORD!);
  await page.getByRole('link', { name: 'Örnek Oyun Kampı ve Game Jam' }).click();
  await page.getByRole('link', { name: 'Değerlendirme', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Değerlendireceğim oyunlar' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ödüller' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Atamalar ve sıralama' })).toHaveCount(0);
  await page.setViewportSize({ width: 360, height: 740 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('organizatör jüri ölçütlerine ve ödüllere erişir', async ({ page }) => {
  await signIn(page, 'organizator@ornek.test', process.env.SEED_PASSWORD!);
  await page.getByRole('link', { name: 'Örnek Oyun Kampı ve Game Jam' }).click();
  await page.getByRole('link', { name: 'Değerlendirme', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Jüri atamaları' })).toBeVisible();
  await page.getByRole('link', { name: 'Ölçütler', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Etkin ölçütler' })).toBeVisible();
  await page.getByRole('link', { name: 'Ödüller', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ödül kategorileri' })).toBeVisible();
  await page.getByRole('link', { name: /Oyunları, halk oylamasını/ }).click();
  await expect(page.getByRole('heading', { name: 'Oyunlar', exact: true })).toBeVisible();
});
