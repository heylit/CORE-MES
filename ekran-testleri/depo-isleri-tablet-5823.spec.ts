import { islerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5823: Depo işlerinde ne ve ne kadar, 768'de yana kaydırmadan okunur. Okuma sahtedir (ORN-), sözleşmeye karşı doğrulanır.
test.use({ hesap: 'ornek.depo' });
const is = (n: number, ek: object) => ({
  anahtar: `istek:${String(n)}`, tur: 'istek', no: `MI-00000${String(n)}`, ozet: 'ORN istasyon istiyor', malzeme: 'ORN çelik mil Ø40', malzemeKod: `ORN-K-${String(n)}`, kalite: 'ORN C45', olcu: 'Ø40', miktar: '25', birim: 'kg',
  nereden: 'Depo', nereye: 'ORN Torna 1', aciklama: '', durum: 'Bekliyor', ton: 'bilgi', zaman: `2026-12-1${String(n)}T08:00:00Z`, kimden: 'ORN Operatör', eylemler: [{ anahtar: 'teslim-et', kayitId: n }], etiket: null, proje: { id: 1, kod: '26-ORN-001', ad: 'ORN proje' },
  emir: { id: n, no: `ORN-UE-020${String(n)}`, urun: 'ORN mil', opNo: 10 }, ...ek,
});
const adetler = { hazir: 6, giden: 4, donen: 1, hurda: 0, firmada: 3 };
const CEVAP = islerCevabi.parse({
  satirlar: [
    is(1, {}),
    is(2, { malzeme: 'ORN paslanmaz kare dolu malzeme 60x60 uzun adlı kart', miktar: '1234.5' }),
    is(3, { anahtar: 'fason:3', tur: 'fason', no: 'ORN-MM-ORN-00001-26-12-004', miktar: '10', birim: 'adet', durum: 'Fasonda', birak: 'fason:3', adetler, eylemler: [{ anahtar: 'fasona-gonder', kayitId: null }, { anahtar: 'kabul-et', kayitId: 108 }, { anahtar: 'alana-al', kayitId: 77 }] }),
    is(4, { anahtar: 'sayim:4', tur: 'sayim', no: 'ORN-R1-04', ozet: 'Konumu say', malzeme: null, malzemeKod: null, miktar: null, birim: null, emir: null, eylemler: [{ anahtar: 'say', kayitId: null }] }),
    is(5, { anahtar: 'pano:eksi', tur: 'uyari', no: '1', ozet: '1 malzeme eksi bakiyede', malzeme: null, malzemeKod: null, miktar: null, birim: null, emir: null, zaman: null, kimden: null, eylemler: [{ anahtar: 'incele', kayitId: null }] }),
  ],
  sayilar: { mal_kabul: 0, sevk: 0, transfer: 0, istek: 2, teslim: 0, fason: 1, sayim: 1, uyari: 1, uretim: 0, fazla: 0 }, okunamayanlar: [],
});

// Yan tutulan tablet (1024) g1280 projesinde pencere daraltılarak sınanır.
for (const yan of [false, true]) for (const buyuk of [false, true]) test(`5823: malzeme, miktar ve düğme ilk bakışta görünür${yan ? ' (yan tutulan tablet)' : ''}${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }, bilgi) => {
  test.skip(yan !== (bilgi.project.name === 'g1280'), 'Yan tutulan tablet yalnız geniş projede denenir; 1280 ve üstünün sütun sırası değişmedi.');
  const tablet = bilgi.project.name !== 'g360';
  if (yan) await page.setViewportSize({ width: 1024, height: 768 });
  await page.route('**/api/stok/isler', (r) => r.fulfill({ json: CEVAP }));
  if (buyuk) await yazi130(page);
  await ac('/stok');
  const beklenen: readonly (readonly [string, string, string | null, string])[] = [
    ['istek:1', 'ORN çelik mil Ø40', '25 kg', 'Teslim et'], ['istek:2', 'ORN paslanmaz kare dolu malzeme 60x60 uzun adlı kart', '1.234,5 kg', 'Teslim et'],
    ['fason:3', 'ORN çelik mil Ø40', '10 adet', 'Gönder'], ['sayim:4', 'Konumu say', null, 'Say'], ['pano:eksi', '1 malzeme eksi bakiyede', null, 'Aç'],
  ];
  for (const [anahtar, ad, miktar, dugme] of beklenen) {
    const satir = page.locator(`tr[data-satir="${anahtar}"]`);
    await satir.scrollIntoViewIfNeeded();
    const islem = (await satir.getByRole('button', { name: dugme, exact: true }).boundingBox())!;
    if (!tablet) continue;
    for (const metin of [ad, ...(miktar === null ? [] : [miktar])]) {
      const oge = satir.locator('td.tc-tablo-sabit-sol').getByText(metin, { exact: true });
      const k = (await oge.boundingBox())!;
      expect([k.x >= 0, k.x + k.width <= islem.x, await oge.evaluate((e) => e.scrollWidth <= e.clientWidth)], `${anahtar} "${metin}" düğmenin solunda, kesilmeden`).toEqual([true, true, true]);
    }
  }
  // Aynı malzemenin iki işi seçim kutusunun adında numarasıyla ayrılır.
  if (tablet) await expect(page.getByRole('checkbox', { name: /^Seç: ORN çelik mil.*MI-000001/ })).toHaveCount(1);
  if (tablet) expect(await page.locator('.tc-tablo-kap').first().evaluate((e) => e.scrollLeft)).toBe(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});
