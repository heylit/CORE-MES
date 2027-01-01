import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

// 5802: şartlı kabul edilmiş ham maddeyle sonraki operasyon öncekinden önce sayılınca parça lotsuz serbest düşer. Önceki operasyon sayılınca geçiş
// şartlı parçadan yeniden yazılır, ürün de şartlı olur. Beklenen: üründe [serbest, şartlı, karar bekleyen, kırmızı]. Veriler uydurmadır (ORN-).
describe('şartlı ham maddeyle sırasız sayım (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = urunHesabiOrtami('stok_sartli_ham_sirasiz');
  const HALLER = ['serbest', 'sartli', 'karar_bekliyor', 'red'] as const;
  const dizi = async (lotlu: boolean, sartli: boolean, d: string): Promise<number[]> => {
    if (lotlu) await t.ayarla('stok.uretim-lotu-akisi', null).catch(() => undefined);
    const e = await t.ac(lotlu ? { lotlu: true } : {});
    if (sartli) await t.hamHali(e, 'sartli');
    await t.yurut(e, d);
    const u = await t.o().vt.sorgu<{ k: KaliteDurumu; m: number }>(
      `SELECT b.kalite_durumu AS k, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> $2 AND b.miktar <> 0 GROUP BY 1`, [e.id, t.yer.hm]);
    return HALLER.map((k) => u.find((x) => x.k === k)?.m ?? 0);
  };
  // red: ilk parça reddinin adedi. Kalan, ham maddenin kalitesindedir.
  const DIZILER: [string, string, number][] = [
    ['OP 30 erken', '10+7 30+3 20+7 30+4', 0],
    ['OP 30 en önce', '30+2 10+7 20+7 30+5', 0],
    ['bütünü tersine', '30+7 20+7 10+7', 0],
    ['OP 20 de erken', '30+3 20+2 10+7 20+5 30+4', 0],
    ['kısım kısım', '30+2 30+1 10+3 20+3 30+1 10+4 30+1 30+2 20+1 20+2 20+1', 0],
    ['ilk parça onayı en sonda', '10?3 10+1 30+2 20+3 10+3 20+4 30+5 10onay', 0],
    ['ilk parça reddi arada', '10?2 10+1 20+4 30+4 10ret 10+4 30+1 20+3 30+2', 2],
    ['ilk parça reddi en sonda', '10?2 30+2 30+4 10+2 20+1 10+3 30+1 20+6 10ret', 2],
  ];
  for (const lotlu of [false, true]) for (const [ad, d, red] of DIZILER) test(`${ad} (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    assert.deepEqual(await dizi(lotlu, true, d), [0, 7 - red, 0, red], 'şartlı ham madde');
    assert.deepEqual(await dizi(lotlu, false, d), [7 - red, 0, 0, red], 'serbest ham madde');
  });
});
