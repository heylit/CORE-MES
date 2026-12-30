import type { Page } from '@playwright/test';
import { expect, telefonProfili, test } from './ortak.ts';

// 4886: Formlar kütüphanesi, klasörden toplu alma ve ızgaralı form. Uçlar sahte cevapla gelir: ekran testi veriyi değiştirmez.

const BOLUMLER = { kategoriler: [
  { id: 1, kod: 'KAL', ad: 'ORN-Kalite', sablonSayisi: 2, surum: 1 },
  { id: 2, kod: 'IKY', ad: 'ORN-İnsan Kaynakları', sablonSayisi: 1, surum: 1 },
] };
const ortak = { yon: 'dikey', guncelleme: null, surum: 1, revNo: null, revTarihi: null, tasarim: { kisisel: false, onaylayanVar: false, bosHucre: 0, asilRevNo: '02', asilRevTarihi: '2026-05-06' } };
const LISTE = { sablonlar: [
  { ...ortak, id: 31, kod: 'ORN.KAL.FR.001', ad: 'ORN-Giriş Kontrol Formu, sevkiyat ve ambalaj kontrolü ile birlikte uzun adıyla', kategori: 'ORN-Kalite', kategoriId: 1, durum: 'taslak' },
  { ...ortak, id: 32, kod: 'ORN.KAL.FR.002', ad: 'ORN-Uygunsuzluk Formu', kategori: 'ORN-Kalite', kategoriId: 1, durum: 'yayinda', revNo: '03', revTarihi: '2026-10-01' },
  { ...ortak, id: 33, kod: 'ORN.IKY.FR.001', ad: 'ORN-İzin Talep Formu', kategori: 'ORN-İnsan Kaynakları', kategoriId: 2, durum: 'taslak', tasarim: { ...ortak.tasarim, kisisel: true } },
] };

async function sahteUclar(page: Page): Promise<void> {
  await page.route('**/api/formlar/kategoriler', (r) => r.fulfill({ json: BOLUMLER }));
  await page.route('**/api/formlar/tasarim', (r) => r.fulfill({ json: LISTE }));
  await page.route('**/api/formlar/tasarim/roller', (r) => r.fulfill({ json: { roller: [{ id: 5, ad: 'ORN-Müdür' }] } }));
  await page.route('**/api/formlar/ara?*', (r) => r.fulfill({ json: { eslesenler: [{ id: 33, yazi: 'ORN-Yıllık izin bakiyesi' }] } }));
}
async function tasmaYok(page: Page): Promise<void> {
  const fark = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(fark, 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
}

// Telefon genişliğinde süzgeçler tek "Süzgeç" başlığının altındadır.
async function suzgeciAc(page: Page): Promise<void> {
  if ((page.viewportSize()?.width ?? 0) < 700) await page.locator('summary', { hasText: 'Süzgeç' }).click();
}

test('kütüphane: bölüm seçilir, durum yana kaydırmadan görünür, formun içindeki yazı bulunur', async ({ page, ac }) => {
  await sahteUclar(page);
  await ac('/formlar');
  const genislik = page.viewportSize()?.width ?? 0;
  const form = page.getByText('ORN-Uygunsuzluk Formu');
  await expect(form).toBeVisible();
  await tasmaYok(page);
  const rozet = await page.getByRole('table', { name: 'Formlar' }).getByText('Yürürlükte', { exact: true }).first().boundingBox();
  expect((rozet?.x ?? Infinity) + (rozet?.width ?? 0), 'durum görünür alanda').toBeLessThanOrEqual(genislik);
  if (genislik >= 1100) {
    const fihrist = page.getByRole('navigation', { name: 'Bölümler' });
    const f = await fihrist.boundingBox();
    const t = await page.getByRole('table', { name: 'Formlar' }).boundingBox();
    expect(t?.x ?? 0, 'liste fihristin sağında').toBeGreaterThanOrEqual((f?.x ?? 0) + (f?.width ?? 0));
    await fihrist.getByRole('button', { name: /ORN-İnsan Kaynakları/ }).click();
  } else {
    await suzgeciAc(page);
    await page.getByRole('combobox', { name: 'Bölüm' }).selectOption('2');
  }
  await expect(form).toHaveCount(0);
  await expect(page.getByText('Kişisel bilgi', { exact: true })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Form ya da belge ara' }).fill('bakiye');
  await expect(page.getByText('İçinde: ORN-Yıllık izin bakiyesi')).toBeVisible();
  await tasmaYok(page);
});

test('klasörden toplu alma: dosyalar sınıflanır, alınan sayılır; pencere dar ekranda taşmaz', async ({ page, ac }) => {
  await sahteUclar(page);
  await page.route('**/api/formlar/tasarim/al', (r) => r.fulfill({ json: { durum: 'alindi', id: 40, not: null } }));
  await ac('/formlar');
  await page.getByRole('button', { name: /diğer işlemler/ }).first().click();
  await page.getByRole('menuitem', { name: 'Tasarlanmış form al (.json)' }).click();
  const belge = (no: string, tur: string) => JSON.stringify({ bicim: 'core-form-1', tur, no, ad: `ORN-${no}`, bolumKodu: 'KAL', bolumAdi: 'ORN-Kalite', revNo: '01', revTarihi: '2026-01-02', yon: 'dikey', icerik: { ogeler: [] } });
  const dosyalar = [['a', belge('ORN.KAL.FR.050', 'form')], ['b', belge('ORN.KAL.FR.002', 'form')], ['c', belge('ORN.KAL.PR.001', 'prosedur')], ['d', '{']];
  const pencere = page.getByRole('dialog', { name: 'Klasörden form al' });
  const girdi = pencere.getByLabel(/Klasör seç/);
  await expect(girdi).toHaveAttribute('webkitdirectory', '');
  // Chromium klasörü 360 genişlikte setInputFiles ile almaz (yalın sayfada da askıda kalır); dosyalar kutuya tarayıcıda konur.
  await girdi.evaluate((e, liste) => {
    const t = new DataTransfer();
    for (const [ad, yazi] of liste) t.items.add(new File([yazi ?? ''], `${ad ?? ''}.json`));
    (e as HTMLInputElement).files = t.files;
    e.dispatchEvent(new Event('change', { bubbles: true }));
  }, dosyalar);
  await expect(pencere.getByText('Alınacak: 1 · Atlanır: 1 · Alınamaz: 1 · Bu adımda alınmaz: 1')).toBeVisible();
  await tasmaYok(page);
  await pencere.getByRole('button', { name: '1 formu taslak al' }).click();
  await expect(pencere.getByText('Alındı: 1 · Atlanır: 1 · Alınamaz: 1 · Bu adımda alınmaz: 1')).toBeVisible();
  await pencere.getByRole('button', { name: 'Bitti' }).click();
  await expect(pencere).toHaveCount(0);
});

test('topluca yayımlama: kişisel bilgili form onaylayan seçilmeden taslak kalır', async ({ page, ac }) => {
  await sahteUclar(page);
  let yayimlanan = 0;
  await page.route('**/api/formlar/tasarim/31/yayinla', (r) => { yayimlanan += 1; return r.fulfill({ json: { id: 31, surum: 2, revizyonlar: [] } }); });
  await ac('/formlar');
  for (const no of [/ORN\.KAL\.FR\.001/, /ORN\.IKY\.FR\.001/]) await page.getByRole('row').or(page.getByRole('listitem')).filter({ hasText: no }).first().getByRole('checkbox').check();
  await page.getByRole('button', { name: /Taslakları yayımla/ }).click();
  const pencere = page.getByRole('dialog', { name: 'Taslakları yayımla' });
  await expect(pencere.getByText(/Kişisel bilgi var/)).toBeVisible();
  await tasmaYok(page);
  await pencere.getByRole('button', { name: '1 formu yayımla' }).click();
  await expect(pencere.getByText('Yayımlanan: 1 · Taslak kalan: 1')).toBeVisible();
  expect(yayimlanan).toBe(1);
});

test.describe('form hazırlama yetkisi olmayan hesap', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('yalnız yayındaki formu görür; yeni form, toplu alma, seçim ve durum süzgeci çizilmez', async ({ page, ac }) => {
    await sahteUclar(page);
    await page.route('**/api/formlar/sablonlar', (r) => r.fulfill({ json: { sablonlar: LISTE.sablonlar.slice(1, 2).map(({ tasarim: _, ...s }) => s) } }));
    await ac('/formlar');
    await expect(page.getByText('ORN-Uygunsuzluk Formu')).toBeVisible();
    await expect(page.getByRole('button', { name: /Form tasarla|Dosya yükle/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Taslak', exact: true })).toHaveCount(0);
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await tasmaYok(page);
  });
});

const BELGE_ORTAK = { bolumId: 1, bolum: 'ORN-Kalite', kisitli: false, kagittan: false, sistemFormu: null, ozetler: { yayimlanmis: [], acik: [] }, dosya: { surumId: 71, tur: 'pdf', es: 'docx' }, gozdenGecirme: null, gozdenGecirmeGecti: false, acik: null, surum: 3, durum: 'yayinda', revNo: '02', revTarihi: '2026-05-06', yayimlandi: '2026-05-07T09:00:00+03:00' };
const BELGELER = [
  { ...BELGE_ORTAK, id: 61, numara: 'ORN.KAL.PR.001', ad: 'ORN-Doküman ve kayıtların kontrolü, dağıtımı ve saklanması ile ilgili uzun adlı prosedür', tur: 'prosedur', acik: { surumId: 72, durum: 'onay-bekliyor', revNo: '03', revTarihi: '2026-12-01', neDegisti: 'ORN-Saklama süreleri eklendi', dosyaVar: true, ilk: false, eksik: null, geriCevrildi: false } },
  { ...BELGE_ORTAK, id: 62, numara: 'ORN.IKY.TL.002', ad: 'ORN-Ziyaretçi karşılama talimatı', tur: 'talimat', bolumId: 2, bolum: 'ORN-İnsan Kaynakları', gozdenGecirme: '2026-01-02', gozdenGecirmeGecti: true },
  { ...BELGE_ORTAK, id: 63, numara: 'ORN.KAL.LS.003', ad: 'ORN-Güncel doküman listesi', tur: 'liste', durum: 'taslak', revNo: null, revTarihi: null, yayimlandi: null, acik: { surumId: 73, durum: 'taslak', revNo: '00', revTarihi: null, neDegisti: null, dosyaVar: true, ilk: true, eksik: 'Revizyon tarihi girin.', geriCevrildi: false } },
];
const SURUM = { id: 71, durum: 'yayinda', revNo: '02', revTarihi: '2026-05-06', neDegisti: 'ORN-Dağıtım listesi yenilendi', dosya: { ozet: 'a'.repeat(64), ad: 'ORN.KAL.PR.001.pdf', boyut: 900, tur: 'pdf' }, es: null, kagittan: false, hazirlayan: 'ORN-Hazırlayan', hazirlandi: '2026-05-06T09:00:00+03:00',
  gonderen: null, gonderildi: null, geriCeviren: null, geriNeden: null, yayimlayan: 'ORN-Yayımlayan', adina: null, yayimlandi: '2026-05-07T09:00:00+03:00' };
const AYRINTI = {
  belge: BELGELER[0], gizlilik: null, gorenRoller: [], kaldirma: null, yetki: { hazirlar: true, yayimlar: true }, yururlugeAlir: null, kaldirir: 'yayimlayan', yayimlayanVar: true,
  surumler: [{ ...SURUM, id: 72, durum: 'onay-bekliyor', revNo: '03', revTarihi: '2026-12-01', neDegisti: 'ORN-Saklama süreleri eklendi', yayimlayan: null, yayimlandi: null }, SURUM, { ...SURUM, id: 70, durum: 'eski', revNo: '01', neDegisti: null }],
};
const MEVZUAT_ORTAK = { yayin: 'ORN-RG 04.01.2003 / 1', durum: 'yururlukte', aralikAy: 6, sonKontrol: null, sonrakiKontrol: '2027-02-03', gecti: false, etkiBekliyor: false, surum: 2 };
const MEVZUAT = [
  { ...MEVZUAT_ORTAK, id: 81, tur: 'yonetmelik', numara: 'ORN-25311', ad: 'ORN-Makine ve iş ekipmanlarının güvenli kullanımı ile ilgili uzun adlı yönetmelik', bolumler: [1, 2], sonKontrol: '2026-01-02', sonrakiKontrol: '2026-07-02', gecti: true, etkiBekliyor: true },
  { ...MEVZUAT_ORTAK, id: 82, tur: 'standart', numara: 'ORN-9001', ad: 'ORN-Kalite yönetim sistemi standardı', bolumler: [] },
];
const MEVZUAT_AYRINTISI = {
  kaynak: MEVZUAT[0], yayimlayan: 'ORN-Kurum', baglanti: `https://ornek.test/${'mevzuat/'.repeat(20)}metin`, bolumAdlari: ['ORN-Kalite', 'ORN-İnsan Kaynakları'], kaldirma: null, hazirlar: true,
  kontroller: [
    { id: 92, sonuc: 'degismis', tarih: '2026-01-02', aciklama: 'ORN-Ek 2 değişti: yıllık muayene aralığı kısaldı, kayıt süresi uzadı', kisi: 'ORN-Kontrol Eden', zaman: '2026-01-02T09:00:00+03:00' },
    { id: 91, sonuc: 'ayni', tarih: '2025-07-02', aciklama: null, kisi: 'ORN-Kontrol Eden', zaman: '2025-07-02T09:00:00+03:00' },
  ],
};
// En küçük geçerli PDF: tek boş sayfa.
const PDF = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n';
const ROLLER = [{ id: 5, ad: 'ORN-Müdür', hepGorur: true }, ...['Operatör', 'Bakım', 'Satış ve müşteri ilişkileri sorumlusu', 'Depo', 'Sevkiyat'].map((ad, i) => ({ id: 6 + i, ad: `ORN-${ad}`, hepGorur: false }))];
async function sahteBelgeler(page: Page): Promise<void> {
  await sahteUclar(page);
  await page.route('**/api/yonetim-belgeleri', (r) => r.fulfill({ json: { belgeler: BELGELER, yetki: { hazirlar: true, yayimlar: true }, yayimlayanVar: true, geriCevrilenKodlar: [] } }));
  await page.route('**/api/yonetim-belgeleri/secenekler', (r) => r.fulfill({ json: { bolumler: BOLUMLER.kategoriler.map(({ id, kod, ad }) => ({ id, kod, ad })), roller: ROLLER } }));
  await page.route('**/api/dis-kaynaklar', (r) => r.fulfill({ json: { kaynaklar: MEVZUAT, hazirlar: true } }));
  await page.route('**/api/dis-kaynaklar/81', (r) => r.fulfill({ json: MEVZUAT_AYRINTISI }));
  await page.route('**/api/yonetim-belgeleri/61', (r) => r.fulfill({ json: AYRINTI }));
  await page.route('**/api/yonetim-belgeleri/61/surumler/*/dosya', (r) => r.fulfill({ contentType: 'application/pdf', body: PDF }));
}

test('Telefon profilinde belge listesi ve bilgileri okunur; PDF, form kayıtları ve kapalı uçlar açılmaz, sayfa taşmaz', async ({ page, ac }) => {
  await sahteBelgeler(page);
  await telefonProfili(page);
  const kapali: string[] = [];
  page.on('request', (i) => { if (/\/api\/(formlar|dis-kaynaklar)|\/dosya$/.test(i.url())) kapali.push(i.url()); });
  await ac('/formlar');
  await expect(page.getByText(/Telefonda yüklenen form, prosedür ve talimatların listesi/)).toBeVisible();
  await expect(page.getByText('ORN-Uygunsuzluk Formu')).toHaveCount(0);
  await tasmaYok(page);
  await page.getByRole('row').or(page.getByRole('listitem')).filter({ hasText: /ORN\.KAL\.PR\.001/ }).first().click();
  await expect(page.getByText('Dosya telefonda açılmaz; bilgisayardan açın.')).toBeVisible();
  await tasmaYok(page);
  await ac('/formlar/kayitlar');
  await expect(page.getByText('Bu bölüm telefonda açılmaz; bilgisayardan açın.')).toBeVisible();
  expect(kapali).toEqual([]);
});

test('prosedür ve talimatlar formlarla aynı kütüphanede: tür süzgeci ayırır, günü geçen üsttedir, sayfa taşmaz', async ({ page, ac }) => {
  await sahteBelgeler(page);
  await ac('/formlar');
  await expect(page.getByText('ORN-Uygunsuzluk Formu')).toBeVisible();
  await expect(page.getByText('Gözden geçirme ya da kontrol günü geçenler')).toBeVisible();
  await tasmaYok(page);
  await suzgeciAc(page);
  await page.getByRole('combobox', { name: 'Tür' }).selectOption('prosedur');
  await expect(page.getByText('ORN-Uygunsuzluk Formu')).toHaveCount(0);
  await expect(page.getByText('Rev 03 onay bekliyor')).toBeVisible();
  await tasmaYok(page);
});

test('kaldırılmış belge listedeyken durum yana kaydırmadan görünür; geniş ekranda süzgeçler yan yanadır', async ({ page, ac }) => {
  await sahteBelgeler(page);
  await page.route('**/api/yonetim-belgeleri', (r) => r.fulfill({ json: { belgeler: [...BELGELER, { ...BELGE_ORTAK, id: 64, numara: 'ORN.KAL.PR.004', ad: 'ORN-Kaldırılan prosedür', tur: 'prosedur', durum: 'kaldirildi' }], yetki: { hazirlar: true, yayimlar: true }, yayimlayanVar: true, geriCevrilenKodlar: [] } }));
  await ac('/formlar');
  const genislik = page.viewportSize()?.width ?? 0;
  const rozet = page.getByRole('table', { name: 'Formlar' }).getByText('Kaldırıldı', { exact: true });
  await expect(rozet).toBeVisible();
  const kutu = await rozet.boundingBox();
  expect((kutu?.x ?? Infinity) + (kutu?.width ?? 0), 'durum görünür alanda').toBeLessThanOrEqual(genislik);
  if (genislik >= 1100) {
    const [tur, gorur] = [await page.getByRole('combobox', { name: 'Tür' }).boundingBox(), await page.getByRole('combobox', { name: 'Belgeyi kim görür' }).boundingBox()];
    expect(gorur?.y, 'süzgeçler aynı satırda').toBe(tur?.y);
    const [arama, menu] = [await page.getByRole('searchbox', { name: 'Form ya da belge ara' }).boundingBox(), await page.getByRole('button', { name: 'Arşivde' }).boundingBox()];
    expect(Math.abs((arama?.y ?? 0) - (menu?.y ?? 99)), 'arama ile durum düğmeleri aynı satırda').toBeLessThan(12);
  }
  await tasmaYok(page);
});

test('belge sayfası: onay bekleyen sürüm, eski sürümde GEÇERSİZ, yayımlama penceresi; sayfa taşmaz', async ({ page, ac }) => {
  await sahteBelgeler(page);
  await ac('/formlar/belge/61');
  await expect(page.getByText(/henüz yayımlanmadı/)).toBeVisible();
  await tasmaYok(page);
  await page.getByRole('button', { name: /Rev 01/ }).click();
  await expect(page.getByText('GEÇERSİZ', { exact: true })).toBeVisible();
  await tasmaYok(page);
  const pencere = page.getByRole('dialog', { name: 'Yayımlansın mı?' });
  // Chrome'un PDF görüntüleyicisi o anda yükleniyorsa sayfaya yapılan tıklamayı yutabilir; pencere açılmadıysa yeniden tıklanır.
  await expect(async () => {
    if (!await pencere.isVisible()) await page.getByRole('button', { name: 'Yayımla', exact: true }).click({ timeout: 2_000 });
    await expect(pencere.getByText(/Rev 02 geçersiz olur/)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await tasmaYok(page);
});

// 5680: dosyalar tabloya düşer, hücreler düzeltilir ve satır satır kaydedilir. Tablo telefon genişliğinde yoktur.
test('dosya yükleme: tablo dosyadan dolar, eksik satır bekler, kaydedilen tablodan çıkar; sayfa taşmaz', async ({ page, ac }) => {
  await sahteBelgeler(page);
  const alinan: unknown[] = [];
  await page.route('**/api/dosyalar/eksikler', (r) => r.fulfill({ json: { eksikler: [] } }));
  await page.route('**/api/yonetim-belgeleri/yukle', (r) => {
    const g = r.request().postDataJSON() as Record<string, unknown>;
    alinan.push([g['numara'], g['ad'], g['tur'], g['revNo'], g['revTarihi'], (g['dosyalar'] as unknown[]).length]);
    return r.fulfill({ json: { durum: 'yururlukte', id: 90, not: null } });
  });
  await ac('/formlar');
  await expect(page.getByText('ORN-Uygunsuzluk Formu')).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) < 700) {
    await expect(page.getByRole('button', { name: 'Dosya yükle' })).toHaveCount(0);
    await ac('/formlar/yukle');
    await expect(page.getByText(/bilgisayar ya da tabletten açın/)).toBeVisible();
    await tasmaYok(page);
    return;
  }
  await page.getByRole('button', { name: 'Dosya yükle' }).click();
  await expect(page.getByText(/dosyalarını ya da klasörü buraya bırakın/)).toBeVisible();
  await tasmaYok(page);
  await page.getByLabel('Dosya seç').evaluate((e, adlar) => {
    const t = new DataTransfer();
    for (const ad of adlar) t.items.add(new File([ad], ad));
    (e as HTMLInputElement).files = t.files;
    e.dispatchEvent(new Event('change', { bubbles: true }));
  }, ['ORN.KAL.FR.050 ORN-Uzun adlı ölçüm cihazları kontrol formu Rev01.docx', 'ORN.KAL.FR.050 ORN-Uzun adlı ölçüm cihazları kontrol formu Rev01.pdf', 'ORN-Kodsuz tutanak.xlsx', 'ORN-Eski.doc']);
  await expect(page.getByText('1 dosya alınmadı')).toBeVisible();
  const tablo = page.getByRole('grid', { name: 'Form ve belge bilgileri' });
  await expect(tablo.getByText('Kod eksik')).toBeVisible();
  await tasmaYok(page);
  const hucre = (r: number, c: number) => tablo.locator(`td[data-r="${String(r)}"][data-c="${String(c)}"]`);
  // Satırlar dosya adıyla sıralıdır; kodsuz dosya öndedir.
  await hucre(1, 4).click();
  await page.keyboard.type('5.3.2026');
  await page.keyboard.press('Enter');
  await expect(hucre(1, 4)).toHaveText('05.03.2026');
  await expect(hucre(1, 0)).toHaveText('Yeni');
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  const pencere = page.getByRole('dialog', { name: 'Kaydetmeden önce' });
  await expect(pencere.getByText(/1 yeni form/)).toBeVisible();
  await tasmaYok(page);
  await pencere.getByRole('button', { name: '1 satırı kaydet' }).click();
  await expect(page.getByText(/1 satır bitti: 1 yürürlükte\. 1 satır düzeltme bekliyor/)).toBeVisible();
  expect(alinan).toEqual([['ORN.KAL.FR.050', 'ORN-Uzun adlı ölçüm cihazları kontrol formu', 'form', '01', '2026-03-05', 2]]);
  // Yazılmamış satır varken çıkış sorulur.
  await page.getByRole('button', { name: 'Formlar Merkezi', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await tasmaYok(page);
});

test('belgeyi kim görür: süzgeç ayırır, toplu pencere onaydakini nedeniyle bırakır; dar ekranda taşmaz', async ({ page, ac }) => {
  await sahteBelgeler(page);
  const yazilan: unknown[] = [];
  await page.route('**/api/yonetim-belgeleri/*/kim-gorur', (r) => { yazilan.push([r.request().url().replace(/^.*belgeleri\//, ''), r.request().postDataJSON()]); return r.fulfill({ json: AYRINTI }); });
  await ac('/formlar');
  await suzgeciAc(page);
  await page.getByRole('combobox', { name: 'Belgeyi kim görür' }).selectOption({ label: 'Bütün roller' });
  await expect(page.getByText('ORN-Uygunsuzluk Formu')).toHaveCount(0);
  await tasmaYok(page);
  for (const no of [/ORN\.KAL\.PR\.001/, /ORN\.IKY\.TL\.002/]) await page.getByRole('row').or(page.getByRole('listitem')).filter({ hasText: no }).first().getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Belgeleri kim görür' }).click();
  const pencere = page.getByRole('dialog', { name: 'Belgeleri kim görür' });
  await expect(pencere.getByText('Taslağı onay bekliyor; önce geri çekin.')).toBeVisible();
  await expect(pencere.getByRole('button', { name: '1 belgede değiştir' })).toBeDisabled();
  await pencere.getByRole('combobox', { name: /Kim görür/ }).selectOption({ label: 'Yalnız seçilen roller' });
  await expect(pencere.getByText(/Rol seçmezseniz yalnız onlar görür/)).toBeVisible();
  await tasmaYok(page);
  await pencere.getByRole('button', { name: '1 belgede değiştir' }).click();
  await expect(pencere.getByText('Değişti: 1', { exact: true })).toBeVisible();
  expect(yazilan).toEqual([['62/kim-gorur', { kisitli: true, gorenRoller: [], surum: 3 }]]);
  await tasmaYok(page);
});

test.describe('belge hazırlama yetkisi olmayan hesap', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('belgeleri okur; kim görür süzgeci ve seçim çizilmez', async ({ page, ac }) => {
    await sahteBelgeler(page);
    await page.route('**/api/yonetim-belgeleri', (r) => r.fulfill({ json: { belgeler: BELGELER.slice(1, 2), yetki: { hazirlar: false, yayimlar: false }, yayimlayanVar: true, geriCevrilenKodlar: [] } }));
    await page.route('**/api/formlar/sablonlar', (r) => r.fulfill({ json: { sablonlar: [] } }));
    await ac('/formlar');
    await expect(page.getByText('ORN-Ziyaretçi karşılama talimatı')).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Belgeyi kim görür' })).toHaveCount(0);
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await tasmaYok(page);
  });
});

test('mevzuat formlarla aynı kütüphanede ve kendi sayfasında: bağlantı, kontroller, kontrol penceresi; sayfa taşmaz', async ({ page, ac }) => {
  await sahteBelgeler(page);
  await ac('/formlar');
  await suzgeciAc(page);
  await page.getByRole('combobox', { name: 'Tür' }).selectOption('standart');
  await expect(page.getByText('ORN-Kalite yönetim sistemi standardı')).toBeVisible();
  await expect(page.getByText('ORN-Uygunsuzluk Formu')).toHaveCount(0);
  await tasmaYok(page);
  await ac('/formlar/mevzuat/81');
  await expect(page.getByRole('link', { name: /Resmî sayfayı aç/ })).toBeVisible();
  await expect(page.getByText('Metin değişti, etkisi değerlendirilecek')).toBeVisible();
  await tasmaYok(page);
  await page.getByRole('button', { name: 'Kontrol ettim' }).click();
  const pencere = page.getByRole('dialog', { name: 'Kontrol ettim' });
  await pencere.getByLabel(/Sonuç/).selectOption('degismis');
  await expect(pencere.getByLabel(/Ne değişmiş/)).toBeVisible();
  await tasmaYok(page);
});
