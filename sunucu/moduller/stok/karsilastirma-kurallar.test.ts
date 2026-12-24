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
const surec = (satirlar: { malzemeNo: number; opNo: number; miktar: number }[], bilinmeyen: [string, 'dal' | 'alt-parca'][] = []): SurecKaynagi['surec'] => ({
  satirlar: satirlar.map((s) => ({ ...s, emirler: [{ id: 1, no: 'ORN-1', miktar: s.miktar, tasinan: { malzemeNo: 12, miktar: '1' } }] })), bilinmeyen: new Map(bilinmeyen),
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
    assert.deepEqual(s.map((x) => [x.anahtar, x.emirlere, x.fark, x.neden]), [['11|10', 0n, 5000n, null], ['s9|12', null, null, 'rotada-yok']]);
  });

  test('statüsü olmayan adımın deposu bilinmez; statüsü açık ama stoğu olmayan adımda depo sıfırdır', () => {
    const s = hesapla({ surec: surec([{ malzemeNo: 11, opNo: 10, miktar: 3 }, { malzemeNo: 11, opNo: 20, miktar: 2 }]) });
    assert.deepEqual(s.map((x) => [x.opNo, x.depoda, x.emirlere, x.fark]), [[10, 0n, 3000n, -3000n], [20, null, 2000n, null]]);
  });

  test('bir bölümü hesaplanamayan satırda toplam ve fark bilinmez, nedeni yazılır; stoğu olmayan bilinmeyen adım satır açmaz', () => {
    const s = hesapla({ stoklar: [stok(7, 5000n)], surec: surec([{ malzemeNo: 11, opNo: 10, miktar: 3 }], [['11|10', 'dal'], ['21|10', 'alt-parca']]) });
    assert.deepEqual(s.map((x) => [x.anahtar, x.emirlere, x.fark, x.neden, x.emirler.length]), [['11|10', null, null, 'dal', 1]]);
  });

  test('adet, bir adetlik miktarla deponun birimine çevrilir; emirler farklı malzeme taşıyorsa toplanmaz', () => {
    const emir = (id: number, miktar: number, malzemeNo: number, birim: string) => ({ id, no: `ORN-${String(id)}`, miktar, tasinan: { malzemeNo, miktar: birim } });
    const iki = (b: ReturnType<typeof emir>): SurecKaynagi['surec'] => ({ satirlar: [{ malzemeNo: 11, opNo: 10, miktar: 10, emirler: [emir(1, 6, 12, '5'), b] }], bilinmeyen: new Map() });
    const [x] = hesapla({ stoklar: [stok(7, 32000n)], surec: iki(emir(2, 4, 12, '0.5')) });
    assert.deepEqual([x?.emirlere, x?.fark, x?.emirler.map((e) => e.miktar)], [32000n, 0n, [30000n, 2000n]]);
    const [y] = hesapla({ stoklar: [stok(7, 32000n)], surec: iki(emir(2, 4, 13, '1')) });
    assert.deepEqual([y?.depoda, y?.emirlere, y?.fark, y?.neden, y?.emirler], [32000n, null, null, 'baska-malzeme', []]);
  });

  test('kaynak emir ve son hareket en yeni harekettendir; stoğu kalmayan statünün izi satır açmaz', () => {
    const iz = (statuId: number, gun: string, kaynakEmirId: number) => ({ malzemeId: 12, statuId, sonHareket: `2026-11-${gun}T00:00:00.000Z`, kaynakEmirId });
    const s = hesapla({ stoklar: [stok(7, 1000n), stok(8, 1000n)], izler: [iz(7, '05', 2), iz(8, '03', 1), iz(9, '07', 3)] });
    assert.deepEqual(s.map((x) => [x.anahtar, x.kaynakEmirId, x.sonHareket]), [['11|10', 2, '2026-11-05T00:00:00.000Z']]);
  });
});
