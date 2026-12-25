import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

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

test('kütüphane: bölüm seçilir, durum yana kaydırmadan görünür, formun içindeki yazı bulunur', async ({ page, ac }) => {
  await sahteUclar(page);
  await ac('/formlar');
  const genislik = page.viewportSize()?.width ?? 0;
  const form = page.getByText('ORN-Uygunsuzluk Formu');
  await expect(form).toBeVisible();
  await tasmaYok(page);
  const rozet = await page.getByRole('table', { name: 'Formlar' }).getByText('Yayında', { exact: true }).boundingBox();
  expect((rozet?.x ?? Infinity) + (rozet?.width ?? 0), 'durum görünür alanda').toBeLessThanOrEqual(genislik);
  if (genislik >= 1100) {
    const fihrist = page.getByRole('navigation', { name: 'Bölümler' });
    const f = await fihrist.boundingBox();
    const t = await page.getByRole('table', { name: 'Formlar' }).boundingBox();
    expect(t?.x ?? 0, 'liste fihristin sağında').toBeGreaterThanOrEqual((f?.x ?? 0) + (f?.width ?? 0));
    await fihrist.getByRole('button', { name: /ORN-İnsan Kaynakları/ }).click();
  } else await page.getByRole('combobox', { name: 'Bölüm' }).selectOption('2');
  await expect(form).toHaveCount(0);
  await expect(page.getByText('Kişisel bilgi', { exact: true })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Form ara' }).fill('bakiye');
  await expect(page.getByText('İçinde: ORN-Yıllık izin bakiyesi')).toBeVisible();
  await tasmaYok(page);
});

test('klasörden toplu alma: dosyalar sınıflanır, alınan sayılır; pencere dar ekranda taşmaz', async ({ page, ac }) => {
  await sahteUclar(page);
  await page.route('**/api/formlar/tasarim/al', (r) => r.fulfill({ json: { durum: 'alindi', id: 40, not: null } }));
  await ac('/formlar');
  await page.getByRole('button', { name: /diğer işlemler/ }).first().click();
  await page.getByRole('menuitem', { name: 'Klasörden toplu al' }).click();
  const belge = (no: string, tur: string) => JSON.stringify({ bicim: 'core-form-1', tur, no, ad: `ORN-${no}`, bolumKodu: 'KAL', bolumAdi: 'ORN-Kalite', revNo: '01', revTarihi: '2026-01-02', yon: 'dikey', icerik: { ogeler: [] } });
  const dosyalar = [['a', belge('ORN.KAL.FR.050', 'form')], ['b', belge('ORN.KAL.FR.002', 'form')], ['c', belge('ORN.KAL.PR.001', 'prosedur')], ['d', '{']];
  const pencere = page.getByRole('dialog', { name: 'Klasörden toplu al' });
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
    await expect(page.getByRole('button', { name: 'Yeni form' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Taslak', exact: true })).toHaveCount(0);
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await tasmaYok(page);
  });
});
