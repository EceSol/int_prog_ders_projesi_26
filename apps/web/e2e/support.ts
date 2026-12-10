import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test as base } from '@playwright/test';

/** Her testte tarayıcı konsolu izlenir: CSP'nin engellediği bir betik ya da stil testi düşürür. */
export const test = base.extend<{ consoleGuard: void }>({
  consoleGuard: [
    async ({ context }, use) => {
      const problems: string[] = [];
      context.on('console', (message) => {
        // 4xx cevaplar beklenen durumlardır ve tarayıcı onları da hata diye yazar.
        const isExpected = message.text().startsWith('Failed to load resource');
        if (message.type() === 'error' && !isExpected) problems.push(message.text());
      });
      context.on('weberror', (error) => problems.push(String(error.error())));
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export const SEED_PASSWORD = process.env.SEED_PASSWORD ?? '';
export const uniqueEmail = (name: string) => `${name}-${Date.now()}@ornek.test`;

export async function signIn(page: Page, email: string, password: string) {
  await page.goto('/giris');
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Parola', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Giriş yap' }).click();
}

/** Mailpit'e düşen son e-postadaki bağlantı. */
export async function readMailLink(page: Page, to: string, subject: string): Promise<string> {
  const mailpit = 'http://localhost:8025/api/v1';
  const query = encodeURIComponent(`to:"${to}" subject:"${subject}"`);
  let id: string | undefined;
  await expect(async () => {
    const response = await page.request.get(`${mailpit}/search?query=${query}`);
    const { messages } = (await response.json()) as { messages: { ID: string }[] };
    id = messages[0]?.ID;
    expect(id).toBeDefined();
  }).toPass({ timeout: 20_000 });
  const message = (await (await page.request.get(`${mailpit}/message/${id}`)).json()) as { Text: string };
  return /https?:\/\/\S+#\S+/.exec(message.Text)![0];
}

/** Otomatik erişilebilirlik taraması (WCAG 2.2 AA); açık ve koyu temada. */
export async function expectAccessible(page: Page) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
    const { violations } = await new AxeBuilder({ page }).withTags(tags).analyze();
    const found = violations.map((v) => `${colorScheme} ${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`);
    expect(found).toEqual([]);
  }
}
