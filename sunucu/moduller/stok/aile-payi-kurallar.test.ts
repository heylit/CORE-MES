import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { cekmeSirasi, hesaplariyla, uyelereBol } from './aile-payi-kurallar.ts';

// 5386: hesabı birlikte yürüyen kolların stoktaki payı. İş 1 ana emir, 2 onun kolu, 9 başka iştir.
const net = (uretimEmriId: number, adet: string, ek = {}) => ({ konumId: 5, partiId: 7, uretimEmriId, net: adet, yurutulen: '0', yolda: '0', yerinde: false, ...ek });
const koku = (is: number): number => (is === 2 ? 1 : is);

describe('5386 işin hesabını paylaşanlarla payı', () => {
  test('aynı satırdaki netler köke toplanır: kolun ürettiğini ana iş kullandıysa payı kalmaz; başka iş ve başka lot ayrıdır', () => {
    const { netler } = hesaplariyla({ satirlar: [], netler: [net(1, '-5'), net(2, '8', { yerinde: true, yolda: '1' }), net(9, '4'), net(2, '3', { partiId: 8 })], tasimalar: [] }, koku);
    assert.deepEqual(netler.map((n) => [n.uretimEmriId, n.partiId, Number(n.net), Number(n.yolda), n.yerinde]), [[1, 7, 3, 1, true], [9, 7, 4, 0, false], [1, 8, 3, 0, false]]);
  });
  test('kolun taşıdığı parça ana işin taşıması sayılır', () => {
    const tasima = { uretimEmriId: 2 as number | null } as Parameters<typeof hesaplariyla>[0]['tasimalar'][number];
    assert.deepEqual(hesaplariyla({ satirlar: [], netler: [], tasimalar: [tasima, { ...tasima, uretimEmriId: null }] }, koku).tasimalar.map((x) => x.uretimEmriId), [1, null]);
  });
  test('çevrilen miktar, parçası orada duranlara sırayla bölünür; eksi payı olana yazılmaz, görünmeyen kalan ilkinindir', () => {
    assert.deepEqual(uyelereBol([net(1, '2'), net(2, '3')], [1, 2], 4000n), [{ uretimEmriId: 1, miktar: 2000n }, { uretimEmriId: 2, miktar: 2000n }]);
    assert.deepEqual(uyelereBol([net(1, '-2'), net(2, '3')], [1, 2], 3000n), [{ uretimEmriId: 2, miktar: 3000n }]);
    assert.deepEqual(uyelereBol([net(2, '3')], [1, 2], 5000n), [{ uretimEmriId: 1, miktar: 2000n }, { uretimEmriId: 2, miktar: 3000n }]);
  });
  test('uygunsuzluktan önce işin, sonra hesabını paylaşanın, sonra adsız alınmış parça çekilir; başka işinki en sondadır', () => {
    assert.deepEqual(cekmeSirasi([2, 1], [9, null, 1, 2].map((uretimEmriId) => ({ uretimEmriId }))).map((p) => p.uretimEmriId), [2, 1, null, 9]);
  });
});
