import { expect, tasmaOlc, test } from './ortak.ts';

// 4159: ilk girişteki tanıtım daveti sayfanın hiçbir düğmesini örtmez. Terminalde alt çubuk ekrana sabittir; davet de sabit olunca
// 360 ve 768'de İyi/Hurda/Bitir düğmeleri davetin altında kalıyordu. Davet içeriğin başında akışta durur.
for (const [yol, hesap] of [['/uretim-terminali', 'ornek.operator1'], ['/stok', 'ornek.yonetici']] as const) {
  test.describe(hesap, () => {
  test.use({ hesap });
  test(`Tanıtım daveti ${yol} sayfasında hiçbir düğmeyi örtmez; Şimdi değil kapatır; yatay taşma yok`, async ({ page, ac, ag }) => {
    // Ortak düzen kişiyi tanıtımı görmüş sayar; bu test daveti görmek için o işareti siler.
    await page.addInitScript(() => { try { for (const k of Object.keys(localStorage)) if (k.startsWith('tmi:tanitim:')) localStorage.removeItem(k); } catch { /* depo kapalı */ } });
    await ac(yol);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const davet = page.getByRole('complementary', { name: 'Tanıtım önerisi' });
    await expect(davet).toBeVisible({ timeout: 20_000 });
    await page.waitForLoadState('networkidle');
    const ortulen = await page.evaluate(() => {
      const d = document.querySelector('.tc-tanitim-davet');
      if (!d) return ['davet yok'];
      const r = d.getBoundingClientRect();
      return [...document.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [role="tab"]')]
        .filter((e) => !d.contains(e) && e.closest('[role="dialog"]') === null)
        .filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.bottom > r.top + 0.5 && b.top < r.bottom - 0.5 && b.right > r.left + 0.5 && b.left < r.right - 0.5; })
        .map((e) => `${e.tagName}:${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 24)}`);
    });
    expect(ortulen).toEqual([]);
    // Davet ana alanın içinde, içeriğin başındadır.
    await expect(page.locator('main.tc-kabuk-icerik > .tc-tanitim-davet:first-child')).toHaveCount(1);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `/tmp/tmiv2-ekran/4159${yol.replaceAll('/', '-')}-${test.info().project.name}.png` });
    await davet.getByRole('button', { name: 'Şimdi değil' }).click();
    await expect(davet).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });
  });
}
