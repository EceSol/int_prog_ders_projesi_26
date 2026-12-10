import { expect, expectAccessible, readMailLink, SEED_PASSWORD, signIn, test, uniqueEmail } from './support';

const PASSWORD = 'mavi halı üstünde dinozor';

test('davet edilen kişi hesabını açar, girer, çıkar; bağlantı ikinci kez çalışmaz', async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, 'yonetici@ornek.test', SEED_PASSWORD);
  await expect(page.getByRole('heading', { name: 'Etkinliklerim' })).toBeVisible();
  await expectAccessible(page);
  const email = uniqueEmail('davetli');
  const created = await page.request.post('/api/admin/users', {
    data: { email, name: 'Davetli Kişi' },
    headers: { origin: baseURL! },
  });
  expect(created.status()).toBe(201);
  const link = await readMailLink(page, email, 'etkinleştir');

  const guest = await (await browser.newContext({ baseURL })).newPage();
  await guest.goto(link);
  await expectAccessible(guest);
  const password = guest.getByLabel('Yeni parola');
  await password.fill('kısa');
  await guest.getByRole('button', { name: 'Hesabımı etkinleştir' }).click();
  await expect(guest.getByText('Parola en az 12 karakter olmalı')).toBeVisible();
  await expect(password).toBeFocused();

  await password.fill(PASSWORD);
  await guest.getByRole('button', { name: 'Hesabımı etkinleştir' }).click();
  await expect(guest.getByText('Hesabın etkin.')).toBeVisible();

  await signIn(guest, email, PASSWORD);
  await expect(guest.getByText('Henüz bir etkinlikte görevin yok.')).toBeVisible();
  await guest.getByRole('button', { name: 'Çıkış yap' }).click();
  await expect(guest).toHaveURL('/giris');
  await guest.goto('/panel');
  await expect(guest).toHaveURL('/giris');

  await guest.goto(link);
  await guest.getByLabel('Yeni parola').fill(PASSWORD);
  await guest.getByRole('button', { name: 'Hesabımı etkinleştir' }).click();
  await expect(guest.getByText('daha önce kullanılmış')).toBeVisible();
});

test('parolasını unutan kişi yenisini belirler ve öteki cihazdaki oturumu kapanır', async ({
  page,
  browser,
  baseURL,
}) => {
  const email = 'yardimci@ornek.test';
  const otherDevice = await (await browser.newContext({ baseURL })).newPage();
  await signIn(otherDevice, email, SEED_PASSWORD);
  await expect(otherDevice).toHaveURL('/panel');

  await page.goto('/giris');
  await page.getByRole('link', { name: 'Parolamı unuttum' }).click();
  await page.getByLabel('E-posta').fill(email);
  await page.getByRole('button', { name: 'Bağlantı gönder' }).click();
  await expect(page.getByText('Bu adrese kayıtlı bir hesap varsa')).toBeVisible();
  await expectAccessible(page);

  await page.goto(await readMailLink(page, email, 'Parolanı yenile'));
  // Aynı parola yeniden verilir: test tekrar çalıştırılabilsin.
  await page.getByLabel('Yeni parola').fill(SEED_PASSWORD);
  await page.getByRole('button', { name: 'Parolamı kaydet' }).click();
  await expect(page.getByText('Parolan değişti.')).toBeVisible();

  await otherDevice.reload();
  await expect(otherDevice).toHaveURL('/giris');
});

test('yanlış parola hangi alanın hatalı olduğunu söylemez; eksik bağlantı açıklanır', async ({ page }) => {
  await signIn(page, uniqueEmail('olmayan'), 'yanlış parola 123');
  await expect(page.getByText('E-posta ya da parola hatalı.')).toBeVisible();
  await expectAccessible(page);
  await page.goto('/hesap/etkinlestir');
  await expect(page.getByText('Bu bağlantı eksik görünüyor.')).toBeVisible();
  await expectAccessible(page);
});

test('herkese açık ana sayfa yayındaki etkinliği gösterir ve sıkı CSP ile gelir', async ({ page }) => {
  const response = await page.goto('/');
  const policy = response!.headers()['content-security-policy'];
  expect(policy).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic';/);
  expect(policy).not.toContain('unsafe');
  await expect(page.getByRole('heading', { name: 'Örnek Oyun Kampı ve Game Jam' })).toBeVisible();
  await expectAccessible(page);
});
