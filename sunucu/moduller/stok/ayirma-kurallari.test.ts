import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ayirmaGeriAcilisi, ayirmaPayi } from './kurallar.ts';

const teslim = (...miktarlar: number[]) => miktarlar.map((miktar, i) => ({ id: miktarlar.length - i, miktar }));

test('4935: bölünen isteğin parçaları tuttuğu stoku miktarla aynı oranda paylaşır', () => {
  const k = [{ malzemeNo: 1, stokMiktari: 100, karsilanan: 100 }];
  assert.deepEqual([ayirmaPayi(k, 100, 33.333), ayirmaPayi(k, 100, 66.667)].map((p) => [p[0]!.stokMiktari, p[0]!.karsilanan]), [[33.333, 33.333], [66.667, 66.667]]);
  assert.deepEqual(ayirmaPayi([{ stokMiktari: null, karsilanan: 10 }], 10, 4), [{ stokMiktari: null, karsilanan: 4 }], 'artık parçanın stok miktarı yoktur');
});

test('4935 R2: geri açılan = teslim eksi hâlâ çıkmış; satırın çıkmamış miktarını aşmaz, onaysızda 0', () => {
  const g = (teslimler: { id: number; miktar: number }[], cikmis: number, acik = 0, satirMiktari: number | null = 10) => ayirmaGeriAcilisi({ teslimler, cikmis, acik, satirMiktari });
  assert.deepEqual(g(teslim(6, 4), 6), { dusen: [{ id: 2, kalan: 2 }], acilan: 4 }, 'yeniden eskiye düşer');
  assert.deepEqual(g(teslim(6, 4), 0), { dusen: [{ id: 2, kalan: 0 }, { id: 1, kalan: 0 }], acilan: 10 });
  assert.deepEqual(g(teslim(3), 0), { dusen: [{ id: 1, kalan: 0 }], acilan: 3 }, 'istek 3 iken 4 çıktıysa 3 açılır');
  assert.deepEqual(g(teslim(3), 4), { dusen: [], acilan: 0 }, 'çıkmış daha çoksa eksiye düşmez');
  assert.deepEqual(g(teslim(4), 0, 8), { dusen: [{ id: 1, kalan: 0 }], acilan: 2 }, 'açık istekle birlikte 10 u aşmaz');
  assert.deepEqual(g(teslim(4), 0, 0, null), { dusen: [{ id: 1, kalan: 0 }], acilan: 0 }, 'sipariş onaylı değil');
  assert.deepEqual(g(teslim(0.3), 0.1), { dusen: [{ id: 1, kalan: 0.1 }], acilan: 0.2 }, 'ondalık hatası olmaz');
});
