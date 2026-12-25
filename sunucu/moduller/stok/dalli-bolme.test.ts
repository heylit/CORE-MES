import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';
import type { DalAdimi, Dizi } from './elle-payi-ortak.test.ts';

// 5019: dallı rotada bölünen işin birleşme adımı üst işte yapılmış dalların parçasını düşer. Kurulum elle-payi-ortak.test.ts dosyasındadır; K, A ve H
// numaraları kabul maddeleridir. Ölçü: bütün parçalar sayılınca iki malzemenin stoğu ve ayrılanı sıfır, eksi satır ve uyarı yok.
const IKI_DAL: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [10, 20] }];

describe('5019 dallı rotada bölünen iş (gerçek PostgreSQL)', () => {
  const { kanalSec, o, istek, surum, kur, dagit, kolAyir, uyarilar, sayimYaz, basla, bitir, say, stok, denkMi } = ellePayiOrtami('stok_dalli_bolme');
  const bitti = async (k: Dizi): Promise<void> => { await denkMi(k); await denkMi(k, 0, k.ikinci); };
  const cikan = async (k: Dizi): Promise<[string, number][]> => (await o().sahip.sorgu<{ mlz: string; m: number }>(
    `SELECT CASE malzeme_id WHEN $1 THEN 'ham' ELSE 'ikinci' END AS mlz, sum(miktar)::float8 AS m FROM stok_hareketi
      WHERE malzeme_id = ANY($2::int[]) AND tur = 'cikis' GROUP BY 1 ORDER BY 1`, [k.ham, [k.ham, k.ikinci]])).map((x) => [x.mlz, x.m]);

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    for (const once of [[], [10], [10, 20]]) test(`K1, K2: ${once.length === 0 ? 'hiç sayılmadan' : `OP ${once.join(' ve ')} sayılmış`}, sonra dağıtılır`, async () => {
      const k = await kur({ adimlar: IKI_DAL });
      for (const op of once) await say(k.id, 9, 0, op);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      for (const op of [10, 20, 30].filter((x) => !once.includes(x))) { await say(b, 4, 0, op); await say(a, 5, 0, op); }
      await bitti(k);
    });

    test('H1: yalnız ikinci dal sayılmışken dağıtma bugünkü nedenle reddedilir; ilk dal da sayılınca dağıtılır', async () => {
      const k = await kur({ adimlar: IKI_DAL });
      await say(k.id, 9, 0, 20);
      const c = await istek<{ mesaj?: string }>('planlama', 'POST', `/adimli-emirler/${k.id}/partilere-dagit`, { surum: await surum(k.id), partiler: [{ adet: 5 }, { adet: 4 }] });
      assert.equal(c.durum, 409); assert.match(c.govde.mesaj!, /sonraki adımlar başlamamış/);
      await say(k.id, 9, 0, 10);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      await say(a, 5); await say(b, 4);
      await bitti(k);
    });

    test('K13: parti yalnız kendi payını düşer; kardeşin parçası üst işin adına ayrılmış kalır, parti bitince ayrılan biter', async () => {
      const k = await kur({ adimlar: IKI_DAL });
      await say(k.id, 9); await say(k.id, 9);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      await say(a, 5);
      await denkMi(k, 20); await denkMi(k, 8, k.ikinci);
      const ayrilan = await o().sahip.sorgu<{ m: number }>('SELECT sum(miktar)::float8 AS m FROM stok_rezerve WHERE malzeme_id = ANY($1::int[]) GROUP BY malzeme_id ORDER BY malzeme_id', [[k.ham, k.ikinci]]);
      assert.deepEqual(ayrilan, [{ m: 20 }, { m: 8 }]);
      await say(b, 4);
      await bitti(k);
    });

    test('K13, A2: dal parçası stoktan silinmişse sayım durmaz, eksi yazılmaz; uyarı ne kadarının düşülmediğini söyler', async () => {
      const k = await kur({ adimlar: IKI_DAL });
      await say(k.id, 9); await say(k.id, 9);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      await say(b, 4);
      // OP 10 parçasının 5 kg'si başka yerde kullanılmış.
      await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = 20 WHERE malzeme_id = $1', [k.ham]);
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 20 WHERE malzeme_id = $1 AND miktar > 0', [k.ham]);
      await say(a, 5);
      assert.ok(uyarilar.length > 0);
      for (const u of uyarilar.splice(0)) assert.match(u, /OP 10 parçasının 5 kg/);
      await bitti(k);
    });

    test('K4: dalın içinde iki adım; ilki üst işte sayılmış, ikincisi partide çevrilir', async () => {
      for (const ikinci of [undefined, '2']) {
        const k = await kur({ adimlar: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 15, dal: 'A', oncul: [10], ...(ikinci === undefined ? {} : { ikinci }) }, { op: 20, dal: 'B', oncul: [], ...(ikinci === undefined ? { ikinci: '2' } : {}) }, { op: 30, oncul: [15, 20] }] });
        await say(k.id, 9);
        const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
        for (const op of [15, 20, 30]) { await say(a, 5, 0, op); await say(b, 4, 0, op); }
        await bitti(k);
      }
    });

    test('K4: partinin kendi saydığı OP 15 parçası sonradan stoktan alınmışsa birleşme bugünkü kuralla durur (terminalde eksiye düşer)', async () => {
      const k = await kur({ adimlar: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 15, dal: 'A', oncul: [10] }, { op: 20, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [15, 20] }] });
      await say(k.id, 9);
      const [a] = await dagit(k.id, [5, 4]) as [number, number];
      await say(a, 5, 0, 15); await say(a, 5, 0, 20);
      // Beş parçadan ikisi kalmıştır.
      const hal15 = Number(Object.keys(await stok(k.ham)).at(-1));
      await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = 10 WHERE malzeme_id = $1 AND statu_id = $2', [k.ham, hal15]);
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 10 WHERE malzeme_id = $1 AND statu_id = $2', [k.ham, hal15]);
      await basla(a, 30);
      const sayim = sayimYaz(a, 4);
      if (kanal === 'ret') await assert.rejects(sayim, /15 eksik/);
      else { await sayim; assert.equal((await stok(k.ham))[String(hal15)], -15); }
      uyarilar.splice(0);
    });

    test('K5: üç dal; ikisi sayılmış', async () => {
      const k = await kur({ stok: '54', adimlar: [...IKI_DAL.slice(0, 2), { op: 25, dal: 'C', oncul: [], ham: '1' }, { op: 30, oncul: [10, 20, 25] }] });
      await say(k.id, 9); await say(k.id, 9);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      for (const op of [25, 30]) { await say(a, 5, 0, op); await say(b, 4, 0, op); }
      await bitti(k);
    });

    test('K6: bir mamule iki parça işleyen dal; düşen miktar bölünmemiş işle aynıdır', async () => {
      const adimlar: DalAdimi[] = [{ ...IKI_DAL[0]!, carpan: 2 }, ...IKI_DAL.slice(1)];
      const tek = await kur({ stok: '90', adimlar });
      await say(tek.id, 18, 0, 10); await say(tek.id, 9, 0, 20); await say(tek.id, 9);
      const beklenen = [await stok(tek.ham), await stok(tek.ikinci)];
      const k = await kur({ stok: '90', adimlar });
      await say(k.id, 18, 0, 10); await say(k.id, 9, 0, 20);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      await say(a, 5); await say(b, 4);
      assert.deepEqual([await stok(k.ham), await stok(k.ikinci)].map((x) => Object.values(x)), beklenen.map((x) => Object.values(x)));
      assert.deepEqual(uyarilar.splice(0), []);
    });

    test('K8: partinin partisi; ilk dal ana işte, ikinci dal partide sayılmışken yeniden dağıtılır', async () => {
      const k = await kur({ adimlar: IKI_DAL });
      await say(k.id, 9);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      await say(a, 5); await say(b, 4);
      const [a1, a2] = await dagit(a, [3, 2]) as [number, number];
      await say(a1, 3); await say(b, 4); await say(a2, 2);
      await bitti(k);
    });

    test('K9: OP 30 adımında birleşen kol ayrılınca sonuç değişmez', async () => {
      const k = await kur({ adimlar: IKI_DAL });
      await say(k.id, 9);
      const kol = await kolAyir(k.id, 2, 4);
      await say(kol, 4); await say(k.id, 5); await say(k.id, 9);
      await bitti(k);
    });
  });

  test('K9, K19: hiç sayılmadan dağıtılan dallı iş bölünmemiş işle aynı miktarı düşer', async () => {
    kanalSec('ret');
    const tek = await kur({ adimlar: IKI_DAL });
    for (let i = 0; i < 3; i += 1) await say(tek.id, 9);
    await bitti(tek);
    const k = await kur({ adimlar: IKI_DAL });
    const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
    for (let i = 0; i < 3; i += 1) { await say(a, 5); await say(b, 4); }
    assert.deepEqual([await cikan(k), await cikan(tek)], [[['ham', 45], ['ikinci', 18]], [['ham', 45], ['ikinci', 18]]]);
    await bitti(k);
  });

  // Dağıtma sayılanı ana işte bırakır: ana iş kendi beşini, partiler kalan dördü bitirir.
  test('K3, H4: ilk dal kısmen sayılmışken dağıtılır; ana iş saydığını, partiler kalanını bitirir', async () => {
    const k = await kur({ adimlar: IKI_DAL });
    await basla(k.id); await sayimYaz(k.id, 4);
    const [a, b] = await dagit(k.id, [2, 2]) as [number, number];
    await bitir(k.id);
    for (let i = 0; i < 3; i += 1) { await say(a, 2); await say(b, 2); }
    await say(k.id, 5); await say(k.id, 5);
    await bitti(k);
  });
});
