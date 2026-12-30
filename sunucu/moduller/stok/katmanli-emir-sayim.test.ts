import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { katmanliOrtam } from './katmanli-emir-ortak.test.ts';

// 5666: siparişten açılan çok katmanlı emrin sayımı, tek parça ve teslim takvimine bölünmüş; lot akışı açık (canlıdaki gibi) ve kapalı.
for (const lotlu of [true, false]) describe(`çok katmanlı emir, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
  const t = katmanliOrtam(`stok_katman_${lotlu ? 'a' : 'k'}`, lotlu);
  const { katmanKur: kur, takvimeDagit, ver, koy, hal, eksi } = t;
  const yap = async (e: number, adet: number): Promise<void> => {
    for (const [op, c] of [[1010, 1], [1020, 1], [2010, 2], [2020, 2], [10, 1], [20, 1]] as const) await t.say(e, adet * c, 0, op);
  };
  test('tek emir: bütün adımlar sayılır, ürün girer, eksi yok', async () => {
    const k = await kur(); await ver(k, k.id, 9); await yap(k.id, 9);
    const h = await hal(k); 
    assert.deepEqual([h.alt1, h.alt2, h.ham1, h.ham2, await eksi(k)], [[], [], [], [], 0]); assert.equal(h.urun.length, 1);
  });
  test('iki parti 3 + 6: sırayla biter', async () => {
    const k = await kur(); const [a, b] = await takvimeDagit(k, [3, 6]);
    await ver(k, a, 3); if (lotlu) await ver(k, b, 6); else await t.o().sahip.sorgu('UPDATE stok_bakiye SET miktar = CASE malzeme_id WHEN $1 THEN 9 ELSE 18 END WHERE malzeme_id = ANY($2)', [k.ham[0], k.ham]);
    await yap(a, 3); const ara = await hal(k); await yap(b, 6);
    const h = await hal(k); 
    assert.deepEqual([h.alt1, h.alt2, h.ham1, h.ham2, await eksi(k)], [[], [], [], [], 0]);
  });
  test('iki parti iç içe: alt parçalar önce ikisinde de, sonra montaj', async () => {
    const k = await kur(); const [a, b] = await takvimeDagit(k, [3, 6]);
    await ver(k, a, 3); if (lotlu) await ver(k, b, 6); else await t.o().sahip.sorgu('UPDATE stok_bakiye SET miktar = CASE malzeme_id WHEN $1 THEN 9 ELSE 18 END WHERE malzeme_id = ANY($2)', [k.ham[0], k.ham]);
    for (const [op, c] of [[1010, 1], [1020, 1], [2010, 2], [2020, 2]] as const) for (const [e, q] of [[b, 6], [a, 3]] as const) await t.say(e, q * c, 0, op);
    const once = await hal(k);
    await t.say(a, 3, 0, 10); const sonra = await hal(k);
    for (const [e, op, q] of [[b, 10, 6], [b, 20, 6], [a, 20, 3]] as const) await t.say(e, q, 0, op);
    const h = await hal(k); 
    assert.deepEqual([h.alt1, h.alt2, h.ham1, h.ham2, await eksi(k)], [[], [], [], [], 0]);
  });
  test('alt parçada hurda: 9 lukta ALT2 den 2 hurda, montaj 8', async () => {
    const k = await kur(); await ver(k, k.id, 9);
    await t.say(k.id, 9, 0, 1010); await t.say(k.id, 9, 0, 1020); await t.say(k.id, 16, 2, 2010); await t.say(k.id, 16, 0, 2020); await t.say(k.id, 8, 0, 10); await t.say(k.id, 8, 0, 20);
    const h = await hal(k); 
    assert.equal(await eksi(k), 0); assert.deepEqual([h.ham1, h.ham2, h.alt2], [[], [], []]);
  });
  test('montaj sayımı geri alınınca alt parçalar geri gelir', async () => {
    const k = await kur(); await ver(k, k.id, 9);
    for (const [op, q] of [[1010, 9], [1020, 9], [2010, 18], [2020, 18]] as const) await t.say(k.id, q, 0, op);
    const once = await hal(k); await t.basla(k.id, 10); await t.sayimYaz(k.id, 4); await t.sayimYaz(k.id, -5);
    const h = await hal(k); 
    assert.deepEqual(h, once);
  });
  {
    const tur = lotlu ? 'mamul' : 'yarimamul';
    test(`${tur}: ALT1 stoktan, ALT2 emirde; iki parti 3 + 6 iç içe`, async () => {
      const k = await kur(9, true, tur); const [a, b] = await takvimeDagit(k, [3, 6]);
      if (lotlu) { for (const [e, q] of [[a, 3], [b, 6]] as const) { await koy(k, e, k.ham[1], q * 2); await koy(k, e, k.alt[0], q); } }
      else { await koy(k, a, k.ham[1], 18); await koy(k, a, k.alt[0], 9); }
      const bas = await hal(k);
      for (const op of [2010, 2020]) for (const [e, q] of [[b, 6], [a, 3]] as const) await t.say(e, q * 2, 0, op);
      const once = await hal(k);
      for (const [e, op, q] of [[a, 10, 3], [b, 10, 6], [b, 20, 6], [a, 20, 3]] as const) await t.say(e, q, 0, op);
      const h = await hal(k); 
      assert.deepEqual([h.alt1, h.alt2, h.ham2, await eksi(k)], [[], [], [], 0]);
    });
    test(`${tur}: ALT1 stoktan verildi, montaj sayımı geri alınır`, async () => {
      const k = await kur(9, true, tur); await koy(k, k.id, k.ham[1], 18); await koy(k, k.id, k.alt[0], 9);
      for (const op of [2010, 2020]) await t.say(k.id, 18, 0, op);
      const once = await hal(k); await t.basla(k.id, 10); await t.sayimYaz(k.id, 4); await t.sayimYaz(k.id, -5);
      const h = await hal(k); 
      assert.deepEqual(h, once);
    });
    test(`${tur}: iki alt parça da emirde, montajda hurda; ikinci parti etkilenmez`, async () => {
      const k = await kur(9, false, tur); const [a, b] = await takvimeDagit(k, [3, 6]);
      if (lotlu) { await ver(k, a, 3); await ver(k, b, 6); } else { await koy(k, a, k.ham[0], 9); await koy(k, a, k.ham[1], 18); }
      for (const [op, c] of [[1010, 1], [1020, 1], [2010, 2], [2020, 2]] as const) for (const [e, q] of [[b, 6], [a, 3]] as const) await t.say(e, q * c, 0, op);
      await t.say(a, 2, 1, 10); await t.say(a, 2, 0, 20); const ara = await hal(k); await t.say(b, 6, 0, 10); await t.say(b, 6, 0, 20);
      const h = await hal(k); 
      assert.deepEqual([h.alt1, h.alt2, await eksi(k)], [[], [], 0]);
    });
  }
});
