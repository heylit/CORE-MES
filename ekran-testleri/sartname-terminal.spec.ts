import { expect, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 3983: emre sabitlenen işlem şartnamesi terminalin Talimatlar bölümünün başında salt okunur kart olarak görünür. Paket, hazırlık, talimat ve
// şartname cevabı tarayıcıda uydurulur (sentetik, ORN- veri). 360, 768 ve 1280'de kart okunur, sayfa yatay taşmaz. Görüntü TMIV2_EKRAN_GORUNTU'ya.
const paket = {
  id: 'ekran-sart-1', no: 'ORN-UE-118', opType: 'cnc', st: {}, partNo: 'ORN-1', part: 'ORN deneme parça', rev: 'A', op: 'Op 20 · Torna',
  machine: 'ORN-TORNA-1', target: 25, cycle: 30, due: '2026-12-02', priority: 'normal', material: '', note: '', files: [], primary: null,
  plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }], tmi: { emirId: 9902, isEmriId: 99020 },
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
};
const hazirlik = (durum: string) => ({
  maddeler: [{ madde: 'talimat-okundu', durum, muafTutulur: false, isEmriDuzeyi: true }],
  muafiyetler: [],
  isEmirleri: [{ isEmriId: 99020, opNo: 20, ad: 'Torna', bitti: false, maddeler: [{ madde: 'talimat-okundu', durum }] }],
});
const adim = (id: number, ad: string, aciklama: string, asama: string) => ({
  id, sira: id, ad, aciklama, asama, zorunlu: false, kontrol: null, tamam: false, tamamlayan: null, tamamlanma: null, kanit: null,
  gecenNot: null, buNot: null, talimat: null,
});
const adimlar = [
  adim(1, 'Aynayı temizle, yumuşak çene tak', 'ORN çene ölçüsü 60 mm; sıkma basıncı 18 bar.', 'on_hazirlik'),
  adim(2, 'Sıfır noktasını parça alnından al', 'Z0 alın yüzeyi; prob ile iki kez ölç.', 'hazirlik'),
  adim(3, 'İlk parçayı ölçüm odasına götür', 'Onay gelmeden seri başlamaz.', 'uretim'),
];
const sartnameler = {
  isEmriId: 99020,
  sartnameler: [{
    sira: 1, kod: 'ORN-SP-12', ad: 'Fosfat öncesi yağ alma', surumNo: 3, terminalNotu: 'Banyo sıcaklığını her vardiya başında ölç; 55 °C altında parça daldırma.',
    istenenBelgeler: ['Banyo sıcaklık kaydı', 'Yüzey temizlik kontrolü'],
    degerler: [
      { ad: 'Banyo sıcaklığı', deger: '55–65', birim: '°C' }, { ad: 'Daldırma süresi', deger: '8', birim: 'dk' },
      { ad: 'Durulama', deger: '2 kademe, saf su', birim: null }, { ad: 'Kuruma', deger: null, birim: null },
    ],
    sabitleyen: 'ORN Planlama A', sabitlenme: '2026-11-28T11:02:00.000Z',
  }],
};
const tasma = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('3983 terminalde şartname', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('Talimatlar başında sabit sürümlü şartname kartı; sayfa taşmaz', async ({ page, ac }, bilgi) => {
    await page.route('**/api/arkon/belgeler/pkgs', (r) => r.fulfill({ json: { belgeler: [{ kimlik: paket.id, surum: 1, govde: paket }] } }));
    await page.route('**/api/adimli-emirler/9902/hazirlik', (r) => r.fulfill({ json: hazirlik('gerekmez') }));
    await page.route('**/api/uretim-emirleri/9902', (r) => r.fulfill({ json: { adimlar } }));
    await page.route('**/api/uretim-emirleri/9902/is-emirleri/99020/sartnameler', (r) => r.fulfill({ json: sartnameler }));
    await ac('/uretim-terminali');
    // Geniş ekranda "Talimatlar" sekmesi, dar ekranda alt gezinmede "Talimat" düğmesi.
    const ad = /^Talimat(lar)?( ·|$)/;
    await page.getByRole('tab', { name: ad }).or(page.getByRole('button', { name: ad })).filter({ visible: true }).first().click();
    const kart = page.getByRole('region', { name: 'Şartname ORN-SP-12' });
    await expect(kart).toBeVisible({ timeout: 15_000 });
    await expect(kart.getByText('Sürüm 3 · sabit')).toBeVisible();
    await expect(kart.getByText('55–65 °C')).toBeVisible();
    await expect(kart.getByText(/Banyo sıcaklığını her vardiya/)).toBeVisible();
    const kutu = await kart.boundingBox();
    expect((kutu?.x ?? 0) + (kutu?.width ?? 0), 'kart ekrana sığar').toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
    // Başlık kartın genişliğini kullanır (başka bir kartın ızgarasına düşüp harf harf kırılmaz); Tam sayfa düğmesi kartın üstüne binmez.
    const bas = await kart.locator('.tc-ay1-sart-bas > b').boundingBox();
    expect(bas?.width ?? 0, 'şartname başlığı sıkışıyor').toBeGreaterThan(200);
    const tam = page.getByRole('button', { name: /^Tam sayfa/ }).filter({ visible: true });
    if (await tam.count() > 0) {
      const t = await tam.first().boundingBox();
      const ust = (a: typeof t, b: typeof t) => a !== null && b !== null && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      expect(ust(t, kutu), 'Tam sayfa düğmesi kartın üstüne biniyor').toBe(false);
    }
    expect(await tasma(page)).toBeLessThanOrEqual(0);
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) { await kart.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${klasor}/sartname-terminal-${bilgi.project.name}.png` }); }
  });
});
