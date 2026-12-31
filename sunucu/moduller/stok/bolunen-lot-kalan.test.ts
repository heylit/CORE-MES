import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';

// 5500: bir partinin eksisi, kardeşinin parçası yoldayken ya da hurda kararıyla sonradan doğar. Parça alınınca, geri dönünce ve karar yazılınca
// kardeşin artan parçasıyla kapanır; iş bitince yalnız ürün kalır.
describe('5500: bölünen işte sonradan kapanan eksi', { timeout: 280_000 }, () => {
  const t = bolunenLotOrtami('stok_bolunen_kalan');
  const karar = async (e: number, adet: number, k: 'kabul' | 'hurda'): Promise<void> => {
    const [h] = await t.hataliylaBitir(e, adet, 1) as [Ayrilan];
    await t.karar(h, k);
  };

  test('kolun yoldaki parçası teslim alınınca ana işin eksisi kapanır', async () => {
    const x = await t.isAc(DUZ, 'terminal');
    await t.say(x, x.id, 10, 9);
    const kol = await t.kolAyir(x, x.id, 2, 6, null);
    const g = await t.gonder(x, 2, [kol], { lotunIsi: kol });
    await karar(kol, 5, 'kabul');
    await t.olcusuzSay(x.id, 20, 3);
    assert.equal((await t.tablo(x))['- OP10'], -2, 'eksi, kolun yoldaki parçası kadardır');
    await g.al();
    const son = await t.tablo(x);
    assert.deepEqual(Object.keys(son).filter((k) => !k.endsWith('OP20')), [], JSON.stringify(son));
    for (const op of [30, 40]) for (const [e, n] of [[x.id, 3], [kol, 6]] as const) await t.olcusuzSay(e, op, n);
    assert.deepEqual(await t.tablo(x), { 'ana ürün': 3, 'kol ürün': 6 });
  });

  test('ana işin hurdası kolun lotunda artan parçadan düşer', async () => {
    const x = await t.isAc(DUZ, 'terminal');
    await t.say(x, x.id, 10, 9);
    const kol = await t.kolAyir(x, x.id, 2, 3, null);
    const g = await t.gonder(x, 3, [kol], { lotunIsi: kol });
    await t.olcusuzSay(kol, 20, 3);
    await g.al();
    await karar(x.id, 5, 'hurda');
    const son = await t.tablo(x);
    assert.deepEqual(Object.keys(son).filter((k) => k.endsWith('OP10')), [], JSON.stringify(son));
    await t.olcusuzSay(kol, 30, 3);
    await t.olcusuzSay(x.id, 30, 5);
    for (const [e, n] of [[kol, 3], [x.id, 5]] as const) await t.say(x, e, 40, n, 8);
    assert.deepEqual(await t.tablo(x), { 'kol ürün': 3, 'ana ürün': 5 });
  });

  test('gönderilen parça geri dönünce öteki istasyonda sayan partinin eksisi kapanır', async () => {
    const x = await t.isAc(ONCULLU, 'terminal');
    await t.say(x, x.id, 10, 9);
    const g = await t.gonder(x, 5, [x.id]);
    const [p1, p2] = await t.dagit(x, x.id, [3, 6]) as [number, number];
    await g.tasi([p1]);
    await karar(p1, 2, 'hurda');
    await t.olcusuzSay(p1, 30, 2);
    await t.olcusuzSay(p2, 20, 6);
    await t.olcusuzSay(p1, 40, 2);
    assert.equal((await t.istek<object>('operator', 'POST', `/stok/teslimler/${String(g.teslim.id)}/iptal-et`, { surum: g.teslim.surum })).durum, 200);
    assert.deepEqual(await t.tablo(x), { 'p2 OP20': 6, 'p1 ürün': 2 });
    for (const op of [30, 40]) await t.say(x, p2, op, 6, 8);
    assert.deepEqual(await t.tablo(x), { 'p1 ürün': 2, 'p2 ürün': 6 });
  });
});
