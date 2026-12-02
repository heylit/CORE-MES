import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mesaiPenceresiHatasi, mesaiPenceresiniCoz, mesaideMi, rolKodlariHatasi, rolKodlariniCoz, saatYaz } from './mesai-penceresi.ts';

test('mesai penceresi: "SS:DD-SS:DD" 24 saat; aynı başlangıç ve bitiş, 24:00 ve tek saat hatadır', () => {
  assert.deepEqual(mesaiPenceresiniCoz('07:00-19:00').pencere, { baslangicDk: 420, bitisDk: 1140 });
  assert.deepEqual(mesaiPenceresiniCoz(' 22:00 – 06:30 ').pencere, { baslangicDk: 1320, bitisDk: 390 });
  for (const yanlis of ['07:00', '7:00-19:00', '24:00-06:00', '07:00-07:00', '07:60-19:00', '', '07:00-19:00-20:00']) {
    assert.notEqual(mesaiPenceresiHatasi(yanlis), null, yanlis);
  }
  assert.equal(saatYaz(390), '06:30');
});

test('mesaide mi: başlangıç dahil, bitiş hariç; gece yarısını geçen pencere iki parçadır', () => {
  const gunduz = { baslangicDk: 420, bitisDk: 1140 };
  assert.deepEqual([419, 420, 1139, 1140].map((d) => mesaideMi(gunduz, d)), [false, true, true, false]);
  const gece = { baslangicDk: 1320, bitisDk: 360 };
  assert.deepEqual([1319, 1320, 0, 359, 360, 720].map((d) => mesaideMi(gece, d)), [false, true, true, true, false, false]);
});

test('muaf roller: virgülle rol kodları; boş liste geçerli', () => {
  assert.deepEqual(rolKodlariniCoz(' mudur, satin_alma ,,'), ['mudur', 'satin_alma']);
  assert.equal(rolKodlariHatasi(''), null);
  assert.notEqual(rolKodlariHatasi('Müdür'), null);
});
