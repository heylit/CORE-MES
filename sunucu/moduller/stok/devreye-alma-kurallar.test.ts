import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kaynaktanSec, miktarinAdedi, onFarki } from './devreye-alma-kurallar.ts';

describe('devreye alma: önündeki parça ve kaynak (4760)', () => {
  test('eksik: yazılmış devir ve elle çevrilen düşülür; elle çevrilen tek başına fazla doğurmaz', () => {
    assert.deepEqual(onFarki({ gereken: 40n, yazilmis: 0n, elle: 0n }), { yon: 'eksik', miktar: 40n, elleKapatan: 0n });
    assert.deepEqual(onFarki({ gereken: 40n, yazilmis: 15n, elle: 5n }), { yon: 'eksik', miktar: 20n, elleKapatan: 5n });
    assert.equal(onFarki({ gereken: 40n, yazilmis: 40n, elle: 0n }), null);
    assert.equal(onFarki({ gereken: 40n, yazilmis: 0n, elle: 60n }), null);
    assert.deepEqual(onFarki({ gereken: 40n, yazilmis: 0n, elle: -5n }), { yon: 'eksik', miktar: 40n, elleKapatan: 0n });
  });
  test('fazla: yazılmış devir gerekeni aşar ya da sonraki adım öncülden çok saymıştır', () => {
    assert.deepEqual(onFarki({ gereken: 15n, yazilmis: 40n, elle: 0n }), { yon: 'fazla', miktar: 25n, elleKapatan: 0n });
    assert.deepEqual(onFarki({ gereken: -25n, yazilmis: 0n, elle: 0n }), { yon: 'fazla', miktar: 25n, elleKapatan: 0n });
  });
  test('miktarın parça karşılığı planın oranıyla, en yakın tam parça; işaret korunur', () => {
    assert.equal(miktarinAdedi(5_000n, 10, 2_500n), 20);
    assert.equal(miktarinAdedi(-5_000n, 10, 2_500n), -20);
    assert.equal(miktarinAdedi(333n, 3, 1_000n), 1);
    assert.equal(miktarinAdedi(500n, 1, 0n), 0);
  });
  test('kaynak sırayla alınır, tavan aşılmaz, yetmeyen söylenir', () => {
    const l = [{ konumId: 1, partiId: 1, serbest: 20n }, { konumId: 2, partiId: 2, serbest: 30n }];
    assert.deepEqual([kaynaktanSec(l, 25n, 100n)].map((x) => [x.secilen.map((s) => s.alinan), x.eksik]), [[[20n, 5n], 0n]]);
    assert.deepEqual([kaynaktanSec(l, 70n, 100n)].map((x) => [x.secilen.map((s) => s.alinan), x.eksik]), [[[20n, 30n], 20n]]);
    assert.deepEqual([kaynaktanSec(l, 40n, 10n)].map((x) => [x.secilen.map((s) => s.alinan), x.eksik]), [[[10n], 30n]], 'başka emre ayrılan önerilmez');
    assert.deepEqual(kaynaktanSec([], 5n, 5n), { secilen: [], eksik: 5n });
  });
});
