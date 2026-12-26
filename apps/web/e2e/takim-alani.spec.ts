import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { Me } from '../lib/server-api';
import { expect, signIn, test } from './support';

async function expectNoOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
}

test('takım görev bitirir, günlük yazar ve destek cevabını görür', async ({ admin, page, otherDevice }) => {
  const suffix = randomUUID().slice(0, 8);
  const taskTitle = `Mekanik denemesi ${suffix}`;
  const logTitle = `Prova günlüğü ${suffix}`;
  const ticketTitle = `Sunum desteği ${suffix}`;
  const logBody = '<b>İlk prova tamamlandı.</b>';
  const resolution = 'Salon 14.00’te hazır olacak.';

  // Kayıtların kapalı düzenleme formlarında da aynı alanlar var; yalnızca açılan form doldurulur.
  const openForm = page.locator('details[open]');

  await page.setViewportSize({ width: 360, height: 800 });
  await otherDevice.setViewportSize({ width: 360, height: 800 });
  await signIn(page, 'ornek-jam-alacakaranlik-3@ornek.test', process.env.SEED_PASSWORD!);
  await expect(page).toHaveURL(/\/panel(?:[/?]|$)/);
  const response = await page.request.get('/api/me');
  await expect(response).toBeOK();
  const { roles } = (await response.json()) as Me;
  const event = roles.find(({ eventSlug }) => eventSlug === 'ornek-jam-alacakaranlik');
  expect(event).toBeDefined();
  const panel = `/panel/${event!.eventId}`;
  const workspace = `${panel}/takimim`;
  await page.goto(workspace);
  await page.getByRole('link', { name: 'Görevler', exact: true }).click();
  await page.getByText('Görev ekle', { exact: true }).click();
  await openForm.getByLabel('Görev başlığı', { exact: true }).fill(taskTitle);
  await openForm.getByLabel('Açıklama', { exact: true }).fill('uzun'.repeat(80));
  await page.getByRole('button', { name: 'Görevi ekle', exact: true }).click();
  const task = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: taskTitle }) });
  await expect(task).toBeVisible();
  await task.getByLabel('Durum', { exact: true }).selectOption('done');
  await task.getByRole('button', { name: 'Durumu güncelle' }).click();
  await expect(
    page.getByRole('region', { name: 'Bitti' }).getByRole('heading', { name: taskTitle }),
  ).toBeVisible();
  await expectNoOverflow(page);

  await page.getByRole('link', { name: 'Geliştirme günlüğü', exact: true }).click();
  await page.getByText('Günlük kaydı ekle', { exact: true }).click();
  await openForm.getByLabel('Başlık', { exact: true }).fill(logTitle);
  await openForm.getByLabel('Günlük metni', { exact: true }).fill(logBody);
  await page.getByRole('button', { name: 'Günlüğe yaz' }).click();
  const log = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: logTitle }) });
  await expect(log.getByRole('paragraph').filter({ hasText: logBody })).toBeVisible();
  await expectNoOverflow(page);

  await page
    .getByRole('navigation', { name: 'Takım çalışma alanı' })
    .getByRole('link', { name: 'Destek talepleri' })
    .click();
  await page.getByText('Destek talebi aç', { exact: true }).click();
  await openForm.getByLabel('Konu', { exact: true }).fill(ticketTitle);
  await openForm.getByLabel('Açıklama', { exact: true }).fill('Sunumdan önce salonu deneyebilir miyiz?');
  await page.getByRole('button', { name: 'Talebi gönder' }).click();
  const memberTicket = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: ticketTitle }) });
  await expect(memberTicket.getByText('Açık', { exact: true })).toBeVisible();
  await expectNoOverflow(page);

  const { cookies } = await admin.storageState();
  await otherDevice.context().addCookies(cookies);
  await otherDevice.goto(`${panel}/destek`);
  const staffTicket = otherDevice.getByRole('listitem').filter({
    has: otherDevice.getByRole('heading', { name: ticketTitle }),
  });
  await staffTicket.getByRole('button', { name: 'Üstlen', exact: true }).click();
  await staffTicket.getByLabel('Cevap', { exact: true }).fill(resolution);
  await staffTicket.getByRole('button', { name: 'Cevapla ve çöz' }).click();
  await expect(staffTicket.getByText('Çözüldü', { exact: true })).toBeVisible();
  await expectNoOverflow(otherDevice);

  await page.reload();
  await expect(memberTicket.getByRole('paragraph').filter({ hasText: resolution })).toBeVisible();
  await expect(memberTicket.getByText('Çözüldü', { exact: true })).toBeVisible();
  await expectNoOverflow(page);
});
