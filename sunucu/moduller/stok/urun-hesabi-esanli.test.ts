// 5494 K14: ürünün reddi, başka operasyonun sayımıyla aynı anda verilir. İş urun-hesabi-sira.test.ts'teki gibidir.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

describe('5494 ürünün reddi sayımla aynı anda (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { ac, denge, o, sonuc, urunu, yurut } = urunHesabiOrtami('stok_urunhesabi_esanli');
  // İşin satırı tutulurken ikisi de sırayla başlayıp onu bekler; bırakılınca birlikte sürer.
  const birlikte = async (e: Emir, ...isler: (() => Promise<unknown>)[]): Promise<void> => {
    const baslayan: Promise<unknown>[] = [];
    await o().sahip.tx(async (db: Db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [e.id]);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      for (const is of isler) {
        baslayan.push(is());
        await kilitteBekleyenler(o().sahip, pid, baslayan.length);
      }
    });
    await Promise.all(baslayan);
  };
  for (const once of ['sayım', 'ret'] as const) test(`K14: aynı işte önce ${once} gelirse de ürün aynıdır`, async () => {
    for (const [baslangic, sayim, sonra, urun] of [['30+10 10?4 10+6', '20+10', null, [6, 0, 4]], ['20+10 10?4 10+6', '30+10', null, [6, 0, 4]], ['30+10 20+10 10?4', '10+6', null, [6, 0, 4]], ['30+7 10?4 10+6', '30+3', '20+10', [6, 0, 4]]] as const) {
      const e = await ac(), isler = [() => yurut(e, sayim), () => yurut(e, '10ret')];
      await yurut(e, baslangic);
      await birlikte(e, ...(once === 'sayım' ? isler : isler.toReversed()));
      assert.deepEqual(sonra === null ? await urunu(e) : await sonuc(e, sonra), urun, `${baslangic}, ${sayim}`);
    }
    await denge();
  });
  test('K14: ham maddesi aynı lottan iki işin ret ve sayımları aynı anda, 20 tur: hepsi biter, her iş kendi reddini alır', async () => {
    for (let tur = 0; tur < 20; tur += 1) {
      const a = await ac(), b = await ac({ ortak: a });
      for (const e of [a, b]) await yurut(e, '30+10 10?4 10+3');
      await Promise.all([a, b].flatMap((e) => ['10ret', '20+7', '10+3', '30+1'].map((olay) => yurut(e, olay))));
      for (const e of [a, b]) assert.deepEqual(await sonuc(e, '20+4 10+1'), [7, 0, 4], `tur ${String(tur)}`);
    }
    await denge();
  });
});
