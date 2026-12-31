// 5739: bölünmüş işte malzemenin bir kısmı ya da çoğu elle verilmiş, art arda birkaç karar: ikinci kararın eksisi stoktan gelecek olanı aşmaz.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ONCULLU, kararDizisiOrtami } from './karar-dizisi-ortak.test.ts';

for (const lotlu of [true, false]) describe(`önceki operasyon sayılmadan art arda karar, lot akışı ${lotlu ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, { timeout: 280_000 }, () => {
  const t = kararDizisiOrtami(`stok_onceki_cok_${lotlu ? 'l' : 'x'}`, lotlu);
  for (const [rota, g] of [['düz', {}], ['öncüllü', { adimlar: ONCULLU }]] as const) for (const dizi of [
    'E40 10:9 Z10 M3 bA1 A1 H H 20:6 b20:3 30:5 b30:2', 'E40 10:9 Z10 M3 bA2 A2 H H 20:6 b20:3 30:4 b30:1',
    'E40 10:9 Z10 M4 bA1 bA1 A2 H H H 20:5 b20:4 30:3 b30:2', 'E20 10:9 Z10 M4 A2 A1 S 20:4 S 20:1 b20:4 30:2 b30:4',
    'E40 10:9 Z10 M4 bA1 A1 K H b20:3 b20:1 20:5 b30:3 30:4', 'E40 10:9 Z10 M4 bA1 A2 S H 20:5 b20:4 30:2 b30:3 30:1',
  ]) test(`${rota}: ${dizi}`, async () => {
    assert.equal(await t.duran(await t.kurVeYurut(dizi, g)), 'ham 20');
  });
});
