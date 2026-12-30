import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { bolunenYarisOrtami } from './bolunen-lot-yaris-ortak.test.ts';
import { DUZ } from './gec-karar-ortak.test.ts';

describe('5500: bölünen işte aynı anda sayım, karar ve kart', { timeout: 280_000 }, () => {
  const t = bolunenYarisOrtami('stok_bolunen_yaris_sayim');
  const { ayniAnda, ikisiBiter, uc } = t;
  uc('ana işin son sayımı ile ikiye bölme: kolun payı bir kez ayrılır', async (r) => {
    const x = await t.isAc(r, 'terminal');
    await t.basla(x.id, 10);
    const c = await ayniAnda(() => t.kolAyir(x, x.id, 2, 4, 40), async () => { await t.sayimYaz(x.id, 8); await t.bitir(x.id); });
    assert.equal(c[1]!.status, 'fulfilled', JSON.stringify(c.map((k) => k.status === 'rejected' ? String(k.reason) : '')));
    await t.denetle(x);
    assert.deepEqual(await t.tablo(x), c[0]!.status === 'fulfilled' ? { 'ana OP10': 5, 'kol OP10': 4 } : { 'ana OP10': 9 });
  });
  uc('iki parti aynı anda farklı adetle biter: kardeşin farkı bir kez kapanır', async (r) => {
    const x = await t.isAc(r, 'terminal');
    await t.say(x, x.id, 10, 9);
    const [p1, p2] = await t.dagit(x, x.id, [5, 4]) as [number, number];
    const hepsi = async (e: number, n: number): Promise<void> => { for (const op of [20, 30, 40]) await t.olcusuzSay(e, op, n); };
    const c = await ayniAnda(() => hepsi(p1, 6), () => hepsi(p2, 3));
    assert.deepEqual(c.map((k) => k.status), ['fulfilled', 'fulfilled'], JSON.stringify(c.map((k) => k.status === 'rejected' ? String(k.reason) : '')));
    await t.denetle(x);
    assert.deepEqual(await t.tablo(x), { 'p1 ürün': 6, 'p2 ürün': 3 });
  });
  // Aile kilidi olmazsa ikisi de ötekini sürüyor görür, fark açık kalır.
  uc('ana iş ile ayrı ilerleyen parti aynı operasyonu aynı anda bitirir: fark kapanır', async (r) => {
    const x = await t.isAc(r, 'terminal');
    await t.say(x, x.id, 10, 9);
    const kol = await t.kolAyir(x, x.id, 2, 4, null);
    for (const [e, n] of [[kol, 4], [x.id, 3]] as const) { await t.basla(e, 20); await t.sayimYaz(e, n); }
    await Promise.all([t.bitir(kol), t.bitir(x.id)]);
    await t.denetle(x);
    assert.deepEqual(await t.tablo(x), { 'ana OP20': 4, 'kol OP20': 5 });
  });
  uc('hatalının kararı ile kardeş partinin sayımı', async (r) => {
    const x = await t.isAc(r, 'terminal');
    await t.say(x, x.id, 10, 9);
    const [p1, p2] = await t.dagit(x, x.id, [5, 4]) as [number, number];
    const [h] = await t.hataliylaBitir(p1, 4, 1);
    const c = await ayniAnda(() => t.karar(h!, 'kabul'), () => t.olcusuzSay(p2, 20, 4));
    assert.deepEqual(c.map((k) => k.status), ['fulfilled', 'fulfilled'], JSON.stringify(c.map((k) => k.status === 'rejected' ? String(k.reason) : '')));
    await t.denetle(x);
    await ikisiBiter(x);
  });
  uc('katılma operasyonunda biri ana işin, öteki partinin kartını aynı anda sayar', async (r) => {
    const x = await t.isAc(r, 'terminal'), op = r === DUZ ? 40 : 30, hal = r === DUZ ? 'ürün' : 'OP30';
    await t.say(x, x.id, 10, 9);
    const kol = await t.kolAyir(x, x.id, 2, 4, op);
    for (const o of [20, 30].filter((y) => y < op)) { await t.say(x, kol, o, 4); await t.say(x, x.id, o, 5); }
    const ana = await t.lotIdsi(x.id), parti = await t.lotIdsi(kol);
    await t.kartlaBasla(x.id, op, ana);
    const c = await ayniAnda(() => t.kartlaSay(x.id, 4, ana), () => t.kartlaSay(x.id, 4, parti));
    assert.deepEqual(c.map((k) => k.status), ['fulfilled', 'fulfilled'], JSON.stringify(c.map((k) => k.status === 'rejected' ? String(k.reason) : '')));
    await t.denetle(x);
    assert.deepEqual(await t.tablo(x), { [`ana ${hal}`]: 5, [`kol ${hal}`]: 4 });
  });
});
