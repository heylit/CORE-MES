import { expect, test } from './ortak.ts';

// Listenin altındaki sayfa düğmeleri dar telefonda (277 px = 360 px'te %130 yakınlaştırma) ya da %130 yazıda ana içeriği yana kaydırıyordu.
test.use({ hesap: 'ornek.depo' });

for (const [ad, genislik, yazi] of [['360', 360, 100], ['%130 yakınlaştırma', 277, 100], ['%130 yazı', 360, 130]] as const) {
  test(`Konumlar: sayfa düğmeleri karttan taşmaz, basılır (${ad})`, async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g360', 'telefon düzeni');
    // Çok sayfalı büyük depo: sayfa sayısı üç basamaklıdır.
    await page.route('**/api/stok/konumlar?*', async (r) => {
      const cevap = await r.fetch();
      const govde = await cevap.json() as Record<string, unknown>;
      await r.fulfill({ response: cevap, json: { ...govde, toplam: 24_000 } });
    });
    await page.setViewportSize({ width: genislik, height: 780 });
    await ac('/stok/depo');
    await page.addStyleTag({ content: `html { font-size: ${String(yazi)}%; }` });
    const sayfalar = page.getByRole('navigation', { name: 'Sayfalar' });
    const son = sayfalar.getByRole('button', { name: 'Son sayfa' });
    await son.scrollIntoViewIfNeeded();
    await expect(sayfalar.locator('[aria-current="page"]')).toHaveText(/^1 \/ \d{3}$/);
    const kap = (await sayfalar.boundingBox())!;
    for (const d of [...await sayfalar.getByRole('button').all(), sayfalar.locator('[aria-current="page"]')]) {
      const k = (await d.boundingBox())!;
      expect(k.x).toBeGreaterThanOrEqual(kap.x - 0.5);
      expect(k.x + k.width).toBeLessThanOrEqual(kap.x + kap.width + 0.5);
    }
    for (const d of await sayfalar.getByRole('button').all()) expect((await d.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    expect(await page.locator('main.tc-kabuk-icerik').evaluate((m) => m.scrollWidth - m.clientWidth), 'ana içerik yana kaymaz').toBeLessThanOrEqual(0);
    await sayfalar.getByRole('button', { name: 'Sonraki sayfa' }).click();
    await expect(sayfalar.locator('[aria-current="page"]')).toHaveText(/^2 \/ /);
    // Sayfa numarası cevabı beklemeden yazılır: test, yolda kalan istek bitmeden kapanmaz.
    await page.unrouteAll({ behavior: 'wait' });
  });
}
