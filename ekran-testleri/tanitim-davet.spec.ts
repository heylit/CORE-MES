import { expect, tasmaOlc, test } from './ortak.ts';
import { sahteTerminal } from './sahte-terminal.ts';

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
        // Kapalı "Görünüm" menüsünün içi çizilmez ama kutusu ölçülür; görünmeyen öğe örtülmüş sayılmaz.
        .filter((e) => !d.contains(e) && e.closest('[role="dialog"]') === null && e.checkVisibility())
        .filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.bottom > r.top + 0.5 && b.top < r.bottom - 0.5 && b.right > r.left + 0.5 && b.left < r.right - 0.5; })
        .map((e) => `${e.tagName}:${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 24)}`);
    });
    expect(ortulen).toEqual([]);
    // İçerik alanı davetin altından başlar.
    const [davetAlt, icerikUst] = await page.evaluate(() => [document.querySelector('.tc-tanitim-davet')?.getBoundingClientRect().bottom ?? 0, document.querySelector('main.tc-kabuk-icerik')?.getBoundingClientRect().top ?? 0]);
    expect(icerikUst).toBeGreaterThanOrEqual(davetAlt);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `/tmp/tmiv2-ekran/4159${yol.replaceAll('/', '-')}-${test.info().project.name}.png` });
    await davet.getByRole('button', { name: 'Şimdi değil' }).click();
    await expect(davet).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });
  });
}

// Terminal tek ekrana sığan bir sayfadır: davet açıkken de alttaki işlem satırı (İşi Başlat, Hazırlık) ekranın içindedir; içerik alanı
// kaydırma gerekmeden ekranın içindedir (Arayüz bakışı, 1280x800 ve 1280x1000).
test.describe('terminal tek ekran', () => {
  test.use({ hesap: 'ornek.operator1' });
  for (const boy of [800, 1000]) {
    test(`Tanıtım daveti açıkken terminalin işlem satırı 1280x${String(boy)} ekranın içinde`, async ({ page, ac, ag }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'geniş ekran ölçüsü');
      await page.setViewportSize({ width: 1280, height: boy });
      await page.addInitScript(() => { try { for (const k of Object.keys(localStorage)) if (k.startsWith('tmi:tanitim:')) localStorage.removeItem(k); } catch { /* depo kapalı */ } });
      // İş yokken terminal işlem düğmesi çizmez (5148).
      await sahteTerminal(page, {}, { durum: 'queued' });
      await ac('/uretim-terminali');
      await expect(page.getByRole('complementary', { name: 'Tanıtım önerisi' })).toBeVisible({ timeout: 20_000 });
      const baslat = page.getByRole('button', { name: 'İşi Başlat' });
      await expect(baslat).toBeVisible();
      // Terminal içerik alanına kaymadan sığar: davet onun üstünde kendi yerini alır, içerik alanının içinde yer kaplamaz.
      await expect.poll(() => page.locator('main.tc-kabuk-icerik').evaluate((m) => m.scrollHeight - m.clientHeight)).toBeLessThanOrEqual(1);
      await expect.poll(async () => {
        const kutular = await Promise.all([baslat, page.getByRole('button', { name: 'Hazırlık', exact: true })].map((d) => d.boundingBox()));
        return kutular.every((k) => k !== null && k.y >= 0 && k.y + k.height <= boy + 0.5);
      }).toBe(true);
      expect(ag.hatalar).toEqual([]);
    });
  }
});
