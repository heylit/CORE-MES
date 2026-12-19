import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kalipHatasi, numaraDonemi, numaraKur } from '#paylasilan/numara.ts';
import { STOK_AYARLARI } from '#paylasilan/ayarlar/stok.ts';
import { BOS_SAYACLAR, LOT_HARF_SIRASI_EN_COK, harfEki, lotNoEkli, sonrakiEk } from './uretim-lotu-kurallar.ts';

test('4620 harf eki: I, O, K, H, W atlanir; 21 harften sonra AA, AB', () => {
  const tek = Array.from({ length: 21 }, (_, i) => harfEki(i + 1));
  assert.equal(tek.join(''), 'ABCDEFGJLMNPQRSTUVXYZ');
  for (const yasak of ['I', 'O', 'K', 'H', 'W']) assert.ok(!tek.includes(yasak), `${yasak} ek olmaz`);
  assert.equal(harfEki(22), 'AA');
  assert.equal(harfEki(23), 'AB');
  assert.equal(harfEki(42), 'AZ');
  assert.equal(harfEki(43), 'BA');
  assert.equal(harfEki(LOT_HARF_SIRASI_EN_COK), 'ZZ');
  assert.equal(new Set(Array.from({ length: LOT_HARF_SIRASI_EN_COK }, (_, i) => harfEki(i + 1))).size, LOT_HARF_SIRASI_EN_COK, 'ekler tekil');
});

test('4620 harf eki sinir disi null', () => {
  for (const s of [0, -1, 1.5, LOT_HARF_SIRASI_EN_COK + 1]) assert.equal(harfEki(s), null);
});

test('4620 ek uzamaz: -C bolununce -D ve -E (kok sayacindan)', () => {
  let s = BOS_SAYACLAR;
  const ekler: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    const r = sonrakiEk(s, i % 2 === 0 ? 'bolme' : 'birlesme');
    assert.ok(r.tamam);
    ekler.push(r.ek);
    s = r.sayaclar;
  }
  assert.deepEqual(ekler, ['A', 'B', 'C', 'D', 'E']);
  assert.equal(lotNoEkli('UL-2600123', ekler[2]!), 'UL-2600123-C');
});

test('4620 K/H/W sayaci kok basina ayri, harf sayacini degistirmez', () => {
  const k1 = sonrakiEk({ harf: 3, k: 0, h: 0, w: 0 }, 'karantina');
  assert.ok(k1.tamam);
  assert.equal(k1.ek, 'K1');
  const k2 = sonrakiEk(k1.sayaclar, 'karantina');
  assert.ok(k2.tamam);
  assert.equal(k2.ek, 'K2');
  const h1 = sonrakiEk(k2.sayaclar, 'hurda');
  assert.ok(h1.tamam);
  assert.equal(h1.ek, 'H1');
  const w1 = sonrakiEk(h1.sayaclar, 'rework');
  assert.ok(w1.tamam);
  assert.equal(w1.ek, 'W1');
  assert.deepEqual(w1.sayaclar, { harf: 3, k: 2, h: 1, w: 1 });
});

test('4620 harfler bitince bolme reddedilir', () => {
  const r = sonrakiEk({ ...BOS_SAYACLAR, harf: LOT_HARF_SIRASI_EN_COK }, 'bolme');
  assert.equal(r.tamam, false);
});

test('4620 kok numara kalibi gecerli ve yila gore UL-<yy><5 hane>', () => {
  const kalip = STOK_AYARLARI['stok.uretim-lotu-no'].varsayilan;
  assert.equal(kalipHatasi(kalip, []), null);
  assert.equal(numaraDonemi(kalip), 'yil', 'sayac yila gore sifirlanir (V3)');
  assert.equal(numaraKur(kalip, { yil: 2026, ay: 12, sira: 123 }), 'UL-2600123');
});
