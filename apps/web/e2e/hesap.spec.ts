import {
  createActiveUser,
  expect,
  expectAccessible,
  invite,
  PASSWORD,
  readMailLink,
  signIn,
  test,
} from './support';

test('davet edilen kişi hesabını açar, girer, çıkar; bağlantı ikinci kez çalışmaz', async ({
  page,
  admin,
}) => {
  const { email, link } = await invite(admin);
  await page.goto(link);
  await expectAccessible(page);
  const password = page.getByLabel('Yeni parola');
  const submit = page.getByRole('button', { name: 'Hesabımı etkinleştir' });
  await password.fill('kısa');
  await submit.click();
  await expect(page.getByText('Parola en az 12 karakter olmalı')).toBeVisible();
  await expect(password).toBeFocused();

  await password.fill(PASSWORD);
  await submit.click();
  await expect(page.getByText('Hesabın etkin.')).toBeVisible();

  await signIn(page, email, PASSWORD);
  await expect(page.getByText('Henüz bir etkinlikte görevin yok.')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Çıkış yap' }).click();
  await expect(page).toHaveURL('/giris');
  await page.goto('/panel');
  await expect(page).toHaveURL('/giris');

  await page.goto(link);
  await password.fill(PASSWORD);
  await submit.click();
  await expect(page.getByText('daha önce kullanılmış')).toBeVisible();

  // Aynı sekmede yeni bir bağlantı açılınca eskisinin hatası ekranda kalmaz.
  const another = await invite(admin);
  await page.goto(another.link);
  await expect(page.getByText('daha önce kullanılmış')).toBeHidden();
  await password.fill(PASSWORD);
  await submit.click();
  await expect(page.getByText('Hesabın etkin.')).toBeVisible();
});

test('parolasını unutan kişi yenisini belirler ve öteki cihazdaki oturumu kapanır', async ({
  page,
  otherDevice,
  admin,
}) => {
  const email = await createActiveUser(admin);
  await signIn(otherDevice, email, PASSWORD);
  await expect(otherDevice).toHaveURL('/panel');

  await page.goto('/giris');
  await page.getByRole('link', { name: 'Parolamı unuttum' }).click();
  await page.getByLabel('E-posta').fill(email);
  await page.getByRole('button', { name: 'Bağlantı gönder' }).click();
  await expect(page.getByText(`${email} adresine kayıtlı bir hesap varsa`)).toBeVisible();
  await expectAccessible(page);

  const newPassword = `${PASSWORD} iki`;
  await page.goto(await readMailLink(admin, email, 'Parolanı yenile'));
  await page.getByLabel('Yeni parola').fill(newPassword);
  await page.getByRole('button', { name: 'Parolamı kaydet' }).click();
  await expect(page.getByText('Parolan değişti.')).toBeVisible();

  await otherDevice.reload();
  await expect(otherDevice).toHaveURL('/giris');
  await signIn(page, email, newPassword);
  await expect(page).toHaveURL('/panel');
});

test('yanlış parola hangi alanın hatalı olduğunu söylemez; eksik bağlantı açıklanır', async ({ page }) => {
  await signIn(page, 'olmayan@ornek.test', 'yanlış parola 123');
  await expect(page.getByText('E-posta ya da parola hatalı.')).toBeVisible();
  await expectAccessible(page);
  await page.goto('/hesap/etkinlestir');
  await expect(page.getByText('Bu bağlantı eksik görünüyor.')).toBeVisible();
  await expectAccessible(page);
});

test('cevap yarıda kesilirse form kilitli kalmaz, yeniden denenebilir', async ({ page }) => {
  await page.route('**/api/auth/sign-in/email', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"yarim":' }),
  );
  await signIn(page, 'biri@ornek.test', PASSWORD);
  await expect(page.getByText('Bir şeyler ters gitti.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Giriş yap' })).toBeEnabled();
});

test('herkese açık ana sayfa yayındaki etkinliği gösterir ve sıkı CSP ile gelir', async ({ page }) => {
  const response = await page.goto('/');
  const policy = response!.headers()['content-security-policy'];
  expect(policy).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic';/);
  expect(policy).not.toContain('unsafe');
  await expect(page.getByRole('heading', { name: 'Örnek Oyun Kampı ve Game Jam' })).toBeVisible();
  await expectAccessible(page);
});
