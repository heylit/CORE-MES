// 5401: iki dalın parçası birleşir. Ürün, içindeki parçalardan biri karar bekliyorsa bekler; her dalın kararı yalnız kendi parçasından çıkanı çözer.
// Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, emirSayim, kararliSayimiSonuclandir, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { type DalAdimi, type Dizi, ellePayiOrtami } from './elle-payi-ortak.test.ts';

describe('5401 birleşen dallarda önceki adımın kararı (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { kim, kur, o, tx, yonetici } = ellePayiOrtami('stok_gecen_karar_dalli');
  const adimi = async (x: Dizi, op: number): Promise<number> => (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [x.id, op]))!.id;
  const say = async (x: Dizi, op: number, adet: number, kararBekliyor = false): Promise<void> => {
    const isEmriId = await adimi(x, op);
    await tx((db) => operatorTerminaliyle(db, () => emirSayim(db, kim('operator'), x.id, { tur: 'saglam', adet }, kararBekliyor ? { kararBekliyor, isEmriId } : { ilkParca: 'gerekmez', isEmriId })));
  };
  const karar = async (x: Dizi, op: number, ne: 'onay' | 'ret'): Promise<void> => { const isEmriId = await adimi(x, op); await tx((db) => kararliSayimiSonuclandir(db, yonetici(), x.id, ne, isEmriId)); };
  // A dalı parça başına 5, B dalı 2 birim malzemedendir. A'nın 5 parçasından 3'ü, B'ninkinden 2'si kararını bekler; bütün adımlar açıktır.
  const bos = async (...sonrakiler: DalAdimi[]): Promise<Dizi> => {
    const adimlar: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, ...sonrakiler].sort((a, b) => a.op - b.op);
    const x = await kur({ adet: 5, stok: '25', adimlar });
    for (const a of adimlar) { const isEmriId = await adimi(x, a.op); await tx((db) => emirBaslat(db, kim('operator'), x.id, undefined, undefined, isEmriId)); }
    return x;
  };
  const ac = async (...sonrakiler: DalAdimi[]): Promise<Dizi> => {
    const x = await bos(...sonrakiler);
    await say(x, 10, 2);
    await say(x, 10, 3, true);
    await say(x, 30, 3);
    await say(x, 30, 2, true);
    return x;
  };
  // Parça adediyle [serbest, bekleyen, red]: A dalının parçası, B dalınınki, işin ürünü (ara: birleşme adımında duran, bitmemiş ürün).
  const nerede = async (x: Dizi): Promise<Record<'a' | 'b' | 'ara' | 'urun', number[]>> => {
    const l = await o().sahip.sorgu<{ malzeme: number; statulu: boolean; q: string; n: number }>(
      `SELECT malzeme_id::int AS malzeme, statu_id IS NOT NULL AS statulu, kalite_durumu AS q, sum(miktar)::float8 AS n FROM stok_bakiye
        WHERE malzeme_id IN ($1, $2, (SELECT malzeme_no FROM uretim_emri WHERE id = $3)) AND miktar <> 0 GROUP BY 1, 2, 3`, [x.ham, x.ikinci, x.id]);
    const say3 = (birim: number, uyar: (r: (typeof l)[number]) => boolean): number[] => ['serbest', 'karar_bekliyor', 'red'].map((q) => l.reduce((t, r) => (r.q === q && uyar(r) ? t + r.n / birim : t), 0));
    const urun = (r: (typeof l)[number]): boolean => r.malzeme !== x.ham && r.malzeme !== x.ikinci;
    return { a: say3(5, (r) => r.malzeme === x.ham && r.statulu), b: say3(2, (r) => r.malzeme === x.ikinci && r.statulu), ara: say3(1, (r) => urun(r) && r.statulu), urun: say3(1, (r) => urun(r) && !r.statulu) };
  };
  const HIC = [0, 0, 0];

  for (const [ilk, ikinci, ilkinden, ikinciden] of [['ret', 'onay', [0, 2, 3], [2, 0, 3]], ['onay', 'ret', [3, 2, 0], [3, 0, 2]], ['onay', 'onay', [3, 2, 0], [5, 0, 0]]] as const) {
    test(`G40: son adım birleşme; OP 10 ${ilk}, OP 30 ${ikinci}: her karar yalnız kendi dalının parçasından çıkan ürüne işler`, async () => {
      const x = await ac({ op: 50, oncul: [10, 30] });
      await say(x, 50, 5);
      assert.deepEqual(await nerede(x), { a: HIC, b: HIC, ara: HIC, urun: [0, 5, 0] });
      await karar(x, 10, ilk);
      assert.deepEqual((await nerede(x)).urun, ilkinden);
      // Azaltılan ürünün parçaları kendi dalına, bugünkü kararıyla döner; yeniden sayılınca ürün aynı hâldedir.
      await say(x, 50, -5);
      assert.deepEqual(await nerede(x), { a: ilk === 'ret' ? [2, 0, 3] : [5, 0, 0], b: [3, 2, 0], ara: HIC, urun: HIC });
      await say(x, 50, 5);
      assert.deepEqual((await nerede(x)).urun, ilkinden);
      await karar(x, 30, ikinci);
      assert.deepEqual((await nerede(x)).urun, ikinciden);
    });
  }
  // Ürün iki dalın parçası gelmeden sayılmıştır. İki dalın reddi aynı ürünlere düşer: sonra reddedilen parça onları kırmızı bırakır, sağlam ürün kırmızı olmaz.
  for (const [ad, ilk, son] of [['A dalı', 10, 30], ['B dalı', 30, 10]] as const) test(`iki dalda da ret, ürün önce sayılmış, önce ${ad}`, async () => {
    const x = await bos({ op: 50, oncul: [10, 30] });
    await say(x, 50, 4);
    for (const [op, urun] of [[ilk, [2, 0, 2]], [son, [2, 0, 2]]] as const) {
      await say(x, op, 2, true);
      await karar(x, op, 'ret');
      assert.deepEqual((await nerede(x)).urun, urun);
    }
    for (const op of [10, 30]) await say(x, op, 3);
    await say(x, 50, 1);
    assert.deepEqual(await nerede(x), { a: HIC, b: HIC, ara: HIC, urun: [3, 0, 2] });
  });
  test('G40: birleşmeden sonra bir adım daha varsa karar parçayı birleşme adımında da son üründe de bulur', async () => {
    const x = await ac({ op: 20, dal: 'A', oncul: [10] }, { op: 50, oncul: [20, 30] }, { op: 60, oncul: [50] });
    await say(x, 20, 5);
    await say(x, 50, 5);
    await say(x, 60, 3);
    assert.deepEqual(await nerede(x), { a: HIC, b: HIC, ara: [0, 2, 0], urun: [0, 3, 0] });
    await karar(x, 10, 'ret');
    await karar(x, 30, 'onay');
    const { ara, urun } = await nerede(x);
    assert.deepEqual([0, 1, 2].map((i) => ara[i]! + urun[i]!), [2, 0, 3]);
    await say(x, 60, -3);
    assert.deepEqual(await nerede(x), { a: HIC, b: HIC, ara: [2, 0, 3], urun: HIC });
    await say(x, 50, -5);
    assert.deepEqual(await nerede(x), { a: [2, 0, 3], b: [5, 0, 0], ara: HIC, urun: HIC });
  });
  test('dalından bir ürüne iki parça giren işte, yan malzemesi karar bekleyen ürünü dalın onayı serbest bırakmaz; reddi bulur', async () => {
    for (const [ne, sonuc] of [['onay', [0, 5, 0]], ['ret', [0, 1, 4]]] as const) {
      const adimlar: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], carpan: 2, ham: '5' }, { op: 30, dal: 'B', oncul: [], ham: '1' }, { op: 50, oncul: [10, 30], ikinci: '2' }];
      const x = await kur({ adet: 5, stok: '30', adimlar });
      await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'karar_bekliyor' WHERE malzeme_id = $1", [x.ikinci]);
      for (const a of adimlar) { const isEmriId = await adimi(x, a.op); await tx((db) => emirBaslat(db, kim('operator'), x.id, undefined, undefined, isEmriId)); }
      await say(x, 10, 6);
      await say(x, 10, 4, true);
      await say(x, 30, 5);
      await say(x, 50, 5);
      assert.deepEqual((await nerede(x)).urun, [0, 5, 0]);
      await karar(x, 10, ne);
      assert.deepEqual((await nerede(x)).urun, sonuc, ne);
    }
  });
});
