import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { baskaLottanSayildi, enEskiYetenLot, kararNakilleri, lotEldekileri, lotSiniriIhlali, LOTTA_SAYILMIS_YOK, sayimPaylari, type LotSayimi, type LotSoyuBagi } from './lot-siniri-kurallar.ts';

const A = 1, A2 = 2, A3 = 3, B = 4, C = 5, Y = 6;
const s = (lotId: number | null, saglam: number, kararBekliyor = 0, hurda = 0, kararNakli = 0): LotSayimi => ({ lotId, saglam, kararBekliyor, hurda, kararNakli });
const bolme = (ust: number, alt: number, adet: number | null, sayildi: boolean | null = true, kararBekliyordu = false): LotSoyuBagi => ({ tur: 'bolme', ust, alt, adet, sayildi, kararBekliyordu });
const birlesme = (ust: number, alt: number): LotSoyuBagi => ({ tur: 'birlesme', ust, alt });
const saglam = (sayim: LotSayimi[], soy: LotSoyuBagi[], ...lotlar: number[]): number[] => {
  const e = lotEldekileri(sayim, soy);
  // Kural 9: lotların elindekileri ile lotu yazılmamış kalan adımın toplamıdır.
  const hepsi = new Set([...sayim.flatMap((x) => (x.lotId === null ? [] : [x.lotId])), ...soy.flatMap((b) => [b.ust, b.alt])].map((id) => e.bugunku(id)));
  if (!soy.some((b) => b.tur === 'devir')) {
    assert.equal([...hepsi].reduce((n, id) => n + Math.max(e.eldeki(id, 'saglam'), 0), 0) + e.ortak('saglam'), sayim.reduce((n, x) => n + x.saglam, 0), 'toplam');
  }
  return lotlar.map((l) => e.lotun(l, 'saglam'));
};

describe('eksi sayımın lot sınırı', () => {
  test('K1-K3: her lot kendi sayımı kadar', () => {
    assert.deepEqual(saglam([s(A, 4), s(B, 3)], [], A, B), [4, 3]);
    assert.deepEqual(saglam([s(A, 2), s(B, 3)], [], A, B), [2, 3]);
    assert.equal(lotSiniriIhlali(4, 4), null);
    assert.equal(lotSiniriIhlali(4, 5), 'Bu lotta sayılmış 4 parça var. Fazlası başka lotta sayılmış; doğru lotu seçin.');
    assert.equal(lotSiniriIhlali(0, 1), LOTTA_SAYILMIS_YOK);
  });
  test('E1, K4-K6: bölünen lot üst karttan yalnız taşınan adedi alır', () => {
    const soy = [bolme(A, A2, 2)];
    assert.deepEqual(saglam([s(A, 6)], soy, A, A2), [4, 2]);
    assert.deepEqual(saglam([s(A, 6), s(A2, -2)], soy, A, A2), [4, 0]);
    assert.deepEqual(saglam([s(A, 2), s(A2, -2)], soy, A, A2), [0, 0]);
  });
  test('E2: bu adımda sayılmamış parça pay vermez, üstten düşmez', () => {
    assert.deepEqual(saglam([s(A, 4)], [bolme(A, A2, 2, false)], A, A2), [4, 0]);
  });
  test('E3: üç kuşak', () => {
    assert.deepEqual(saglam([s(A, 6)], [bolme(A, A2, 3), bolme(A2, A3, 1)], A, A2, A3), [3, 2, 1]);
  });
  test('K7, E4: numarası değişen lotun eski kartı yeni lotundur', () => {
    assert.deepEqual(saglam([s(A, 6)], [bolme(A, A2, 2), birlesme(A, B)], B, A, A2), [4, 4, 2]);
  });
  test('K8, E5: birleşen lotun ortak kartı bir kez sayılır', () => {
    assert.deepEqual(saglam([s(A, 3), s(C, 1)], [birlesme(A, B), birlesme(C, B)], B), [4]);
    assert.deepEqual(saglam([s(A, 6)], [bolme(A, A2, 2), birlesme(A, B), birlesme(A2, B)], B), [6]);
  });
  test('E6: bölünen lotta yeniden sayılan parça düşülebilir', () => {
    assert.deepEqual(saglam([s(A, 6), s(A2, 0)], [bolme(A, A2, 2)], A2), [2]);
    assert.deepEqual(saglam([s(A, 6), s(A2, -2)], [bolme(A, A2, 2)], A2), [0]);
  });
  test('E7, K13: lotu yazılmamış sayım ortaktır ve bir kez kullanılır', () => {
    assert.deepEqual(saglam([s(null, 5)], [], A, B), [5, 5]);
    assert.deepEqual(saglam([s(null, 5), s(A, -5), s(C, 5)], [], A, B, C), [0, 0, 5]);
  });
  test('K15: eksiye düşmüş lot ötekinin fazlasını azaltır', () => {
    assert.deepEqual(saglam([s(A, -1), s(B, 4)], [], A, B), [0, 3]);
    assert.deepEqual(saglam([s(A, -1), s(C, 4)], [birlesme(A, B)], B, C), [0, 3], 'numarası değişen lotun eksisi bir kez düşer');
  });
  test('E14: devredilen lotun parçası bu emirde düşülemez', () => {
    assert.deepEqual(saglam([s(A, 4), s(B, 2)], [{ tur: 'devir', ust: A, alt: Y }], A, B), [0, 2]);
  });
  test('kural 3 d: payı bilinmeyen bölmede ortak sınır; bölünenin düştüğü üstten iner', () => {
    assert.deepEqual(saglam([s(A, 6)], [bolme(A, A2, null)], A, A2), [6, 6]);
    assert.deepEqual(saglam([s(A, 6), s(A2, -2), s(B, 3)], [bolme(A, A2, null)], A, A2, B), [4, 4, 3]);
    assert.deepEqual(saglam([s(A, 6), s(A2, -2)], [bolme(A, A2, 3, null)], A, A2), [4, 1]);
  });
  test('K10, E18: sağlam, bekleyen ve hurda ayrı sayılır; hurda bölmede üst kartta kalır', () => {
    const e = lotEldekileri([s(A, 0, 2, 1), s(B, 3, 0, 2)], [bolme(A, A2, 1)]);
    assert.deepEqual([e.lotun(B, 'karar_bekliyor'), e.lotun(A, 'karar_bekliyor'), e.lotun(A, 'hurda'), e.lotun(A2, 'hurda'), e.lotun(B, 'hurda')], [0, 2, 1, 0, 2]);
  });
  test('kural 7: en eski yeten lot', () => {
    const elde = new Map([[A, 0], [B, 3], [C, 5]]);
    assert.equal(enEskiYetenLot([A, B, C], 1, (id) => elde.get(id)!), B);
    assert.equal(enEskiYetenLot([A, B, C], 6, (id) => elde.get(id)!), null);
  });
});

describe('karar bekleyenin lotlara dağılımı', () => {
  const bekleyen = [bolme(A, A2, 2, true, true)];
  test('E8: bölünenden düşülen üst kartın bekleyeninden iner', () => {
    assert.deepEqual(kararNakilleri([s(A, 0, 6), s(A2, 0, -2)], bekleyen), [{ kaynak: A, hedef: A2, adet: 2 }]);
  });
  test('E9: düşülmemiş pay bölünen lota geçer', () => {
    assert.deepEqual(kararNakilleri([s(A, 0, 6)], bekleyen), [{ kaynak: A, hedef: A2, adet: 2 }]);
  });
  test('karardan sonra pay ikinci kez verilmez', () => {
    // E8'in sonrası: A 4 sağlam, A2 0. E9'un sonrası: A 4, A2 2. Ret sonrası yeniden sayılan A'nındır.
    assert.deepEqual(saglam([s(A, 4), s(A2, 0, 0, 0, 2)], bekleyen, A, A2), [4, 0]);
    assert.deepEqual(saglam([s(A, 4), s(A2, 2, 0, 0, 2)], bekleyen, A, A2), [4, 2]);
    const e = lotEldekileri([s(A, 0, 3), s(A2, 0, 0, 0, 2)], bekleyen);
    assert.deepEqual([e.lotun(A, 'karar_bekliyor'), e.lotun(A2, 'karar_bekliyor')], [3, 0]);
  });
  test('nakilsiz verilmiş eski karar: pay sağlamdan', () => {
    assert.deepEqual(saglam([s(A, 6)], bekleyen, A, A2), [4, 2]);
  });
  test('numarası değişen lot: eksi yeni kart eskisinden kapanır', () => {
    assert.deepEqual(kararNakilleri([s(A, 0, 4), s(B, 0, -1)], [birlesme(A, B)]), [{ kaynak: A, hedef: B, adet: 1 }]);
  });
  test('lotu yazılmamış bekleyenden düşülmüş lot', () => {
    assert.deepEqual(kararNakilleri([s(null, 0, 5), s(A, 0, -2)], []), [{ kaynak: null, hedef: A, adet: 2 }]);
  });
  test('soyu ve eksisi olmayan bekleyen yerinde kalır; karşılanamayan eksi dokunulmaz', () => {
    assert.deepEqual(kararNakilleri([s(A, 0, 4), s(B, 0, 3)], []), []);
    assert.deepEqual(kararNakilleri([s(A, 0, -1)], []), []);
  });
});

describe('sayımın lotlara payı', () => {
  const a = (id: number, eldeki: number) => ({ id, eldeki });
  const paylar = (adaylar: { id: number; eldeki: number }[], adet: number) => sayimPaylari(adaylar, adet).map((p) => [p.aday.id, p.adet]);
  test('ilk aday yetiyorsa sayım bütünüyle onundur', () => { assert.deepEqual(paylar([a(A, 5), a(B, 4)], 5), [[A, 5]]); });
  test('fazlası sıradaki lotlardan', () => { assert.deepEqual(paylar([a(A, 4), a(B, 3), a(C, 5)], 9), [[A, 4], [B, 3], [C, 2]]); });
  test('hiçbirinin karşılamadığı ilk adayda kalır', () => { assert.deepEqual(paylar([a(A, 4), a(B, 3)], 9), [[A, 6], [B, 3]]); });
  test('ilk adayda parça yoksa payı sıfırdır ama yazılır', () => { assert.deepEqual(paylar([a(A, 0), a(B, 4)], 3), [[A, 0], [B, 3]]); });
  test('eksideki aday parça vermez', () => { assert.deepEqual(paylar([a(A, -2), a(B, 1)], 2), [[A, 1], [B, 1]]); });
  test('ileti öteki lotun kartını söyler', () => {
    assert.match(baskaLottanSayildi('UL-1', [{ lotNo: 'UL-1-B', adet: 4 }], true), /4 parça UL-1-B lotundan sayıldı.*UL-1-B kartını okutun/);
    assert.match(baskaLottanSayildi('UL-1', [{ lotNo: 'UL-1-B', adet: 1 }], false), /1 parça UL-1-B lotundan düşüldü/);
  });
});

describe('bölünerek giden sayım', () => {
  test('partilere geçen adet ret metninde yazar', () => {
    const e = lotEldekileri([s(A, 9)], [bolme(A, B, 5), bolme(A, C, 4)]);
    assert.deepEqual([e.eldeki(A, 'saglam'), e.eldeki(B, 'saglam'), e.eldeki(C, 'saglam'), e.bolunen(A), e.bolunen(B)], [0, 5, 4, 9, 0]);
    assert.match(lotSiniriIhlali(0, 1, e.bolunen(A)) ?? '', /^9 parça partilere ayrıldı; bu lotta düşülebilecek 0 parça var/);
    assert.equal(lotSiniriIhlali(5, 5, 4), null);
  });
});
