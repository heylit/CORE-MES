import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { dugumleriEslestir, type EslemeDugumu } from './katmanli-yenile-kurallar.ts';

// 5693: yeni patlatmanın düğümleri emirdeki düğümlerle eşlenir. Düğüm kısaltması: [yol, malzeme, tüketen operasyon].
type K = readonly (readonly [string, number, number?])[];
const dugumleri = (l: K): EslemeDugumu[] => l.map(([dugum, malzemeId, op]) => ({ dugum, malzemeId, ust: dugum === '0' ? null : dugum.slice(0, dugum.lastIndexOf('.')), tuketenOperasyon: op ?? null }));
const bilesenleri = (l: K, ek: Record<string, number[]> = {}) => new Map(l.map(([d]) => [d, new Set([...l.filter(([c]) => c.startsWith(`${d}.`) && !c.slice(d.length + 1).includes('.')).map(([, m]) => m), ...(ek[d] ?? [])])]));
const esle = (eski: K, yeni: K, g: { emirde?: string[]; eskiEk?: Record<string, number[]>; yeniEk?: Record<string, number[]> } = {}) => {
  const r = dugumleriEslestir({ eski: dugumleri(eski), yeni: dugumleri(yeni), emirde: new Set(g.emirde ?? eski.map(([d]) => d)), eskiBilesenler: bilesenleri(eski, g.eskiEk), yeniBilesenler: bilesenleri(yeni, g.yeniEk) });
  return 'esler' in r ? { ...r, esler: Object.fromEntries(r.esler) } : r;
};
const AGAC: K = [['0', 1], ['0.1', 10, 100], ['0.1.1', 20, 200], ['0.2', 30, 101]];

describe('5693 düğüm eşlemesi', () => {
  test('ağaç aynıysa her düğüm kendisiyle eşleşir', () => {
    assert.deepEqual(esle(AGAC, AGAC), { esler: { 0: '0', '0.1': '0.1', '0.1.1': '0.1.1', '0.2': '0.2' }, tasinan: [], giren: [], cikan: [], disarida: [] });
  });
  test('bileşen sırası değişince parça malzemesiyle bulunur', () => {
    assert.deepEqual(esle(AGAC, [['0', 1], ['0.1', 30, 101], ['0.2', 10, 100], ['0.2.1', 20, 200]]), { esler: { 0: '0', '0.1': '0.2', '0.2': '0.1', '0.2.1': '0.1.1' }, tasinan: [], giren: [], cikan: [], disarida: [] });
  });
  test('giren ve çıkan parça; giren parçanın alt ağacı da girer', () => {
    assert.deepEqual(esle(AGAC, [['0', 1], ['0.1', 40, 100], ['0.1.1', 50, 1], ['0.2', 30, 101]]), { esler: { 0: '0', '0.2': '0.2' }, tasinan: [], giren: ['0.1', '0.1.1'], cikan: ['0.1', '0.1.1'], disarida: [] });
  });
  test('emirde olmayan parça ve alt ağacı dışarıda kalır', () => {
    assert.deepEqual(esle(AGAC, AGAC, { emirde: ['0', '0.2'] }), { esler: { 0: '0', '0.2': '0.2' }, tasinan: [], giren: [], cikan: [], disarida: ['0.1'] });
  });
  test('eskiden malzeme olarak alınan parça rota kazanınca dışarıda kalır; başka parçanın altında yeni çıkarsa belirsizdir', () => {
    assert.deepEqual(esle(AGAC, [...AGAC, ['0.3', 60, 100]], { eskiEk: { 0: [60] } }), { esler: { 0: '0', '0.1': '0.1', '0.1.1': '0.1.1', '0.2': '0.2' }, tasinan: [], giren: [], cikan: [], disarida: ['0.3'] });
    assert.deepEqual(esle(AGAC, [...AGAC, ['0.2.1', 60, 100]], { eskiEk: { 0: [60] } }), { belirsiz: 60 });
  });
  test('hâlâ kullanılan parçanın rotası kalkmışsa söylenir; parça kullanımdan çıkmışsa çıkar', () => {
    const y: K = [['0', 1], ['0.1', 10, 100], ['0.1.1', 20, 200]];
    assert.deepEqual(esle(AGAC, y, { yeniEk: { 0: [30] } }), { rotasiz: 30 });
    assert.deepEqual('cikan' in esle(AGAC, y) && (esle(AGAC, y) as { cikan: string[] }).cikan, ['0.2']);
  });
  test('aynı malzeme iki adımda: tüketen operasyon ayırır, teker kalan eşleşir, ikisi de değişmişse belirsizdir', () => {
    const e: K = [['0', 1], ['0.1', 10, 100], ['0.2', 10, 101]];
    assert.deepEqual(esle(e, [['0', 1], ['0.1', 10, 101], ['0.2', 10, 100]]), { esler: { 0: '0', '0.1': '0.2', '0.2': '0.1' }, tasinan: [], giren: [], cikan: [], disarida: [] });
    assert.deepEqual(esle(e, [['0', 1], ['0.1', 10, 100], ['0.2', 10, 999]]), { esler: { 0: '0', '0.1': '0.1', '0.2': '0.2' }, tasinan: [], giren: [], cikan: [], disarida: [] });
    assert.deepEqual(esle(e, [['0', 1], ['0.1', 10, 998], ['0.2', 10, 999]]), { belirsiz: 10 });
    assert.deepEqual(esle(e, [...e, ['0.3', 10, 102]], { emirde: ['0', '0.1'] }), { belirsiz: 10 }, 'biri emirde, biri stoktan');
    assert.deepEqual(esle(e, [...e, ['0.3', 10, 102]]), { esler: { 0: '0', '0.1': '0.1', '0.2': '0.2' }, tasinan: [], giren: ['0.3'], cikan: [], disarida: [] });
  });
  test('başka üst parçanın altına geçen parça alt parçalarıyla kendi düğümünde kalır; üst parça değişse de', () => {
    assert.deepEqual(esle(AGAC, [['0', 1], ['0.1', 30, 101], ['0.1.1', 10, 300], ['0.1.1.1', 20, 200]]), { esler: { 0: '0', '0.1': '0.2', '0.1.1': '0.1', '0.1.1.1': '0.1.1' }, tasinan: ['0.1.1'], giren: [], cikan: [], disarida: [] });
    assert.deepEqual(esle(AGAC, [['0', 1], ['0.1', 40, 100], ['0.1.1', 20, 400], ['0.2', 30, 101]]), { esler: { 0: '0', '0.1.1': '0.1.1', '0.2': '0.2' }, tasinan: ['0.1.1'], giren: ['0.1'], cikan: ['0.1'], disarida: [] });
  });
  test('taşınan parçanın stoktan karşılanan alt parçası yeni yerinde de dışarıda kalır', () => {
    assert.deepEqual(esle(AGAC, [['0', 1], ['0.1', 30, 101], ['0.1.1', 10, 300], ['0.1.1.1', 20, 200]], { emirde: ['0', '0.1', '0.2'] }), { esler: { 0: '0', '0.1': '0.2', '0.1.1': '0.1' }, tasinan: ['0.1.1'], giren: [], cikan: [], disarida: ['0.1.1.1'] });
  });
  test('bir yerden çıkıp iki yere giren ya da iki yerden çıkıp bir yere giren parça belirsizdir', () => {
    assert.deepEqual(esle([['0', 1], ['0.1', 10, 100], ['0.2', 30, 101], ['0.3', 40, 102]], [['0', 1], ['0.1', 30, 101], ['0.1.1', 10, 300], ['0.2', 40, 102], ['0.2.1', 10, 400]]), { belirsiz: 10 });
    assert.deepEqual(esle([['0', 1], ['0.1', 30, 101], ['0.1.1', 10, 300], ['0.2', 40, 102], ['0.2.1', 10, 400]], [['0', 1], ['0.1', 30, 101], ['0.2', 40, 102], ['0.3', 10, 100]]), { belirsiz: 10 });
  });
  test('bir yerde karşılığı bilinemeyen parça başka yere taşınmış sayılmaz', () => {
    assert.deepEqual(esle([['0', 1], ['0.1', 10, 100]], [['0', 1], ['0.1', 20, 101], ['0.1.1', 10, 200], ['0.2', 10, 102], ['0.3', 10, 103]]), { belirsiz: 10 });
    // 50 stoktandır; 40 taşınınca 50 ve 60'ın yeri belli olur, 60'ın kökteki yeri yenidir.
    const eski: K = [['0', 1], ['0.1', 30, 10], ['0.1.1', 50, 32], ['0.1.1.1', 60, 52], ['0.1.2', 40, 30], ['0.1.2.1', 50, 40], ['0.1.2.1.1', 60, 52]];
    assert.deepEqual(esle(eski, [['0', 1], ['0.1', 60, 11], ['0.2', 40, 10], ['0.2.1', 50, 40], ['0.2.1.1', 60, 52]], { emirde: ['0', '0.1', '0.1.2', '0.1.2.1', '0.1.2.1.1'] }),
      { esler: { 0: '0', '0.2': '0.1.2', '0.2.1': '0.1.2.1', '0.2.1.1': '0.1.2.1.1' }, tasinan: ['0.2'], giren: ['0.1'], cikan: ['0.1'], disarida: [] });
  });
});
