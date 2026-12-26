import { expect, test } from './support';

test('arşiv etkinliğinin raporu telefonda açılır ve CSV iner', async ({ page, admin }) => {
  const query = new URLSearchParams({ search: 'Kıyı Game Jam', status: 'archived' });
  const response = await admin.get(`/api/admin/events?${query}`);
  expect(response.status()).toBe(200);
  const { items } = (await response.json()) as { items: { id: string; slug: string }[] };
  const event = items.find(({ slug }) => slug === 'ornek-jam-kiyi');
  expect(event).toBeDefined();

  await page.context().addCookies((await admin.storageState()).cookies);
  await page.setViewportSize({ width: 360, height: 720 });
  await page.goto(`/panel/${event!.id}`);
  const menu = page.getByRole('navigation', { name: 'Etkinlik bölümleri' });
  await menu.locator('summary').click();
  await menu.getByRole('link', { name: 'Raporlar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Raporlar', level: 1 })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Kategoriye göre' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Yarışma' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);

  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'CSV olarak indir' }).click();
  const csv = await download;
  expect(csv.suggestedFilename()).toBe('etkinlik-raporu.csv');
  expect(await csv.failure()).toBeNull();
});
