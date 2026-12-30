import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { KARARLAR } from './bolunen-karar-ortak.test.ts';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';
import { DUZ } from './gec-karar-ortak.test.ts';

describe('5500: iki kez bölünen işte ve ana işte karar bekleyen parça', { timeout: 280_000 }, () => {
  const t = bolunenLotOrtami('stok_bolunen_karar_ana');
  type X = Awaited<ReturnType<typeof t.isAc>>;
  const urun = (n: number) => (k: Record<string, number>): number => Object.entries(k).filter(([ad]) => ad.includes('ürün')).reduce((a, [, m]) => a + m, 0) - n;

  // İki kez bölünen iş (5516): malzemesi ya da sayımı ana işte olan partinin partisi.
  for (const kanal of ['ret', 'terminal'] as const) for (const k of KARARLAR) test(`iki kez bölünen iş, ${kanal === 'ret' ? 'terminal dışı' : 'terminal'}: hatalı karantinaya girer, ${k} yazılır`, async () => {
    const x: X = await t.isAc(DUZ, kanal);
    await t.say(x, x.id, 10, 9);
    const [p1] = await t.dagit(x, x.id, [5, 4]) as [number, number];
    const torun = await t.kolAyir(x, p1, 2, 3, 40, 'torun');
    assert.deepEqual(await t.tablo(x), { 'p2 OP10': 4, 'p1 OP10': 2, 'torun OP10': 3 });
    const [h] = await t.olay(x, 'hatalı', () => t.hataliylaBitir(torun, 2, 1));
    assert.equal((await t.tablo(x))['torun OP10 karar_bekliyor'], 1);
    const adet = k === 'hurda' ? 8 : 9;
    await t.olay(x, 'karar', () => t.karar(h!, k), adet);
    const sonra = await t.tablo(x);
    assert.equal(Object.keys(sonra).some((ad) => ad.includes('karar_bekliyor')), false, JSON.stringify(sonra));
    assert.deepEqual([sonra['p2 OP10'], sonra['p1 OP10']], [4, 2]);
  });

  // Karar beklerken bölme: bekleyen parça ana işin lotunda kalır, partinin payı yalnız sağlamdan ayrılır.
  for (const sira of ['önce bölünür', 'önce hatalı ayrılır'] as const) for (const k of KARARLAR) test(`ana işte iki parça karar bekliyor, ${sira}, ${k}: partinin dördü kendi lotunda`, async () => {
    const x = await t.isAc(DUZ, 'terminal');
    const ayir = () => t.kolAyir(x, x.id, 2, 4, null);
    let kol = sira === 'önce bölünür' ? await ayir() : 0;
    const [h] = await t.olay(x, 'ana 7+2', () => t.hataliylaBitir(x.id, 7, 2));
    if (kol === 0) kol = await ayir();
    assert.deepEqual(await t.tablo(x), { 'ana ham karar_bekliyor': 2, 'ana OP10': 3, 'kol OP10': 4 });
    const adet = k === 'hurda' ? 7 : 9;
    await t.olay(x, 'karar', () => t.karar(h!, k), adet);
    if (k !== 'hurda' && h!.kol !== x.id) await t.olay(x, 'hatalı kol', () => t.kalaniSay(h!.kol, 2));
    await t.olay(x, 'kol', () => t.kalaniSay(kol, 4), adet);
    await t.olay(x, 'ana', () => t.kalaniSay(x.id, adet - 4), adet);
    const son = await t.tablo(x);
    assert.equal(son['kol ürün'], 4);
    assert.equal(urun(adet)(son), 0, JSON.stringify(son));
  });
});
