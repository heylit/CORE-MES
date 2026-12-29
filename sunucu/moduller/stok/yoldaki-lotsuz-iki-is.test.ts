import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { lotsuz, yoldakiLotsuzOrtami } from './yoldaki-lotsuz-ortak.test.ts';

// 5491: iki işin lotsuz parçası frezede aynı satırdadır. B parçası gelmeden fazla sayıp eksiye düşmüştür, A'nın parçası depoya yoldadır; satırda
// A'ya görünen kalmaz. Başka kayıt araya girmediği için sayım yazılır, "başka kayıtla düştü" demez. Veriler uydurmadır.
describe('stok: aynı satırda başka işin eksisi varken parçası yoldaki iş sayılır (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = yoldakiLotsuzOrtami('stok_yoldaki_iki_is');
  const { al, alindi, basla, bitir, denge, emirAc, gonder, makineEkle, o, op10, say, sonuc, yer, yeniFreze, yola } = t;
  const kur = async (): Promise<Emir> => {
    const e = await emirAc(8, { hamYeri: yer.depo });
    await op10(e, 8);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 20', [e.id, await makineEkle(yer.freze.id)]);
    return e;
  };
  const gelir = async (e: Emir, n: number): Promise<void> => { await alindi(await gonder(e, n, lotsuz), n); };
  for (const yolda of [6, 3]) for (const ilk of [7, 2, 1]) for (const hurda of [false, true]) {
    test(`A'nın 7 parçasının ${String(yolda)}'i yolda, ${ilk === 7 ? 'hepsi birden' : `önce ${String(ilk)}`} ${hurda ? 'hurda' : 'sağlam'} sayılır; hepsi gelince iz kalmaz`, async () => {
      await yeniFreze();
      const [a, b] = [await kur(), await kur()];
      await gelir(b, 1);
      await basla(b.id); await say(b.id, 6);
      await gelir(a, 7);
      await say(b.id, 1);
      const l = await yola(a, yolda);
      await basla(a.id); await say(a.id, ilk, hurda ? 'hurda' : 'saglam');
      if (ilk < 7) await say(a.id, 7 - ilk);
      const cevrilen = 14 - (hurda ? ilk : 0);
      assert.deepEqual((await sonuc()).freze, [[10, -6], [20, cevrilen]]);
      assert.equal((await al(l, yolda)).durum, 200);
      assert.deepEqual(await sonuc(), { freze: [[10, -6], [20, cevrilen]], hedef: [] });
      await gelir(a, 1); await gelir(b, 7);
      await say(a.id, 1); await say(b.id, 1);
      for (const e of [a, b]) await bitir(e.id);
      assert.deepEqual(await sonuc(), { freze: [[20, cevrilen + 2]], hedef: [] });
      await denge();
    });
  }
  // Stok satırları tutulurken iki iş kilitte buluşur; sonra ikisi de koşar.
  const birlikte = async (isler: (() => Promise<unknown>)[]): Promise<PromiseSettledResult<unknown>[]> => {
    let sonuclar: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [yer.hm]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      sonuclar = Promise.allSettled(isler.map((x) => x()));
      await kilitteBekleyenler(o().sahip, pid, 1);
    });
    return sonuclar!;
  };
  for (const oteki of ['B sayar', 'A kalanı yola çıkarır'] as const) test(`A sayarken aynı anda ${oteki}: ret çıkarsa yeniden sayılır, hepsi gelince iz kalmaz`, async () => {
    for (const ters of [false, true]) {
      await yeniFreze();
      const [a, b] = [await kur(), await kur()];
      await gelir(b, 1);
      await basla(b.id); await say(b.id, 6);
      await gelir(a, 7);
      const yoldakiler = [{ t: await yola(a, 3), n: 3 }];
      await basla(a.id);
      const isler = [() => say(a.id, 4), oteki === 'B sayar' ? () => say(b.id, 1) : async () => { yoldakiler.push({ t: await yola(a, 4), n: 4 }); }];
      const [sayim, diger] = ters ? (await birlikte(isler.reverse())).reverse() : await birlikte(isler);
      if (sayim!.status === 'rejected') { assert.match(String(sayim!.reason), /başka kayıtla düştü/); await say(a.id, 4); }
      if (oteki === 'B sayar') assert.equal(diger!.status, 'fulfilled', JSON.stringify(diger));
      for (const y of yoldakiler) assert.equal((await al(y.t, y.n)).durum, 200);
      await denge();
      for (const x of (await sonuc()).hedef) await alindi(await gonder(a, x[1], { ...lotsuz, kaynak: { konumId: yer.depo.konum }, hedef: { istasyonId: yer.freze.id } }), x[1]);
      await gelir(a, 1); await gelir(b, 7);
      await say(a.id, 4); await say(b.id, oteki === 'B sayar' ? 1 : 2);
      for (const e of [a, b]) await bitir(e.id);
      assert.deepEqual(await sonuc(), { freze: [[20, 16]], hedef: [] });
      await denge();
    }
  });
});
