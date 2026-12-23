import type { Page } from '@playwright/test';
import { fazlaAyrintisiCevabi, type FazlaOzeti } from '#paylasilan/sozlesme/fazla.ts';
import { acilisCevabi, siparisTakibiCevabi, type SiparisFasonu } from '#paylasilan/sozlesme/satin-alma.ts';
import type { AdimliEmirCevabi, IsEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { expect, kutusundanTasanlar, tasmaOlc, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-siparisler-4418.veri.ts';

// 4827 D4: fasona gönderilebilenden fazla giden parça satın alma siparişinde ve üretim emrinin adımında, dönüşte bildirilen fazla adımda görünür.
// Veriler sentetiktir (ORN-); veritabanına yazılmaz.
const TALEP = '00000000-0000-4000-8000-000000441805';
const TEKLIF = '00000000-0000-4000-8000-000044190501';
const onay = { kisiAd: 'ORN Üretim Planlama Görevlisi', zaman: '2026-12-22T10:00:00.000Z' };
const FASON: SiparisFasonu = {
  adimlar: [{ isEmriId: 77, emirNo: 'ORN-UE-0101', opNo: 30, ad: 'ORN Kaplama', acik: true, siparisSayisi: 1, teslimYeri: null, kaynaktaMuayene: false, gidisFazlasi: { gonderilebilir: 40, giden: 45, fazla: 5, onay } }],
  siparisAdedi: 60, giden: 45, donen: 0, hurda: 0, depoda: 0, firmada: 45, donmeyen: 0,
  hareketler: [{ anahtar: 'hareket:1', isEmriId: 77, tarih: '2026-12-22', yon: 'gidis', giden: 45, donen: null, hurda: null, depoda: 0, firmadaKalan: 45, belgeNo: 'ORN-SVK-0001', kisiAdi: 'ORN Depo Görevlisi', gerekce: null }],
};
const tasmaz = async (page: Page) => {
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(await kutusundanTasanlar(page, '.tc-fazla, .tc-fazla-gidis, .tc-fazla-pencere'), 'kutusundan taşan').toEqual([]);
};

test.describe('satın alma siparişi', () => {
  test.use({ hesap: 'ornek.satinalma' });
  test('4827 D4: fazla giden fason parça sipariş başlığında rozet, fason sekmesinde sayıları ve onaylayanıyla', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilisCevabi.parse({
      kullanici: { id: 2, ad: 'Örnek Kullanıcı' }, talepler: TALEPLER.map((t) => ({ ...t, sebep: t['id'] === TALEP ? 'fason' : 'elle' })), tedarikciler: TEDARIKCILER, firmaKartlari: [],
      katalog: [], ayarlar: AYARLAR, siparisFasonlari: [{ talepId: TALEP, teklifId: TEKLIF, giden: 45, donen: 0, firmada: 45, ortak: false }],
    }) }));
    await page.route('**/api/satin-alma-talepleri/*/siparis-takibi', (r) => r.fulfill({ json: siparisTakibiCevabi.parse({ siparisler: [{
      teklifId: TEKLIF, satirIdleri: [], paraBirimi: 'TRY', kdvOrani: '20', kdvElle: false, kdvSecenekleri: ['0', '10', '20'], faturalar: [], odemePlani: [], fason: FASON,
    }] }) }));
    await ac('/satin-alma/siparisler');
    await page.locator('tbody tr', { hasText: 'SP-ORN-0105' }).first().click({ timeout: 15_000 });
    await expect(page.locator('.sa-tek-bilgi').getByText('Gidişte fazla +5 adet, kabul edildi')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('tab', { name: /^Fason gidiş ve dönüş/ }).click();
    const not = page.locator('[data-sa-gidis-fazlasi]');
    await not.scrollIntoViewIfNeeded();
    await expect(not).toContainText('Gönderilebilen 40, giden 45. Onaylayan: ORN Üretim Planlama Görevlisi, 22.12.2026 13:00.');
    await tasmaz(page);
  });
});

test.describe('üretim emri', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('4827 D4: fason adımının durumunda gidiş ve dönüş fazlası; dönüş rozeti kayıtlarını açar', async ({ page, ac }) => {
    const donus: FazlaOzeti = { istenen: null, gerceklesen: null, birim: 'adet', fazla: null, bildirilen: 3, durum: 'acik', kabul: null };
    await page.route('**/api/stok/fazla?*', (r) => r.fulfill({ json: fazlaAyrintisiCevabi.parse({
      belgeNo: 'ORN-UE-4827', kalemAdi: 'ORN Flanş', firmaAd: 'ORN Kaplama', ozet: donus, bildirimIdler: [7],
      hareketler: [{ anahtar: 'bildirim:7', tur: 'bildirim', belgeNo: 'ORN-MK-1', malKabulId: 9, miktar: '3', birim: 'adet', zaman: '2026-12-23T09:30:00.000Z', kisiAd: 'ORN Depo Görevlisi', engel: null }],
    }) }));
    let opNo = 0;
    await page.route(/\/api\/adimli-emirler\/\d+$/, async (r) => {
      const cevap = await r.fetch();
      const govde = (await cevap.json()) as AdimliEmirCevabi;
      const i: IsEmri = govde.emir.isEmirleri.find((x) => x.fason !== null)!;
      opNo = i.opNo;
      i.fason = { gonderilen: 12, donenSaglam: 10, donenHurda: 0, hareketler: [], gidisFazlasi: { gonderilebilir: 10, giden: 12, fazla: 2, onay }, donusFazlasi: donus };
      await r.fulfill({ response: cevap, json: govde });
    });
    await ac('/uretim-emirleri/2');
    const tablo = page.getByRole('table', { name: 'Adımlar ve hazırlık' });
    const gidis = tablo.getByText('Gidişte fazla +2 adet, kabul edildi');
    await expect(gidis).toHaveCount(1, { timeout: 15_000 });
    await gidis.scrollIntoViewIfNeeded();
    await expect(gidis).toBeInViewport();
    await tasmaz(page);
    await tablo.getByRole('button', { name: `OP ${String(opNo)}: Fazla +3 adet. Ayrıntı` }).click();
    const p = page.getByRole('dialog', { name: 'ORN-UE-4827: fazla' });
    await expect(p.getByText('fason dönüşünde fazla bildirildi')).toBeVisible();
    await tasmaz(page);
  });
});
