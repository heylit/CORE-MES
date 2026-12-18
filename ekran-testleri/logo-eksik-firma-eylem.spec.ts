import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4553 (kullanıcı 17.12 05:16Z): "Logo'da eksik" satış siparişinde müşteri CORE'da yoksa "Firmayı CORE'a al" / "Eşleştir" düğmeleri
// görünür; düğmeler yalnız musteri-tedarikci.yaz yetkisiyle. 4605: düğmeler İşlem sütunundaki "Firma"nın açtığı yan penceresindedir.
// Logo cevapları sahte (ORN-).
const SATIR = {
  durum: 'salt', sonDeneme: '2026-12-16T09:00:00Z', icerikVar: true, logoKayitNo: 701, logoNo: 'ORN-SS-0701', tarih: '2026-12-12',
  cariKodu: 'ORN-M-07', firmaAdi: 'ORN Musteri C', coreFirma: null, gecmis: false, net: '3500.00', paraBirimi: 'TRY',
  nedenler: ['Firma CORE\'da yok (Logo cari ORN-M-07). CORE\'a alın ya da CORE\'daki firmayla eşleştirin.'],
  satirlar: [{ kod: 'ORN-LG-2202', ad: 'ORN yatak kapagi', miktar: '10', birim: 'adet', birimFiyat: null, tutar: '1500.00', eksik: null, aciklama: null }],
};

async function sahte(p: Page) {
  const serit = { durum: 'calisiyor', sonTur: '2026-12-16T09:00:00.000+03:00', acanKisi: 'ORN Kişi', durduNedeni: null, bugunAlinan: 0, alinamayanSayisi: 1, alinamayanlar: [SATIR], sonAlinanlar: [] };
  await p.route('**/api/logo/ayna?tur=satis-siparisi', (r) => r.fulfill({ json: serit }));
  await p.route('**/api/logo/ayna/liste?tur=satis-siparisi*', (r) => r.fulfill({ json: { satirlar: [SATIR], toplam: 1, sayfa: 1, sayfaBoyu: 25 } }));
}

async function resim(p: Page, ad: string) {
  const klasor = process.env['RESIM_4553_YETKISIZ'];
  if (klasor === undefined) return;
  for (const [olcu, w, h] of [['1280', 1280, 800], ['360', 360, 780]] as const) {
    await p.setViewportSize({ width: w, height: h });
    await p.screenshot({ path: `${klasor}/${olcu}-${ad}.png` });
  }
}

test.describe('yetkisiz (musteri-tedarikci.yaz yok)', () => {
  test.use({ hesap: 'ornek.depo' });
  test('Logo\'da eksik siparişte firma adı ve "CORE\'da yok" görünür, firma al/eşleştir düğmesi yoktur (4553)', async ({ page, ac }) => {
    await sahte(page);
    await ac('/siparisler');
    await page.getByRole('tab', { name: /Logo'da eksik/ }).click();
    await expect(page.getByText('ORN Musteri C').first()).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText('CORE\'da yok').first()).toBeVisible();
    await page.getByRole('button', { name: /^Müşteri ORN-M-07: CORE'a al ya da eşleştir$/ }).first().click();
    await expect(page.getByRole('dialog', { name: /^Logo · ORN-SS-0701/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cari ORN-M-07 CORE\'a al' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Cari ORN-M-07 eşleştir' })).toHaveCount(0);
    await resim(page, 'yetkisiz-siparis-firma');
  });
});

test.describe('yetkili', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('Logo\'da eksik siparişte CORE\'da olmayan müşterinin yanında "Firmayı CORE\'a al" ve "Eşleştir" vardır (4553)', async ({ page, ac }) => {
    await sahte(page);
    await ac('/siparisler');
    await page.getByRole('tab', { name: /Logo'da eksik/ }).click();
    await page.getByRole('button', { name: /^Müşteri ORN-M-07: CORE'a al ya da eşleştir$/ }).first().click({ timeout: 25_000 });
    await expect(page.getByRole('button', { name: 'Cari ORN-M-07 CORE\'a al' })).toBeVisible({ timeout: 25_000 });
    await expect(page.getByRole('button', { name: 'Cari ORN-M-07 eşleştir' })).toBeVisible();
  });
});
