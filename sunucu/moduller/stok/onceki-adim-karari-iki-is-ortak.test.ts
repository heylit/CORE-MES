// 5739: bir kısmı elle verilmiş bölünmüş işte iki iş de parça ayırır; önce kararı gelen parçanın aldığı, öteki işin payından ikinci kez düşülmez.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type Rota, kararDizisiOrtami, rotaAyari } from './karar-dizisi-ortak.test.ts';

export function ikiIsinKararlari(rota: Rota): void {
  const g = rotaAyari(rota);
  for (const lotlu of [true, false]) describe(`önceki operasyon sayılmadan iki işin kararı, ${rota} rota, lot akışı ${lotlu ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, { timeout: 280_000 }, () => {
    const t = kararDizisiOrtami(`stok_onceki_iki_${rota === 'düz' ? 'd' : 'o'}${lotlu ? 'l' : 'x'}`, lotlu);
    for (const dizi of [
      'E15 10:9 Z10 M3 bA2 20:2 20:2 H A2 S 20:2 b20:3 30:4 b30:1', 'E15 10:9 Z10 M3 bA2 H 20:4 A2 S 20:2 b20:3 30:4 b30:1',
      'E20 10:9 Z10 M3 bA2 20:4 H A2 S 20:2 b20:3 30:4 b30:1', 'E20 10:9 Z10 M4 bA1 H 20:3 A1 b20:3 b20:1 20:2 H 30:4 b30:3',
      // Ayıran işin duran parçası da alınacaktır: kalan pay ikinci kez beklenmez.
      'E20 10:9 Z10 M4 bA1 A2 H b20:4 20:2 S 20:3 30:3 b30:3', 'E20 10:9 Z10 M4 bA1 A2 S b20:1 b20:3 20:5 H b30:3 30:3',
      // Öteki işin ayırdığı parçanın çektiği de onun payındandır.
      'E20 10:9 Z10 M4 20:4 A2 bA1 K b20:2 20:1 K b20:2 30:3 b30:3',
    ]) test(`${rota}: ${dizi}`, async () => {
      assert.equal(await t.duran(await t.kurVeYurut(dizi, g)), 'ham 20');
    });
  });
}
