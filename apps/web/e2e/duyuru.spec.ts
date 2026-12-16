import { randomUUID } from 'node:crypto';
import { expect, signIn, test } from './support';

test('organizatörün jüriye gönderdiği duyuru panelde okunur ve herkese açık sayfaya çıkmaz', async ({
  page,
  otherDevice: juror,
}) => {
  test.setTimeout(65000);
  const title = 'Salon değişikliği ' + randomUUID();
  const name = 'Örnek Oyun Kampı ve Game Jam';
  await signIn(page, 'organizator@ornek.test', process.env.SEED_PASSWORD!);
  await page.getByRole('link', { name }).click();
  await page.getByRole('link', { name: 'Duyurular', exact: true }).click();
  await page.getByText('Yeni duyuru', { exact: true }).click();
  await page.getByLabel('Başlık', { exact: true }).fill(title);
  await page.getByLabel('Duyuru metni').fill('Jüri toplantısı ikinci katta yapılacak.');
  await page.getByRole('checkbox', { name: 'Jüri', exact: true }).check();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Duyuruyu kaydet' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await juror.goto('/etkinlik/ornek-game-jam');
  await expect(juror.getByRole('heading', { name })).toBeVisible();
  await expect(juror.getByText(title)).toHaveCount(0);
  await signIn(juror, 'juri@ornek.test', process.env.SEED_PASSWORD!);
  await juror.getByRole('link', { name }).click();
  await juror.getByRole('link', { name: 'Duyurular', exact: true }).click();
  const item = juror.getByRole('article').filter({ hasText: title });
  await item.getByRole('button', { name: 'Okundu işaretle' }).click();
  await expect(item.getByText(/Okundu ·/)).toBeVisible();
  await juror.setViewportSize({ width: 360, height: 720 });
  await expect.poll(() => juror.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});
