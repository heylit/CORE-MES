import assert from 'node:assert/strict';
import { test } from 'node:test';
import { olcekle, olcekliMetin, ondalikMetinSemasi, yuvarla } from './ondalik.ts';

const gecer = (deger: unknown): boolean => ondalikMetinSemasi.safeParse(deger).success;

test('ondalık metin: tam, kesirli, eksi işaretli ve uzun değer kabul edilir, metin aynen kalır', () => {
  for (const deger of ['0', '7', '1.50', '-3', '-0.001', '0.000', '12345678901234567.891']) {
    assert.equal(ondalikMetinSemasi.parse(deger), deger);
  }
});

test('ondalık metin: sayı olmayan, üstel, virgüllü, eksik basamaklı ve boşluklu değer reddedilir', () => {
  const gecersizler = [
    '', ' ', 'abc', 'NaN', 'Infinity', '-Infinity', '1e5', '1E-3', '1,5', '1.2.3', '.5', '5.', '-', '+1', '--1',
    ' 1', '1 ', '1\n', '0x10', '1_000', '١٢',
  ];
  for (const deger of gecersizler) assert.equal(gecer(deger), false, JSON.stringify(deger));
});

test('ondalık metin: number ve null metin sayılmaz', () => {
  assert.equal(gecer('1.5'), true);
  assert.equal(gecer(1.5), false);
  assert.equal(gecer(null), false);
});

test('yuvarlama: kayan noktaya çevirmeden tek kez yuvarlar; yarım sıfırdan uzağa (PostgreSQL round)', () => {
  assert.equal(olcekle('1.0049999', 2), 100n);
  assert.equal(olcekle('-1.235', 2), -124n);
  assert.equal(olcekle('1.005', 2), 101n);
  assert.equal(olcekle('-1.005', 2), -101n);
  assert.equal(olcekle('2.675', 2), 268n);
  assert.equal(olcekle('-0.004', 2), 0n);
  assert.equal(olcekle('0.5', 0), 1n);
  assert.equal(olcekle('-0.5', 0), -1n);
  assert.equal(olcekle('12345678901234567.891', 2), 1234567890123456789n);
  assert.equal(olcekle('7', 4), 70000n);
  assert.equal(yuvarla('1.0049999', 2), '1.00');
  assert.equal(yuvarla('-1.235', 2), '-1.24');
  assert.equal(yuvarla('0.0049', 2), '0.00');
  assert.equal(yuvarla('99.995', 2), '100.00');
  assert.equal(yuvarla('3', 0), '3');
});

test('yuvarlama: number en kısa ondalık yazımıyla okunur, üslü yazım açılır', () => {
  assert.equal(olcekle(1.005, 2), 101n);
  assert.equal(olcekle(0.1 + 0.2, 2), 30n);
  assert.equal(olcekle(1e-7, 2), 0n);
  assert.equal(olcekle(5e-3, 2), 1n);
  assert.equal(olcekle(1.5e21, 0), 1500000000000000000000n);
  assert.equal(olcekle('-2.5E-1', 1), -3n);
  assert.equal(olcekle(' 1.25 ', 1), 13n);
});

test('yuvarlama: sayı olmayan değer sıfır sayılmaz, hata atar', () => {
  for (const deger of ['', ' ', 'abc', 'NaN', '1,5', '1.2.3', '-', '.', '0x10', NaN, Infinity]) {
    assert.throws(() => olcekle(deger, 2), RangeError, JSON.stringify(deger));
  }
  assert.throws(() => olcekle('1', -1), RangeError);
  assert.throws(() => olcekle('1', 1.5), RangeError);
});

test('ölçekli metin: basamak kadar kesir, işaret ve baştaki sıfır korunur', () => {
  assert.equal(olcekliMetin(100n, 2), '1.00');
  assert.equal(olcekliMetin(5n, 2), '0.05');
  assert.equal(olcekliMetin(-5n, 2), '-0.05');
  assert.equal(olcekliMetin(-124n, 2), '-1.24');
  assert.equal(olcekliMetin(0n, 4), '0.0000');
  assert.equal(olcekliMetin(42n, 0), '42');
});
