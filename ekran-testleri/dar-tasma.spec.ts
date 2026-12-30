import { expect, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4008, 4009, 4011: kart başlığındaki düğmeler dar ekranda ana içeriği yatay taşırmaz. Ana içerik kendi kaydırır; belge genişliği
// bu taşmayı göstermez, ölçü main.tc-kabuk-icerik'tedir. 277 px = 360 px'te %130 yazı. Güvenlik grafiği (4010) birim testtedir:
// taşması ölçü geçmişine bağlıdır, taze test sunucusunda görünmez.
test.use({ hesap: 'ornek.yonetici' });

// /ortak-dosyalar/ayarlar: "Onay kurallarında değiştir" düğmesi tek satırda sığmaz; dar ekranda ortak düğme metni sarar.
// /atolye/depo (4031): raf ayrıntısının başlığı daralmıyordu; ayrıntı bütün raflardan açılır (5454).
// /ik/hesaplamalar (4032): hesap kutusu geniş tabloyla genişliyordu (1280'de de).
// /smartes/hazirlik (4033): açıklamadaki uzun servis adı bölünmüyordu.
// /logo, /smartes (4238): bağlantı şeridinin başlığı (ad ve durum rozeti) daralmıyordu.
// Her sayfa, ölçmeden önce içeriğin çizildiğini gösteren seçiciyle gelir.
const SAYFALAR: [string, string][] = [
  ['/kalite-merkezi/cihazlar', '.tc-kart-ust'],
  ['/proje-gorevlerim/sablonlar', '.tc-kart-ust'],
  ['/musteri-tedarikci', '.tc-kart-ust'],
  ['/ortak-dosyalar/ayarlar', '.tc-kart-ust'],
  ['/atolye/depo', '.tc-atolye-depo-ust'],
  ['/ik/hesaplamalar', '.tc-ikb-tablo-kap'],
  ['/smartes/hazirlik', '.tc-hazirlik-akis'],
  ['/logo', '.tc-ey-serit-baglanti'],
  ['/smartes', '.tc-ey-serit-baglanti'],
];

// İlk basış içini gösterir (dokunma); ayrıntıyı klavye her ölçüde tek adımda açar.
const ilkRafiAc = (page: Page) => page.locator('.tc-atolye-toplu-bas').first().press('Enter');

for (const [yol, hazir] of SAYFALAR) {
  test(`${yol} dar ekranda ana içeriği yatay taşırmaz (360 px %130 yazı dahil)`, async ({ page, ag, ac }) => {
    const ilk = page.viewportSize()!;
    await ac(yol);
    if (yol === '/atolye/depo') await ilkRafiAc(page);
    await expect(page.locator(`main.tc-kabuk-icerik ${hazir}`).first()).toBeVisible();
    for (const g of ilk.width === 360 ? [360, 277] : [ilk.width]) {
      await page.setViewportSize({ width: g, height: ilk.height });
      await expect.poll(() => page.locator('main.tc-kabuk-icerik').evaluate((m) => m.scrollWidth - m.clientWidth), { message: `${String(g)} px'te ana içerik yatay taşıyor` }).toBeLessThanOrEqual(0);
    }
    expect(ag.hatalar).toEqual([]);
  });
}

// 4139: Ortak Dosyalar ayarlarında "Açılamayan klasörler" satırı başka testlerin kayıtlarından gelir; boşluksuz uzun kayıt etiketi
// 277 px'te tabloyu genişletip ana içeriği taşırıyordu. Satır burada sabitlenir ki taşma koşu sırasına bağlı kalmasın.
test('/ortak-dosyalar/ayarlar açılamayan klasör satırı uzun etiketle telefonda taşmaz', async ({ page, ag, ac }) => {
  test.skip(page.viewportSize()!.width !== 360, 'telefon ölçüsü');
  await page.route('**/ortak-dosyalar/ayarlar', async (r) => {
    if (r.request().method() !== 'GET' || !['fetch', 'xhr'].includes(r.request().resourceType())) { await r.continue(); return; }
    const yanit = await r.fetch();
    const ayar = await yanit.json() as Record<string, unknown>;
    ayar.acilamayan = [{ tur: 'firma', id: 1, etiket: 'Müşteri ORN_MUSTERI_ANONIM_SIRKETI_COK_UZUN_KLASOR_ADI_2026', neden: 'ORN neden', zaman: new Date().toISOString() }];
    await r.fulfill({ response: yanit, json: ayar });
  });
  await ac('/ortak-dosyalar/ayarlar');
  await expect(page.getByRole('button', { name: 'Yeniden dene' })).toBeVisible();
  await page.setViewportSize({ width: 277, height: page.viewportSize()!.height });
  await expect.poll(() => page.locator('main.tc-kabuk-icerik').evaluate((m) => m.scrollWidth - m.clientWidth), { message: "277 px'te ana içerik yatay taşıyor" }).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

// 4035: telefonda raf şeridindeki raf düğmesi şeritten geniş değildir; kenarlığı görünür, yanındaki raf kenardan görünür.
test('/atolye/depo raf düğmesi telefonda raf şeridine sığar', async ({ page, ag, ac }) => {
  test.skip(page.viewportSize()!.width > 1023, 'şerit yalnız 1023 px altında yatay');
  await ac('/atolye/depo');
  await ilkRafiAc(page);
  const serit = page.locator('main.tc-kabuk-icerik .tc-atolye-depo-raflar');
  await expect(serit.locator('.tc-atolye-depo-raf').first()).toBeVisible();
  const [s, d] = await Promise.all([serit.boundingBox(), serit.locator('.tc-atolye-depo-raf').first().boundingBox()]);
  expect(d!.width, 'raf düğmesi şeritten geniş').toBeLessThan(s!.width);
  expect(ag.hatalar).toEqual([]);
});
