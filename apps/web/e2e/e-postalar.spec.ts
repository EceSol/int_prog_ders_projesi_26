import { randomUUID } from 'node:crypto';
import { expect, signIn, test } from './support';

const EVENT = 'Örnek Oyun Kampı ve Game Jam';

test('organizatör gönderilen e-postayı listede görür ve hatırlatma şablonunu düzenler', async ({ page }) => {
  test.setTimeout(65000);
  await signIn(page, 'organizator@ornek.test', process.env.SEED_PASSWORD!);
  await page.getByRole('link', { name: EVENT }).click();
  await page.getByRole('link', { name: 'Duyurular', exact: true }).click();
  await page.getByText('Yeni duyuru', { exact: true }).click();
  await page.getByLabel('Başlık', { exact: true }).fill('E-posta denemesi ' + randomUUID());
  await page.getByLabel('Duyuru metni').fill('Salon ikinci katta.');
  await page.getByRole('checkbox', { name: 'Jüri', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Seçilen kişilere e-posta da gönder' }).check();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Duyuruyu kaydet' }).click();
  await expect(page.getByText('Duyuru kaydedildi.')).toBeVisible();

  await page.getByRole('link', { name: 'E-postalar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'E-postalar', exact: true })).toBeVisible();
  const sent = page.getByRole('listitem').filter({ hasText: 'juri@ornek.test' }).first();
  await expect(async () => {
    await page.reload();
    await expect(sent.getByText('Gönderildi', { exact: true })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20000 });

  await page.getByText('Etkinlik hatırlatması', { exact: true }).click();
  const body = page.getByLabel('E-posta metni', { exact: true });
  await expect(body).toHaveValue(/\{\{ url \}\}/);
  await body.fill('Merhaba {{ name }}, {{ message }}');
  await page.getByRole('button', { name: 'Şablonu kaydet', exact: true }).click();
  await expect(page.getByText('Metinde şu bağlantı kalmalı: {{ url }}')).toBeVisible();
  await body.fill('Merhaba {{ name }}, {{ message }} {{ url }}');
  await page.getByRole('button', { name: 'Şablonu kaydet', exact: true }).click();
  await expect(page.getByText('E-posta şablonu kaydedildi.', { exact: true })).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Varsayılana dön', exact: true }).click();
  await expect(page.getByText('Varsayılan şablona dönüldü.', { exact: true })).toBeVisible();

  await page.setViewportSize({ width: 360, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('ziyaretçi etkinlikleri ada ve yıla göre süzer', async ({ page }) => {
  await page.goto('/');
  const list = page.getByRole('region', { name: 'Etkinlikler', exact: true });
  await list.getByLabel('Etkinlik ara').fill('ÖRNEK OYUN');
  await list.getByRole('button', { name: 'Süz' }).click();
  await expect(page).toHaveURL(/ara=/);
  await expect(list.getByRole('link', { name: EVENT })).toBeVisible();
  await expect(list.getByLabel('Etkinlik ara')).toHaveValue('ÖRNEK OYUN');

  await list.getByLabel('Etkinlik ara').fill('olmayan etkinlik');
  await list.getByRole('button', { name: 'Süz' }).click();
  await expect(list.getByText('Aramana uyan etkinlik yok.')).toBeVisible();
  await list.getByRole('link', { name: 'Süzgeci temizle' }).click();
  await expect(list.getByRole('link', { name: EVENT })).toBeVisible();
});
