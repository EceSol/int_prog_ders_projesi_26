import { randomUUID } from 'node:crypto';
import { expect, signIn, test } from './support';

test('katılımcı paylaşır, görevli etkileşime girer ve organizatör paylaşımı gizler', async ({
  page,
  otherDevice: organizer,
}) => {
  test.setTimeout(65_000);
  const description = 'Atölye paylaşımı ' + randomUUID();
  const comment = 'Renk çalışması tamamlandı.';
  const report = 'Bu paylaşımın incelenmesini istiyorum.';
  const event = 'Alacakaranlık Game Jam';
  await signIn(page, 'ornek-jam-alacakaranlik-3@ornek.test', process.env.SEED_PASSWORD!);
  await page.getByRole('link', { name: event }).click();
  await page.getByRole('link', { name: 'Paylaşımlar', exact: true }).click();

  await page.getByText('Yeni gönderi', { exact: true }).click();
  const newPost = page.locator('details[open]').filter({
    has: page.getByRole('button', { name: 'Gönderiyi paylaş', exact: true }),
  });
  await newPost.getByLabel('Açıklama', { exact: true }).fill(description);
  await newPost.getByRole('button', { name: 'Gönderiyi paylaş', exact: true }).click();
  const card = page
    .getByRole('article', { name: 'Paylaşım' })
    .filter({ has: page.locator('p').filter({ hasText: description }) });
  await expect(card).toBeVisible();

  await signIn(organizer, 'organizator@ornek.test', process.env.SEED_PASSWORD!);
  await organizer.getByRole('link', { name: event }).click();
  await organizer.getByRole('link', { name: 'Paylaşımlar', exact: true }).click();
  const otherCard = organizer.getByRole('article', { name: 'Paylaşım' }).filter({
    has: organizer.locator('p').filter({ hasText: description }),
  });
  await otherCard.getByRole('button', { name: 'Beğen', exact: true }).click();
  await expect(otherCard.getByText('1 beğeni · 0 yorum')).toBeVisible();
  await otherCard.getByLabel('Yorum', { exact: true }).fill(comment);
  await otherCard.getByRole('button', { name: 'Yorum ekle' }).click();
  await expect(otherCard.locator('p').filter({ hasText: comment })).toBeVisible();
  await otherCard.getByText('Uygunsuz içerik bildir', { exact: true }).click();
  const reportForm = otherCard.locator('details[open]').filter({
    has: organizer.getByRole('button', { name: 'Bildirimi gönder', exact: true }),
  });
  await reportForm.getByLabel('Bildirim gerekçesi').fill(report);
  await reportForm.getByRole('button', { name: 'Bildirimi gönder' }).click();
  await expect(otherCard.getByText('Bu gönderiyi bildirdin.')).toBeVisible();

  await organizer.getByRole('link', { name: 'Moderasyon', exact: true }).click();
  await expect(organizer.getByRole('cell', { name: report, exact: true })).toBeVisible();
  await otherCard.getByText('Moderasyon kararı', { exact: true }).click();
  const decision = otherCard.locator('details[open]').filter({
    has: organizer.getByRole('button', { name: 'Kararı kaydet', exact: true }),
  });
  await decision.getByLabel('Karar', { exact: true }).selectOption('hide');
  await decision.getByLabel('Karar gerekçesi', { exact: true }).fill('İnceleme sonuçlanana kadar gizlendi.');
  await decision.getByRole('button', { name: 'Kararı kaydet' }).click();
  await expect(otherCard.getByText('Gizlendi', { exact: true })).toBeVisible();

  await page.reload();
  await expect(card.getByText('Gizlendi', { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Beğen', exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 360, height: 720 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});
