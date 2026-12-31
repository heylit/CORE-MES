// 5779: bölüm önceki operasyonu kısmen saymışken parçasına karar verilir; karar bölümün duran parçasını bir kez alır, üst işin son sayımı durmaz.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type Rota, kararDizisiOrtami, rotaAyari } from './karar-dizisi-ortak.test.ts';

export function ustSayimDenemeleri(rota: Rota): void {
  const g = rotaAyari(rota);
  for (const lotlu of [true, false]) describe(`bölüm kısmen saymışken karar, ${rota} rota, lot akışı ${lotlu ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, { timeout: 280_000 }, () => {
    const t = kararDizisiOrtami(`stok_gec_ust_${rota === 'düz' ? 'd' : 'o'}${lotlu ? 'l' : 'x'}`, lotlu);
    const ILK = 'E10 10:9 Z10 M3 20:6 30:5 bA2 b20:1';
    for (const dizi of [
      `${ILK} K 30:1 b20:2 b30:1`, `${ILK} H 30:1 b20:2 b30:1`, `${ILK} S 30:1 b20:2 b30:1`,
      'E10 10:9 Z10 M3 20:6 30:2 bA2 b20:1 30:3 K b20:2 30:1 b30:1',
      'E10 10:9 Z10 M3 20:6 bA2 b20:1 K b20:2 30:6 b30:1',
      'E20 10:9 Z10 M4 bA3 A1 b20:2 20:5 30:3 K H b20:2 30:1 b30:1',
      'E20 10:9 Z10 M4 bA1 bA1 bA1 H A1 b20:2 20:5 30:3 K S H b20:2 30:1 b30:1',
      // Sayım azaltılıp yeniden yazılır.
      `${ILK} H 20:-1 20:1 30:1 b20:2 b30:1`, 'E30 10:9 Z10 M5 b20:3 bA1 K b20:-2 b20:4 20:4 b30:4 30:4',
      // Üst iş de ayırmış, sonra yeniden ayırıyor (5739 ile birlikte).
      'E30 10:9 Z10 M3 A2 b20:1 K 20:6 bA2 S b20:2 30:4 b30:1',
      // Bölümün bölümü.
      'E10 10:9 Z10 M5 bM2 20:4 30:3 cA1 c20:1 K 30:1 b20:3 b30:3 c20:1 c30:1',
    ]) test(`${rota}: ${dizi}`, async () => {
      assert.equal(await t.duran(await t.kurVeYurut(dizi, g)), 'ham 20');
    });
    test(`${rota}: "Durdurur" ayarında karar reddedilir, hiçbir şey yazılmaz; bölüm sayınca geçer`, async () => {
      const x = await t.kurVeYurut(ILK, g), once = await t.duran(x);
      await t.sql(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.terminal-malzeme-yok', '"durdur"', $1)`, [t.yonetici()]);
      try {
        await assert.rejects(t.yurut(x, 'K'), /5 eksik/);
        assert.equal(await t.duran(x), once);
        x.bekleyen.unshift((await t.sql<{ id: number }>('SELECT max(id)::int AS id FROM uretim_emirleri_hatali_kaydi', []))[0]!.id);
        await t.yurut(x, 'b20:2 K 30:1 b30:1');
        assert.equal(await t.duran(x), 'ham 20');
      } finally { await t.sql("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'", []); }
    });
  });
}
