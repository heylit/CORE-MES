import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { satiri } from './plan-esitligi.ts';

describe('Gece plan karşılaştırması', () => {
  test('geçen, düşen ve atlanan plan ayrı yazılır; atlanan geçmiş sayılmaz', () => {
    const ad = 'rastgele emirler, bütün kısıtlar açık (tohum 3)';
    assert.deepEqual(satiri({ type: 'test:pass', data: { name: ad, details: { duration_ms: 5000.4 } } }), { adim: ad, sonuc: 'gecti', sureMs: 5000, ileti: null });
    assert.deepEqual(satiri({ type: 'test:fail', data: { name: ad, details: { duration_ms: 1, error: { message: 'sarma', cause: { message: 'ES-C1 saati 40 dk farklı' } } } } }), { adim: ad, sonuc: 'dustu', sureMs: 1, ileti: 'ES-C1 saati 40 dk farklı' });
    assert.equal(satiri({ type: 'test:pass', data: { name: ad, skip: true } })?.sonuc, 'denenmedi');
    assert.equal(satiri({ type: 'test:pass', data: { name: ad, todo: 'sonra' } })?.sonuc, 'denenmedi');
  });
  test('küme satırı ve öteki olaylar satır üretmez', () => {
    assert.equal(satiri({ type: 'test:pass', data: { name: 'plan', details: { type: 'suite' } } }), null);
    assert.equal(satiri({ type: 'test:start', data: { name: 'plan' } }), null);
  });
});
