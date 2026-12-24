import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SATIR_ADETSIZ, SATIR_BOLUNDU, SATIR_SIFIR, satirBekliyorMu, satirIstegi } from './satir-guncelleme-kurallar.ts';

const IZ = { coreTaban: 500, smartesTaban: 500, coreAdet: 500, kapanis: null };
const A = { adet: 500, bolundu: false, kapanis: null };

test('istek: değişiklik yoksa ve satır kapandıysa yok', () => {
  assert.equal(satirIstegi(A, IZ), null);
  assert.equal(satirIstegi({ ...A, adet: 450, kapanis: 'bitti' }, { ...IZ, kapanis: 'bitti' }), null);
});

test('istek: yeni adet devralma anındaki farkı korur ve kaç kez denenirse denensin aynıdır', () => {
  const iz = { ...IZ, smartesTaban: 510 };
  for (const coreAdet of [500, 470]) assert.deepEqual(satirIstegi({ ...A, adet: 450 }, { ...iz, coreAdet }), { ozet: '450|', adet: 460, beklenen: coreAdet + 10, kapanis: null, neden: null });
  assert.equal(satirIstegi({ ...A, adet: 500 }, { ...iz, coreAdet: 450 })?.adet, 510);
});

test('istek: bölünmüş emirde, SmartES adedi okunmamışken ve adet sıfıra inerken adet gitmez, neden yazar; kapanış yine gider', () => {
  for (const [ad, a, iz, neden] of [
    ['bölünmüş', { ...A, adet: 450, bolundu: true }, IZ, SATIR_BOLUNDU],
    ['adetsiz', { ...A, adet: 450 }, { ...IZ, smartesTaban: null }, SATIR_ADETSIZ],
    ['sıfır', { ...A, adet: 400 }, { ...IZ, smartesTaban: 100 }, SATIR_SIFIR],
  ] as const) {
    assert.deepEqual(satirIstegi(a, iz), { ozet: `${String(a.adet)}|`, adet: null, beklenen: iz.smartesTaban, kapanis: null, neden }, ad);
    assert.deepEqual(satirIstegi({ ...a, kapanis: 'bitti' }, iz), { ozet: `${String(a.adet)}|bitti`, adet: null, beklenen: iz.smartesTaban, kapanis: 'bitti', neden: null }, ad);
  }
});

test('bekleme: aynı istek süresi dolana dek bekler, istek değişince beklemez', () => {
  const simdi = new Date('2030-01-01T00:00:00Z');
  const iz = { denenen: '450|', sonrakiDeneme: new Date(simdi.getTime() + 1) };
  assert.deepEqual([satirBekliyorMu(iz, '450|', simdi), satirBekliyorMu(iz, '450|bitti', simdi), satirBekliyorMu(iz, '450|', iz.sonrakiDeneme)], [true, false, false]);
});
