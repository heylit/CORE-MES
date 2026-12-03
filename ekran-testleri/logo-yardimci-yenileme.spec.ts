import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4148: yardımcının son kendiliğinden yenilenmesi Logo yönetiminin bağlantı şeridinde ve Bağlantı izleme'nin Logo kartında görünür
// (zaman, sonuç, neden). Kayıt güncelleme klasöründedir; burada cevaplar yönlendirilir, veriler uydurmadır.
test.use({ hesap: 'ornek.yonetici' });

// 4155: sabit an; ekran zamanı yalnız gösterir, test saate bağlı değildir.
const zaman = '2026-12-02T09:00:00.000Z';
const NEDEN = "Yeni Logo yardımcısı 60 sn'de bu paketin sürümünü bildirmedi; eskisine dönüldü; Logo yardımcısı önceki exe ile çalışıyor.";
const yenileme = { zaman, sonuc: 'eskisine-donuldu', ileti: NEDEN, surum: 'ORN-2026.12.02-1' };
// Arayüz bakışı 4148: bölünmeyen değişken adı 360'ta %130 yazıda kartın dışına taşmamalı.
const DEGISKEN_YOK = "Değişken yok: TMIV2_LOGO_YARDIMCI_KURULUM, TMIV2_LOGO_YARDIMCI_BASLAT .env'de tanımlı değil; yardımcı yenilenmedi (kurulum/logo-yardimcisi.md).";

async function yonetimYonlendir(page: Page) {
  await page.route('**/api/logo/yonetim', (r) => r.fulfill({ json: {
    baglanti: {
      anaAyar: 'logo.baglanti', acik: true, tanimli: true, karsiUc: 'Logo yardımcısı (aynı bilgisayar, 127.0.0.1)',
      sonTest: { zaman, sonuc: 'tamam', ileti: 'Yardımcı bu paketin kaynağından derlenmiş.' },
      bakim: { baslik: 'Yardımcı yenileme', zaman, ton: 'uyari', durum: 'Eskisine dönüldü', ileti: NEDEN },
    },
    akislar: [],
    gunluk: [],
    bugunHata: 0,
  } }));
  await page.route('**/api/logo/yonetim/gunluk*', (r) => r.fulfill({ json: { satirlar: [], dahaVar: false } }));
}

test('Logo yönetimi: yardımcı yenilemesinin son sonucu şeritte, taşma yok', async ({ page, ag, ac }) => {
  await yonetimYonlendir(page);
  await ac('/logo');
  const serit = page.getByRole('region', { name: 'Logo bağlantısı' });
  const satir = serit.locator('[data-bakim]');
  await expect(satir).toContainText('Yardımcı yenileme');
  await expect(satir).toContainText('Eskisine dönüldü');
  await expect(satir).toContainText('önceki exe ile çalışıyor');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('Bağlantı izleme: Logo kartında yardımcı yenilemesinin son sonucu, taşma yok', async ({ page, ag, ac }) => {
  await page.route('**/api/logo/hazirlik', async (r) => {
    const c = await r.fetch();
    await r.fulfill({ response: c, json: { ...(await c.json()), baglanti: 'acik', yardimciYenileme: yenileme } });
  });
  await ac('/guvenlik/baglantilar');
  const kart = page.getByRole('region', { name: 'Logo yardımcısı' });
  const satir = kart.locator('[data-yenileme]');
  await expect(satir).toContainText('Yardımcı yenileme');
  await expect(satir).toContainText('Eskisine dönüldü');
  await expect(satir).toContainText('önceki exe ile çalışıyor');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('Bağlantı izleme: uzun değişken adlı neden %130 yazıda kartın dışına taşmaz', async ({ page, ag, ac }) => {
  await page.route('**/api/logo/hazirlik', async (r) => {
    const c = await r.fetch();
    await r.fulfill({ response: c, json: { ...(await c.json()), baglanti: 'acik', yardimciYenileme: { ...yenileme, sonuc: 'atlandi', ileti: DEGISKEN_YOK } } });
  });
  await ac('/guvenlik/baglantilar');
  // Yazı değişkenleri px'tir; %130 yazı bunları büyütür (kayit-secici-yon.spec.ts ile aynı).
  await page.addStyleTag({ content: ':root { --yazi-xs: 15.6px; --yazi-s: 18.2px; --yazi-m: 20.8px; --yazi-l: 23.4px; }' });
  const kart = page.getByRole('region', { name: 'Logo yardımcısı' });
  const satir = kart.locator('[data-yenileme]');
  await expect(satir).toContainText('TMIV2_LOGO_YARDIMCI_KURULUM');
  const kartSag = await kart.evaluate((e) => e.getBoundingClientRect().right);
  const satirTasma = await satir.evaluate((e) => Math.max(e.scrollWidth - e.clientWidth, 0) + e.getBoundingClientRect().right);
  expect(satirTasma, 'satır kartın sağ kenarını aşmaz').toBeLessThanOrEqual(kartSag + 0.5);
  expect(ag.hatalar).toEqual([]);
});
