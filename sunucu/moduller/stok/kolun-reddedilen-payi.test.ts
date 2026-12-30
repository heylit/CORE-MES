// 5719: ham maddesi eksik gelmiş dağıtılmış işte parti, reddettiği parçanın payını bir kez almış sayılır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

describe('partinin kendi lotundan ayırıp reddettiği parça (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = hataliElleOrtami('stok_kol_red_payi', { lotlu: true });
  const partininHami = async (emirId: number, malzemeId: number): Promise<number> => Number((await t.o().sahip.sorgu<{ m: string }>(
    `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE b.malzeme_id = $1 AND b.statu_id IS NULL AND r.uretim_emri_id = $2`, [malzemeId, emirId]))[0]!.m);
  // 9 parça, parça başına 5 kg; depodan önce 30, sonra 15 kg gelir. 5 parçalık partinin payı 25 kg'dır, 16,7'sini ilk gelenden almıştır.
  for (const karar of ['red', 'hurda'] as const) test(`${karar}: sonra gelen malzemeden eksiğinin hepsini alır`, async () => {
    const k = await t.kur({ stok: '30' }), [parti] = await t.dagit(k.id, [5, 4]);
    await t.basla(parti!);
    await t.karar(await t.hatali(parti!, 1), karar);
    const ayrilan = await partininHami(parti!, k.ham);
    await t.lotluVer(k.id, k.ham, '15');
    assert.equal((await partininHami(parti!, k.ham) - ayrilan).toFixed(1), '8.3');
    await t.sayimYaz(parti!, 3);
  });
});
