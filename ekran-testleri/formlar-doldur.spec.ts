import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4016-2, 4016-3, 4016-3 b: yönetici olmayan hesap (operatör; formlar.doldur bütün rollerde) yayındaki formu açar ve kâğıt düzeninde doldurur.
// Şablon ve kayıt uçları sahte cevapla gelir: ekran testi veriyi değiştirmez. 360, 768 ve 1280'de sayfa yatay taşmaz.
test.use({ hesap: 'ornek.operator1' });

const SABLON = {
  sablonId: 905, surumId: 77, kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', kategori: 'Kalite', yon: 'dikey', revNo: '03', revTarihi: '2026-09-12',
  icerik: { ogeler: [
    { anahtar: 'tedarikci', baslik: 'Tedarikçi', ipucu: null, tur: 'bagli-alan', kaynak: 'firma', zorunlu: true },
    { anahtar: 'miktar', baslik: 'Miktar', ipucu: null, tur: 'alan', tip: 'sayi', zorunlu: true, birim: 'adet', secenekler: [] },
    { anahtar: 'kontrol', baslik: 'Kontrol maddeleri', ipucu: null, tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız'], udVar: true },
    { anahtar: 'olcum', baslik: 'Ölçüm sonuçları', ipucu: null, tur: 'tablo', satirEnCok: 50, sutunlar: [
      { ad: 'Ölçü', tur: 'metin' }, { ad: 'Nominal', tur: 'nominal' }, { ad: 'Alt tol.', tur: 'alt-tolerans' }, { ad: 'Üst tol.', tur: 'ust-tolerans' }, { ad: 'Ölçülen', tur: 'olculen' },
    ] },
  ] },
};
const kayit = (yazabilir: boolean) => ({
  id: 9051, no: 'FK-2026-9051', durum: yazabilir ? 'taslak' : 'onay-bekliyor', sablon: SABLON, cevaplar: {}, olcumSonuclari: {},
  hazirlayan: { id: 1, ad: 'ORN-Operatör' }, olusturma: '2026-11-30T09:15:00+03:00', guncelleme: null, onaylayan: null, onayZamani: null, yazabilir, baglam: null, surum: 1,
});

async function sahteUclar(page: Page, yazabilir: boolean): Promise<string[]> {
  const yazilan: string[] = [];
  await page.route('**/api/formlar/sablonlar/905', (r) => r.fulfill({ json: SABLON }));
  await page.route('**/api/formlar/sablonlar/905/kayit-ac', (r) => { yazilan.push('kayit-ac'); return r.fulfill({ json: kayit(yazabilir) }); });
  await page.route('**/api/formlar/kayitlar/9051', (r) => r.fulfill({ json: kayit(yazabilir) }));
  // Bağlı alan formun seçim ucundan aranır: operatör firma okuyamasa da kod ve adla seçer (4016-3 b; yetki sunucu testinde).
  await page.route('**/api/formlar/kayitlar/9051/secim-ara?oge=tedarikci&q=*', (r) => r.fulfill({ json: { sonuclar: [
    { id: 9, ad: 'ORN-TED-01 ORN-Tedarikçi A', aciklama: null },
  ] } }));
  return yazilan;
}

test('operatör formu açar; ölçülen tolerans dışıysa RED anında görünür, telefonda kaydet düğmesi elde kalır', async ({ page, ac }) => {
  const yazilan = await sahteUclar(page, true);
  await ac('/formlar/905');
  await expect(page.getByRole('group', { name: 'Form başlığı' })).toContainText('ORN-FR-021');
  await page.getByRole('button', { name: 'Formu doldur' }).click();
  await expect(page).toHaveURL(/\/formlar\/kayitlar\/9051$/);
  expect(yazilan).toEqual(['kayit-ac']);
  await expect(page.getByText('Kayıt no FK-2026-9051')).toBeVisible();
  await page.getByRole('button', { name: 'Tedarikçi: seç' }).click();
  await page.getByRole('combobox', { name: 'Tedarikçi ara' }).fill('ORN');
  await page.getByRole('option', { name: /ORN-TED-01/ }).click();
  await expect(page.getByRole('group', { name: 'Tedarikçi' })).toContainText('ORN-TED-01 ORN-Tedarikçi A');
  const hucre = (ad: string) => page.getByRole('textbox', { name: `1. satır ${ad}` });
  await hucre('Nominal').fill('40');
  await hucre('Alt tol.').fill('-0,1');
  await hucre('Üst tol.').fill('+0,1');
  await hucre('Ölçülen').fill('40,2');
  await expect(page.getByText('RED', { exact: true })).toBeVisible();
  const kaydet = page.getByRole('button', { name: 'Taslağı kaydet' });
  await expect(kaydet).toBeEnabled();
  // Telefonda kaydet alt gezinmenin üstünde sabit durur (SabitEylem); geniş ekranda formun sonunda akar.
  if ((page.viewportSize()?.width ?? 0) < 768) await expect(kaydet).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
});

test('hazırlayan olmayan ya da onaydaki kayıt salt okunur açılır, kaydet düğmesi çizilmez', async ({ page, ac }) => {
  await sahteUclar(page, false);
  await ac('/formlar/kayitlar/9051');
  await expect(page.getByText('Onay bekliyor')).toBeVisible();
  await expect(page.getByRole('textbox', { name: /^Miktar/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Taslağı kaydet' })).toHaveCount(0);
});
