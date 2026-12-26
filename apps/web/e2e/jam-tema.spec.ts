import { randomUUID } from 'node:crypto';
import { toInputValue } from '../lib/time';
import { expect, test } from './support';

test('yarışma teması ve açıklanma zamanı kaydedilir ve sayfa yenilenince korunur', async ({
  admin,
  context,
  page,
}) => {
  const now = Math.floor(Date.now() / 60_000) * 60_000;
  const at = (hours: number) => new Date(now + hours * 3_600_000).toISOString();
  const created = await admin.post('/api/events', {
    data: { name: 'Yarışma teması denemesi', slug: `jam-tema-${randomUUID()}`, year: 2026 },
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const jam = `/api/events/${id}/jam`;
  const schedule = await admin.put(`${jam}/schedule`, {
    data: { startsAt: at(2), submissionDeadline: at(5) },
  });
  await expect(schedule).toBeOK();

  const { cookies } = await admin.storageState();
  await context.addCookies(cookies);
  await page.goto(`/panel/${id}/jam`);

  const section = page.getByRole('region', { name: 'Yarışma teması', exact: true });
  const title = section.getByLabel('Tema başlığı', { exact: true });
  const description = section.getByLabel('Tema açıklaması', { exact: true });
  const reveal = section.getByLabel('Açıklanma zamanı', { exact: true });
  const themeTitle = 'Tersine akan şehir';
  const themeDescription = 'Zamanın geriye doğru aktığı bir şehirde geçen oyunlar.';
  const revealAt = at(1);
  const revealInput = toInputValue(revealAt);

  await expect(title).toHaveValue('');
  await title.fill(themeTitle);
  await description.fill(themeDescription);
  await reveal.fill(revealInput);
  await section.getByRole('button', { name: 'Yarışma temasını kaydet', exact: true }).click();
  await expect(section.getByText('Kaydedildi.', { exact: true })).toBeVisible();

  await page.reload();
  await expect(title).toHaveValue(themeTitle);
  await expect(description).toHaveValue(themeDescription);
  await expect(reveal).toHaveValue(revealInput);
});
