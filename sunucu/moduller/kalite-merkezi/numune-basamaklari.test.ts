import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { AQL_DURDURULDU, AQL_NORMAL, AQL_SIKI, lotNumunesi, numuneBasamaklari, type MuayeneAqlAyari, type NumuneBasamagi } from './kurallar.ts';

// 4376 a: plan bölünmüş adımın her payını terminal gibi kendi adediyle lot sayar; basamaklar her adette tablonun numunesini verir.
// Basamaktan okuma plan/kurallar.ts numuneliAdet ve motor/engine.js numuneAdedi ile aynıdır.
const oku = (l: readonly NumuneBasamagi[], adet: number): number => {
  let v: number | null = adet;
  for (const [enAz, n] of l) if (enAz <= adet) v = n;
  return v === null ? adet : Math.min(v, adet);
};
const AYARLAR: MuayeneAqlAyari[] = [
  { seviye: 'II', kr: '%100', mj: '1.0', mn: '2.5' },
  { seviye: 'I', kr: '0.065', mj: '0.40', mn: '4.0' },
  { seviye: 'S-2', kr: '0.10', mj: '2.5', mn: '10' },
  { seviye: 'III', kr: '%100', mj: '%100', mn: '%100' },
];

describe('Kalite Merkezi numune basamakları (4376 a)', () => {
  test('her adette basamaktan okunan numune tablonun lot numunesidir (0-3500, üç sıkılık, dört ayar)', () => {
    for (const ayar of AYARLAR) for (const siddet of [AQL_NORMAL, AQL_SIKI, AQL_DURDURULDU] as const) {
      const l = numuneBasamaklari(3500, ayar, siddet);
      for (let adet = 0; adet <= 3500; adet++) assert.equal(oku(l, adet), lotNumunesi(adet, ayar, siddet), `${JSON.stringify(ayar)} ${siddet} ${String(adet)}`);
    }
  });

  test('örnek: seviye II, majör 1.0 normal; 250 adetlik pay 50, 500 adetlik adım 50; durdurulmuş ve hepsi %100 lot adedi', () => {
    const ayar = AYARLAR[0]!;
    assert.deepEqual(numuneBasamaklari(500, ayar, AQL_NORMAL), [[0, null], [6, 5], [14, 13], [51, 20], [151, 50]]);
    assert.deepEqual([lotNumunesi(500, ayar, AQL_NORMAL), lotNumunesi(250, ayar, AQL_NORMAL), lotNumunesi(1, ayar, AQL_NORMAL)], [50, 50, 1]);
    assert.deepEqual(numuneBasamaklari(500, ayar, AQL_DURDURULDU), [[0, null]]);
    assert.deepEqual(numuneBasamaklari(500, AYARLAR[3]!, AQL_NORMAL), [[0, null]]);
  });

  test('basamaklar en çok adede kadardır, artan sıradadır ve ardışık aynı değer tekrar etmez', () => {
    const l = numuneBasamaklari(100, AYARLAR[0]!, AQL_NORMAL);
    assert.ok(l.every(([e], i) => e <= 100 && (i === 0 || e > l[i - 1]![0])));
    assert.ok(l.every(([, n], i) => i === 0 || n !== l[i - 1]![1]));
    assert.deepEqual(numuneBasamaklari(0, AYARLAR[0]!, AQL_NORMAL), [[0, null]]);
  });
});
