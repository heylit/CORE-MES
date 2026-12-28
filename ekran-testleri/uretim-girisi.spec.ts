import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4770 D1: Üretim akışı > Üretim girişi. Örnek veride sayımı çelişen emir olmadığından yalnız bu ekranın okuma uçları sabit cevapla beslenir.
const YOL = '/uretim-emirleri?gorunum=akis&akis=giris';
const op = (opNo: number, ad: string, ek: Record<string, unknown> = {}) => ({
  isEmriId: opNo, opNo, ad, yer: 'ORN CNC Freze istasyonu', makine: 'ORN Tezgâh 1', fason: false, smartes: false, durum: 'calisiyor',
  gelen: 100, giden: null, saglam: null, hurda: null, ayrilan: null, kalan: 100, kilit: null, donenKilidi: null, hasarliKilidi: null, sorun: null, denetlenmedi: null, acikTelafi: null, katilacak: null, bitirilmedi: false, ...ek,
});
const sorun = (tur: string, metin: string, bilgi = false, ayrinti: string | null = null, oneri: number | null = null) => ({ tur, metin, ayrinti, bilgi, oneri });
const EMIRLER = [
  { emirId: 1, emirNo: 'ORN-UE-0001', parca: 'ORN Bağlantı flanşı', adet: 100, smartes: false, kapanista: false, biten: null, sorunSayisi: 3, operasyonlar: [
    op(10, 'Torna', { saglam: 10, hurda: 1, ayrilan: 2, kalan: 87, sorun: sorun('eksik-girilmis', 'OP 20 için buradan 50 sağlam çıkmış olmalı, burada 10 sağlam; 40 adet eksik', false, null, 50) }),
    op(20, 'Kaplama', { hasarliKilidi: 'Hatalı kararını kalite kontrol verir; hasarlı adet buradan girilmez.', fason: true, yer: 'ORN Fasoncu', makine: null, gelen: 10, giden: 50, saglam: 30, hurda: 2, kalan: -40, sorun: sorun('donus-eksik', 'OP 30 için buradan 45 sağlam çıkmış olmalı, fasondan 30 dönmüş görünüyor; 15 adet eksik') }),
    op(30, 'Taşlama', { gelen: 30, saglam: 45, hurda: 0, ayrilan: 0, kalan: -15 }),
    op(40, 'Son kontrol', { durum: 'bekliyor', gelen: 45, kalan: 45, makine: null, kilit: 'Kontrol operasyonunun adedi kalite kararıyla yazılır.', denetlenmedi: 'kontrol operasyonu' }),
  ] },
  { emirId: 2, emirNo: 'ORN-UE-0002', parca: 'ORN Mil', adet: 60, smartes: true, kapanista: true, biten: 58, sorunSayisi: 1, operasyonlar: [
    op(10, 'Torna', { durum: 'tamam', smartes: true, gelen: 60, saglam: 59, hurda: 1, ayrilan: 0, kalan: 0 }),
    op(20, 'Freze', { durum: 'tamam', smartes: true, gelen: 59, saglam: 58, hurda: 0, ayrilan: 0, kalan: 1, sorun: sorun('eksik-bitmis', 'Bitirilmiş ama gelenden 1 adet sayılmamış') }),
  ] },
  { emirId: 3, emirNo: 'ORN-UE-0003', parca: 'ORN Kapak', adet: 80, smartes: true, kapanista: false, biten: null, sorunSayisi: 2, operasyonlar: [
    op(10, 'Torna', { smartes: true, gelen: 80, saglam: 10, hurda: 0, ayrilan: 0, kalan: 70, sorun: sorun('smartes-yazilamadi', '30 adet · Önceki adımın parçası bu istasyonda yetmiyor. Yazılsa da OP 20 için 5 adet eksik kalır', false,
      '30 adet · Önceki adımın parçası (ORN-YM-1) bu istasyonda yetmiyor; 30 eksik. Parçayı bu istasyona teslim ettirin. Yazılsa da OP 20 için 5 adet eksik kalır') }),
    op(20, 'Freze', { smartes: true, acikTelafi: { saglam: 10, hurda: -2 }, gelen: 10, saglam: 45, hurda: 0, ayrilan: 0, kalan: -35, sorun: sorun('smartes-bekliyor', '12 adet · Onay bekliyor') }),
    op(30, 'Çapak', { smartes: true, gelen: 45, kalan: 45, sorun: sorun('smartes-gecmis', 'Geçmiş sayım okunuyor', true) }),
    op(40, 'Yıkama', { smartes: true, gelen: 45, saglam: 12, hurda: 0, kalan: 33, sorun: sorun('smartes-farki', "SmartES 20 saymış; 8 adedi CORE'a gelmemiş", false, null, 20) }),
  ] },
].map((e) => ({ ...e, operasyonlar: e.operasyonlar.map((o) => ({ ...o, isEmriId: e.emirId * 100 + o.opNo })) }));
const tablo = (satirlar: unknown[], ek: Record<string, unknown> = {}) => ({
  satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50, sayilar: { sorunlu: satirlar.length, kalan: 14, fason: 6, smartes: 9, hepsi: 23 }, sorun: 4, denetlenmeyen: 5, ...ek,
});
const KAYITLAR = { emirNo: 'ORN-UE-0001', opNo: 10, ad: 'Torna', kayitlar: [
  { anahtar: 's2', tur: 'saglam', adet: -2, duzeltme: true, kaynak: 'elle', kisi: 'ORN Kişi Uzunsoyad', zaman: '2030-01-08T09:30:00Z' },
  { anahtar: 's1', tur: 'saglam', adet: 12, duzeltme: false, kaynak: 'terminal', kisi: 'ORN Operatör', zaman: '2030-01-07T08:00:00Z' },
], telafiler: [] };
const TELAFILI_KAYITLAR = { emirNo: 'ORN-UE-0003', opNo: 20, ad: 'Freze', kayitlar: [
  { anahtar: 's4', tur: 'saglam', adet: 5, duzeltme: false, kaynak: 'smartes', kisi: 'ORN Operatör', zaman: '2030-01-09T09:30:00Z' },
  { anahtar: 's3', tur: 'saglam', adet: 30, duzeltme: false, kaynak: 'telafi', kisi: 'ORN Kişi Uzunsoyad', zaman: '2030-01-08T09:30:00Z' },
], telafiler: [
  { id: 2, tur: 'hurda', adet: -2, acik: -2, kip: 'gelecek', neden: 'Yanlış adet girildi', kisi: 'ORN Kişi Uzunsoyad', zaman: '2030-01-08T09:31:00Z', kapanislar: [] },
  { id: 1, tur: 'saglam', adet: 30, acik: 10, kip: 'gelecek', neden: 'ORN tezgâh sayacı gece vardiyasında durmuş', kisi: 'ORN Kişi Uzunsoyad', zaman: '2030-01-08T09:30:00Z', kapanislar: [
    { adet: 15, sayim: 20, zaman: '2030-01-09T09:30:00Z' }, { adet: 5, sayim: null, zaman: '2030-01-09T10:00:00Z' }] },
] };
const KONTROL = {
  bekleyen: [], yenidenAcilan: [], engeller: [], uyarilar: ['OP 30 ORN-UE-0001: süre girilmediği için maliyet yazılmadı.'], stok: [{ emirId: 1, malzemeId: 7, malzeme: 'ORN Yuvarlak çubuk çelik 60 mm', birim: 'kg', fark: '-48.25' }],
  dusulen: [{ isEmriId: 130, tur: 'saglam', kisi: 'ORN Kişi Uzunsoyad', zaman: '2030-01-08T09:30:00Z', lot: 'ORN-UE-0001-P1', eski: 45, yeni: 40 }],
  operasyonlar: [10, 30].map((opNo) => ({ emirId: 1, emirNo: 'ORN-UE-0001', parca: 'ORN Bağlantı flanşı', isEmriId: 100 + opNo, opNo, ad: opNo === 10 ? 'Torna' : 'Taşlama',
    once: { gelen: 100, saglam: 10, hurda: 1, kalan: opNo === 10 ? 87 : -15, bitti: false }, sonra: { gelen: 100, saglam: 50, hurda: 1, kalan: opNo === 10 ? 47 : -10, bitti: false } })),
};
const SIPARIS_SORUSU = { kod: 'DOGRULAMA', mesaj: 'OP 20: Dönüşün hizmet siparişi satırını seçin.', alan: 'siparisSatirId',
  ayrinti: { secim: { tur: 'siparis', isEmriId: 120, secenekler: [{ id: 5, ad: 'ORN-SP-0001 (kalan 90 adet)' }, { id: 6, ad: 'ORN-SP-0002 (kalan 30 adet)' }] } } };
const FASON_KONTROL = {
  bekleyen: [], yenidenAcilan: [], engeller: [], dusulen: [], stok: [],
  uyarilar: ['OP 20: Dönüş ORN-SP-0002 (kalan 30 adet) siparişine yazılır.', 'OP 20: Fason dönüşü sonradan azaltılamaz.', 'OP 20: dönen parça kalite kararı bekler; operasyon kararla kapanır.'],
  operasyonlar: [{ emirId: 1, emirNo: 'ORN-UE-0001', parca: 'ORN Bağlantı flanşı', isEmriId: 120, opNo: 20, ad: 'Kaplama',
    once: { gelen: 60, saglam: 30, hurda: 2, kalan: 10, bitti: false }, sonra: { gelen: 60, saglam: 45, hurda: 2, kalan: 0, bitti: false } }],
};
const TELAFI_SORUSU = { kod: 'DOGRULAMA', mesaj: 'OP 20: Bu fark SmartES’e sonra girilecek mi, hiç girilmeyecek mi? Seçin.', alan: 'telafi', ayrinti: { secim: { tur: 'telafi', isEmriId: 320 } } };
const TELAFI_KONTROL = {
  bekleyen: [], yenidenAcilan: [], engeller: [], dusulen: [], stok: [], uyarilar: [],
  operasyonlar: [{ emirId: 3, emirNo: 'ORN-UE-0003', parca: 'ORN Kapak', isEmriId: 320, opNo: 20, ad: 'Freze',
    once: { gelen: 60, saglam: 45, hurda: 0, kalan: 15, bitti: false }, sonra: { gelen: 60, saglam: 55, hurda: 0, kalan: 5, bitti: false } }],
};
async function besle(page: Page, cevap: unknown): Promise<void> {
  await page.route('**/api/stok/uretim-girisi-tablosu**', (r) => r.fulfill({ json: cevap }));
  await page.route('**/api/stok/uretim-girisi-tablosu/*/kayitlar', (r) => r.fulfill({ json: KAYITLAR }));
}

test('sorunlu emir, operasyonları ve kayıt penceresi; taşma yok, yazma yok', async ({ page, ac, ag }) => {
  await besle(page, tablo(EMIRLER));
  await ac(YOL);
  await expect(page.getByRole('tab', { name: 'Üretim girişi' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('OP 10 Torna')).toBeVisible();
  await expect(page.getByText('Eksik girilmiş', { exact: false }).filter({ visible: true }).first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.getByText('ORN-UE-0002').click();
  await expect(page.getByText('OP 20 Freze')).toBeVisible();
  await page.getByText('OP 10 Torna').first().click();
  const pencere = page.getByRole('dialog', { name: /OP 10 Torna/ });
  await expect(pencere.getByText('Sağlam (düzeltme)')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma, pencere açık').toBeLessThanOrEqual(0);
  await pencere.getByRole('button', { name: 'Kapat' }).last().click();
  // T58: SmartES sorununun bağlantısı kendi sayfasını açar, satırın penceresini değil.
  await page.getByText('ORN-UE-0003').click();
  const bag = page.getByRole('link', { name: 'SmartES’ten yazılamadı.' });
  await expect(bag).toHaveAttribute('href', '/smartes/onay-bekleyenler?emir=3');
  expect((await tasmaOlc(page)).belge, 'yatay taşma, SmartES sorunları').toBeLessThanOrEqual(0);
  await bag.press('Enter');
  await expect(page).toHaveURL(/\/smartes\/onay-bekleyenler\?emir=3/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await ac(YOL);
  await page.getByRole('tab', { name: 'Kayıtlar' }).click();
  await expect(page.getByRole('table', { name: 'Üretim girişi' })).toHaveCount(0);
  // Üretim akışı Üretim girişi ile açılır.
  await ac('/uretim-emirleri?gorunum=akis');
  await expect(page.getByRole('table', { name: 'Üretim girişi' })).toBeVisible();
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

// 4770 D2: doğru toplam hücreye yazılır, çubuk ve pencere üç genişlikte kullanılır; kontrol ve kayıt sabit cevapla beslenir, veri yazılmaz.
test('doğru toplam yazılır, kontrol edilir, kaydedilir; çubuk alt gezinmenin üstündedir, taşma yok', async ({ page, ac, ag }) => {
  await besle(page, tablo(EMIRLER));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: { emirler: [], operatorler: [{ id: 7, ad: 'ORN Operatör' }], hurdaNedenleri: [] } }));
  const gidenler: string[] = [];
  await page.route('**/api/stok/uretim-girisi-tablosu/kontrol', (r) => { gidenler.push(r.request().postData() ?? ''); return r.fulfill({ json: KONTROL }); });
  await page.route('**/api/stok/uretim-girisi-tablosu/kaydet', (r) => { gidenler.push(r.request().postData() ?? ''); return r.fulfill({ json: { yazilan: 2, bitirilen: 0, uyarilar: [] } }); });
  await ac(YOL);
  const op10 = page.getByRole('textbox', { name: 'ORN-UE-0001 OP 10 sağlam' });
  await expect(op10).toHaveValue('10');
  await page.getByRole('button', { name: 'Sağlamı 50 yap' }).click();
  await expect(op10).toHaveValue('50');
  await page.getByRole('textbox', { name: 'ORN-UE-0001 OP 30 sağlam' }).fill('40');
  const cubuk = page.getByRole('region', { name: 'Kaydedilmemiş değişiklikler' });
  await expect(cubuk).toContainText('2 değişiklik');
  expect((await tasmaOlc(page)).belge, 'yatay taşma, yazarken').toBeLessThanOrEqual(0);
  const [hucre, c] = [await page.getByRole('textbox', { name: 'ORN-UE-0001 OP 30 sağlam' }).boundingBox(), await cubuk.boundingBox()];
  expect(hucre!.y + hucre!.height, 'yazılan hücre çubuğun altında kalmaz').toBeLessThanOrEqual(c!.y);
  // Sorun sütununa kaymış tabloda klavyeyle dönülen hücre soldaki sabit sütunun altında kalmaz.
  await op10.focus();
  const [k, is] = [await op10.boundingBox(), await page.getByText('OP 10 Torna').boundingBox()];
  expect(k!.x >= is!.x + is!.width || k!.y >= is!.y + is!.height, 'hücre sabit sütunun altında kalmaz').toBe(true);
  await cubuk.getByRole('button', { name: 'Kontrol et' }).click();
  const pencere = page.getByRole('dialog', { name: 'Kontrol et ve kaydet' });
  await expect(pencere.getByText('Üreteni seçince')).toBeVisible();
  expect(gidenler, 'üreten seçilmeden denenmez').toEqual([]);
  await pencere.getByLabel('Üreten').selectOption('7');
  await expect(pencere.getByText('-48,25 kg')).toBeVisible();
  await expect(pencere.getByText('87 → 47')).toBeVisible();
  await expect(pencere.getByText('lot ORN-UE-0001-P1', { exact: false })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma, kontrol penceresi').toBeLessThanOrEqual(0);
  await pencere.getByLabel('Neden').selectOption('Yanlış adet girildi');
  await pencere.getByRole('button', { name: 'Hepsini kaydet' }).click();
  await expect(page.getByText('2 değişiklik kaydedildi.')).toBeVisible();
  await expect(cubuk).toHaveCount(0);
  expect(gidenler.map((g) => JSON.parse(g) as unknown)).toMatchObject([
    { operatorId: 7, neden: 'Kontrol' }, { operatorId: 7, neden: 'Yanlış adet girildi', operasyonlar: [{ isEmriId: 110, saglam: { eski: 10, yeni: 50 } }, { isEmriId: 130, saglam: { eski: 45, yeni: 40 } }] },
  ]);
  expect(ag.hatalar).toEqual([]);
});

// 4770 D3: fason giden ve dönen aynı hücre ve pencereyle yazılır; birden çok sipariş varsa pencerede seçilir.
test('fason giden ve dönen yazılır, sipariş pencerede seçilir; taşma yok', async ({ page, ac, ag }) => {
  await besle(page, tablo(EMIRLER));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: { emirler: [], operatorler: [], hurdaNedenleri: [] } }));
  const gidenler: { operasyonlar: { siparisSatirId?: number }[] }[] = [];
  await page.route('**/api/stok/uretim-girisi-tablosu/kontrol', (r) => {
    const g = r.request().postDataJSON() as typeof gidenler[number];
    gidenler.push(g);
    return g.operasyonlar[0]!.siparisSatirId === undefined ? r.fulfill({ status: 400, json: SIPARIS_SORUSU }) : r.fulfill({ json: FASON_KONTROL });
  });
  await ac(YOL);
  const [giden, donen] = [page.getByRole('textbox', { name: 'ORN-UE-0001 OP 20 giden' }), page.getByRole('textbox', { name: 'ORN-UE-0001 OP 20 dönen', exact: true })];
  await expect(page.getByRole('textbox', { name: 'ORN-UE-0001 OP 20 hasarlı dönen' }), 'hatalı kararı kalitenin').toHaveCount(0);
  await donen.fill('20');
  await expect(page.getByText('Dönen azaltılamaz.').filter({ visible: true })).toBeVisible();
  await giden.fill('60');
  await expect(donen, 'yazılan küçük sayı hücrede kalmaz').toHaveValue('30');
  await donen.fill('45');
  expect((await tasmaOlc(page)).belge, 'yatay taşma, yazarken').toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Kontrol et' }).click();
  const pencere = page.getByRole('dialog', { name: 'Kontrol et ve kaydet' });
  await expect(pencere.getByLabel('Üreten')).toHaveCount(0);
  await pencere.getByLabel('OP 20, dönüşün siparişi').selectOption('6');
  await expect(pencere.getByText('Fason dönüşü sonradan azaltılamaz.', { exact: false })).toBeVisible();
  await expect(pencere.getByText('15 adet eklenecek')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma, kontrol penceresi').toBeLessThanOrEqual(0);
  await expect(pencere.getByRole('button', { name: 'Hepsini kaydet' })).toBeEnabled();
  expect(gidenler.at(-1)).toMatchObject({ operatorId: null, operasyonlar: [{ isEmriId: 120, giden: { eski: 50, yeni: 60 }, saglam: { eski: 30, yeni: 45 }, siparisSatirId: 6 }] });
  expect(ag.yazmalar.filter((y) => !y.includes('/kontrol'))).toEqual([]);
});

// 4770 D4: SmartES'in saydığı operasyonun toplamı aynı pencereyle yazılır; farkın SmartES'e girilip girilmeyeceği sorulur.
test('SmartES operasyonunda fark sorulur, beklenen telafi ve kapandığı sayım okunur; taşma yok', async ({ page, ac, ag }) => {
  await besle(page, tablo([EMIRLER[2]!]));
  await page.route('**/api/stok/uretim-girisi-tablosu/320/kayitlar', (r) => r.fulfill({ json: TELAFILI_KAYITLAR }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: { emirler: [], operatorler: [{ id: 7, ad: 'ORN Operatör' }], hurdaNedenleri: [] } }));
  const gidenler: { neden: string; operasyonlar: { telafi?: string }[] }[] = [];
  await page.route('**/api/stok/uretim-girisi-tablosu/kontrol', (r) => {
    const g = r.request().postDataJSON() as typeof gidenler[number];
    gidenler.push(g);
    return g.operasyonlar[0]!.telafi === undefined ? r.fulfill({ status: 400, json: TELAFI_SORUSU }) : r.fulfill({ json: TELAFI_KONTROL });
  });
  await ac(YOL);
  await expect(page.getByText('SmartES’e girilmesi beklenen: +10 sağlam, -2 hurda')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sağlamı 20 yap' })).toBeVisible();
  await page.getByText('OP 20 Freze').click();
  const kayitlar = page.getByRole('dialog', { name: /OP 20 Freze/ });
  await expect(kayitlar.getByText('SmartES’in +20 adetlik sayımıyla kapandı', { exact: false })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma, kayıt penceresi').toBeLessThanOrEqual(0);
  await kayitlar.getByRole('button', { name: 'Kapat' }).last().click();
  await page.getByRole('textbox', { name: 'ORN-UE-0003 OP 20 sağlam' }).fill('55');
  await page.getByRole('button', { name: 'Kontrol et' }).click();
  const pencere = page.getByRole('dialog', { name: 'Kontrol et ve kaydet' });
  await pencere.getByLabel('Üreten').selectOption('7');
  await pencere.getByLabel('OP 20, SmartES’ten farkı').selectOption({ label: 'SmartES’e girilmeyecek' });
  await expect(pencere.getByText('45 → 55', { exact: false })).toBeVisible();
  await expect(pencere.getByText('CORE’a ikinci kez yazılabilir', { exact: false })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma, kontrol penceresi').toBeLessThanOrEqual(0);
  await pencere.getByRole('button', { name: 'Hepsini kaydet' }).click();
  await expect(pencere.getByLabel('Neden')).toHaveAttribute('aria-invalid', 'true');
  expect(gidenler.at(-1)).toMatchObject({ operasyonlar: [{ isEmriId: 320, saglam: { eski: 45, yeni: 55 }, telafi: 'kalici' }] });
  expect(ag.yazmalar.filter((y) => !y.includes('/kontrol'))).toEqual([]);
});

// 5381: hatalı parçanın katılacağı operasyon: katılacak adet satırda, "beklemeden bitir" kontrol penceresinde, Bitir adedi tamam satırda.
const KATILACAK = '2 parça kalite kararı bekliyor, bu operasyonda katılacak (/1, /2).';
const BIRLESME = [{ emirId: 5, emirNo: 'ORN-UE-0005', parca: 'ORN Gövde', adet: 10, smartes: false, kapanista: false, biten: null, sorunSayisi: 0, operasyonlar: [
  op(10, 'Torna', { isEmriId: 510, durum: 'tamam', gelen: 10, saglam: 8, hurda: 0, ayrilan: 0, kalan: 0 }),
  op(20, 'Kaplama', { isEmriId: 520, fason: true, yer: 'ORN Fasoncu', makine: null, gelen: 8, giden: 8, saglam: 8, hurda: 0, kalan: 0, bitirilmedi: true, katilacak: { adet: 2, metin: KATILACAK } }),
  op(30, 'Taşlama', { isEmriId: 530, gelen: 8, kalan: 8, katilacak: { adet: 1, metin: '1 parça ayrı partide, bu operasyonda katılacak (/3).' } }),
] }];
const BIRLESME_KONTROL = {
  engeller: [], dusulen: [], stok: [], yenidenAcilan: [], uyarilar: [`OP 30 açık kalacak: ${KATILACAK}`], bekleyen: [{ isEmriId: 520, opNo: 20, adet: 2, metin: KATILACAK, bitirilebilir: true }, { isEmriId: 530, opNo: 30, adet: 2, metin: KATILACAK, bitirilebilir: true }],
  operasyonlar: [{ emirId: 5, emirNo: 'ORN-UE-0005', parca: 'ORN Gövde', isEmriId: 520, opNo: 20, ad: 'Kaplama', once: { gelen: 8, saglam: 8, hurda: 0, kalan: 0, bitti: false }, sonra: { gelen: 8, saglam: 8, hurda: 0, kalan: 0, bitti: true } }],
};
test('katılacak parça satırda yazar; Bitir ve beklemeden bitir aynı pencereden kaydedilir; taşma yok', async ({ page, ac, ag }) => {
  await besle(page, tablo(BIRLESME, { sorun: 0 }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: { emirler: [], operatorler: [{ id: 7, ad: 'ORN Operatör' }], hurdaNedenleri: [] } }));
  const gidenler: unknown[] = [];
  await page.route('**/api/stok/uretim-girisi-tablosu/kontrol', (r) => { gidenler.push(r.request().postDataJSON()); return r.fulfill({ json: BIRLESME_KONTROL }); });
  await page.route('**/api/stok/uretim-girisi-tablosu/kaydet', (r) => { gidenler.push(r.request().postDataJSON()); return r.fulfill({ json: { yazilan: 1, bitirilen: 2, uyarilar: [] } }); });
  await ac(YOL);
  await expect(page.getByText(KATILACAK)).toBeVisible();
  const bitir = page.getByRole('button', { name: 'ORN-UE-0005 OP 20 bitir' });
  await bitir.scrollIntoViewIfNeeded();
  await expect(page.getByText('Adedi tamam, bitirilmedi.')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await bitir.click();
  await expect(page.getByText('Bitirilecek, henüz kaydedilmedi')).toBeVisible();
  await page.getByRole('textbox', { name: 'ORN-UE-0005 OP 30 sağlam' }).fill('8');
  await page.getByRole('button', { name: 'Kontrol et' }).click();
  const pencere = page.getByRole('dialog', { name: 'Kontrol et ve kaydet' });
  await expect(pencere.getByText('OP 20 Kaplama: bitirilecek')).toBeVisible();
  await pencere.getByLabel('Üreten').selectOption('7');
  await expect(pencere.getByText(`${KATILACAK} Bitirirseniz sonradan kabul edilen parça`)).toBeVisible();
  const kutu = pencere.getByRole('checkbox', { name: 'OP 30: 2 parçayı beklemeden bitir' });
  await expect(kutu).not.toBeChecked();
  expect((await tasmaOlc(page)).belge, 'yatay taşma, kontrol penceresi').toBeLessThanOrEqual(0);
  await kutu.check();
  await expect(pencere.getByRole('button', { name: 'Hepsini kaydet' })).toBeEnabled();
  await pencere.getByRole('button', { name: 'Hepsini kaydet' }).click();
  await expect(page.getByText('1 değişiklik kaydedildi. 2 operasyon bitirildi.')).toBeVisible();
  const ayni = (n: number) => ({ eski: n, yeni: n });
  expect(gidenler.at(-1)).toMatchObject({ operatorId: 7, operasyonlar: [
    { isEmriId: 520, bitir: true, giden: ayni(8), saglam: ayni(8), hurda: ayni(0) }, { isEmriId: 530, bitir: true, saglam: { eski: null, yeni: 8 }, hurda: { eski: null, yeni: 0 } },
  ] });
  expect(ag.hatalar).toEqual([]);
});

// 5382: firması seçilmemiş fason: giden yazılınca pencere firmayı sorar; işaretsiz firma onayla gider.
const FIRMASIZ = [{ emirId: 6, emirNo: 'ORN-UE-0006', parca: 'ORN Gövde', adet: 20, smartes: false, kapanista: false, biten: null, sorunSayisi: 0, operasyonlar: [
  op(10, 'Torna', { isEmriId: 610, durum: 'tamam', gelen: 20, saglam: 20, hurda: 0, ayrilan: 0, kalan: 0 }),
  op(20, 'Kaplama', { isEmriId: 620, fason: true, yer: null, makine: null, gelen: 20, kalan: 20, durum: 'bekliyor' }),
] }];
const FIRMA_SORUSU = { kod: 'DOGRULAMA', mesaj: "OP 20: Fason firmasını seçin ya da henüz belli değil'i işaretleyin.", alan: 'firmaId',
  ayrinti: { secim: { tur: 'firma', isEmriId: 620, siparis: { no: 'ORN-SP-0003', firmaId: null, tedarikciAdi: 'ORN Isıl İşlem Atölyesi' } } } };
const FIRMA_KONTROL = {
  bekleyen: [], yenidenAcilan: [], engeller: [], dusulen: [], stok: [], uyarilar: ['OP 20: Fason firması ORN Kaplama Sanayi olarak yazılır; firma fason olarak işaretlenir.'],
  operasyonlar: [{ emirId: 6, emirNo: 'ORN-UE-0006', parca: 'ORN Gövde', isEmriId: 620, opNo: 20, ad: 'Kaplama', once: { gelen: 20, saglam: null, hurda: null, kalan: 20, bitti: false }, sonra: { gelen: 20, saglam: null, hurda: null, kalan: 0, bitti: false } }],
};
const FIRMASIZ_UYARISI = 'OP 20: Firma seçilmediği için sevkiyat işi açılmaz.';
test('firması seçilmemiş fasonun gideni yazılır, firma pencerede seçilir ya da belli değil denir; taşma yok', async ({ page, ac }) => {
  await besle(page, tablo(FIRMASIZ, { sorun: 0 }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: { emirler: [], operatorler: [], hurdaNedenleri: [] } }));
  await page.route('**/api/adimli-emirler/fason-firmalari**', (r) => r.fulfill({ json: { firmalar: [{ id: 7, kod: null, ad: 'ORN Fasoncu', fason: true }, ...(r.request().url().includes('ara=') ? [{ id: 9, kod: null, ad: 'ORN Kaplama Sanayi', fason: false }] : [])] } }));
  type Istek = { operasyonlar: { firmaId?: number; firmasiz?: true }[] };
  await page.route('**/api/stok/uretim-girisi-tablosu/kontrol', (r) => {
    const { firmaId, firmasiz } = (r.request().postDataJSON() as Istek).operasyonlar[0]!;
    if (firmaId === undefined && firmasiz === undefined) return r.fulfill({ status: 400, json: FIRMA_SORUSU });
    return r.fulfill({ json: firmasiz === true ? { ...FIRMA_KONTROL, uyarilar: [FIRMASIZ_UYARISI] } : FIRMA_KONTROL });
  });
  const kaydedilen: unknown[] = [];
  await page.route('**/api/stok/uretim-girisi-tablosu/kaydet', (r) => { kaydedilen.push(r.request().postDataJSON()); return r.fulfill({ json: { yazilan: 1, bitirilen: 0, uyarilar: [] } }); });
  await ac(YOL);
  await expect(page.getByText('Firma seçilmedi')).toBeVisible();
  await page.getByRole('textbox', { name: 'ORN-UE-0006 OP 20 giden' }).fill('20');
  await page.getByRole('button', { name: 'Kontrol et' }).click();
  const pencere = page.getByRole('dialog', { name: 'Kontrol et ve kaydet' });
  await expect(pencere.getByText("ORN-SP-0003 tedarikçisi 'ORN Isıl İşlem Atölyesi' kayıtlı firma değil.")).toBeVisible();
  await expect(pencere.getByRole('button', { name: 'Hepsini kaydet' })).toBeDisabled();
  const belliDegil = pencere.getByRole('checkbox', { name: 'OP 20: firma henüz belli değil' });
  await belliDegil.check();
  await expect(pencere.getByText(FIRMASIZ_UYARISI)).toBeVisible();
  await expect(pencere.getByRole('button', { name: /^OP 20, fason firması/ })).toHaveCount(0);
  await expect(pencere.getByRole('button', { name: 'Hepsini kaydet' })).toBeEnabled();
  expect((await tasmaOlc(page)).belge, 'yatay taşma, firma belli değil').toBeLessThanOrEqual(0);
  await belliDegil.uncheck();
  await pencere.getByRole('button', { name: /^OP 20, fason firması/ }).click();
  await page.getByRole('combobox', { name: 'OP 20, fason firması ara' }).fill('ORN Kap');
  await page.getByRole('option', { name: /ORN Kaplama Sanayi/ }).click();
  expect((await tasmaOlc(page)).belge, 'yatay taşma, firma seçimi').toBeLessThanOrEqual(0);
  await pencere.getByRole('checkbox', { name: 'Fason olarak işaretle ve kullan' }).check();
  await expect(pencere.getByText('OP 20: Fason firması ORN Kaplama Sanayi olarak yazılır; firma fason olarak işaretlenir.')).toBeVisible();
  await pencere.getByRole('button', { name: 'Hepsini kaydet' }).click();
  await expect(page.getByText('1 değişiklik kaydedildi.')).toBeVisible();
  expect(kaydedilen).toMatchObject([{ operasyonlar: [{ isEmriId: 620, giden: { eski: null, yeni: 20 }, firmaId: 9, fasonIsaretle: true }] }]);
});

test('sorun yoksa söyler ve denetlenemeyenin sayısını yazar; gerçek sunucu cevabı da açılır', async ({ page, ac, ag }) => {
  await ac(YOL);
  const suz = page.getByRole('group', { name: 'Göster' });
  await expect(suz.getByRole('button', { name: /^Tümü \(\d/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('table', { name: 'Üretim girişi' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await besle(page, tablo([], { sorun: 0 }));
  await ac(YOL);
  await expect(page.getByText('Açık üretim emri yok.')).toBeVisible();
  await suz.getByRole('button', { name: /^Sorunlu/ }).click();
  await expect(page.getByText('Eksik ya da çelişkili üretim yok; 5 operasyon denetlenemedi.')).toBeVisible();
  expect(ag.yazmalar).toEqual([]);
});

test.describe('yetkisiz', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('operatör: sekme yok, adresle de açılmaz', async ({ page, ac }) => {
    await ac(YOL);
    await expect(page.getByRole('tab', { name: 'Üretim girişi' })).toHaveCount(0);
    await expect(page.getByRole('table', { name: 'Üretim girişi' })).toHaveCount(0);
  });
});
