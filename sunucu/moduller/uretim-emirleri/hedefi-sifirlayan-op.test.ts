import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adimAdetleri, hedefiSifirlayanOp } from './kurallar.ts';

// 4730: plan, hedefi 0 olan adımın nedenini sıfırlayan adımın OP numarasıyla söyler.
const op = (opNo: number, durum: string, saglamAdet: number | null, onculler: number[] | null = null) =>
  ({ id: opNo, sira: opNo / 10, opNo, durum, saglamAdet, onculler: onculler === null ? null : onculler.map((id) => ({ id })) });
const neden = (l: ReturnType<typeof op>[], opNo: number) => hedefiSifirlayanOp(l, l.find((a) => a.opNo === opNo)!);

test('öncülü listesiz emirde sağlamsız bitmiş adım, arada bekleyen adım olsa da bulunur', () => {
  const l = [op(10, 'tamam', 10), op(20, 'tamam', 0), op(30, 'bekliyor', null), op(40, 'bekliyor', null)];
  assert.deepEqual([...adimAdetleri(l, () => 10).values()], [10, 10, 0, 0]);
  assert.deepEqual([neden(l, 30), neden(l, 40)], [20, 20]);
});

test('dallı emirde yalnız adımın kendi öncül zinciri okunur', () => {
  const l = [op(10, 'tamam', 0, []), op(20, 'tamam', 5, []), op(30, 'bekliyor', null, [20]), op(40, 'bekliyor', null, [30, 10])];
  assert.deepEqual([neden(l, 30), neden(l, 40)], [null, 10]);
});

test('sağlam veren bitmiş adımın gerisine bakılmaz; sağlamsız biten yoksa neden bilinmez', () => {
  assert.equal(neden([op(10, 'tamam', 0), op(20, 'tamam', 4), op(30, 'bekliyor', null)], 30), null);
  assert.equal(neden([op(10, 'bekliyor', null), op(20, 'bekliyor', null)], 20), null);
  assert.equal(neden([op(10, 'bekliyor', null)], 10), null);
});
