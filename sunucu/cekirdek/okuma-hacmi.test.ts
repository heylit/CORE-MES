import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { okumaHacimleri, okumaHacminiKur, okumaHacminiSifirla, okumaSay } from './okuma-hacmi.ts';

const SAAT = 3_600_000;
const T0 = 1_000 * SAAT;

afterEach(() => { okumaHacminiSifirla(); });

test('okuma hacmi son 24 saati sayar; 24 saatten eski okuma düşer, okumayan kişi listede yok', () => {
  okumaHacminiKur(true);
  for (let i = 0; i < 5; i += 1) okumaSay(7, T0);
  okumaSay(7, T0 + 23 * SAAT);
  okumaSay(8, T0 + 10 * SAAT);
  assert.deepEqual(okumaHacimleri(T0 + 23 * SAAT), [{ kisiId: 7, sayi: 6 }, { kisiId: 8, sayi: 1 }]);
  assert.deepEqual(okumaHacimleri(T0 + 24 * SAAT), [{ kisiId: 7, sayi: 1 }, { kisiId: 8, sayi: 1 }]);
  assert.deepEqual(okumaHacimleri(T0 + 47 * SAAT), []);
});

test('kapalıyken sayılmaz; kapatma eski sayımı siler', () => {
  okumaSay(7, T0);
  assert.deepEqual(okumaHacimleri(T0), []);
  okumaHacminiKur(true);
  okumaSay(7, T0);
  okumaHacminiKur(false);
  okumaHacminiKur(true);
  assert.deepEqual(okumaHacimleri(T0), []);
});
