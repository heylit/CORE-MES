import { expect, test } from './ortak.ts';
import { satisKaydiAc } from './satis-kayitlari.ts';

// Ortak Tablo kaydırma kipi: hücredeki mutlak konumlu öğe (gizli etiket) kabın dışına yerleşip ana içeriği yatay kaydırmaz.
// Ana içerik kendi kaydırır; belge genişliği bu taşmayı göstermez, ölçü main.tc-kabuk-icerik'tedir. 277 px = 360 px'te %130 yazı.
test.use({ hesap: 'ornek.yonetici' });

test('kaydırma kipindeki tablo ana içeriği yatay taşırmaz (360 px %130 yazı dahil)', async ({ page, ag, ac }) => {
  // 4867: malzeme listesi telefonda karttır; kaydırma kipi orada Teklifler listesinde ölçülür.
  const telefon = (page.viewportSize()?.width ?? 0) < 768;
  if (telefon) await satisKaydiAc(page, 'teklif');
  await ac(telefon ? '/siparisler/teklifler' : '/stok/malzemeler');
  const kap = page.locator('main.tc-kabuk-icerik .tc-tablo-kap[data-kaydir]').first();
  await expect(kap.locator('tbody tr').first()).toBeVisible();
  const genislikler = [page.viewportSize()?.width ?? 0, ...(page.viewportSize()?.width === 360 ? [277] : [])];
  for (const g of genislikler) {
    await page.setViewportSize({ width: g, height: page.viewportSize()?.height ?? 780 });
    const olcu = await page.locator('main.tc-kabuk-icerik').evaluate((m) => ({ sw: m.scrollWidth, cw: m.clientWidth }));
    expect(olcu.sw, `${String(g)} px'te ana içerik yatay taşıyor`).toBeLessThanOrEqual(olcu.cw);
  }
  expect(ag.hatalar).toEqual([]);
});
