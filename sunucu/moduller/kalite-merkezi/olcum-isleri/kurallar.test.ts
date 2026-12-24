import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { goruntuEskiMi, ILK_PARCA_KAPATTI, ilkParcaNumunesiMi, kapanisNotu, kararinKapattiklari, olcumIsiMi } from './kurallar.ts';

const n = (id: number, opNo = 10, neden = 'İlk parça') => ({ id, uretimEmriId: 1, opNo, neden, istendi: '2026-12-01T08:00:00Z' });
const BOS: ReadonlyMap<number, boolean> = new Map();

describe('ölçüm işi kuralları (4877)', () => {
  test('KM-OI-K1 iptal ya da kapanışı tamam emrin numunesi iş değildir; biten emrinki iştir', () => {
    const g = { emirDurumu: 'bitti', kapanisTamam: false, istekler: BOS, kararlar: [] };
    assert.equal(olcumIsiMi(n(1), g), true);
    assert.equal(olcumIsiMi(n(1), { ...g, emirDurumu: 'iptal' }), false);
    assert.equal(olcumIsiMi(n(1), { ...g, emirDurumu: undefined }), false);
    assert.equal(olcumIsiMi(n(1), { ...g, kapanisTamam: true }), false);
  });

  test('KM-OI-K2 terminal isteği kapanmış ve sonrasında ilk parça kararı verilmişse iş bitmiştir; açık istek ve sonra istenen numune kalır', () => {
    const g = { emirDurumu: 'uretimde', kapanisTamam: false, istekler: BOS, kararlar: [{ uretimEmriId: 1, opNo: 10, zaman: '2026-12-01T09:00:00Z' }] };
    assert.equal(olcumIsiMi(n(1), g), false);
    assert.equal(olcumIsiMi(n(1), { ...g, istekler: new Map([[1, true]]) }), true);
    assert.equal(olcumIsiMi({ ...n(1), istendi: '2026-12-01T10:00:00Z' }, g), true);
    assert.equal(olcumIsiMi(n(1, 20), g), true, 'başka adımın kararı');
    assert.equal(olcumIsiMi(n(1, 10, 'Her 20 parça'), g), true, 'periyodik numune ilk parça kararıyla bitmez');
    assert.equal(olcumIsiMi(n(1, 20), { ...g, kararlar: [{ uretimEmriId: 1, opNo: null, zaman: '2026-12-01T09:00:00Z' }] }), false, 'adımsız karar');
  });

  test('KM-OI-K3 karar yalnız kendi adımının ilk parça numunesini kapatır; terminal isteği nedenden üstündür', () => {
    const acik = [n(1), n(2, 20), n(3, 10, 'Her 20 parça'), n(4, 10, 'Vardiya başı')];
    assert.deepEqual(kararinKapattiklari(acik, 10, BOS), [1]);
    assert.deepEqual(kararinKapattiklari(acik, null, BOS), [1, 2]);
    assert.deepEqual(kararinKapattiklari(acik, 10, new Map([[4, true]])), [1, 4]);
    assert.equal(ilkParcaNumunesiMi(n(1), new Map([[1, false]])), false);
  });

  test('KM-OI-K4 görüntü eskiliği ve kapanış notu', () => {
    assert.equal(goruntuEskiMi(undefined, 5), false, 'eski ekran son ölçüyü göndermez');
    assert.equal(goruntuEskiMi(5, 5), false);
    assert.equal(goruntuEskiMi(null, 5), true);
    assert.equal(goruntuEskiMi(4, 5), true);
    assert.equal(kapanisNotu(null), ILK_PARCA_KAPATTI);
    assert.equal(kapanisNotu('x'.repeat(500)).length, 500);
  });
});
