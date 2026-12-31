import { FASON_SIPARISI_YOK } from '#paylasilan/sozlesme/emir-durumu.ts';
import { islerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5823: Depo işlerinde ne ve ne kadar, 768 ile 1839 arasında yana kaydırmadan okunur. Okuma sahtedir (ORN-), sözleşmeye karşı doğrulanır.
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
    is(3, { anahtar: 'fason:3', tur: 'fason', nereye: 'ORN Kaplama', aciklama: FASON_SIPARISI_YOK, no: 'ORN-MM-ORN-00001-26-12-004', miktar: '10', birim: 'adet', durum: 'Fasonda', birak: 'fason:3', adetler, eylemler: [{ anahtar: 'fasona-gonder', kayitId: null }, { anahtar: 'kabul-et', kayitId: 108 }, { anahtar: 'alana-al', kayitId: 77 }] }),
    is(6, {}),
    is(4, { anahtar: 'sayim:4', tur: 'sayim', no: 'ORN-R1-04', ozet: 'Konumu say', malzeme: null, malzemeKod: null, miktar: null, birim: null, emir: null, eylemler: [{ anahtar: 'say', kayitId: null }] }),
    is(5, { anahtar: 'pano:eksi', tur: 'uyari', no: '1', ozet: '1 malzeme eksi bakiyede', malzeme: null, malzemeKod: null, miktar: null, birim: null, emir: null, zaman: null, kimden: null, eylemler: [{ anahtar: 'incele', kayitId: null }] }),
  ],
  sayilar: { mal_kabul: 0, sevk: 0, transfer: 0, istek: 3, teslim: 0, fason: 1, sayim: 1, uyari: 1, uretim: 0, fazla: 0 }, okunamayanlar: [],
});

// Yan tutulan tablet (1024) ve dizüstü (1440) g1280 projesinde pencere ayarlanarak sınanır.
for (const en of [null, 1024, 1440]) for (const buyuk of [false, true]) test(`5823: malzeme, miktar ve düğme ilk bakışta görünür${en === null ? '' : ` (${String(en)})`}${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }, bilgi) => {
  test.skip(en !== null && bilgi.project.name !== 'g1280', 'Pencere eni yalnız geniş projede ayarlanır.');
  const tablo = bilgi.project.name !== 'g360';
  if (en !== null) await page.setViewportSize({ width: en, height: 800 });
  await page.route('**/api/stok/isler', (r) => r.fulfill({ json: CEVAP }));
  if (buyuk) await yazi130(page);
  await ac('/stok');
  // Aynı adlı iki malzeme koduyla, fasona gidecek iş firması ve siparişiyle ayrılır.
  const beklenen: readonly (readonly [string, string, readonly string[]])[] = [
    ['istek:1', 'Teslim et', ['ORN çelik mil Ø40', 'ORN-K-1', '25 kg']], ['istek:6', 'Teslim et', ['ORN çelik mil Ø40', 'ORN-K-6', '25 kg']], ['istek:2', 'Teslim et', ['ORN paslanmaz kare dolu malzeme 60x60 uzun adlı kart', 'ORN-K-2', '1.234,5 kg']],
    ['fason:3', 'Gönder', ['ORN çelik mil Ø40', 'ORN Kaplama · sipariş yok · ORN-K-3', '10 adet']], ['sayim:4', 'Say', ['Konumu say']], ['pano:eksi', 'Aç', ['1 malzeme eksi bakiyede']],
  ];
  for (const [anahtar, dugme, metinler] of beklenen) {
    const satir = page.locator(`tr[data-satir="${anahtar}"]`);
    await satir.scrollIntoViewIfNeeded();
    const islem = (await satir.getByRole('button', { name: dugme, exact: true }).boundingBox())!;
    if (!tablo) continue;
    for (const metin of metinler) {
      const oge = satir.locator('td.tc-tablo-sabit-sol').getByText(metin, { exact: true });
      const k = (await oge.boundingBox())!;
      expect([k.x >= 0, k.x + k.width <= islem.x, await oge.evaluate((e) => e.scrollWidth <= e.clientWidth)], `${anahtar} "${metin}" düğmenin solunda, kesilmeden`).toEqual([true, true, true]);
    }
  }
  // Aynı malzemenin iki işi seçim kutusunun adında numarasıyla ayrılır.
  if (tablo) await expect(page.getByRole('checkbox', { name: /^Seç: ORN çelik mil.*MI-000001/ })).toHaveCount(1);
  if (tablo) expect(await page.locator('.tc-tablo-kap').first().evaluate((e) => e.scrollLeft)).toBe(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});
