import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';

// 5010: birim ve ikinci malzeme. Kurulum ve ölçü elle-payi-ortak.test.ts dosyasındadır; K numaraları kabul maddeleridir.
describe('5010 elle verilen malzemenin payı: birim ve ikinci malzeme (gerçek PostgreSQL)', () => {
  const { kanalSec, o, kur, verildi, dagit, kolAyir, say, pay, denkMi } = ellePayiOrtami('stok_elle_payi_birim');

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    test('K14: küsuratlı kg ve adet birimi; payların toplamı tamdır', async () => {
      for (const once of [true, false]) {
        const k = await kur({ birAdet: '0.333', stok: '2.997' });
        await verildi(k, '1');
        if (once) await say(k.id, 9);
        const partiler = await dagit(k.id, [4, 4, 1]);
        for (let op = once ? 20 : 10; op <= 30; op += 10) for (const [i, n] of [4, 4, 1].entries()) await say(partiler[i]!, n);
        await denkMi(k);

        const a = await kur({ birim: 'adet' });
        await verildi(a, '10');
        if (once) await say(a.id, 9);
        const [p, r] = await dagit(a.id, [5, 4]) as [number, number];
        for (let op = once ? 20 : 10; op <= 30; op += 10) { await say(p, 5); await say(r, 4); if (op === 20) assert.deepEqual([await pay(p, a.ham), await pay(r, a.ham)], [6, 4]); }
        await denkMi(a);
      }
      // Üç eşit partide bölünmeyen adet: ayrılan, partinin stoktan beklediğiyle aynı bölünür; önce sayılan parti ötekine ayrılmışa takılmaz.
      const u = await kur({ birim: 'adet' });
      await verildi(u, '10');
      await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 35)', [u.ham, u.id]);
      const uc = await dagit(u.id, [3, 3, 3]);
      assert.deepEqual([await pay(uc[0]!, u.ham), await pay(uc[1]!, u.ham), await pay(uc[2]!, u.ham)], [4, 3, 3]);
      assert.deepEqual((await o().sahip.sorgu<{ m: number }>('SELECT miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 ORDER BY uretim_emri_id', [u.ham])).map((x) => x.m), [11, 12, 12]);
      for (const e of uc) for (let op = 10; op <= 30; op += 10) await say(e, 3);
      await denkMi(u);
    });

    test('K16: ikinci malzeme elle verilir; yalnız onun payı geçer', async () => {
      for (const ikinciOp of [10, 20, 30]) for (const kolu of [false, true]) {
        const k = await kur({ ikinciOp });
        await verildi(k, '7', k.id, k.ikinci);
        if (ikinciOp > 10) await say(k.id, 9);
        if (kolu && ikinciOp === 20) { const c = await kolAyir(k.id, 2, 5); await say(k.id, 4); await say(c, 5); await say(k.id, 9); }
        else { const [a, b] = await dagit(k.id, [5, 4]) as [number, number]; for (let op = ikinciOp > 10 ? 20 : 10; op <= 30; op += 10) { await say(a, 5); await say(b, 4); } }
        await denkMi(k); await denkMi(k, 0, k.ikinci);
      }
    });
  });
});
