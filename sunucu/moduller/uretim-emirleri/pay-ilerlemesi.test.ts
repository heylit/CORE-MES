import assert from 'node:assert/strict';
import { test } from 'node:test';
import { payIlerlemesi } from './kurallar.ts';

// 3784 (Risk D4): Hazırlık payı başka makineye verince eski makinede sayılan adet payda kalır. Değerler uydurmadır.
test('verilen payda sayılan atananın ve planın kaynağının toplamıdır; verilmeyen pay kendi kaynağını sayar', () => {
  const paylar = [
    { no: 1, adet: 5, makineId: 11, kisiId: null },
    { no: 2, adet: 5, makineId: 13, kisiId: null, plan: { makineId: 12, kisiId: null, hedef: 'ORN-M3' } },
  ];
  const r = payIlerlemesi(paylar, new Map(), new Map([[11, 2], [12, 3], [13, 4]]));
  assert.deepEqual(r.map((p) => [p.no, p.sayilan, p.fazla]), [[1, 2, 0], [2, 7, 2]]);
});

test('kişi payı verilince eski kişinin sayımı da payda kalır', () => {
  const r = payIlerlemesi([{ no: 1, adet: 4, makineId: null, kisiId: 8, plan: { makineId: null, kisiId: 7, hedef: 'ORN Kişi' } }], new Map([[7, 1], [8, 2]]), new Map());
  assert.equal(r[0]?.sayilan, 3);
});

test('bir makinenin sayımı en çok bir payda sayılır; atamayla alan pay önce gelir, kaynağı giden pay işaretlenir', () => {
  // Pay 2 M12'den M13'e verildi; sonra Kokpit pay 1'i M13'e taşıdı: M13 iki payda görünür.
  const paylar = [
    { no: 1, adet: 5, makineId: 13, kisiId: null },
    { no: 2, adet: 5, makineId: 13, kisiId: null, plan: { makineId: 12, kisiId: null, hedef: 'ORN-M3' } },
  ];
  const r = payIlerlemesi(paylar, new Map(), new Map([[12, 3], [13, 4]]));
  assert.deepEqual(r.map((p) => [p.no, p.sayilan, p.cakisma]), [[1, 0, true], [2, 7, false]]);
  const toplam = r.reduce((t, p) => t + (p.sayilan ?? 0), 0);
  assert.equal(toplam, 7);
});

test('planda bırakılan makine kendi payına dönerse sayım o payda kalır', () => {
  const paylar = [
    { no: 1, adet: 5, makineId: 12, kisiId: null },
    { no: 2, adet: 5, makineId: 13, kisiId: null, plan: { makineId: 12, kisiId: null, hedef: 'ORN-M3' } },
  ];
  const r = payIlerlemesi(paylar, new Map(), new Map([[12, 3], [13, 4]]));
  assert.deepEqual(r.map((p) => [p.no, p.sayilan, p.cakisma]), [[1, 3, false], [2, 4, true]]);
});
