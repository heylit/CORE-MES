import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4102-2 (karar 1 A+C): Şirket formları galeriyle açılır, form stüdyoda gerçek kâğıt olarak çizilir, PDF ön izleme pencerede gelir.
// Uçlar sahte cevapla gelir: ekran testi veriyi değiştirmez. 360, 768 ve 1280'de sayfa yatay taşmaz.

const BOLUMLER = { kategoriler: [
  { id: 1, kod: 'KAL', ad: 'ORN-Kalite', sablonSayisi: 1, surum: 1 },
  { id: 2, kod: 'IKY', ad: 'ORN-İnsan Kaynakları', sablonSayisi: 1, surum: 1 },
] };
const ozet = { yon: 'dikey', guncelleme: null, surum: 1 };
const LISTE = { sablonlar: [
  { ...ozet, id: 31, kod: 'ORN.KAL.FR.001', ad: 'ORN-Giriş Kontrol Formu', kategori: 'ORN-Kalite', kategoriId: 1, durum: 'taslak', revNo: null, revTarihi: null },
  { ...ozet, id: 32, kod: 'ORN.IKY.FR.001', ad: 'ORN-İzin Talep Formu', kategori: 'ORN-İnsan Kaynakları', kategoriId: 2, durum: 'yayinda', revNo: '02', revTarihi: '2026-10-01' },
] };
const TASARIM = {
  id: 31, durum: 'taslak', surum: 1, revizyonlar: [],
  bilgi: { kod: 'ORN.KAL.FR.001', ad: 'ORN-Giriş Kontrol Formu', kategoriId: 1, yon: 'dikey', dolduranRoller: [], onaylayanRoller: [], herkesGorur: false, gorenRoller: [] },
  icerik: { ogeler: [
    { anahtar: 'tedarikci', baslik: 'Tedarikçi', ipucu: null, tur: 'bagli-alan', kaynak: 'firma', zorunlu: true },
    { anahtar: 'kontrol', baslik: 'Kontrol maddeleri', ipucu: null, tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız', 'ORN-Etiket okunur'], udVar: true },
    { anahtar: 'olcum', baslik: 'Ölçüm sonuçları', ipucu: null, tur: 'tablo', satirEnCok: 20, sutunlar: [
      { ad: 'Ölçü', tur: 'metin' }, { ad: 'Nominal', tur: 'nominal' }, { ad: 'Alt tol.', tur: 'alt-tolerans' }, { ad: 'Üst tol.', tur: 'ust-tolerans' }, { ad: 'Ölçülen', tur: 'olculen' },
    ] },
  ] },
};

async function sahteUclar(page: Page): Promise<void> {
  await page.route('**/api/formlar/kategoriler', (r) => r.fulfill({ json: BOLUMLER }));
  await page.route('**/api/formlar/tasarim', (r) => r.fulfill({ json: LISTE }));
  await page.route('**/api/formlar/tasarim/31', (r) => r.fulfill({ json: TASARIM }));
}

async function tasmaYok(page: Page): Promise<void> {
  const fark = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(fark, 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
}

test('galeri bölüme göre süzer; form stüdyoda kâğıt olarak açılır, PDF ön izleme pencerede gelir', async ({ page, ac }) => {
  await sahteUclar(page);
  await ac('/ayarlar');
  await page.getByRole('tab', { name: 'Formlar', exact: true }).click();
  await page.getByRole('tab', { name: 'Şirket formları', exact: true }).click();
  const formlar = page.getByRole('list', { name: 'Formlar' });
  await expect(formlar.getByRole('button')).toHaveCount(2);
  await tasmaYok(page);
  await page.getByRole('navigation', { name: 'Bölümler' }).getByRole('button', { name: /ORN-İnsan Kaynakları/ }).click();
  await expect(formlar.getByRole('button')).toHaveCount(1);
  await expect(formlar).toContainText('Rev 02');
  await page.getByRole('navigation', { name: 'Bölümler' }).getByRole('button', { name: /Tümü/ }).click();
  await formlar.getByRole('button', { name: /ORN-Giriş Kontrol Formu/ }).click();

  const kagit = page.getByRole('region', { name: 'Form', exact: true });
  await expect(kagit.getByRole('group', { name: 'Form başlığı' })).toContainText('ORN.KAL.FR.001');
  await expect(kagit.getByText('ORN-Etiket okunur')).toBeVisible();
  await expect(kagit.getByText('TASLAK', { exact: true })).toBeAttached();
  // Arayüz bakışı (4102-2): numara rozeti çökmez; geniş madde tablosu öğeyi genişletmez, düğmeler görünür alanda; kâğıt ilk ekranda başlar.
  const rozet = await kagit.locator('.tc-frm-no').first().boundingBox();
  expect(rozet?.width ?? 0, 'numara rozeti').toBeGreaterThanOrEqual(20);
  const genislik = page.viewportSize()?.width ?? 0;
  for (const ad of ['Kontrol maddeleri sil', 'Kontrol maddeleri aşağı', 'Ölçüm sonuçları sil']) {
    const k = await kagit.getByRole('button', { name: ad }).boundingBox();
    expect((k?.x ?? 0) + (k?.width ?? 0), `${ad} görünür alanda`).toBeLessThanOrEqual(genislik);
  }
  const kagitUst = (await kagit.boundingBox())?.y ?? Infinity;
  expect(kagitUst, 'kâğıt ilk ekranda başlar').toBeLessThan((page.viewportSize()?.height ?? 0) * 0.7);
  await kagit.getByRole('button', { name: 'Kontrol maddeleri (Kontrol maddeleri)', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Özellikler' })).toContainText('Seçili öğe');
  await tasmaYok(page);

  // 4893: doldurulan form kapalı başlar; Herkes seçilince rol listesi kalkar.
  const gorur = page.getByRole('group', { name: 'Kim görür' });
  await gorur.scrollIntoViewIfNeeded();
  await expect(gorur.getByRole('checkbox', { name: 'Herkes' })).not.toBeChecked();
  await expect(gorur.getByRole('checkbox')).not.toHaveCount(1);
  await gorur.getByText('Herkes', { exact: true }).click();
  await expect(gorur.getByRole('checkbox')).toHaveCount(1);
  await tasmaYok(page);
  await gorur.getByText('Herkes', { exact: true }).click();

  await page.getByRole('button', { name: 'PDF ön izleme' }).click();
  const pencere = page.getByRole('dialog', { name: /PDF ön izleme/ });
  await expect(pencere.locator('iframe[title="PDF ön izleme"]')).toHaveAttribute('src', /^blob:/);
  await expect(pencere.getByRole('button', { name: 'İndir' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(pencere).toHaveCount(0);
  await page.getByRole('button', { name: 'Galeri' }).click();
  await expect(formlar.getByRole('button')).toHaveCount(2);
});

// 4102-2b: yarım alanlar 768 ve üstünde aynı satırda, 360'ta alt alta; bölüm başlığı numarası ve gizlilik başlıkta.
test('yarım alanlar geniş ekranda yan yana, dar ekranda alt alta; bölüm başlığı numarayı böler, gizlilik başlıkta', async ({ page, ac }) => {
  await sahteUclar(page);
  await page.route('**/api/formlar/tasarim/31', (r) => r.fulfill({ json: { ...TASARIM, icerik: { gizlilik: 'hizmete-ozel', ogeler: [
    { anahtar: 'tarih', baslik: 'Tarih', ipucu: null, tur: 'alan', tip: 'tarih', zorunlu: true, birim: null, secenekler: [], yarim: true },
    { anahtar: 'tedarikci', baslik: 'Tedarikçi', ipucu: null, tur: 'bagli-alan', kaynak: 'firma', zorunlu: true, yarim: true },
    { anahtar: 'giris', baslik: 'Giriş kontrolü', ipucu: null, tur: 'bolum-basligi' },
    { anahtar: 'kontrol', baslik: 'Kontrol maddeleri', ipucu: null, tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız'], udVar: false },
    { anahtar: 'imzalar', baslik: 'İmzalar', ipucu: null, tur: 'imza-kutulari', roller: ['ORN-Hazırlayan', 'ORN-Kontrol eden', 'ORN-Onaylayan'] },
  ] } } }));
  await ac('/ayarlar');
  await page.getByRole('tab', { name: 'Formlar', exact: true }).click();
  await page.getByRole('tab', { name: 'Şirket formları', exact: true }).click();
  await page.getByRole('list', { name: 'Formlar' }).getByRole('button', { name: /ORN-Giriş Kontrol Formu/ }).click();
  const kagit = page.getByRole('region', { name: 'Form', exact: true });
  await expect(kagit.getByRole('group', { name: 'Form başlığı' })).toContainText('HİZMETE ÖZEL');
  await expect(kagit.getByRole('button', { name: 'Giriş kontrolü (Bölüm başlığı)' })).toContainText(/^3/);
  await expect(kagit.getByRole('button', { name: 'Kontrol maddeleri (Kontrol maddeleri)' })).toContainText(/^3\.1/);
  const tarih = await kagit.getByRole('button', { name: 'Tarih (Alan)', exact: true }).boundingBox();
  const tedarikci = await kagit.getByRole('button', { name: 'Tedarikçi (Bağlı alan)', exact: true }).boundingBox();
  const genis = (page.viewportSize()?.width ?? 0) >= 768;
  expect(Math.abs((tarih?.y ?? 0) - (tedarikci?.y ?? 0)) <= 1, `yarım alanlar ${genis ? 'aynı satırda' : 'alt alta'}`).toBe(genis);
  await tasmaYok(page);
});

// 4102-3: eski revizyon pencerede kendi kâğıdıyla açılır, fark listesi taslağa göre; sonraki rev no önerilir; dar ekranda taşma yok.
test('revizyon geçmişi: sonraki rev no önerilir, eski revizyon fark listesiyle açılır', async ({ page, ac }) => {
  await sahteUclar(page);
  await page.route('**/api/formlar/tasarim/31', (r) => r.fulfill({ json: { ...TASARIM, durum: 'yayinda', revizyonlar: [
    { id: 7, revNo: '01', revTarihi: '2026-11-20', yayinlayan: 'ORN-Yönetici', zaman: '2026-11-20T08:00:00Z', ozet: 'ORN-İlk yayın, tedarikçi alanı' },
  ] } }));
  await page.route('**/api/formlar/tasarim/31/revizyonlar/7', (r) => r.fulfill({ json: {
    sablonId: 31, surumId: 7, kod: 'ORN.KAL.FR.001', ad: 'ORN-Giriş Kontrol Formu', kategori: 'ORN-Kalite', yon: 'dikey', revNo: '01', revTarihi: '2026-11-20',
    icerik: { ogeler: TASARIM.icerik.ogeler.slice(0, 1) },
  } }));
  await ac('/ayarlar');
  await page.getByRole('tab', { name: 'Formlar', exact: true }).click();
  await page.getByRole('tab', { name: 'Şirket formları', exact: true }).click();
  await page.getByRole('list', { name: 'Formlar' }).getByRole('button', { name: /ORN-Giriş Kontrol Formu/ }).click();
  await expect(page.getByRole('textbox', { name: /Yeni rev no/ })).toHaveValue('02');
  await page.getByRole('button', { name: 'Rev 01 aç' }).click();
  const pencere = page.getByRole('dialog', { name: /Rev 01/ });
  await expect(pencere.getByRole('region', { name: 'Farklar' })).toContainText('Eklendi Kontrol maddeleri');
  await expect(pencere).toContainText('ORN-İlk yayın, tedarikçi alanı');
  await expect(page.getByRole('button', { name: 'Yayınla' })).toBeDisabled();
  await expect(pencere.getByRole('region', { name: 'Revizyon kâğıdı' })).toContainText('Tedarikçi');
  await expect(pencere.getByRole('button', { name: 'PDF indir' })).toBeEnabled();
  const kagitKutu = await pencere.getByRole('region', { name: 'Revizyon kâğıdı' }).boundingBox();
  expect((kagitKutu?.x ?? 0) + (kagitKutu?.width ?? 0), 'revizyon kâğıdı pencereye sığar').toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  // Arayüz bakışı (4102-3a): içerik pencere kenarına yapışmaz; geniş ekranda kâğıt ortalı bir kolonda kalır.
  expect(kagitKutu?.x ?? 0, 'kâğıdın sol kenar boşluğu').toBeGreaterThan(0);
  expect(kagitKutu?.width ?? Infinity, 'kâğıt kolonu').toBeLessThanOrEqual(960);
  // Yayın kartında Aç düğmesi metnin yanında (satırın sağ yarısında); özet metnin altında kalsa da düğme alta düşmez.
  const satir = await page.getByRole('list', { name: 'Revizyonlar' }).getByRole('listitem').first().boundingBox();
  const ac01 = await page.getByRole('button', { name: 'Rev 01 aç' }).boundingBox();
  expect(ac01?.x ?? 0, 'Aç düğmesi satırda').toBeGreaterThan((satir?.x ?? 0) + (satir?.width ?? 0) / 2);
  await tasmaYok(page);
  await page.keyboard.press('Escape');
  await expect(pencere).toHaveCount(0);
});
