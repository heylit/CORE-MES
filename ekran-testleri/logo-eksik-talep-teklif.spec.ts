import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4763: Logo'dan eksik gelen talep ve teklif kendi listesinde durur. Çift sayım kararı ve senkron öncesi belgeyi CORE'a almak talepte satın alma
// yazana, teklifte teklifi yazıp fiyatını görene çizilir; satın almayı okumayan kişi Logo talebini hiç görmez. Logo cevapları sahte (ORN-).
const EKSIK = { malzeme: 0, satir: 0, eklenecek: 0, fiyat: 0, firma: false, termin: false, diger: false, logodaDegisti: false };
const belge = (ek: object) => ({
  tarih: '2026-12-22', termin: null, hal: 'cift-sayim', eksik: EKSIK, cariKodu: null, cariAdi: null, coreFirma: null, musteriSiparisNo: null, net: null, paraBirimi: null,
  kalemler: [{ kod: 'ORN-LG-1102', ad: 'ORN kapak', miktar: '4.000', birim: 'adet', birimFiyat: null, tutar: null, eksik: null }], ...ek,
});
const TALEP = belge({ logoKayitNo: 503, no: null, logoNo: 'ORN-LT-0503', nedenler: ['ORN talep numarası CORE\'da var.'] });
const TEKLIF = belge({ logoKayitNo: 803, no: null, logoNo: 'ORN-LK-0803', nedenler: ['ORN teklif numarası CORE\'da var.'], cariKodu: 'ORN-M-02', cariAdi: 'ORN Musteri B', coreFirma: { id: 2, ad: 'ORN Musteri B' } });
const ESKI = {
  logoKayitNo: 401, logoNo: 'ORN-LT-0401', tarih: '2026-11-04', cariKodu: null, firmaAdi: null, coreFirma: null, durum: 'salt', nedenler: [], sonDeneme: '2026-12-12T08:00:00Z',
  net: null, paraBirimi: null, satirlar: [], gecmis: true,
};
const SERIT = { durum: 'calisiyor', sonTur: '2026-12-22T09:00:00.000+03:00', acanKisi: 'ORN Kişi', durduNedeni: null, bugunAlinan: 0, alinamayanSayisi: 1, alinamayanlar: [], sonAlinanlar: [] };

// Logo'ya giden her isteği sahte karşılar; istenen yolları döner.
async function sahte(p: Page): Promise<string[]> {
  const istenen: string[] = [];
  await p.route('**/api/logo/ayna**', (r) => {
    const { pathname } = new URL(r.request().url());
    istenen.push(pathname);
    if (pathname.endsWith('/satin-alma-talebi/bekleyenler')) return r.fulfill({ json: { belgeler: [TALEP], senkronOncesi: 1, eksikler: [] } });
    return r.fulfill({ json: pathname.endsWith('/liste') ? { satirlar: [ESKI], toplam: 1, sayfa: 1, sayfaBoyu: 25 } : SERIT });
  });
  await p.route('**/api/logo/ayna/satin-alma-talebi/503/belge', (r) => { istenen.push('belge'); return r.fulfill({ json: { siparisId: null, belge: TALEP } }); });
  await p.route('**/api/logo/ayna/satis-teklifi/803/belge', (r) => r.fulfill({ json: { siparisId: null, belge: TEKLIF } }));
  return istenen;
}
const karar = (p: Page, ad: 'talep' | 'teklif') => ['Var olanla bağla', `Yeni ${ad} olarak al`].map((name) => p.getByRole('button', { name }));

test.describe('satın almayı okuyan, yazmayan; teklifin fiyatını görmeyen', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('çift sayım şüphesinin nedeni görünür, karar ve "CORE\'a al" düğmeleri yoktur (4763)', async ({ page, ac }) => {
    await sahte(page);
    for (const [yol, neden, ad] of [['/satin-alma/talepler?logo=503', 'ORN talep numarası CORE\'da var.', 'talep'], ['/siparisler/teklifler/logo/803', 'ORN teklif numarası CORE\'da var.', 'teklif']] as const) {
      await ac(yol);
      await expect(page.getByText(neden)).toBeVisible({ timeout: 25_000 });
      for (const d of karar(page, ad)) await expect(d).toHaveCount(0);
    }
    await ac('/satin-alma/talepler');
    await page.getByRole('button', { name: 'Senkron öncesi 1' }).click({ timeout: 25_000 });
    await expect(page.getByText('ORN-LT-0401')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Talebi CORE\'a al' })).toHaveCount(0);
  });
});

test.describe('satın almayı okumayan', () => {
  test.use({ hesap: 'ornek.depo' });
  test('Talepler\'de Logo belgesi ve düğmeleri yoktur, sunucudan istenmez (4763)', async ({ page, ac }) => {
    const istenen = await sahte(page);
    await ac('/satin-alma/talepler?logo=503');
    await expect(page.getByRole('heading', { name: 'Talepler' })).toBeVisible({ timeout: 25_000 });
    await expect(page.getByRole('button', { name: /^Hepsi/ })).toBeVisible();
    await expect(page.getByText('ORN-LT-0503')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^(Çift sayım şüphesi|Senkron öncesi)/ })).toHaveCount(0);
    expect(istenen).toEqual([]);
  });
});

test.describe('yetkili', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('çift sayım kararı ve senkron öncesi belgede "CORE\'a al" görünür (4763)', async ({ page, ac }) => {
    await sahte(page);
    for (const [yol, ad] of [['/satin-alma/talepler?logo=503', 'talep'], ['/siparisler/teklifler/logo/803', 'teklif']] as const) {
      await ac(yol);
      for (const d of karar(page, ad)) await expect(d).toBeVisible({ timeout: 25_000 });
    }
    await ac('/satin-alma/talepler');
    await page.getByRole('button', { name: 'Senkron öncesi 1' }).click({ timeout: 25_000 });
    await expect(page.getByRole('button', { name: 'Talebi CORE\'a al' })).toBeVisible();
  });
});
