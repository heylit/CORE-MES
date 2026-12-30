import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { girisiAyri, kendisiOnce, type PaySahibi, teslimleriyle } from './servis/aile-payi.ts';

// 5386: iş 2, ana işi 1 ile aynı hesaptadır; 9 başka iştir. Yer 5, lot 7.
const sahip: PaySahibi = { is: 2, kok: 1, uyeler: [2, 1], koku: () => Promise.resolve((is) => (is === 2 ? 1 : is)) };
const yer = { konumId: 5, partiId: 7 };

describe('5386 kararı verilenin payı', () => {
  test('yoldaki teslimin sahibi hesabın köküdür; başka işinki ve sahipsiz olan değişmez', async () => {
    assert.deepEqual((await teslimleriyle(sahip, [{ sahibi: 2 }, { sahibi: 1 }, { sahibi: 9 }, { sahibi: null }])).map((t) => t.sahibi), [1, 1, 9, null]);
  });
  test('parça önce kararın işinin kendi adına duranda, sonra hesabın bütününde aranır; tek işte bir kez', async () => {
    const [ilk, sonra, ...baska] = kendisiOnce(sahip), koku = await ilk!.koku([1, 2]);
    assert.deepEqual([ilk!.kok, ilk!.uyeler, koku(1), koku(2), baska.length], [2, [2], 1, 2, 0]);
    assert.equal(sonra, sahip);
    const tek: PaySahibi = { ...sahip, kok: 2, uyeler: [2] };
    assert.deepEqual(kendisiOnce(tek), [tek]);
  });
  test('giriş kontrolünü bekleyen fason dönüşü yalnız kendi satırında başka işinki sayılır', async () => {
    const koku = await girisiAyri(sahip, [{ ...yer, uretimEmriId: 2 }]).koku([2]);
    assert.deepEqual([koku(2, yer), koku(2, { ...yer, partiId: 8 }), koku(2), koku(1, yer)], [-2, 1, 1, 1]);
    assert.equal(girisiAyri(sahip, []), sahip);
  });
});
