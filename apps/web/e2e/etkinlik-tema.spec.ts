import { expect, test } from './support';

/** Tarayıcı renkleri "rgb(r, g, b)" biçiminde verir. */
function rgb(hex: string) {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`;
}

/**
 * Üretimdeki CSP satır içi stile izin vermez; sayfadaki <style nonce> yalnızca tam sayfa yüklemesinde çalışır.
 * <Link> ile geçişte rota verisi ayrı bir istekle gelir ve nonce'u belgenin CSP'siyle uyuşmaz: tema yalnızca
 * tarayıcıda CSSOM ile uygulanırsa görünür. Bu test tam o geçişi tıklayarak dener.
 * (Konsolda CSP hatası düşerse `problems` düzeneği testi zaten düşürür.)
 */
test('ana sayfadan bağlantıyla geçilince etkinliğin teması uygulanır; tam yüklemede de aynı kalır', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const documents: string[] = [];
  page.on('request', (item) => {
    if (item.resourceType() === 'document') documents.push(item.url());
  });

  const link = page.getByRole('link', { name: 'Örnek Oyun Kampı ve Game Jam' });
  const slug = (await link.getAttribute('href'))!.split('/').pop()!;
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/etkinlik/${slug}$`));
  // Gerçekten istemci geçişi oldu: yeni bir belge yüklenmedi.
  expect(documents).toEqual([]);

  const { theme } = (await (await request.get(`/api/public/events/${slug}`)).json()) as {
    theme: { primary: string; accent: string; background: string };
  };
  const root = page.locator('#site-theme');
  const header = root.locator('> header');

  async function expectTheme() {
    await expect(root).toBeVisible();
    for (const [variable, color] of [
      ['--t-primary', theme.primary],
      ['--t-accent', theme.accent],
      ['--t-bg', theme.background],
    ] as const) {
      const value = await root.evaluate(
        (el, name) => getComputedStyle(el).getPropertyValue(name).trim(),
        variable,
      );
      expect(value.toLowerCase(), variable).toBe(color.toLowerCase());
    }
    // Başlık gece göğü gibi etkinliğin zemin renginde; ana renk alt kenarda ve ufuk çizgisinde.
    await expect(header).toHaveCSS('background-color', rgb(theme.background));
    await expect(header).toHaveCSS('border-bottom-color', rgb(theme.primary));
    await expect(root).toHaveCSS('background-color', rgb(theme.background));
  }

  await expectTheme();
  // Tam sayfa yüklemesinde sunucunun <style nonce> kuralı ilk boyamayı verir; sonuç aynıdır.
  await page.reload();
  await expectTheme();
});
