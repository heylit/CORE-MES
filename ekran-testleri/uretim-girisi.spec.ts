import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4770 D1: Üretim akışı > Üretim girişi. Örnek veride sayımı çelişen emir olmadığından yalnız bu ekranın okuma uçları sabit cevapla beslenir.
const YOL = '/uretim-emirleri?gorunum=akis&akis=giris';
const op = (opNo: number, ad: string, ek: Record<string, unknown> = {}) => ({
  isEmriId: opNo, opNo, ad, yer: 'ORN CNC Freze istasyonu', makine: 'ORN Tezgâh 1', fason: false, smartes: false, durum: 'calisiyor',
  gelen: 100, giden: null, saglam: null, hurda: null, ayrilan: null, kalan: 100, sorun: null, denetlenmedi: null, ...ek,
});
const sorun = (tur: string, metin: string, bilgi = false, ayrinti: string | null = null) => ({ tur, metin, ayrinti, bilgi });
const EMIRLER = [
  { emirId: 1, emirNo: 'ORN-UE-0001', parca: 'ORN Bağlantı flanşı', adet: 100, smartes: false, kapanista: false, biten: null, sorunSayisi: 3, operasyonlar: [
    op(10, 'Torna', { saglam: 10, hurda: 1, ayrilan: 2, kalan: 87, sorun: sorun('eksik-girilmis', 'OP 20 için buradan 50 sağlam çıkmış olmalı, burada 10 sağlam; 40 adet eksik') }),
    op(20, 'Kaplama', { fason: true, yer: 'ORN Fasoncu', makine: null, gelen: 10, giden: 50, saglam: 30, hurda: 2, kalan: -40, sorun: sorun('donus-eksik', 'OP 30 için buradan 45 sağlam çıkmış olmalı, fasondan 30 dönmüş görünüyor; 15 adet eksik') }),
    op(30, 'Taşlama', { gelen: 30, saglam: 45, hurda: 0, ayrilan: 0, kalan: -15 }),
    op(40, 'Son kontrol', { durum: 'bekliyor', gelen: 45, kalan: 45, makine: null, denetlenmedi: 'kontrol operasyonu' }),
  ] },
  { emirId: 2, emirNo: 'ORN-UE-0002', parca: 'ORN Mil', adet: 60, smartes: true, kapanista: true, biten: 58, sorunSayisi: 1, operasyonlar: [
    op(10, 'Torna', { durum: 'tamam', smartes: true, gelen: 60, saglam: 59, hurda: 1, ayrilan: 0, kalan: 0 }),
    op(20, 'Freze', { durum: 'tamam', smartes: true, gelen: 59, saglam: 58, hurda: 0, ayrilan: 0, kalan: 1, sorun: sorun('eksik-bitmis', 'Bitirilmiş ama gelenden 1 adet sayılmamış') }),
  ] },
  { emirId: 3, emirNo: 'ORN-UE-0003', parca: 'ORN Kapak', adet: 80, smartes: true, kapanista: false, biten: null, sorunSayisi: 2, operasyonlar: [
    op(10, 'Torna', { smartes: true, gelen: 80, saglam: 10, hurda: 0, ayrilan: 0, kalan: 70, sorun: sorun('smartes-yazilamadi', '30 adet · Önceki adımın parçası bu istasyonda yetmiyor. Yazılsa da OP 20 için 5 adet eksik kalır', false,
      '30 adet · Önceki adımın parçası (ORN-YM-1) bu istasyonda yetmiyor; 30 eksik. Parçayı bu istasyona teslim ettirin. Yazılsa da OP 20 için 5 adet eksik kalır') }),
    op(20, 'Freze', { smartes: true, gelen: 10, saglam: 45, hurda: 0, ayrilan: 0, kalan: -35, sorun: sorun('smartes-bekliyor', '12 adet · Onay bekliyor') }),
    op(30, 'Çapak', { smartes: true, gelen: 45, kalan: 45, sorun: sorun('smartes-gecmis', 'Geçmiş sayım okunuyor', true) }),
  ] },
];
const tablo = (satirlar: unknown[], ek: Record<string, unknown> = {}) => ({
  satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50, sayilar: { sorunlu: satirlar.length, kalan: 14, fason: 6, smartes: 9, hepsi: 23 }, sorun: 4, denetlenmeyen: 5, ...ek,
});
const KAYITLAR = { emirNo: 'ORN-UE-0001', opNo: 10, ad: 'Torna', kayitlar: [
  { anahtar: 's2', tur: 'saglam', adet: -2, duzeltme: true, kaynak: 'elle', kisi: 'ORN Kişi Uzunsoyad', zaman: '2030-01-08T09:30:00Z' },
  { anahtar: 's1', tur: 'saglam', adet: 12, duzeltme: false, kaynak: 'terminal', kisi: 'ORN Operatör', zaman: '2030-01-07T08:00:00Z' },
] };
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
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

test('sorun yoksa söyler ve denetlenemeyenin sayısını yazar; gerçek sunucu cevabı da açılır', async ({ page, ac, ag }) => {
  await ac(YOL);
  await expect(page.getByRole('group', { name: 'Göster' }).getByRole('button', { name: /^Hepsi \(\d/ })).toBeVisible();
  await page.getByRole('group', { name: 'Göster' }).getByRole('button', { name: /^Hepsi/ }).click();
  await expect(page.getByRole('table', { name: 'Üretim girişi' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await besle(page, tablo([], { sorun: 0 }));
  await ac(YOL);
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
