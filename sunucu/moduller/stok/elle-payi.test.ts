import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';

// 5010: iş bölününce. Kurulum ve ölçü elle-payi-ortak.test.ts dosyasındadır; K numaraları kabul maddeleridir.
describe('5010 elle verilen malzemenin payı: iş bölününce (gerçek PostgreSQL)', () => {
  const { kanalSec, kur, verildi, dagit, sayimYaz, basla, bitir, say, stok, pay, denkMi } = ellePayiOrtami('stok_elle_payi');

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

    test('K10, K11: partide hurda sağlamdan önce, sonra ve son parçada; azaltma, hurdanın ve bitişin geri alınması aynı yere döner', async () => {
      const k = await kur();
      await verildi(k, '10');
      await say(k.id, 9);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      await basla(a); await sayimYaz(a, 1, 'hurda'); await sayimYaz(a, 3);
      const dolu = [await stok(k.ham), await pay(a, k.ham)];
      assert.equal(dolu[1], 5.556);
      const hurdadanOnce = Object.values(await stok(k.ham)).reduce((x, y) => x + y, 0);
      await sayimYaz(a, -1, 'hurda');
      assert.deepEqual([Object.values(await stok(k.ham)).reduce((x, y) => x + y, 0) - hurdadanOnce, await pay(a, k.ham)], [5, 5.556], 'parça stoğa döner, elle verilenin payı ikinci kez dönmez');
      await sayimYaz(a, -2);
      assert.equal(await pay(a, k.ham), 0, 'kullanılmayan pay üstte durur');
      await sayimYaz(a, 1, 'hurda'); await sayimYaz(a, 2);
      assert.deepEqual([await stok(k.ham), await pay(a, k.ham)], dolu, 'aynı sırayla yeniden sayılınca aynı yer');
      // Sıra değişince stoktan önce sağlam alır, elle verileni hurda kullanır: geri alınıp sayılan iş, baştan o sırayla sayılanla aynıdır.
      await sayimYaz(a, -1, 'hurda'); await sayimYaz(a, -2);
      await sayimYaz(a, 2); await sayimYaz(a, 1, 'hurda');
      const y = await kur();
      await verildi(y, '10');
      await say(y.id, 9);
      const [ya] = await dagit(y.id, [5, 4]) as [number, number];
      await basla(ya); await sayimYaz(ya, 3); await sayimYaz(ya, 1, 'hurda');
      assert.deepEqual([Object.values(await stok(k.ham)), await pay(a, k.ham)], [Object.values(await stok(y.ham)), await pay(ya, y.ham)]);
      await bitir(a);
      await basla(b); await sayimYaz(b, 2); await sayimYaz(b, 1, 'hurda'); await bitir(b);
      await say(a, 4); await say(b, 3);
      await denkMi(k);
    });
  });
});
