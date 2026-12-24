import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';

// 5010: kol, fazla verme ve gerçek eksik. Kurulum ve ölçü elle-payi-ortak.test.ts dosyasındadır; K numaraları kabul maddeleridir.
describe('5010 elle verilen malzemenin payı: kol ayrılınca, fazlası verilince ve stok eksikken (gerçek PostgreSQL)', () => {
  const { kanalSec, o, istek, surum, kur, verildi, dagit, kolAyir, uyarilar, sayimYaz, basla, say, stok, pay, denkMi, eksikDer } = ellePayiOrtami('stok_elle_payi_kol');

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    test('K7, K8: kol ayrılır; önce kol ya da önce ana iş; elle verilen yok, bir kısmı, hepsi', async () => {
      for (const elle of ['10', '30', '45']) for (const once of ['kol', 'ana']) {
        const k = await kur();
        await verildi(k, elle);
        await say(k.id, 9);
        const c = await kolAyir(k.id, 2, 5);
        if (once === 'kol') { await say(c, 5); await say(k.id, 4); } else { await say(k.id, 4); await say(c, 5); }
        await say(k.id, 9);
        await denkMi(k);
      }
      // Hammaddede ayrılan kol önce stoktakini alır; stok yetmezse kalanı elle verilenden geçer.
      for (const [elle, gecen] of [['10', 0], ['30', 10]] as const) {
        const k = await kur();
        await verildi(k, elle);
        const c = await kolAyir(k.id, 1, 5);
        assert.equal(await pay(c, k.ham), gecen);
        for (let op = 10; op <= 20; op += 10) { await say(k.id, 4); await say(c, 5); }
        await say(k.id, 9);
        await denkMi(k);
      }
    });

    test('K8, K27: ihtiyacın hepsi ya da fazlası elle verilir, dağıtılır; stok hep aynı kalır', async () => {
      for (const [elle, stokta] of [['45', '45'], ['50', '50']] as const) for (const once of [true, false]) {
        const k = await kur({ stok: stokta });
        await verildi(k, elle);
        if (once) await say(k.id, 9);
        const partiler = await dagit(k.id, [5, 4]);
        for (let op = once ? 20 : 10; op <= 30; op += 10) { await say(partiler[0]!, 5); await say(partiler[1]!, 4); await denkMi(k); }
      }
    });

    test('K9: stokta gerçekten 2 eksik varsa tam 2 eksik görünür', async () => {
      const k = await kur({ stok: '45' });
      await verildi(k, '10');
      await say(k.id, 9);
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - 2 WHERE malzeme_id = $1', [k.ham]);
      await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = miktar - 2 WHERE malzeme_id = $1', [k.ham]);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      await say(a, 5);
      await basla(b); await sayimYaz(b, 2);
      if (kanal === 'ret') await assert.rejects(sayimYaz(b, 1), eksikDer('2 eksik'));
      else { await sayimYaz(b, 1); assert.equal(uyarilar.length, 1); assert.match(uyarilar[0]!, /2 eksik/); uyarilar.splice(0); assert.deepEqual(Object.values(await stok(k.ham)), [-2, 35]); }
    });

    test('K12: kol sayılmadan iptal olur, yarısı sayılmışken birleşir; başlamamış parti ana işe ve kardeşine birleşir', async () => {
      const k = await kur();
      await verildi(k, '10');
      const c = await kolAyir(k.id, 1, 5);
      const c2 = await istek('yonetici', 'POST', `/adimli-emirler/${c}/iptal`, { surum: await surum(c) });
      assert.equal(c2.durum, 200, JSON.stringify(c2.govde));
      assert.equal(await pay(c, k.ham), 0);
      const kalan = (await o().sahip.tek<{ adet: number }>('SELECT adet FROM uretim_emri WHERE id = $1', [k.id]))!.adet;
      await say(k.id, kalan); await say(k.id, kalan); await say(k.id, kalan);
      await denkMi(k, 45 - 10 - Math.max(0, kalan * 5 - 10));

      const m = await kur();
      await verildi(m, '10');
      const [a, b] = await dagit(m.id, [5, 4]) as [number, number];
      const r = await istek('planlama', 'POST', `/adimli-emirler/${a}/birlestir`, { kaynakEmirId: b, surum: await surum(a), kaynakSurum: await surum(b) });
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      assert.equal(await pay(a, m.ham), 10);
      await say(a, 9); await say(a, 9); await say(a, 9);
      await denkMi(m);
    });
  });
});
