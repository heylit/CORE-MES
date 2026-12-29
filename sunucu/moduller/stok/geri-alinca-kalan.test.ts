import assert from 'node:assert/strict';
import { before, describe } from 'node:test';
import { bolumunTesti } from './bolum-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// Geri alınan sayımdan sonra işler tam sayılınca malzeme sıfırlanır: ne eksi ne de olmayan parça kalır (5173, 5174).
for (const bolum of ['ilk', 'son'] as const) for (const pay of [0, 1, 2]) describe(`geri alınan sayımdan sonra kalan stok (gerçek PostgreSQL), ${bolum} yarı, ${pay + 1}. bölüm`, { timeout: 180_000 }, () => {
  const test = bolumunTesti(pay, 3);
  const { kanalSec, kur, dagit, verildi, uyarilar, sayimYaz, basla, bitir, say, stok, hatali, karar } = hataliElleOrtami(`stok_geri_alinca_kalan_${bolum}_${pay}`);
  before(() => { kanalSec('terminal'); });
  const dalli = (ham: string, carpan: number): DalAdimi[] => [
    { op: 5, dal: 'B', oncul: [], ikinci: '2' }, { op: 10, dal: 'A', oncul: [], ham, carpan }, { op: 12, dal: 'A', oncul: [10], carpan: 3 }, { op: 30, oncul: [5, 12] }];
  const uclu: DalAdimi[] = [{ op: 10, ham: '5', oncul: [] }, { op: 20, oncul: [10] }, { op: 30, oncul: [20], ikinci: '2' }];
  const sessiz = async (is: () => Promise<void>): Promise<void> => { uyarilar.splice(0); await is(); assert.deepEqual(uyarilar.splice(0), []); };

  if (bolum === 'ilk') {
    test('5174: hurdası geri alınan parti, elle verilen yerine stoktan çektiğini geri verir', async () => {
      const k = await kur({ adet: 4, stok: '20' });
      await verildi(k, '12');
      const [a, b] = await dagit(k.id, [2, 2]) as [number, number];
      await basla(a);
      await sayimYaz(a, 1, 'hurda');
      await sayimYaz(a, 1);
      await sessiz(async () => { await sayimYaz(a, -1, 'hurda'); await bitir(a); await basla(b); await sayimYaz(b, 1); await bitir(b); });
      assert.deepEqual(Object.values(await stok(k.ham)), [8], 'elle verilmeyen iki parçanın yeri');
      for (const op of [20, 30]) for (const id of [a, b]) await say(id, 2, 0, op);
      assert.deepEqual(await stok(k.ham), {});
    });
    test('5174: OP 20\'de fazla hurdalar geri alınınca yerine çekilen eksi de kapanır', async () => {
      const k = await kur({ adimlar: uclu, adet: 3, stok: '25' });
      await verildi(k, '5');
      const [a, b] = await dagit(k.id, [2, 1]) as [number, number];
      for (const [id, n] of [[a, 2], [b, 1]] as const) await say(id, n, 0, 10);
      await basla(a, 20);
      await basla(b, 20);
      await sayimYaz(a, 1, 'hurda');
      await sayimYaz(b, 1, 'hurda');
      await sayimYaz(a, 1, 'hurda');
      await sayimYaz(b, -1, 'hurda');
      await sayimYaz(a, 1);
      await sayimYaz(a, -2, 'hurda');
      assert.deepEqual(Object.values(await stok(k.ham)), [10, 10], 'ham malzeme ve sayılan üç parçanın elle verilmeyen payı');
    });
    test('5174: OP 10\'da hurdadan sonra sağlam azalınca elle verileni hurda kullanır, stoktan çektiği döner', async () => {
      const k = await kur({ adet: 3, stok: '25' });
      await verildi(k, '7');
      const [a, b] = await dagit(k.id, [2, 1]) as [number, number];
      await basla(a);
      await basla(b);
      await sayimYaz(a, 1);
      await sayimYaz(b, 1, 'hurda');
      await sayimYaz(b, -1);
      assert.deepEqual(Object.values(await stok(k.ham)), [5.333, 10], 'üç parça 15 kg ister, 7 kg elle verilmiştir');
    });
  } else {
    for (const ara of [[], [1, -1]]) test(`5174: hurdadan sonra sağlam azalıp hurda da geri alınınca çekilenin hepsi döner${ara.length > 0 ? ', arada yeniden sayılsa da' : ''}`, async () => {
      const k = await kur({ adet: 3, stok: '25' });
      await verildi(k, '3');
      const isler = await dagit(k.id, [1, 1, 1]);
      for (const id of isler) await basla(id);
      const b = isler[1]!;
      await sayimYaz(b, 1, 'hurda');
      await sayimYaz(b, -1);
      assert.deepEqual(Object.values(await stok(k.ham)), [8, 10], 'hurda, sağlamın yerine geçti');
      for (const n of ara) await sayimYaz(b, n);
      await sayimYaz(b, -1, 'hurda');
      assert.deepEqual(Object.values(await stok(k.ham)), [8, 14], '25 kg\'dan yalnız elle verilen 3 kg çıkmıştır');
    });
    test('5174: iki partide sayılmışken hurda geri alınınca ham malzeme eksiye düşmez', async () => {
      const k = await kur({ adet: 4, stok: '20' });
      await verildi(k, '6');
      const [a, b] = await dagit(k.id, [2, 2]) as [number, number];
      await basla(b);
      await sayimYaz(b, 1, 'hurda');
      await sayimYaz(b, 1);
      await basla(a);
      await sayimYaz(a, 1);
      await sessiz(() => sayimYaz(b, -1, 'hurda'));
      assert.deepEqual(Object.values(await stok(k.ham)), [14]);
    });
    test('5174: dallı işte bir partinin fazlası, ötekine kendi payından çoğunu çektirmez', async () => {
      const k = await kur({ adimlar: dalli('6', 3), adet: 4, stok: '24' });
      await verildi(k, '8');
      await say(k.id, 4, 0, 5);
      await say(k.id, 12, 0, 10);
      const [a, b, c] = await dagit(k.id, [2, 1, 1]) as [number, number, number];
      for (const [id, n] of [[a, 6], [b, 3], [c, 3]] as const) await say(id, n, 0, 12);
      await basla(b, 30);
      await sayimYaz(b, 1);
      await sessiz(async () => { await basla(c, 30); await basla(a, 30); await sayimYaz(a, 1); await sayimYaz(b, -1); });
      assert.deepEqual(await stok(k.ham), {});
    });
    test('5174: malzemesinin hepsi elle verilmiş partide sağlam azalınca hurdanın eksisi kapanır', async () => {
      const k = await kur({ adimlar: dalli('2.5', 3), adet: 3, stok: '7.5' });
      await verildi(k, '7.5');
      await say(k.id, 3, 0, 5);
      await say(k.id, 9, 0, 10);
      const [a, b] = await dagit(k.id, [2, 1]) as [number, number];
      await say(a, 6, 0, 12);
      await say(b, 3, 0, 12);
      await basla(a, 30);
      await sayimYaz(a, 1);
      await sayimYaz(a, 1, 'hurda');
      await sessiz(async () => { await sayimYaz(a, -1); await basla(b, 30); });
      assert.deepEqual(await stok(k.ham), {});
    });
    test('5173: karar bekleyen parça varken yazılan fazla sağlam geri alınınca parça iki kez dönmez', async () => {
      const k = await kur({ adimlar: dalli('3', 1), adet: 3, stok: '9' });
      await say(k.id, 3, 0, 5);
      await say(k.id, 3, 0, 10);
      const [a, b, c] = await dagit(k.id, [1, 1, 1]) as [number, number, number];
      await basla(a, 12);
      await sayimYaz(a, 1);
      const h = await hatali(a, 1);
      const once = await stok(k.ham);
      await sayimYaz(a, 1);
      await sayimYaz(a, -1);
      assert.deepEqual(await stok(k.ham), once);
      await karar(h, 'kabul');
      await say(b, 3, 0, 12);
      await say(c, 3, 0, 12);
      // 1 kg'lık üçte birlerin yuvarlaması birkaç gram olarak önceki hâlde kalır; toplam tamdır.
      assert.equal(Math.round(Object.values(await stok(k.ham)).reduce((x, y) => x + y, 0) * 1000), 9000);
    });
  }
});
