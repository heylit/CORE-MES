// 5739: bölünmüş işte önceki operasyon sayılmadan karar: eksi, parçayı ayıran işin sayımıyla kapanır; öteki iş kendi parçasını sayar.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type Rota, kararDizisiOrtami, rotaAyari } from './karar-dizisi-ortak.test.ts';

// Bölüm ve üst iş ayırır, ikisi de saymadan karar verilir.
const IKISI = 'E10 10:9 Z10 M4 20:1 30:1 A2 bA2 b20:3 K K b30:1 20:4 b20:1 30:2 b30:1';
// İki bölüm: hepsi tek veritabanında GitHub'ın süre sınırına dayanıyor.
const DIZILER = [[
  '10:9 Z10 M4 bA2 20:5 H b20:4 30:5 b30:2', 'E30 10:9 Z10 M4 bA2 H 20:5 b20:4 30:5 b30:2', 'E45 10:9 Z10 M4 bA2 20:5 H b20:4 30:5 b30:2',
  'E45 10:9 Z10 M4 A2 b20:4 H 20:5 b30:4 30:3',
  '10:9 Z10 M5 bM2 bA1 H 20:4 c20:2 b20:3 30:4 b30:2 c30:2', 'E20 10:9 Z10 M5 bM2 cA1 20:4 b20:3 K c20:2 30:4 b30:3 c30:1',
], [
  IKISI, 'E10 10:9 Z10 M4 A2 bA2 b20:3 K K b20:1 20:5 30:3 b30:2', 'E10 10:9 Z10 M4 bA2 20:5 A2 b20:3 K K b20:1 30:3 b30:2',
  'E10 10:9 Z10 M3 20:3 20:3 bA1 A2 b20:3 S 30:2 S 30:2 b30:2', 'E20 10:9 Z10 M4 bA1 b20:1 20:4 K b20:3 A2 b30:1 S 20:1 30:3 b30:2',
]];
export function bolunmusKararlari(rota: Rota): void {
  const g = rotaAyari(rota);
  for (const bolum of [0, 1]) for (const lotlu of [true, false]) describe(`bölünmüş işte önceki operasyon sayılmadan karar, ${rota} rota, lot akışı ${lotlu ? 'açık' : 'kapalı'} ${String(bolum + 1)} (gerçek PostgreSQL)`, { timeout: 280_000 }, () => {
    const t = kararDizisiOrtami(`stok_onceki_bolum_${rota === 'düz' ? 'd' : 'o'}${lotlu ? 'l' : 'x'}${String(bolum)}`, lotlu);
    for (const dizi of DIZILER[bolum]!) test(`${rota}: ${dizi}`, async () => {
      assert.equal(await t.duran(await t.kurVeYurut(dizi, g)), 'ham 20');
    });
    if (bolum === 0) return;
    for (const [kg, adet, karar] of [[5, 1, 'K'], [10, 2, 'H']] as const) test(`${rota}: bölümün ayrılanı kaldırılmış, ${String(kg)} kg elle`, async () => {
      const x = await t.kurVeYurut(`E${String(kg)} 10:9 Z10 M4`, { ...g, stok: '45' });
      await t.sql('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [x.emirler.get('b')!]);
      await t.yurut(x, `bA${String(adet)} ${karar} b20:4 20:5 b30:${String(4 - adet)} 30:5`);
      assert.equal(await t.duran(x), '');
    });
    test('kararın eksisi öteki işin parçasıyla kapanmaz', async () => {
      const x = await t.kurVeYurut('10:9 Z10 M4 bA2 H 20:5', g);
      assert.equal(await t.duran(x), 'ham 20, OP10 20, OP20 15');
      await t.yurut(x, '30:5');
      assert.equal(await t.duran(x), 'ham 20, OP10 20, OP20 -10');
      await t.yurut(x, 'b20:4 b30:2');
      assert.equal(await t.duran(x), 'ham 20');
    });
  });
}
