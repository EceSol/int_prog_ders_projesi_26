import AxeBuilder from '@axe-core/playwright';
import {
  type APIRequestContext,
  type BrowserContext,
  expect,
  type Page,
  test as base,
} from '@playwright/test';
import { randomUUID } from 'node:crypto';

const PASSWORD = 'mavi halı üstünde dinozor';
const MAILPIT = 'http://localhost:8025/api/v1';

interface TestFixtures {
  problems: string[];
  /** Kendi çerezleri olan ikinci bir tarayıcı. */
  otherDevice: Page;
}
interface WorkerFixtures {
  /** Yönetici oturumuyla API istekleri. Giriş hız sınırını harcamamak için bir kez girilir. */
  admin: APIRequestContext;
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  /** Bütün sayfaların konsolu izlenir: CSP'nin engellediği bir betik ya da stil testi düşürür. */
  problems: [
    async ({ context }, use) => {
      const problems: string[] = [];
      watch(context, problems);
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
  otherDevice: async ({ browser, baseURL, contextOptions, problems }, use) => {
    const context = await browser.newContext({ ...contextOptions, baseURL });
    watch(context, problems);
    await use(await context.newPage());
    await context.close();
  },
  admin: [
    async ({ playwright }, use) => {
      const baseURL = 'http://localhost:3000';
      const request = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
      const data = { email: 'yonetici@ornek.test', password: process.env.SEED_PASSWORD };
      expect((await request.post('/api/auth/sign-in/email', { data })).status()).toBe(200);
      await use(request);
      await request.dispose();
    },
    { scope: 'worker' },
  ],
});
export { expect, PASSWORD };

function watch(context: BrowserContext, problems: string[]) {
  context.on('console', (message) => {
    // 4xx cevaplar beklenen durumlardır ve tarayıcı onları da hata diye yazar.
    const isExpected = message.text().startsWith('Failed to load resource');
    if (message.type() === 'error' && !isExpected) problems.push(message.text());
  });
  context.on('weberror', (error) => problems.push(String(error.error())));
}

/** Her test kendi kişisini açar: önceki çalıştırmanın e-postası ya da parolası karışmaz. */
export async function invite(admin: APIRequestContext) {
  const email = `kisi-${randomUUID()}@ornek.test`;
  const response = await admin.post('/api/admin/users', { data: { email, name: 'Deneme Kişisi' } });
  expect(response.status()).toBe(201);
  return { email, link: await readMailLink(admin, email, 'etkinleştir') };
}

export async function createActiveUser(admin: APIRequestContext) {
  const { email, link } = await invite(admin);
  const data = { token: new URL(link).hash.slice(1), password: PASSWORD };
  expect((await admin.post('/api/account/activate', { data })).status()).toBe(204);
  return email;
}

/** Bütün testler aynı IP'den girer. Giriş sınırı dolduysa sınır gevşetilmez, sunucunun verdiği süre beklenir. */
export async function signIn(page: Page, email: string, password: string) {
  await page.goto('/giris');
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Parola', { exact: true }).fill(password);
  const submit = async () => {
    const answer = page.waitForResponse('**/api/auth/sign-in/email');
    await page.getByRole('button', { name: 'Giriş yap' }).click();
    return answer;
  };
  let response = await submit();
  if (response.status() === 429) {
    const wait = (Number(response.headers()['x-retry-after'] ?? 60) + 1) * 1000;
    base.setTimeout(base.info().timeout + wait);
    await page.waitForTimeout(wait);
    response = await submit();
    expect(response.status()).not.toBe(429);
  }
  // Girişten sonraki yönlendirme bitmeden test başka sayfaya giderse iki geçiş çakışır.
  if (response.ok()) await page.waitForURL((url) => url.pathname !== '/giris');
}

/** Mailpit'e düşen e-postadaki bağlantı. */
export async function readMailLink(request: APIRequestContext, to: string, subject: string): Promise<string> {
  const query = encodeURIComponent(`to:"${to}" subject:"${subject}"`);
  let id: string | undefined;
  await expect(async () => {
    const response = await request.get(`${MAILPIT}/search?query=${query}`);
    const { messages } = (await response.json()) as { messages: { ID: string }[] };
    id = messages[0]?.ID;
    expect(id).toBeDefined();
  }).toPass({ timeout: 20_000 });
  const message = (await (await request.get(`${MAILPIT}/message/${id}`)).json()) as { Text: string };
  return /https?:\/\/\S+#\S+/.exec(message.Text)![0];
}

/** Otomatik erişilebilirlik taraması (WCAG 2.2 AA); açık ve koyu temada. */
export async function expectAccessible(page: Page) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    // Tema değişince renkler kısa bir geçişle oturur; kontrast, geçişin ortasında değil sonunda ölçülür.
    await page.evaluate(() => Promise.allSettled(document.getAnimations().map(({ finished }) => finished)));
    const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
    const { violations } = await new AxeBuilder({ page }).withTags(tags).analyze();
    const found = violations.map((v) => `${colorScheme} ${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`);
    expect(found).toEqual([]);
  }
}
