import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

// 5787: ham maddesi karar beklerken sayılan işte ilk parça reddi yalnız o parçaların kararıdır. Sonraki operasyon önceden sayılmışsa, onun yerine
// duran öteki parça serbest kalmaz: ham maddesinin kararını bekler. Beklenen: üründe [serbest, şartlı, karar bekleyen, kırmızı]. Veriler uydurmadır.
describe('ham maddesi karar beklerken ilk parça reddi (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = urunHesabiOrtami('stok_bekleyen_ham_reddi');
  const HALLER = ['serbest', 'sartli', 'karar_bekliyor', 'red'] as const;
  const dizi = async (lotlu: boolean, ham: 'serbest' | 'sartli' | 'karar_bekliyor', d: string): Promise<number[]> => {
    if (lotlu) await t.ayarla('stok.uretim-lotu-akisi', null).catch(() => undefined);
    const e = await t.ac(lotlu ? { lotlu: true } : {});
    if (ham !== 'serbest') await t.hamHali(e, ham);
    await t.yurut(e, d);
    const u = await t.o().vt.sorgu<{ k: KaliteDurumu; m: number }>(
      `SELECT b.kalite_durumu AS k, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> $2 AND b.miktar <> 0 GROUP BY 1`, [e.id, t.yer.hm]);
    return HALLER.map((k) => u.find((x) => x.k === k)?.m ?? 0);
  };
  for (const lotlu of [false, true]) for (const [ad, ham, d, beklenen] of [
    ['OP 20 önceden sayılmış', 'karar_bekliyor', '20+3 10?2 10ret 10+5 20+4 30+7', [0, 0, 5, 2]],
    ['OP 20 daha çok sayılmış', 'karar_bekliyor', '20+5 10?3 10ret 10+6 20+4 30+9', [0, 0, 6, 3]],
    ['OP 30 da önceden sayılmış', 'karar_bekliyor', '30+2 20+3 10?2 10ret 10+5 20+4 30+5', [0, 0, 5, 2]],
    ['sıralı sayım', 'karar_bekliyor', '10?2 10ret 10+5 20+7 30+7', [0, 0, 5, 2]],
    ['retten sonra onay: onaylanan da ham maddesinin kararını bekler', 'karar_bekliyor', '20+3 10?2 10ret 10?2 10onay 10+3 20+4 30+7', [0, 0, 5, 2]],
    ['şartlı ham madde', 'sartli', '20+3 10?2 10ret 10+5 20+4 30+7', [0, 5, 0, 2]],
    ['serbest ham madde', 'serbest', '20+3 10?2 10ret 10+5 20+4 30+7', [5, 0, 0, 2]],
  ] as const) test(`${ad} (${lotlu ? 'lot akışı açık' : 'lot akışı kapalı'})`, async () => assert.deepEqual(await dizi(lotlu, ham, d), beklenen));
});
