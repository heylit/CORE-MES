import { expect, test } from './ortak.ts';

// 4008, 4009, 4011: kart başlığındaki düğmeler dar ekranda ana içeriği yatay taşırmaz. Ana içerik kendi kaydırır; belge genişliği
// bu taşmayı göstermez, ölçü main.tc-kabuk-icerik'tedir. 277 px = 360 px'te %130 yazı. Güvenlik grafiği (4010) birim testtedir:
// taşması ölçü geçmişine bağlıdır, taze test sunucusunda görünmez.
test.use({ hesap: 'ornek.yonetici' });

// /ortak-dosyalar/ayarlar: "Onay kurallarında değiştir" düğmesi tek satırda sığmaz; dar ekranda ortak düğme metni sarar.
const SAYFALAR = ['/kalibrasyon', '/proje-gorevlerim/sablonlar', '/musteri-tedarikci', '/ortak-dosyalar/ayarlar'];

for (const yol of SAYFALAR) {
  test(`${yol} dar ekranda ana içeriği yatay taşırmaz (360 px %130 yazı dahil)`, async ({ page, ag, ac }) => {
    const ilk = page.viewportSize()!;
    await ac(yol);
    await expect(page.locator('main.tc-kabuk-icerik .tc-kart-ust').first()).toBeVisible();
    for (const g of ilk.width === 360 ? [360, 277] : [ilk.width]) {
      await page.setViewportSize({ width: g, height: ilk.height });
      await expect.poll(() => page.locator('main.tc-kabuk-icerik').evaluate((m) => m.scrollWidth - m.clientWidth), { message: `${String(g)} px'te ana içerik yatay taşıyor` }).toBeLessThanOrEqual(0);
    }
    expect(ag.hatalar).toEqual([]);
  });
}
