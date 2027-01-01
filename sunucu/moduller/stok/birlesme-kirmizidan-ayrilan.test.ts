// 5826: iki malzemeli birleşmede kırmızı duran parça ayrılınca takılanı da kırmızıdan sayılır: işin kabul edilmiş payının serbestinden alınmaz.
// 9 adet; parça başına A 5, B 2. Miktarlar parça adedidir. Veriler uydurmadır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { birlesmeOrtami } from './birlesme-lot-reddi-ortak.test.ts';

const DIZILER: [string, Record<string, number>][] = [
  ['R9 M3 K6 mH1 dK mK2', { 'ürün serbest': 1, 'A serbest': 8, 'B serbest': 8 }],
  ['R9 M3 K6 mH1 dK mK2 T6 mT2', { 'ürün serbest': 9 }],
  ['R9 M3 K6 mH1 T6 dK mK2 mT2', { 'ürün serbest': 9 }],
  ['R9 M3 K6 mH1 dR mK2', { 'A red': 1, 'B red': 1, 'A serbest': 8, 'B serbest': 8 }],
  ['R9 M3 K6 mH1 mK2 dR', { 'A red': 1, 'B red': 1, 'A serbest': 8, 'B serbest': 8 }],
  ['R9 M3 K6 mH1 mK3 dR', { 'A red': 1, 'B red': 1, 'A serbest': 8, 'B serbest': 8 }],
  ['R9 M3 K6 mH1 mK3 dK', { 'ürün serbest': 1, 'A serbest': 8, 'B serbest': 8 }],
  ['R9 M3 K6 mH1 mK2 dK', { 'ürün serbest': 1, 'A serbest': 8, 'B serbest': 8 }],
  ['R9 M3 K6 mH1 dS', { 'ürün sartli': 1, 'A red': 2, 'B red': 2, 'A serbest': 6, 'B serbest': 6 }],
  ['R9 M3 K6 mH1 dW', { 'A red': 2, 'B red': 2, 'A serbest': 7, 'B serbest': 7 }],
  ['R9 M3 K6 mH3 dR1k dK2k', { 'ürün serbest': 2, 'A red': 1, 'B red': 1, 'A serbest': 6, 'B serbest': 6 }],
  ['R9 M3 K6 mH1 mH1 dR dK mK1', { 'ürün serbest': 1, 'A red': 1, 'B red': 1, 'A serbest': 7, 'B serbest': 7 }],
  ['R9 M3 K6 mH1 M2 mH1 dK dK', { 'ürün serbest': 2, 'A red': 2, 'B red': 2, 'A serbest': 5, 'B serbest': 5 }],
  ['T3 R9 M3 K6 mH1 dK mK2', { 'ürün serbest': 4, 'A serbest': 5, 'B serbest': 5 }],
  // Serbestten ayrılan son parçanın kararı, önce reddedilenlerin takılanını kaldırmaz.
  ['M1 mH1 H1 R7 H3 dK K4 H2 dR dR dK T2', { 'ürün serbest': 5, 'A red': 4, 'B red': 4 }],
  ['M1 mH1 H1 R7 H3 dK K4 H2 dR dR dW', { 'ürün serbest': 1, 'A red': 4, 'B red': 4, 'A serbest': 4, 'B serbest': 4 }],
  ['M1 mH1 H1 R7 H3 dK K4 H2 dK dR dK', { 'ürün serbest': 4, 'A red': 3, 'B red': 3, 'A serbest': 2, 'B serbest': 2 }],
  // Elle kırmızı yerinde kalır; parça serbestten ayrılırsa takılanı da serbestten alınır.
  ['E1 R9 M3 K6 mH1 dK', { 'ürün serbest': 1, 'A red': 2, 'B red': 3, 'A serbest': 6, 'B serbest': 5 }],
  ['F4 R5 H3 dK', { 'ürün serbest': 3, 'A red': 6, 'B red': 2, 'B serbest': 4 }],
  ['R4 H2 dK', { 'ürün serbest': 2, 'A red': 4, 'B red': 4, 'A serbest': 3, 'B serbest': 3 }],
  ['R4 H2 dR', { 'A red': 6, 'B red': 6, 'A serbest': 3, 'B serbest': 3 }],
];
const KAPALIDA = ['R9 M3 K6 mH1 dK mK2', 'R9 M3 K6 mH1 dR mK2'];
for (const lotlu of [true, false]) describe(`5826 kırmızıdan ayrılan parçanın takılanı, lot akışı ${lotlu ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, { timeout: 420_000 }, () => {
  const t = birlesmeOrtami(`stok_birlesme_kirmizidan_${String(lotlu)}`, lotlu);
  for (const [dizi, beklenen] of DIZILER.filter(([d]) => lotlu || KAPALIDA.includes(d))) test(dizi, async () => { assert.deepEqual(await t.hal((await t.kos(dizi)).x), beklenen); });
});
