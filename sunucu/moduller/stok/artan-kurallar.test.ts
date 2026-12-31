import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { artanDevirEngeli, artanDokumu, artanYeriEngeli, ayniNumara, CIZIMSIZ, devirdeAyrilacak, durandanArtan, type ArtanDevri, type ArtanHareketi, type DevirIsi, type VerilecekHal } from './artan-kurallar.ts';

// 4985: A (1) ve C (3) kapalı, B (2) açık iş; C, A'dan önce kapandı. Satır adı "yer:operasyon".
const [A, B, C] = [1, 2, 3];
type H = readonly [number | null, bigint, 'eksi'?];
const hareket = (yer: string, [emirId, m, eksi]: H): ArtanHareketi => ({
  emirId, kaynak: m < 0n ? yer : null, hedef: m > 0n ? yer : null, miktar: m < 0n ? -m : m, ...(eksi === undefined ? {} : { eksi: true }),
});
const grup = (satir: string): string => satir.split(':')[1]!;
const hesapla = (l: readonly (ArtanHareketi | ArtanDevri)[], kapananlar: readonly number[] = [C, A], ustleri?: (e: number) => readonly number[]) => {
  const m = artanDokumu(l, kapananlar, grup, ustleri);
  return (yer: string) => (m.get(yer)?.paylar ?? []).map((x) => [x.emirId, x.miktar]);
};
const pay = (l: readonly H[], kapananlar?: readonly number[]) => hesapla(l.map((x) => hareket('y:10', x)), kapananlar)('y:10');

describe('4985 bitmiş işten artan parça', () => {
  test('K1: satırın eksisi açık olan kadardır; işin kendi girişi onu kapatır', () => {
    const eksi = (l: readonly H[]) => artanDokumu(l.map((x) => hareket('y:10', x)), [C, A], grup).get('y:10')!.eksiler;
    assert.deepEqual([eksi([[A, 3n], [B, -1n]]), eksi([[A, 3n], [B, -3n, 'eksi']]), eksi([[A, 3n], [B, -3n, 'eksi'], [B, 2n]]), eksi([[A, 3n], [B, 1n], [B, -3n, 'eksi']])], [[], [{ emirId: B, miktar: 3n }], [{ emirId: B, miktar: 1n }], [{ emirId: B, miktar: 2n }]]);
    assert.deepEqual(eksi([[A, 3n], [B, -3n, 'eksi'], [null, 2n]]), [{ emirId: B, miktar: 1n }], 'sayım fazlası eksiyi karşılar');
    const ustlu = artanDokumu(([[4, -3n, 'eksi'], [B, 2n], [A, 3n]] as const).map((x) => hareket('y:10', x)), [C, A], grup, (e) => (e === 4 ? [B] : []));
    assert.deepEqual([ustlu.get('y:10')!.eksiler, ustlu.get('y:10')!.paylar], [[{ emirId: 4, miktar: 1n }], [{ emirId: A, miktar: 3n }]], 'üstün parçası kolun eksisini karşılar');
  });
  test('K1: başka işin eksisi artanı azaltmaz; kendi girişiyle kapanır', () => {
    assert.deepEqual(pay([[A, 3n], [B, -3n, 'eksi']]), [[A, 3n]]);
    assert.deepEqual(pay([[A, 3n], [B, -3n, 'eksi'], [B, 3n], [B, -1n]]), [[A, 2n]], 'kapanan eksiden sonra B kendi parçası olmadan harcadı');
    assert.deepEqual(pay([[A, 3n], [B, 2n], [B, -5n, 'eksi'], [B, 3n]]), [[A, 3n]], 'önce kendi parçası gider');
  });
  test('K21, K35: başka işin harcadığı artan o anda düşer, sonra gelen parçayla geri dolmaz', () => {
    assert.deepEqual(pay([[A, 3n], [B, -3n]]), []);
    assert.deepEqual(pay([[A, 3n], [B, -3n], [B, 3n]]), []);
    assert.deepEqual(pay([[A, 3n], [B, 3n], [B, -3n]]), [[A, 3n]]);
  });
  test('K13, K40: kimsenin parçası önce gider; işsiz çıkış ve sayım azalışı artanı düşürür', () => {
    assert.deepEqual(pay([[null, 2n], [A, 3n], [null, -2n]]), [[A, 3n]]);
    assert.deepEqual(pay([[A, 3n], [null, -3n], [B, 3n]]), []);
    assert.deepEqual(pay([[A, 3n], [B, 2n], [null, -4n]]), [], 'açık işin parçası en son gider');
  });
  test('K39: kimin olduğu yazılmadan azalan parçadan kalan önce kapanan işindir, sahipsiz olmaz', () => {
    assert.deepEqual(pay([[A, 3n], [C, 3n], [null, -4n]]), [[C, 2n]]);
    assert.deepEqual(pay([[A, 3n], [C, 3n], [null, -4n]], [A, C]), [[A, 2n]]);
    assert.deepEqual(pay([[A, 3n], [C, 3n], [null, -1n]]), [[C, 3n], [A, 2n]]);
  });
  test('K10: ailesinde açık iş olan verilmezse artan sayılmaz; kol geldiği işin parçasını kullanır', () => {
    assert.deepEqual(pay([[A, 3n]], []), []);
    const kol = hesapla([hareket('y:10', [A, 3n]), hareket('y:10', [null, 1n]), hareket('y:10', [C, -2n])], [C, A], (e) => (e === C ? [A] : []));
    assert.deepEqual(kol('y:10'), [[A, 1n]], 'kimsenin olmayan parça durur');
  });
  test('K9: işin kendi eksisi artandan önce gelir; öteki operasyonun parçası eksiyi kapatmaz', () => {
    const l = [hareket('z:10', [A, 2n]), hareket('y:10', [A, -2n, 'eksi']), hareket('y:10', [A, 3n]), hareket('t:20', [A, 1n]), hareket('t:20', [A, -4n, 'eksi'])];
    assert.deepEqual(hesapla(l)('y:10'), [[A, 1n]]);
    assert.deepEqual(hesapla(l)('z:10'), [[A, 2n]]);
    assert.deepEqual(hesapla([hareket('z:10', [A, 3n]), hareket('y:10', [A, -2n, 'eksi'])])('z:10'), [[A, 1n]], 'eksi başka yerde');
  });
  test('K16, K29: iş yazılmadan taşınan ya da kalite kararı alan parça sahibiyle gider', () => {
    const tasi = (emirId: number | null, miktar: bigint): ArtanHareketi => ({ emirId, kaynak: 'y:10', hedef: 'z:10', miktar });
    const l = hesapla([hareket('y:10', [null, 1n]), hareket('y:10', [A, 3n]), tasi(null, 3n)]);
    assert.deepEqual([l('y:10'), l('z:10')], [[[A, 1n]], [[A, 2n]]], 'önce kimsenin parçası taşınır');
    assert.deepEqual(hesapla([hareket('y:10', [A, 3n]), tasi(B, 3n)])('z:10'), [], 'B adına yola çıkan parça onundur');
  });
  test('K12, K18: verilen parça yeni işindir; geri alınınca eski işin artanına döner', () => {
    const devir = (eskiEmirId: number, yeniEmirId: number, miktar: bigint): ArtanDevri => ({ satir: 'y:10', eskiEmirId, yeniEmirId, miktar });
    const [giris, sayim] = [hareket('y:10', [A, 3n]), hareket('y:10', [B, -2n])];
    assert.deepEqual(hesapla([giris, devir(A, B, 2n)])('y:10'), [[A, 1n]]);
    assert.deepEqual(hesapla([giris, devir(A, B, 2n), sayim])('y:10'), [[A, 1n]]);
    assert.deepEqual(hesapla([giris, devir(A, B, 2n), devir(B, A, 2n)])('y:10'), [[A, 3n]]);
    assert.deepEqual(hesapla([giris, hareket('y:10', [B, -2n, 'eksi']), devir(A, B, 2n), hareket('y:10', [B, -1n])])('y:10'), [], 'verilen parça önce işin eksisini kapatır');
  });
  test('K32: verilen parçanın yeni işi de kapanırsa kalan onun artanıdır', () => {
    const l = [hareket('y:10', [A, 3n]), { satir: 'y:10', eskiEmirId: A, yeniEmirId: B, miktar: 2n }];
    assert.deepEqual(hesapla(l, [A, B])('y:10'), [[A, 1n], [B, 2n]]);
  });
  test('K22: toplam, orada duran ve ayrılmamış olanı aşmaz; önce kapanan işin', () => {
    assert.deepEqual(durandanArtan(2n, [{ emirId: C, miktar: 3n }, { emirId: A, miktar: 3n }]), [{ emirId: C, miktar: 2n }]);
    assert.deepEqual(durandanArtan(4n, [{ emirId: C, miktar: 3n }, { emirId: A, miktar: 3n }]), [{ emirId: C, miktar: 3n }, { emirId: A, miktar: 1n }]);
    assert.deepEqual(durandanArtan(-1n, [{ emirId: C, miktar: 3n }]), []);
  });
});

describe('4985 artan parçayı başka işe verme kuralları', () => {
  const is: DevirIsi = { emirNo: 'ORN-1', acik: true, ustKayit: false, malzemeNo: 7, rotaRevizyonuId: 3, revizyon: 'A' };
  test('K7: aynı ürün, rota ve çizim revizyonunda verilir; bilinmeyen eşit sayılmaz, çizimi olmayan üründe aranmaz', () => {
    const engel = (yeni: Partial<DevirIsi>, eski: Partial<DevirIsi> = {}) => artanDevirEngeli({ ...is, emirNo: 'ORN-0', acik: false, ...eski }, { ...is, ...yeni }, null);
    assert.equal(engel({}), null);
    assert.equal(engel({ revizyon: CIZIMSIZ }, { revizyon: CIZIMSIZ }), null);
    assert.equal(engel({ acik: false }), 'ORN-1 açık değil.');
    assert.equal(engel({ ustKayit: true }), 'ORN-1 partilere bölünmüş; partisini seçin.');
    assert.equal(engel({ malzemeNo: 8 }), 'ORN-1 başka ürünün işi.');
    assert.equal(engel({ malzemeNo: null }, { malzemeNo: null }), 'ORN-1 başka ürünün işi.');
    for (const x of [engel({ rotaRevizyonuId: null }), engel({}, { rotaRevizyonuId: null }), engel({ rotaRevizyonuId: null }, { rotaRevizyonuId: null })]) assert.equal(x, 'Rota revizyonu bilinmiyor.');
    assert.equal(engel({ rotaRevizyonuId: 4 }), 'Rota revizyonu farklı.');
    assert.equal(engel({ revizyon: null }), 'ORN-1 işinin çizim revizyonu bilinmiyor.');
    assert.equal(engel({ revizyon: null }, { revizyon: null }), 'ORN-0 işinin çizim revizyonu bilinmiyor.');
    assert.equal(engel({ revizyon: 'B' }), 'Çizim revizyonu farklı.');
    assert.equal(engel({ revizyon: CIZIMSIZ }), 'Çizim revizyonu farklı.');
  });
  test('5546: hâli bilinen parçada iki işin revizyonu değil hâl aranır; numaralı lotta operasyonun numarası da aranır', () => {
    const engel = (hal: VerilecekHal, yeni: Partial<DevirIsi> = {}, eski: Partial<DevirIsi> = {}) => artanDevirEngeli({ ...is, emirNo: 'ORN-0', acik: false, ...eski }, { ...is, ...yeni }, hal);
    assert.equal(engel({ bekliyor: true }, {}, { rotaRevizyonuId: 4 }), null);
    assert.equal(engel({ bekliyor: false }), 'ORN-1 bu operasyondan çıkan parçayı beklemiyor.');
    assert.equal(engel({ bekliyor: true, lot: { revizyon: 3, ayniNumara: false } }), 'Parçayı çıkaran operasyonun numarası bu işte farklı.');
    assert.equal(engel({ bekliyor: true, lot: { revizyon: 3, ayniNumara: true } }, {}, { rotaRevizyonuId: 4 }), null);
    assert.equal(engel({ bekliyor: true, lot: { revizyon: 4, ayniNumara: true } }), null);
    assert.equal(engel({ bekliyor: true, lot: { revizyon: 4, ayniNumara: false } }), 'Parçayı çıkaran operasyonun numarası bu işte farklı.');
    assert.equal(engel({ bekliyor: false, lot: { revizyon: 4, ayniNumara: false } }), 'ORN-1 bu operasyondan çıkan parçayı beklemiyor.');
    assert.equal(engel({ bekliyor: true, lot: { revizyon: null, ayniNumara: true } }), 'Lotun rota revizyonu bilinmiyor.');
    assert.equal(engel({ bekliyor: false, lot: { revizyon: 3, ayniNumara: true } }), 'ORN-1 bu operasyondan çıkan parçayı beklemiyor.');
    assert.equal(engel({ bekliyor: true }, { rotaRevizyonuId: null }), 'Rota revizyonu bilinmiyor.');
    assert.equal(engel({ bekliyor: true }, { revizyon: 'B' }), 'Çizim revizyonu farklı.');
  });
  test('5546: operasyonun numarası iki işte aynı mı; kolun önündeki aranmaz, işin tanımadığı hâl eşit sayılmaz', () => {
    assert.deepEqual([ayniNumara(20, 20), ayniNumara(20, 30), ayniNumara(null, 20), ayniNumara(20, null), ayniNumara(null, null), ayniNumara(undefined, 20), ayniNumara(null, undefined)],
      [true, false, true, true, true, false, false]);
  });
  test('K3, K31: ayrılanı kalmamış işe gelen parçanın eksiyi karşılayan kısmı ayrılmaz', () => {
    const f = (miktar: bigint, ayrilan: bigint, pay: bigint, eksi: bigint) => devirdeAyrilacak(miktar, { ayrilan, pay, eksi });
    assert.deepEqual([f(3n, 0n, 0n, 0n), f(3n, 0n, 0n, 3n), f(3n, 0n, 0n, 1n), f(2n, 0n, 0n, 5n), f(3n, 0n, 2n, 3n), f(3n, 2n, 5n, 3n)], [3n, 0n, 2n, 0n, 2n, 3n]);
  });
  test('K17: fasondaki, yoldaki, sevk ve hurda alanındaki, karantinadaki parça verilmez', () => {
    for (const t of ['fason', 'yolda', 'sevkiyat', 'hurda', 'karantina']) assert.match(artanYeriEngeli(t) ?? '', /^Parça /u, t);
    for (const t of ['istasyon', 'ara_alan', 'raf_gozu', 'kabul', 'depo_zemini']) assert.equal(artanYeriEngeli(t), null, t);
  });
});
