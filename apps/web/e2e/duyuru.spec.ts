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

  await test.step('Organizatör e-posta şablonunu özelleştirir ve varsayılana döner', async () => {
    const editor = page.getByText('Duyuru e-posta şablonu', { exact: true });
    const subject = page.getByLabel('E-posta konusu', { exact: true });
    const body = page.getByLabel('E-posta metni', { exact: true });
    const customSubject = `${title} · {{ eventName }} · {{ title }}`;
    const customBody = 'Merhaba {{ name }},\n\n{{ body }}\n\nPanelde oku: {{ url }}';

    await editor.click();
    await subject.fill(customSubject);
    await body.fill(customBody);
    await page.getByRole('button', { name: 'Şablonu kaydet', exact: true }).click();
    await expect(page.getByText('E-posta şablonu kaydedildi.', { exact: true })).toBeVisible();

    await page.reload();
    await editor.click();
    await expect(subject).toHaveValue(customSubject);
    await expect(body).toHaveValue(customBody);
    await expect(page.getByText('Özel şablon kullanılıyor.', { exact: true })).toBeVisible();

    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Varsayılana dön', exact: true }).click();
    await expect(page.getByText('Varsayılan şablona dönüldü.', { exact: true })).toBeVisible();
    await expect(page.getByText('Varsayılan şablon kullanılıyor.', { exact: true })).toBeVisible();
    await expect(subject).toHaveValue('{{ eventName }} · {{ title }}');
    await expect(body).toHaveValue('{{ body }}\n\nDuyurulara git\n{{ url }}');
    await editor.click();
  });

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
  await expect(juror.getByText('Duyuru e-posta şablonu', { exact: true })).toHaveCount(0);
  const item = juror.getByRole('article').filter({ hasText: title });
  await item.getByRole('button', { name: 'Okundu işaretle' }).click();
  await expect(item.getByText(/Okundu ·/)).toBeVisible();
  await juror.setViewportSize({ width: 360, height: 720 });
  await expect.poll(() => juror.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});
