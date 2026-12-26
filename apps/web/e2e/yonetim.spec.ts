import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { createActiveUser, expect, PASSWORD, signIn, test } from './support';

async function mobile(page: Page) {
  await page.setViewportSize({ width: 360, height: 720 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
}

test('organizatör ekip rolü verir ve gerekçeyle kaldırır', async ({ page, admin }) => {
  await page.context().addCookies((await admin.storageState()).cookies);
  const name = 'Ekip denemesi ' + randomUUID();
  const created = await admin.post('/api/events', {
    data: { slug: 'ekip-' + randomUUID(), name, year: 2027 },
  });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  await page.goto('/panel/' + id);
  await page.getByRole('link', { name: 'Ekip', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ekip', exact: true })).toBeVisible();

  const email = 'juri-' + randomUUID() + '@ornek.test';
  await page.getByLabel('Ad soyad').fill('Selen Örnek');
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Rol', { exact: true }).selectOption('jury');
  await page.getByRole('button', { name: 'Rol ver' }).click();
  const row = page.getByRole('listitem').filter({ hasText: email });
  await expect(row.getByText('Jüri · Etkinleştirme bekliyor')).toBeVisible();
  await row.getByText('Rolü kaldır', { exact: true }).click();
  await row.getByLabel('Gerekçe').fill('Deneme görevi sona erdi.');
  await mobile(page);
  page.once('dialog', (dialog) => dialog.accept());
  await row.getByRole('button', { name: 'Rolü kaldır' }).click();
  await expect(row).toHaveCount(0);
});

test('yönetici hesap açar, arar ve gerekçeyle pasifleştirir', async ({ page, admin }) => {
  await page.context().addCookies((await admin.storageState()).cookies);
  await page.goto('/panel/yonetim');
  await page.getByRole('link', { name: 'Kullanıcı yönetimi' }).click();
  await expect(page.getByRole('heading', { name: 'Kullanıcı yönetimi' })).toBeVisible();
  const email = 'hesap-' + randomUUID() + '@ornek.test';
  await page.getByLabel('Ad soyad').fill('Örnek Yönetim Kişisi');
  await page.getByLabel('E-posta', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Hesap aç' }).click();
  await expect(page.getByText(/Hesap açıldı/)).toBeVisible();

  await page.getByRole('searchbox').fill(email);
  await page.getByRole('button', { name: 'Ara', exact: true }).click();
  const row = page.getByRole('listitem').filter({ hasText: email });
  await row.getByText('Pasifleştir', { exact: true }).click();
  await row.getByLabel('Gerekçe').fill('Örnek hesap kapatıldı.');
  await mobile(page);
  page.once('dialog', (dialog) => dialog.accept());
  await row.getByRole('button', { name: 'Pasifleştir' }).click();
  await expect(row.getByText('Pasif', { exact: true })).toBeVisible();
});

test('hesap sahibi telefonunu kaydeder ve açık oturumunu görür', async ({ page, admin }) => {
  const email = await createActiveUser(admin);
  await signIn(page, email, PASSWORD);
  await page.getByRole('link', { name: 'Hesabım' }).click();
  await expect(page.getByRole('heading', { name: 'Hesabım' })).toBeVisible();
  await page.getByLabel('Telefon').fill('0555 123 45 67');
  await page.getByRole('button', { name: 'Kaydet', exact: true }).click();
  await expect(page.getByText('Kaydedildi.', { exact: true })).toBeVisible();
  await expect(page.getByText('Bu oturum', { exact: true })).toBeVisible();
  await page.getByLabel('Eski parola').fill(PASSWORD);
  await page.getByLabel('Yeni parola').fill('kısa');
  await page.getByRole('button', { name: 'Parolayı değiştir' }).click();
  await expect(page.getByText('Parola en az 12 karakter olmalı')).toBeVisible();
  await mobile(page);
});

test('tema görseli taramadayken kaydedilemez ve kaldırılabilir', async ({ page, admin }) => {
  await page.context().addCookies((await admin.storageState()).cookies);
  const created = await admin.post('/api/events', {
    data: { slug: 'tema-' + randomUUID(), name: 'Tema görseli denemesi', year: 2027 },
  });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  // Arayüzde bekleme durumunu tarayıcının hızından bağımsız dene.
  await page.route('**/files/theme-image/*', (route) => route.fulfill({ json: { status: 'quarantined' } }));
  await page.goto('/panel/' + id + '/ayarlar/tema');
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const logo = page.getByLabel('Logo', { exact: true });
  await logo.setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  const upload = page.getByRole('button', { name: 'Yükle', exact: true });
  await upload.first().click();
  await expect(page.getByText('Güvenlik taraması bekleniyor.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Yeni sürüm olarak kaydet' })).toBeDisabled();
  await page.getByRole('button', { name: 'Görseli kaldır' }).click();
  await expect(page.getByRole('button', { name: 'Yeni sürüm olarak kaydet' })).toBeEnabled();
  await mobile(page);
});
