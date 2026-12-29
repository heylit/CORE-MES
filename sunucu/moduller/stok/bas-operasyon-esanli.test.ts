// 5487 K28: malzemesiz ilk operasyonun kararı, parçanın stokta başladığı operasyonun sayımıyla aynı anda verilir. İş bas-operasyon.test.ts'teki gibidir.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { basOperasyonOrtami } from './bas-operasyon-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

describe('5487 malzemesiz operasyonun kararı sayımla aynı anda (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { ac, defter, ham, o, op20, statu, urunu, yurut } = basOperasyonOrtami('stok_basop_esanli');
  // Verilen satır tutulurken işler sırayla başlar ve onu bekler; bırakılınca birlikte sürer. Hiçbiri hata almamalıdır.
  const birlikte = async (tut: (db: Db) => Promise<unknown>, ...isler: (() => Promise<unknown>)[]): Promise<void> => {
    const baslayan: Promise<unknown>[] = [];
    await o().sahip.tx(async (db) => {
      await tut(db);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      for (const is of isler) {
        baslayan.push(is());
        await kilitteBekleyenler(o().sahip, pid, baslayan.length);
      }
    });
    await Promise.all(baslayan);
  };
  const emriTut = (e: Emir) => (db: Db) => db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [e.id]);
  // Lotun OP 20'de bekleyen satırı: birinin kararı çevirir, ötekinin sayımı ekler.
  const bekleyeniTut = (e: Emir) => (db: Db) => db.sorgu("SELECT id FROM stok_bakiye WHERE parti_id = $1 AND statu_id = $2 AND kalite_durumu = 'karar_bekliyor' FOR UPDATE", [e.parti, statu.get(20)]);
  const OLAYLAR: [string, string, 'ret' | 'onay', number[]][] = [
    ['10+16 10?4', '20+20', 'ret', [16, 0, 4]],
    ['10+16 10?4', '20+20', 'onay', [20, 0, 0]],
    ['10+16 10?4 20+20', '20-4', 'ret', [12, 0, 4]],
    ['10+16 10?4 20+20', '20-4', 'onay', [16, 0, 0]],
  ];
  for (const once of ['sayım', 'karar'] as const) test(`K28: aynı işte önce ${once} gelirse de sonuç aynıdır`, async () => {
    for (const [baslangic, sayim, karar, beklenen] of OLAYLAR) {
      const e = await ac(), isler = [() => yurut(e, sayim), () => yurut(e, `10${karar}`)], ad = `${sayim} ${karar}`;
      await yurut(e, baslangic);
      await birlikte(emriTut(e), ...(once === 'sayım' ? isler : isler.toReversed()));
      const adet = beklenen.reduce((t, n) => t + n, 0);
      assert.deepEqual([await op20(), await ham()], [beklenen, [40 - adet, 0, 0]], ad);
      await yurut(e, `30+${String(adet)}`);
      assert.deepEqual(await urunu(e), beklenen, ad);
    }
    await defter();
  });
  for (const once of ['sayım', 'karar'] as const) test(`K28: ham maddesi aynı lottan iki iş, birinin kararı ile ötekinin sayımı, önce ${once}: her biri kendi parçasını bulur`, async () => {
    const a = await ac(), b = await ac({ ortak: a }), isler = [() => yurut(b, '20+10'), () => yurut(a, '10ret')];
    await yurut(a, '10+6 10?4 20+10');
    await yurut(b, '10+7 10?3');
    await birlikte(bekleyeniTut(a), ...(once === 'sayım' ? isler : isler.toReversed()));
    assert.deepEqual([await op20(), await ham()], [[13, 3, 4], [20, 0, 0]]);
    await yurut(b, '10ret');
    assert.deepEqual(await op20(), [13, 0, 7]);
    await yurut(a, '30+10');
    await yurut(b, '30+10');
    assert.deepEqual([(await urunu(a)).reduce((t, n) => t + n, 0), (await urunu(b)).reduce((t, n) => t + n, 0)], [10, 10]);
    await defter();
  });
});
