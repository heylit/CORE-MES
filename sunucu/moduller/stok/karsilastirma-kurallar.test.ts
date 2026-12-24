import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { karsilastirmaHesapla, type SurecKaynagi } from './karsilastirma-kurallar.ts';

// 4967 RT-1: statülü stok ile emirlerin satır eşlemesi. Miktarlar binde tam sayıdır. Veriler uydurmadır.
type Girdi = Parameters<typeof karsilastirmaHesapla>[0];
const statuler: SurecKaynagi['statuler'] = [
  { id: 7, ad: 'OP 10 Tornalama', adim: { malzemeNo: 11, opNo: 10 } }, { id: 8, ad: 'OP 10 Frezeleme', adim: { malzemeNo: 11, opNo: 10 } }, { id: 9, ad: 'Eski adım', adim: null },
];
const stok = (statuId: number, miktar: bigint, kaliteDurumu = 'serbest', malzemeId = 12) => ({ malzemeId, statuId, kaliteDurumu, miktar }) as unknown as Girdi['stoklar'][number];
const sahipsiz = (statuId: number, s: bigint, kaliteDurumu = 'serbest', malzemeId = 12) => ({ malzemeId, statuId, kaliteDurumu, sahipsiz: s }) as unknown as Girdi['sahipsizler'][number];
const emirSatiri = (id: number, miktar: number, malzemeNo: number, birim: string, tuketilen: number[] = [], kok = { id, emirler: [id] }) => ({
  id, no: `ORN-${String(id)}`, miktar, uretilen: [miktar], tuketilen, tasinan: { malzemeNo, miktar: birim }, kok,
});
const surec = (satirlar: { malzemeNo: number; opNo: number; miktar: number }[], bilinmeyen: [string, 'dal' | 'alt-parca'][] = []): SurecKaynagi['surec'] => ({
  satirlar: satirlar.map((s) => ({ ...s, emirler: [emirSatiri(1, s.miktar, 12, '1')] })), bilinmeyen: new Map(bilinmeyen),
});
const hesapla = (ek: Partial<Omit<Girdi, 'kaynak'>> & { surec?: SurecKaynagi['surec'] }) => {
  const { surec: s = surec([]), ...kalan } = ek;
  return karsilastirmaHesapla({ stoklar: [], sahipsizler: [], izler: [], ...kalan, kaynak: { statuler, surec: s } });
};

describe('4967 karşılaştırma satırları', () => {
  test('aynı ürün ve OP tek satırdır, statü adları birlikte yazılır; red sayılmaz, karar bekleyen Depoda içindedir ve ayrıca verilir', () => {
    const [x, ...kalan] = hesapla({
      stoklar: [stok(7, 5000n), stok(8, 2000n), stok(7, 1000n, 'karar_bekliyor'), stok(7, 4000n, 'red')],
      sahipsizler: [sahipsiz(7, 3000n), sahipsiz(7, 1000n, 'karar_bekliyor')], surec: surec([{ malzemeNo: 11, opNo: 10, miktar: 10 }]),
    });
    assert.equal(kalan.length, 0);
    assert.deepEqual([x?.statuler, x?.depoda, x?.emirlere, x?.fark, x?.sahipsiz, x?.kararBekleyen], [['OP 10 Tornalama', 'OP 10 Frezeleme'], 8000n, 10000n, -2000n, 3000n, 1000n]);
  });

  test('emir verisi yoksa emir tarafı, fark ve kaynak emir bilinmez; sıfır yazılmaz', () => {
    const [x] = hesapla({ stoklar: [stok(7, 5000n)], izler: [{ malzemeId: 12, statuId: 7, sonHareket: '2026-11-03T00:00:00.000Z', kaynakEmirId: 4 }], surec: null });
    assert.deepEqual([x?.depoda, x?.emirlere, x?.fark, x?.kaynakEmirId, x?.sonHareket], [5000n, null, null, null, '2026-11-03T00:00:00.000Z']);
  });

  test('adımı rotada olmayan statü kendi satırıdır ve emirle eşleşmez; emri olmayan statüde emir tarafı sıfırdır', () => {
    const s = hesapla({ stoklar: [stok(9, 1000n), stok(7, 5000n)] });
    assert.deepEqual(s.map((x) => [x.anahtar, x.emirlere, x.fark, x.neden]), [['11|10|12', 0n, 5000n, null], ['s9|12', null, null, 'rotada-yok']]);
  });

  test('statüsü olmayan adımın deposu bilinmez; statüsü açık ama stoğu olmayan adımda depo sıfırdır', () => {
    const s = hesapla({ surec: surec([{ malzemeNo: 11, opNo: 10, miktar: 3 }, { malzemeNo: 11, opNo: 20, miktar: 2 }]) });
    assert.deepEqual(s.map((x) => [x.opNo, x.depoda, x.emirlere, x.fark]), [[10, 0n, 3000n, -3000n], [20, null, 2000n, null]]);
  });

  test('bir bölümü hesaplanamayan satırda toplam ve fark bilinmez, nedeni yazılır; stoğu olmayan bilinmeyen adım satır açmaz', () => {
    const s = hesapla({ stoklar: [stok(7, 5000n)], surec: surec([{ malzemeNo: 11, opNo: 10, miktar: 3 }], [['11|10', 'dal'], ['21|10', 'alt-parca']]) });
    assert.deepEqual(s.map((x) => [x.anahtar, x.emirlere, x.fark, x.neden, x.emirler.length]), [['11|10|12', null, null, 'dal', 1]]);
  });

  test('adet, bir adetlik miktarla deponun birimine çevrilir', () => {
    const [x] = hesapla({ stoklar: [stok(7, 32000n)], surec: { satirlar: [{ malzemeNo: 11, opNo: 10, miktar: 10, emirler: [emirSatiri(1, 6, 12, '5'), emirSatiri(2, 4, 12, '0.5')] }], bilinmeyen: new Map() } });
    assert.deepEqual([x?.emirlere, x?.fark, x?.emirler.map((e) => e.miktar)], [32000n, 0n, [30000n, 2000n]]);
  });

  test('küsuratlı miktarda üretim ve tüketim stok gibi ayrı yuvarlanır; bölünen emrin yuvarlama payı fark sayılmaz, fazlası sayılır', () => {
    const tek = (depo: bigint, emirler: ReturnType<typeof emirSatiri>[]) => {
      const [x] = hesapla({ stoklar: [stok(7, depo)], surec: { satirlar: [{ malzemeNo: 11, opNo: 10, miktar: 9, emirler }], bilinmeyen: new Map() } });
      return [x?.emirlere, x?.fark];
    };
    assert.deepEqual(tek(1666n, [emirSatiri(1, 9, 12, '0.3333', [4])]), [1666n, 0n], '9 adet 3,000, 4 adet 1,334');
    const partiler = [4, 4, 1].map((n, i) => emirSatiri(i + 2, n, 12, '0.3334', [], { id: 1, emirler: [1, 2, 3, 4] }));
    assert.deepEqual(tek(3001n, partiler), [3002n, 0n]);
    assert.deepEqual(tek(2997n, partiler), [3002n, -5n]);
    assert.deepEqual(tek(3001n, [emirSatiri(1, 3002, 12, '0.001')]), [3002n, -1n], 'üç ondalıklı miktar yuvarlanmaz, payı yoktur');
  });

  test('aynı adımda iki malzeme iki satırdır; stoğun ve emirlerin sırası sonucu değiştirmez', () => {
    const stoklar = [stok(7, 45000n), stok(7, 4000n, 'serbest', 13)], emirler = [emirSatiri(1, 9, 12, '5'), emirSatiri(2, 3, 13, '1')];
    for (const [a, b] of [[stoklar, emirler], [stoklar.toReversed(), emirler], [stoklar, emirler.toReversed()], [stoklar.toReversed(), emirler.toReversed()]] as const) {
      const s = hesapla({ stoklar: a, sahipsizler: [sahipsiz(7, 1000n, 'serbest', 13)], surec: { satirlar: [{ malzemeNo: 11, opNo: 10, miktar: 12, emirler: b }], bilinmeyen: new Map() } });
      assert.deepEqual(s.map((x) => [x.malzemeId, x.depoda, x.emirlere, x.fark, x.sahipsiz, x.emirler.map((e) => e.id)]), [[12, 45000n, 45000n, 0n, 0n, [1]], [13, 4000n, 3000n, 1000n, 1000n, [2]]]);
    }
    const bilinmez = hesapla({ stoklar, surec: surec([], [['11|10', 'dal']]) });
    assert.deepEqual(bilinmez.map((x) => [x.emirlere, x.fark, x.neden]), [[null, null, 'dal'], [null, null, 'dal']], 'neden adımın bütün satırlarına yazılır');
  });

  test('elle verilen, emrin statüye koymadığı kadar düşülür; hurdaya gideni ve sonradan eksileni gizlemez, başka malzemeye geçmez', () => {
    const kok = { id: 1, emirler: [1, 2] };
    const kayit = (elle: bigint, ...s: [number, bigint][]) => ({ elle, statude: new Map(s) });
    // Bölünen emir (2): statüye ana emir (1) koydu.
    const oku = (depo: bigint, elle: [string, ReturnType<typeof kayit>][]) => hesapla({
      stoklar: [stok(7, depo)], elleVerilenler: new Map(elle),
      surec: { satirlar: [{ malzemeNo: 11, opNo: 10, miktar: 9, emirler: [emirSatiri(2, 9, 12, '5', [], kok)] }], bilinmeyen: new Map() },
    }).map((x) => [x.fark, x.elleVerilen]);
    assert.deepEqual(oku(35000n, [['1:12', kayit(10000n, [7, 35000n])]]), [[0n, 10000n]]);
    assert.deepEqual(oku(35000n, [['1:12', kayit(10000n, [7, 30000n], [8, 5000n])]]), [[0n, 10000n]], 'adımın iki statüsü birlikte');
    assert.deepEqual(oku(30000n, [['1:12', kayit(10000n, [7, 35000n])]]), [[-5000n, 10000n]], 'gerçek eksik kalır');
    assert.deepEqual(oku(43000n, [['1:12', kayit(10000n, [7, 45000n])]]), [[-2000n, null]], 'elle verilen hurdaya gitti');
    assert.deepEqual(oku(35000n, [['1:12', kayit(4000n, [7, 35000n])]]), [[-6000n, 4000n]], 'en çok verildiği kadar');
    assert.deepEqual(oku(50000n, [['1:12', kayit(10000n, [7, 35000n])]]), [[5000n, null]]);
    assert.deepEqual(oku(35000n, [['1:13', kayit(10000n)], ['3:12', kayit(10000n)]]), [[-10000n, null]]);
    const iki = karsilastirmaHesapla({
      stoklar: [stok(7, 0n), stok(20, 0n)], sahipsizler: [], izler: [], elleVerilenler: new Map([['1:12', kayit(6000n)]]),
      kaynak: { statuler: [...statuler, { id: 20, ad: 'OP 20', adim: { malzemeNo: 11, opNo: 20 } }], surec: { bilinmeyen: new Map(),
        satirlar: [20, 10].map((opNo) => ({ malzemeNo: 11, opNo, miktar: 1, emirler: [emirSatiri(1, 1, 12, '5')] })) } },
    });
    assert.deepEqual(iki.map((x) => [x.opNo, x.fark, x.elleVerilen]), [[10, 0n, 5000n], [20, -4000n, 1000n]], 'bir miktar bir kez');
  });

  test('kaynak emir ve son hareket en yeni harekettendir; stoğu kalmayan statünün izi satır açmaz', () => {
    const iz = (statuId: number, gun: string, kaynakEmirId: number) => ({ malzemeId: 12, statuId, sonHareket: `2026-11-${gun}T00:00:00.000Z`, kaynakEmirId });
    const s = hesapla({ stoklar: [stok(7, 1000n), stok(8, 1000n)], izler: [iz(7, '05', 2), iz(8, '03', 1), iz(9, '07', 3)] });
    assert.deepEqual(s.map((x) => [x.anahtar, x.kaynakEmirId, x.sonHareket]), [['11|10|12', 2, '2026-11-05T00:00:00.000Z']]);
  });
});
