import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { DalAdimi, Dizi } from './elle-payi-ortak.test.ts';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';
import { adimGelenYollari, adimStatusu } from './servis/adim-plani.ts';

// 5348: karar bekleyen hatalının girdisi beklenen hâlinde yoksa parçanın geldiği yolda geriye aranır; yol dalın dışına ve ileri adıma çıkmaz.
const DALLI: DalAdimi[] = [
  { op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 25, dal: 'A', oncul: [20] }, { op: 30, dal: 'B', oncul: [], ikinci: '2' },
  { op: 50, oncul: [25, 30] }, { op: 60, oncul: [50] }, { op: 70, oncul: [60] },
];

describe('5348 adıma gelen parçanın yolu (gerçek PostgreSQL)', () => {
  const t = ellePayiOrtami('stok_gelen_yolu');
  const urunNo = async (x: Dizi) => (await t.o().sahip.tek<{ no: number }>('SELECT malzeme_no::int AS no FROM uretim_emri WHERE id = $1', [x.id]))!.no;
  const statuler = async (x: Dizi, ...oplar: number[]): Promise<(number | null)[]> => {
    const malzemeNo = await urunNo(x);
    const liste: (number | null)[] = [];
    for (const opNo of oplar) liste.push(await t.tx((db) => adimStatusu!(db, { malzemeNo, opNo, uretimEmriId: x.id })));
    assert.equal(new Set(liste).size, oplar.length, 'her adımın hâli ayrı');
    return liste;
  };
  const yollar = async (x: Dizi, op: number, saltOkunur = false) => {
    const { id } = (await t.o().sahip.tek<{ id: number }>('SELECT id::int FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [x.id, op]))!;
    const liste = await t.tx(async (db) => { if (saltOkunur) await db.sorgu('SET TRANSACTION READ ONLY'); return adimGelenYollari(db, x.id, id, 3); });
    return liste.map((y) => [y.malzemeId, Number(y.miktar), y.haller]);
  };

  test('düz rotada yol en yakın adımdan hammaddeye iner; öncül listesi olan ve olmayan emirde aynıdır', async () => {
    for (const adimlar of [undefined, [{ op: 10, oncul: [], ham: '5' }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }]]) {
      const x = await t.kur({ ...(adimlar === undefined ? {} : { adimlar }) });
      const [s10, s20] = await statuler(x, 10, 20);
      assert.deepEqual(await yollar(x, 10), []);
      assert.deepEqual(await yollar(x, 20), [[x.ham, 15000, [s10, null]]]);
      assert.deepEqual(await yollar(x, 30), [[x.ham, 15000, [s20, s10, null]]]);
    }
  });

  test('dallı rotada yol kendi dalında kalır; birleşmenin ardındaki parça birleşmenin gerisinde aranmaz', async () => {
    const x = await t.kur({ adimlar: DALLI });
    const urun = await urunNo(x);
    const [s10, s20, s25, s30, s50, s60] = await statuler(x, 10, 20, 25, 30, 50, 60);
    assert.deepEqual(await yollar(x, 25), [[x.ham, 15000, [s20, s10, null]]]);
    assert.deepEqual(await yollar(x, 30), []);
    assert.deepEqual(await yollar(x, 50), [[x.ham, 15000, [s25, s20, s10, null]], [x.ikinci, 6000, [s30, null]]]);
    assert.deepEqual(await yollar(x, 70), [[urun, 3000, [s60, s50]]]);
  });

  test('statüsü henüz açılmamış adım yolda yoktur, hammadde kalır', async () => {
    const x = await t.kur({ statusuz: true });
    assert.deepEqual(await yollar(x, 30, true), [[x.ham, 15000, [null]]]);
  });
});
