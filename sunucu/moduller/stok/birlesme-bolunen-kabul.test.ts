// 5821: iki malzemeli birleşmede lot reddedildikten sonra bölünen işin yeniden kabulü kendi parçasını serbest bırakır; iki malzeme aynı parça adediyle
// kalkar, öteki payın reddi kırmızı kalır. 9 adet; parça başına A 5, B 2. Miktarlar parça adedidir. Veriler uydurmadır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { birlesmeOrtami } from './birlesme-lot-reddi-ortak.test.ts';

// [dizi, kırmızı parça, serbest parça, sağlam ürün]
type Dizi = [string, number, number, number];
const DIZILER: Dizi[] = [
  ['R9 M3 mK3', 6, 3, 0], ['R9 M3 mK3 K6', 0, 9, 0], ['R9 M3 K6 mK3', 0, 9, 0], ['R9 M3 mK2 K6 mK1', 0, 9, 0],
  ['R9 K4 M3 mK3', 5, 4, 0], ['R4 M3 mK3', 4, 5, 0], ['R4 M6 mK6', 3, 6, 0],
  ['M3 mR3 mK3', 0, 9, 0], ['M3 R6 mR3 mK3', 6, 3, 0], ['M3 R6 mR3 K6', 3, 6, 0],
  ['R9 M3 mH1 dK mK2', 6, 2, 1], ['R9 M3 mH1 dR mK3', 7, 2, 0], ['R9 H2 M3 mK3 dK', 4, 3, 2],
  ['R9 H2 dR M3 mK3', 6, 3, 0], ['R9 H2 dR M3 mK3 K4', 2, 7, 0], ['R9 M3 mH1 dR mK2', 7, 2, 0], ['R9 M3 mH1 dR mK2 K6', 1, 8, 0],
  ['R9 M3 mK3 mR3 mK3', 6, 3, 0], ['R9 M3 K6 R6 mK3', 6, 3, 0], ['R9 M3 mK3 mT3 K6 T6', 0, 0, 9],
  // Bir kısmı sayılmış lot.
  ['T3 R9 M3 K6 mK3', 0, 6, 3], ['T3 M3 R6 mR3 K6', 3, 3, 3],
  // Kol işe geri katılır.
  ['R9 M3 mK3 G', 6, 3, 0], ['R9 M3 mK3 G K9', 0, 9, 0], ['R9 M3 G K9', 0, 9, 0],
];
const KAPALIDA = ['R9 M3 mK3', 'R9 M3 mK3 K6', 'T3 R9 M3 K6 mK3', 'T3 M3 R6 mR3 K6', 'R9 M3 mK3 G K9'];
const beklenen = (red: number, serbest: number, urun: number, elle = 0): Record<string, number> => Object.fromEntries(
  Object.entries({ 'A red': red, 'B red': red + elle, 'A serbest': serbest, 'B serbest': serbest - elle, 'ürün serbest': urun }).filter(([, n]) => n !== 0));
for (const lotlu of [true, false]) describe(`5821 bölünen birleşme işinde yeniden kabul, lot akışı ${lotlu ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, { timeout: 420_000 }, () => {
  const t = birlesmeOrtami(`stok_birlesme_kabul_${String(lotlu)}`, lotlu);
  for (const [dizi, ...n] of DIZILER.filter(([d]) => lotlu || KAPALIDA.includes(d))) test(dizi, async () => { assert.deepEqual(await t.hal((await t.kos(dizi)).x), beklenen(...n)); });
  // Takılanın 1 kırmızısı burada ölçülmez.
  if (lotlu) test('M3 mR3 mK2 mH1 dK: kolun kabul etmediği tek parça ayrılınca ilerleyen malzemede kırmızı kalmaz', async () => {
    const son = await t.hal((await t.kos('M3 mR3 mK2 mH1 dK')).x);
    assert.deepEqual([son['A red'], son['A serbest'], son['ürün serbest']], [undefined, 8, 1]);
  });
  if (lotlu) test('E1 R9 M3 mK3 K6: takılanın elle kırmızısı kabullerle kalkmaz', async () => { assert.deepEqual(await t.hal((await t.kos('E1 R9 M3 mK3 K6')).x), beklenen(0, 9, 0, 1)); });
});
