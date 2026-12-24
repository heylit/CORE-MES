import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';

// 5010: iş bölününce ve kol ayrılınca. Kurulum ve ölçü elle-payi-ortak.test.ts dosyasındadır; K numaraları kabul maddeleridir.
describe('5010 elle verilen malzemenin payı: iş bölününce ve kol ayrılınca (gerçek PostgreSQL)', () => {
  const { kanalSec, o, istek, surum, kur, verildi, dagit, kolAyir, uyarilar, sayimYaz, basla, bitir, say, stok, pay, denkMi, eksikDer } = ellePayiOrtami('stok_elle_payi');

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    test('K1, K2: ilk adımdan sonra dağıtılır; iki parti hangi sırayla ve kaçar kaçar sayılırsa sayılsın biter', async () => {
      for (const sira of ['sirayla', 'ters', 'donusumlu'] as const) {
        const k = await kur();
        await verildi(k, '10');
        await say(k.id, 9);
        const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
        for (let op = 20; op <= 30; op += 10) {
          if (sira === 'sirayla') { await say(a, 5); await say(b, 4); }
          else if (sira === 'ters') { await say(b, 4); await say(a, 5); }
          else {
            await basla(a); await basla(b);
            for (let i = 0; i < 3; i += 1) { await sayimYaz(a, 1); await sayimYaz(b, 1); }
            await sayimYaz(a, 1); await bitir(a); await bitir(b);
          }
          if (op === 20) assert.deepEqual([await pay(a, k.ham), await pay(b, k.ham)], [5.556, 4.444], sira);
        }
        await denkMi(k);
      }
    });

    test('K3: ilk adım başlamadan verilir ve dağıtılır; pay bölmede geçer', async () => {
      const k = await kur();
      await verildi(k, '10');
      const partiler = await dagit(k.id, [5, 4]);
      assert.deepEqual([await pay(partiler[0]!, k.ham), await pay(partiler[1]!, k.ham), await pay(k.id, k.ham)], [5.556, 4.444, -10]);
      for (let op = 10; op <= 30; op += 10) { await say(partiler[0]!, 5); await say(partiler[1]!, 4); }
      await denkMi(k);
    });

    test('K6: ikinci adımın 3 adedi sayılmışken dağıtılır; ana iş saydığını, partiler kalanını bitirir', async () => {
      const k = await kur();
      await verildi(k, '10');
      await say(k.id, 9);
      await basla(k.id); await sayimYaz(k.id, 2);
      const [a, b] = await dagit(k.id, [4, 2]) as [number, number];
      // Ana işin sayımı azalır ve yeniden yapılır: partilerin payı değişmez.
      await sayimYaz(k.id, -1); await sayimYaz(k.id, 1);
      await say(a, 4); await say(b, 2);
      assert.deepEqual([await pay(a, k.ham), await pay(b, k.ham)], [6.667, 3.333]);
      await bitir(k.id);
      await say(k.id, 3); await say(a, 4); await say(b, 2);
      await denkMi(k);
    });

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

    test('K10, K11: partide hurda sağlamdan önce, sonra ve son parçada; azaltma, hurdanın ve bitişin geri alınması aynı yere döner', async () => {
      const k = await kur();
      await verildi(k, '10');
      await say(k.id, 9);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      await basla(a); await sayimYaz(a, 1, 'hurda'); await sayimYaz(a, 3);
      const dolu = [await stok(k.ham), await pay(a, k.ham)];
      assert.equal(dolu[1], 5.556);
      await sayimYaz(a, -1, 'hurda'); await sayimYaz(a, -2);
      assert.equal(await pay(a, k.ham), 0, 'kullanılmayan pay üstte durur');
      await sayimYaz(a, 2); await sayimYaz(a, 1, 'hurda');
      assert.deepEqual([await stok(k.ham), await pay(a, k.ham)], dolu);
      await bitir(a);
      await basla(b); await sayimYaz(b, 2); await sayimYaz(b, 1, 'hurda'); await bitir(b);
      await say(a, 4); await say(b, 3);
      await denkMi(k);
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
