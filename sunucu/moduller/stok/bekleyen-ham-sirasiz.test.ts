import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

// 5836: sırasız sayımda, malzemesi kararını beklerken önceki operasyondan fazla sayılıp ilk parçası onaylanan parça serbest kalmaz; bekleyen malzemenin
// adedinden fazlası da bu yüzden bekletilmez. bekleyen: 7 parçalık malzemenin karar bekleyeni, kalanı sağlamdır. Beklenen: üründe [serbest, karar bekleyen,
// kırmızı]. Veriler uydurmadır (ORN-).
describe('bekleyen malzemeyle sırasız sayım ve ilk parça onayı (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = urunHesabiOrtami('stok_bekleyen_ham_sirasiz');
  for (const lotlu of [false, true]) for (const [bekleyen, d, beklenen] of [
    [7, '10+2 20?3 20onay 10+5 20+4 30+7', [0, 7, 0]],
    [7, '10+2 20?5 20onay 10+5 20+2 30+7', [0, 7, 0]],
    [7, '30+2 30+3 20+3 10+1 30+1 20?2 20onay 20+2 10+6 30+1', [0, 7, 0]],
    [7, '10+2 20?1 20ret 20+2 10+3 20+1 20?3 20onay 10+2 30+7', [0, 6, 1]],
    [7, '30+1 30+1 30+3 10+1 30+2 20?2 20onay 20+2 20+3 10+6', [0, 7, 0]],
    [7, '10+2 20?3 20+2 20+1 20onay 10+1 30+1 30+3 30+3 20+1 10+4', [0, 7, 0]],
    [5, '20+3 20?3 20+1 20onay 10+1 30+1 10+2 10+4 30+6', [2, 5, 0]],
    [5, '30+1 20+3 20+1 20+3 30?3 10+2 30onay 10+2 10+2 10+1 30+3', [2, 5, 0]],
  ] as const) test(`${String(bekleyen)} bekleyen: ${d} (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    const e = await t.ac(lotlu ? { lotlu: true } : {});
    await t.hamHali(e, 'karar_bekliyor', bekleyen);
    await t.hamKalsin(e, 7 - bekleyen);
    await t.yurut(e, d);
    const urun = await t.o().vt.sorgu<{ k: KaliteDurumu; m: number }>(
      `SELECT b.kalite_durumu AS k, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> $2 AND b.miktar <> 0 GROUP BY 1`, [e.id, t.yer.hm]);
    assert.deepEqual((['serbest', 'karar_bekliyor', 'red'] as const).map((k) => urun.find((x) => x.k === k)?.m ?? 0), beklenen);
  });
});
