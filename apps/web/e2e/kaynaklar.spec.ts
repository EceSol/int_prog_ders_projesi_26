import { formatKurus } from '@gamejam/shared';
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { BudgetView } from '../lib/resources';
import type { Me } from '../lib/server-api';
import { expect, signIn, test } from './support';

async function expectNoOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
}

test('organizatör gider ekler, toplamı görür ve takıma ekipman ayırır', async ({
  admin,
  page,
  otherDevice,
}) => {
  const suffix = randomUUID().slice(0, 8);
  const description = 'Atölye gideri ' + suffix;
  const equipment = 'Ses kayıt cihazı ' + suffix;
  const teamName = 'Gece Vardiyası';
  await page.setViewportSize({ width: 360, height: 800 });
  await otherDevice.setViewportSize({ width: 360, height: 800 });
  await signIn(page, 'organizator@ornek.test', process.env.SEED_PASSWORD!);
  const { roles } = (await (await page.request.get('/api/me')).json()) as Me;
  const event = roles.find(({ eventSlug }) => eventSlug === 'ornek-jam-alacakaranlik');
  expect(event).toBeDefined();
  const api = `/api/events/${event!.eventId}`;
  const panel = `/panel/${event!.eventId}`;

  const category = await admin.post(api + '/budget/categories', { data: { name: 'Atölye ' + suffix } });
  expect(category.status()).toBe(201);
  const { id: categoryId } = (await category.json()) as { id: string };
  const { totals } = (await (await admin.get(api + '/budget')).json()) as BudgetView;
  await page.goto(panel + '/butce');
  await page.getByText('Bütçe kalemi ekle', { exact: true }).click();
  const openForm = page.locator('details[open]').locator('form');
  await openForm.getByLabel('Tür', { exact: true }).selectOption('expense');
  await openForm.getByLabel('Kategori', { exact: true }).selectOption(categoryId);
  await openForm.getByLabel('Açıklama', { exact: true }).fill(description);
  await openForm.getByLabel('Planlanan tutar (TL)', { exact: true }).fill('155,75');
  await openForm.getByLabel('Gerçekleşen tutar (TL)', { exact: true }).fill('122,25');
  await openForm.getByLabel('Tarih', { exact: true }).fill('2026-12-20');
  await openForm.getByRole('button', { name: 'Ekle', exact: true }).click();
  await expect(
    page.getByRole('rowheader').filter({ has: page.getByRole('paragraph').filter({ hasText: description }) }),
  ).toBeVisible();
  const summary = page.getByRole('region', { name: 'Bütçe özeti' });
  await expect(summary.locator('dd').nth(2)).toHaveText(formatKurus(totals.plannedExpenseKurus + 15_575));
  await expect(summary.locator('dd').nth(3)).toHaveText(formatKurus(totals.actualExpenseKurus + 12_225));
  await expectNoOverflow(page);

  await page.goto(panel + '/kaynaklar');
  await page.getByText('Kaynak ekle', { exact: true }).click();
  await openForm.getByLabel('Kaynak adı', { exact: true }).fill(equipment);
  await openForm.getByLabel('Adet', { exact: true }).fill('2');
  await openForm.getByRole('button', { name: 'Ekle', exact: true }).click();
  await expect(page.getByRole('heading', { name: equipment, exact: true })).toBeVisible();
  await page.getByText('Kaynak ekle', { exact: true }).click();
  await page.getByText('Takıma kaynak ayır', { exact: true }).click();
  await openForm.getByLabel('Kaynak', { exact: true }).selectOption({ label: equipment });
  await openForm.getByLabel('Takım', { exact: true }).selectOption({ label: teamName });
  await openForm.getByLabel('Adet', { exact: true }).fill('1');
  await openForm.getByRole('button', { name: 'Ekle', exact: true }).click();
  const allocations = page.getByRole('region', { name: 'Takım tahsisleri' });
  const allocation = allocations
    .getByRole('listitem')
    .filter({ has: allocations.getByRole('heading', { name: equipment }) });
  await expect(allocation.getByRole('paragraph').filter({ hasText: teamName + ' · 1 adet' })).toBeVisible();
  await expectNoOverflow(page);

  await signIn(otherDevice, 'ornek-jam-alacakaranlik-3@ornek.test', process.env.SEED_PASSWORD!);
  await otherDevice.goto(panel + '/takimim');
  const own = otherDevice.getByRole('region', { name: 'Takıma ayrılan kaynaklar' });
  await expect(own.getByRole('heading', { name: equipment })).toBeVisible();
  await expectNoOverflow(otherDevice);
});
