import { expect, test } from './ortak.ts';

// 4008, 4009, 4011: kart başlığındaki düğmeler dar ekranda ana içeriği yatay taşırmaz. Ana içerik kendi kaydırır; belge genişliği
// bu taşmayı göstermez, ölçü main.tc-kabuk-icerik'tedir. 277 px = 360 px'te %130 yazı. Güvenlik grafiği (4010) birim testtedir:
// taşması ölçü geçmişine bağlıdır, taze test sunucusunda görünmez.
test.use({ hesap: 'ornek.yonetici' });

// /ortak-dosyalar/ayarlar: "Onay kurallarında değiştir" düğmesi tek satırda sığmaz; dar ekranda ortak düğme metni sarar.
// /atolye/depo (4031): raf başlığı kabı daralmıyordu.
// /ik/hesaplamalar (4032): hesap kutusu geniş tabloyla genişliyordu (1280'de de).
// /smartes/hazirlik (4033): açıklamadaki uzun servis adı bölünmüyordu.
// Her sayfa, ölçmeden önce içeriğin çizildiğini gösteren seçiciyle gelir.
const SAYFALAR: [string, string][] = [
  ['/kalibrasyon', '.tc-kart-ust'],
  ['/proje-gorevlerim/sablonlar', '.tc-kart-ust'],
  ['/musteri-tedarikci', '.tc-kart-ust'],
  ['/ortak-dosyalar/ayarlar', '.tc-kart-ust'],
  ['/atolye/depo', '.tc-atolye-depo-ust'],
  ['/ik/hesaplamalar', '.tc-ikb-tablo-kap'],
  ['/smartes/hazirlik', '.tc-hazirlik-akis'],
];

for (const [yol, hazir] of SAYFALAR) {
  test(`${yol} dar ekranda ana içeriği yatay taşırmaz (360 px %130 yazı dahil)`, async ({ page, ag, ac }) => {
    const ilk = page.viewportSize()!;
    await ac(yol);
    await expect(page.locator(`main.tc-kabuk-icerik ${hazir}`).first()).toBeVisible();
    for (const g of ilk.width === 360 ? [360, 277] : [ilk.width]) {
      await page.setViewportSize({ width: g, height: ilk.height });
      await expect.poll(() => page.locator('main.tc-kabuk-icerik').evaluate((m) => m.scrollWidth - m.clientWidth), { message: `${String(g)} px'te ana içerik yatay taşıyor` }).toBeLessThanOrEqual(0);
    }
    expect(ag.hatalar).toEqual([]);
  });
}

// 4035: telefonda raf şeridindeki raf düğmesi şeritten geniş değildir; kenarlığı görünür, yanındaki raf kenardan görünür.
test('/atolye/depo raf düğmesi telefonda raf şeridine sığar', async ({ page, ag, ac }) => {
  test.skip(page.viewportSize()!.width > 1023, 'şerit yalnız 1023 px altında yatay');
  await ac('/atolye/depo');
  const serit = page.locator('main.tc-kabuk-icerik .tc-atolye-depo-raflar');
  await expect(serit.locator('.tc-atolye-depo-raf').first()).toBeVisible();
  const [s, d] = await Promise.all([serit.boundingBox(), serit.locator('.tc-atolye-depo-raf').first().boundingBox()]);
  expect(d!.width, 'raf düğmesi şeritten geniş').toBeLessThan(s!.width);
  expect(ag.hatalar).toEqual([]);
});
