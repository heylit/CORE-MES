import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { duraklaraAyir, irsaliyeAnahtari, irsaliyelereAyir, ortakOlmayanNumara, type DurakIsi } from './sevk-duragi.ts';

// 4935: durak ve irsaliye ayrımı. Noktalar: 10 ve 20 müşteri, 30 kargo.
const is = (id: number, k: Partial<DurakIsi> = {}): DurakIsi => ({ id, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: 10, belgeNo: null, yapilamadiSayisi: 0, ...k });
const duraklar = (ogeler: ({ isId: number; alis: boolean } | 'don')[], isler: DurakIsi[]) =>
  duraklaraAyir(ogeler.map((o) => (o === 'don' ? { araDonus: true as const } : o)), new Map(isler.map((i) => [i.id, i])));
const b = (isId: number) => ({ isId, alis: false }), a = (isId: number) => ({ isId, alis: true });
const ozet = (d: ReturnType<typeof duraklar>) => d.map((x) => [x.anahtar, x.isler.map((i) => i.id), x.siralar]);
const gruplar = (isler: DurakIsi[], anahtar: (i: DurakIsi) => string | null = () => 'satis:1', alis = false) =>
  irsaliyelereAyir({ alis, isler }, anahtar).map((g) => ({ isler: g.isler.map((i) => i.id), no: g.belgeNo, eksik: g.eksik, onceki: g.onceki }));

describe('sevk durağı', () => {
  test('art arda aynı noktaya aynı yönde giden işler tek duraktır; araya başka nokta ya da fabrikaya dönüş girerse iki', () => {
    const [i1, i2, i3] = [is(1), is(2), is(3, { birakisNoktasiId: 20 })];
    assert.deepEqual(ozet(duraklar([b(1), b(2), b(3)], [i1, i2, i3])), [['1', [1, 2], [0, 1]], ['3', [3], [2]]]);
    assert.deepEqual(ozet(duraklar([b(1), b(3), b(2)], [i1, i2, i3])).length, 3);
    assert.deepEqual(ozet(duraklar([b(1), 'don', b(2)], [i1, i2])), [['1', [1], [0]], ['2', [2], [2]]]);
  });
  test('aynı noktada alış ile bırakış ayrı duraktır; aktarmanın iki ucu ayrı anahtar taşır; noktası bilinmeyen iş yalnız kalır', () => {
    const alim = is(4, { tur: 'alim', alisNoktasiId: 10, birakisNoktasiId: null }), aktarma = is(5, { tur: 'aktarma', alisNoktasiId: 10, birakisNoktasiId: 20 });
    assert.deepEqual(ozet(duraklar([a(4), b(1)], [alim, is(1)])).length, 2);
    assert.deepEqual(ozet(duraklar([a(5), b(5)], [aktarma])), [['5:al', [5], [0]], ['5', [5], [1]]]);
    assert.deepEqual(ozet(duraklar([b(1), b(2)], [is(1, { birakisNoktasiId: null }), is(2, { birakisNoktasiId: null })])).length, 2);
  });
  test('planda olup işi okunamayan öge durak saymaz', () => assert.deepEqual(ozet(duraklar([b(9), b(1)], [is(1)])), [['1', [1], [1]]]));
});

describe('durağın irsaliyeleri', () => {
  test('aynı firmanın aynı türü tek irsaliye; başka firma, fason, elle iş ve firması bilinmeyen ayrı', () => {
    assert.equal(irsaliyeAnahtari({ kaynak: 'urun', firmaId: 1 }), irsaliyeAnahtari({ kaynak: 'siparis', firmaId: 1 }));
    assert.notEqual(irsaliyeAnahtari({ kaynak: 'urun', firmaId: 1 }), irsaliyeAnahtari({ kaynak: 'fason', firmaId: 1 }));
    for (const k of [null, undefined, { kaynak: 'elle' as const, firmaId: 1 }, { kaynak: 'urun' as const, firmaId: null }]) assert.equal(irsaliyeAnahtari(k), null);
    const anahtar = (i: DurakIsi) => ({ 1: 'satis:1', 2: 'satis:1', 3: 'fason:1', 4: null, 5: null }[i.id] ?? null);
    assert.deepEqual(gruplar([1, 2, 3, 4, 5].map((n) => is(n)), anahtar).map((g) => g.isler), [[1, 2], [3], [4], [5]]);
  });
  test('alımda ve aktarmanın alışında irsaliye istenmez; bırakışında istenir', () => {
    const aktarma = is(5, { tur: 'aktarma' });
    assert.deepEqual([gruplar([is(4, { tur: 'alim' })], undefined, true), gruplar([aktarma], undefined, true), gruplar([aktarma]).length], [[], [], 1]);
  });
  test('biri yazılmış öteki boşsa tek irsaliyedir ve eksiktir; numaralar farklıysa ayrıdır', () => {
    assert.deepEqual(gruplar([is(1, { belgeNo: 'A1' }), is(2)]), [{ isler: [1, 2], no: 'A1', eksik: true, onceki: null }]);
    assert.deepEqual(gruplar([is(1, { belgeNo: 'A1' }), is(2, { belgeNo: 'A1' })]), [{ isler: [1, 2], no: 'A1', eksik: false, onceki: null }]);
    assert.deepEqual(gruplar([is(1, { belgeNo: 'A1' }), is(2, { belgeNo: 'A2' }), is(3)]).map((g) => [g.isler, g.no, g.eksik]), [[[1], 'A1', false], [[2], 'A2', false], [[3], null, true]]);
  });
  test('önceki seferden kalan numara söylenir; bu seferin numarası varsa söylenmez', () => {
    const eski = is(1, { belgeNo: 'A1', yapilamadiSayisi: 1, sonYapilamadiTarihi: '2026-01-05' });
    assert.deepEqual(gruplar([eski, is(2)])[0]!.onceki, { belgeNo: 'A1', tarih: '2026-01-05' });
    assert.equal(gruplar([eski, is(2, { belgeNo: 'A1' }), is(3)])[0]!.onceki, null);
    assert.equal(gruplar([eski])[0]!.onceki, null);
  });
  test('ortak olamayacak numara: anahtarı farklı ya da boş iki iş; boşaltma ve tek iş serbest', () => {
    const s = (belgeNo: string | null, anahtar: string | null) => ({ belgeNo, anahtar });
    assert.equal(ortakOlmayanNumara([s('A1', 'satis:1'), s('A1', 'satis:1'), s('A2', null)]), null);
    assert.equal(ortakOlmayanNumara([s('A1', 'satis:1'), s('A1', 'satis:2')]), 'A1');
    assert.equal(ortakOlmayanNumara([s('A1', null), s('A1', null)]), 'A1');
    assert.equal(ortakOlmayanNumara([s(null, null), s(null, 'satis:1')]), null);
  });
});
