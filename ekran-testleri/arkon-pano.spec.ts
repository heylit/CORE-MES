import { expect, test } from './ortak.ts';

// 3885: pano istasyon tablosu. İstasyon kodu bölünmez (yazı %130 dahil); ad sütunu genişletmez, sığmazsa kesilir ve ipucunda tamdır.
for (const olcek of [1, 1.3]) {
  test(`Pano: istasyon kodu tek satır, ad ipucunda (yazı ${String(olcek * 100)}%)`, async ({ page, ac }) => {
    await ac('/arkon/uretim?bolum=pano');
    const tablo = page.getByRole('table', { name: 'İstasyonlar' });
    await expect(tablo).toBeVisible({ timeout: 20_000 });
    if (olcek !== 1) {
      await page.evaluate((o) => {
        const k = document.documentElement.style;
        for (const [ad, px] of [['--yazi-xs', 12], ['--yazi-s', 14], ['--yazi-m', 16], ['--yazi-l', 18]] as const) k.setProperty(ad, `${String(px * o)}px`);
      }, olcek);
    }
    const kodlar = tablo.locator('.tc-ay3-ist b');
    await expect(kodlar.first()).toBeVisible();
    const satirlar = await kodlar.evaluateAll((es) => es.map((e) => {
      const r = e.getBoundingClientRect();
      return Math.round(r.height / parseFloat(getComputedStyle(e).lineHeight));
    }));
    for (const n of satirlar) expect(n, 'istasyon kodu satır sayısı').toBe(1);
    const ad = tablo.locator('.tc-ay3-ist small').first();
    expect(await ad.getAttribute('title')).toBe(await ad.textContent());
  });
}
