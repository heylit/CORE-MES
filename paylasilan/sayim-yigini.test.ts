import assert from 'node:assert/strict';
import { test } from 'node:test';
import { birlikteSayilmayanlar, karisanVarMi, karisirMi, yalnizSerbestSayilirMi, yiginAnahtari, type SayimYigini } from './sayim-yigini.ts';

const y = (o: Partial<SayimYigini> = {}): SayimYigini => ({ malzemeId: 1, partiId: 7, statuId: null, kaliteDurumu: 'serbest', ...o });

test('anahtar dört alanı ayırır; boş lot ile boş statü karışmaz', () => {
  const l = [y(), y({ partiId: null }), y({ statuId: 7, partiId: null }), y({ statuId: 7 }), y({ kaliteDurumu: 'red' }), y({ malzemeId: 2 })];
  assert.equal(new Set(l.map(yiginAnahtari)).size, l.length);
});

test('aynı lotun iki durumu karışır; lotu bilinmeyen yığın malzemenin bütün lotlarıyla karışır; iki serbest lot ve başka malzeme karışmaz', () => {
  assert.equal(karisirMi(y(), y({ statuId: 3 })), true);
  assert.equal(karisirMi(y({ statuId: 3 }), y({ statuId: 4 })), true);
  assert.equal(karisirMi(y({ partiId: 8 }), y({ partiId: null, statuId: 3 })), true);
  assert.equal(karisirMi(y(), y({ partiId: null })), false);
  assert.equal(karisirMi(y(), y({ partiId: 8, statuId: 3 })), false);
  assert.equal(karisirMi(y(), y({ malzemeId: 2, statuId: 3 })), false);
});

test('sayılmayan karışan yığınların hepsi döner; sayılan, karışmayan ve boş girişte hiçbiri dönmez', () => {
  const dolular = [y(), y({ statuId: 3 }), y({ kaliteDurumu: 'red' }), y({ malzemeId: 2, statuId: 3 })];
  assert.deepEqual(birlikteSayilmayanlar([y()], dolular), [dolular[1], dolular[2]]);
  assert.deepEqual(birlikteSayilmayanlar(dolular, dolular), []);
  assert.deepEqual(birlikteSayilmayanlar([], dolular), []);
});

test('tek başına serbest yığında karışan yok; serbest olmayan yığın her zaman kesin sayılır', () => {
  assert.equal(karisanVarMi(y(), [y(), y({ partiId: 8 })]), false);
  assert.equal(karisanVarMi(y(), [y(), y({ statuId: 3 })]), true);
  assert.equal(karisanVarMi(y({ statuId: 3 }), []), true);
});

test('yalnız fason ve yolda konumunda yalnız serbest sayılır', () => {
  assert.deepEqual(['fason', 'yolda', 'raf_gozu', 'karantina', 'hurda'].map(yalnizSerbestSayilirMi), [true, true, false, false, false]);
});
