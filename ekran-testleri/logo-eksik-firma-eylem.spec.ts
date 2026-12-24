import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4553, 4763: firması CORE'da olmayan Logo siparişi satış siparişleri listesinde ayrılmış numarasıyla durur; "Eksik" düğmesinin açtığı yan
// pencerede firma adı herkese, "CORE'a al" / "eşleştir" düğmeleri yalnız musteri-tedarikci.yaz yetkisine görünür. Logo cevapları sahte (ORN-).
const EKSIK = { malzeme: 0, satir: 0, eklenecek: 0, fiyat: 0, firma: true, termin: false, diger: false, logodaDegisti: false };
const BELGE = {
  logoKayitNo: 701, no: 'SS-2026-0070', logoNo: 'ORN-SS-0701', tarih: '2026-12-12', termin: '2026-12-30', hal: 'eksik', eksik: EKSIK,
  nedenler: ['Firma CORE\'da yok (Logo cari ORN-M-07). CORE\'a alın ya da CORE\'daki firmayla eşleştirin.'],
  cariKodu: 'ORN-M-07', cariAdi: 'ORN Musteri C', coreFirma: null, musteriSiparisNo: null, net: '3500.00', paraBirimi: 'TRY',
  kalemler: [{ kod: 'ORN-LG-2202', ad: 'ORN yatak kapagi', miktar: '10.000', birim: 'adet', birimFiyat: null, tutar: '1500.00', eksik: null }],
};
const EKSIK_DUGMESI = 'SS-2026-0070 eksiği: firma';

async function sahte(p: Page) {
  const serit = { durum: 'calisiyor', sonTur: '2026-12-16T09:00:00.000+03:00', acanKisi: 'ORN Kişi', durduNedeni: null, bugunAlinan: 0, alinamayanSayisi: 1, alinamayanlar: [], sonAlinanlar: [] };
  await p.route('**/api/logo/ayna?tur=satis-siparisi', (r) => r.fulfill({ json: serit }));
  await p.route('**/api/siparisler/birlesik?*', (r) => r.fulfill({ json: {
    satirlar: [{ ...BELGE, kaynak: 'logo' }], toplam: 1, sayfa: 1, sayfaBoyu: 25, senkronOncesi: 0,
    kumeler: [{ deger: 'eksik', sayi: 1 }, { deger: 'oneri', sayi: 0 }, { deger: 'cift-sayim', sayi: 0 }],
  } }));
  await p.route('**/api/logo/ayna/satis-siparisi/701/belge', (r) => r.fulfill({ json: { siparisId: null, belge: BELGE } }));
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
  test('eksik Logo siparişinde firma adı ve eksiği görünür, firma al/eşleştir düğmesi yoktur (4553, 4763)', async ({ page, ac }) => {
    await sahte(page);
    await ac('/siparisler');
    await page.getByRole('button', { name: EKSIK_DUGMESI }).click({ timeout: 25_000 });
    const pencere = page.getByRole('dialog', { name: 'SS-2026-0070 eksiği' });
    await expect(pencere.getByText(/^Müşteri ORN Musteri C \(Logo ORN-M-07\) CORE'da yok/)).toBeVisible({ timeout: 25_000 });
    await expect(page.getByRole('button', { name: 'Cari ORN-M-07 CORE\'a al' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Cari ORN-M-07 eşleştir' })).toHaveCount(0);
    await resim(page, 'yetkisiz-siparis-firma');
  });
});

test.describe('yetkili', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('eksik Logo siparişinde CORE\'da olmayan müşteri "CORE\'a al" ve "eşleştir" ile tamamlanır (4553, 4763)', async ({ page, ac }) => {
    await sahte(page);
    await ac('/siparisler');
    await page.getByRole('button', { name: EKSIK_DUGMESI }).click({ timeout: 25_000 });
    await expect(page.getByRole('button', { name: 'Cari ORN-M-07 CORE\'a al' })).toBeVisible({ timeout: 25_000 });
    await expect(page.getByRole('button', { name: 'Cari ORN-M-07 eşleştir' })).toBeVisible();
  });
});
