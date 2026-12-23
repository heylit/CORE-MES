import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4763: çift sayım şüphesi olan Logo belgesinde "Var olanla bağla" ve "Yeni sipariş olarak al" yalnız siparişi yazıp fiyatını görebilene
// çizilir; nedeni herkes okur. Logo cevapları sahte (ORN-).
const EKSIK = { malzeme: 0, satir: 0, eklenecek: 0, fiyat: 0, firma: false, termin: false, diger: false, logodaDegisti: false };
const BELGE = {
  logoKayitNo: 703, no: null, logoNo: 'ORN-SS-0703', tarih: '2026-12-22', termin: null, hal: 'cift-sayim', eksik: EKSIK,
  nedenler: ['ORN aynı müşteri sipariş numarası SS-2026-0012 siparişinde var.'],
  cariKodu: 'ORN-M-02', cariAdi: 'ORN Musteri B', coreFirma: { id: 2, ad: 'ORN Musteri B' }, musteriSiparisNo: 'ORN-PO-4', net: null, paraBirimi: null,
  kalemler: [{ kod: 'ORN-LG-1102', ad: 'ORN kapak', miktar: '4.000', birim: 'adet', birimFiyat: null, tutar: null, eksik: null }],
};
const EKSIKLI = { ...BELGE, logoKayitNo: 704, no: 'SS-2026-0074', logoNo: 'ORN-SS-0704', hal: 'eksik' };

async function sahte(p: Page) {
  const serit = { durum: 'calisiyor', sonTur: '2026-12-22T09:00:00.000+03:00', acanKisi: 'ORN Kişi', durduNedeni: null, bugunAlinan: 0, alinamayanSayisi: 1, alinamayanlar: [], sonAlinanlar: [] };
  await p.route('**/api/logo/ayna?tur=satis-siparisi', (r) => r.fulfill({ json: serit }));
  await p.route('**/api/logo/ayna/satis-siparisi/703/belge', (r) => r.fulfill({ json: { siparisId: null, belge: BELGE } }));
  await p.route('**/api/logo/ayna/satis-siparisi/704/belge', (r) => r.fulfill({ json: { siparisId: null, belge: EKSIKLI } }));
}
const karar = (p: Page) => ['Var olanla bağla', 'Yeni sipariş olarak al'].map((name) => p.getByRole('button', { name }));

test.describe('yetkisiz (siparisler.yaz yok)', () => {
  test.use({ hesap: 'ornek.depo' });
  test('çift sayım şüphesinin nedeni görünür, karar düğmeleri yoktur (4763)', async ({ page, ac }) => {
    await sahte(page);
    await ac('/siparisler/logo/703');
    await expect(page.getByText('ORN aynı müşteri sipariş numarası SS-2026-0012 siparişinde var.')).toBeVisible({ timeout: 25_000 });
    for (const d of karar(page)) await expect(d).toHaveCount(0);
  });
});

test.describe('yetkili', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('karar düğmeleri yalnız çift sayım şüphesinde görünür (4763)', async ({ page, ac }) => {
    await sahte(page);
    await ac('/siparisler/logo/703');
    for (const d of karar(page)) await expect(d).toBeVisible({ timeout: 25_000 });
    await ac('/siparisler/logo/704');
    await expect(page.getByRole('heading', { name: /SS-2026-0074/ })).toBeVisible({ timeout: 25_000 });
    for (const d of karar(page)) await expect(d).toHaveCount(0);
  });
});
