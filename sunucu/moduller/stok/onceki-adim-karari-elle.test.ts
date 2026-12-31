// 5739: malzemesinin bir kısmı ya da hepsi elle verilmiş işte önceki operasyon sayılmadan karar: elle verilenle yapılan parçaya eksi yazılmaz.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ONCULLU, kararDizisiOrtami } from './karar-dizisi-ortak.test.ts';

const ROTALAR = [['düz', {}], ['öncüllü', { adimlar: ONCULLU }]] as const;
for (const lotlu of [true, false]) describe(`elle verilmiş işte önceki operasyon sayılmadan karar, lot akışı ${lotlu ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, { timeout: 280_000 }, () => {
  const t = kararDizisiOrtami(`stok_onceki_elle_${lotlu ? 'l' : 'x'}`, lotlu);
  for (const [rota, g] of ROTALAR) for (const dizi of [
    ...[5, 20, 40, 45].map((kg) => `E${String(kg)} 10:9 A2 H 20:9 30:7`),
    'E40 10:9 A1 20:9 K 30:8', 'E45 10:9 20:9 A2 H 30:7',
    'E20 10:9 20:4 30:4 A2 K 20:5 30:3', 'E20 10:1 A2 K 10:8 20:9 30:7',
    'E10 10:9 A1 A1 H K 20:4 20:5 30:7',
    // İkinci karar geldiğinde stoktan gelecek pay bitmiştir.
    'E40 10:9 A1 A1 H H 20:9 30:7', 'E40 10:9 A1 H A1 H 20:9 30:7', 'E30 10:9 A1 A2 A1 H H K 20:9 30:5',
  ]) test(`${rota}: ${dizi}`, async () => {
    assert.equal(await t.duran(await t.kurVeYurut(dizi, g)), 'ham 20');
  });
  // Ham maddenin kalanı da elle verilir: hiçbir şey durmaz.
  test('malzeme karardan sonra elle verilir', async () => {
    assert.equal(await t.duran(await t.kurVeYurut('10:9 A2 H E20 20:9 30:7')), '');
  });
});
