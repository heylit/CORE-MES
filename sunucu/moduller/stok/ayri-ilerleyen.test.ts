import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import { type DalAdimi, ellePayiOrtami } from './elle-payi-ortak.test.ts';
import { ayriIlerleyenOrtami, BEKLER, bOnde, DALLI, ONCULLU } from './ayri-ilerleyen-ortak.test.ts';

describe('5532: ayrı ilerleyen parti önceki operasyonunu düşer, öteki dal ana işte tam yapılır', { timeout: 280_000 }, () => {
  const t = ayriIlerleyenOrtami(ellePayiOrtami('stok_ayri_ilerleyen'));
  const DUZ: DalAdimi[] = [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }];
  for (const [ad, rota] of [['düz', DUZ], ['öncüllü', ONCULLU]] as const) for (const kanal of ['terminal', 'ret'] as const) for (const kolOnce of [true, false]) {
    test(`${ad} rota, ${kanal === 'ret' ? 'terminal dışı' : 'terminal'}, ${kolOnce ? 'parti' : 'ana iş'} önce: ürün 9, ara parça kalmaz`, async () => {
      const k = await t.isAc([...rota], kanal);
      await t.say(k.id, 9, 10, 20);
      const kol = await t.ayir(k.id, 30, 4, 40);
      await t.plan(kol);
      for (const e of kolOnce ? [kol, k.id] : [k.id, kol]) await t.hepsi(e);
      await t.temiz(k);
    });
  }
  test('ayrı ilerler, katılır, yeniden ayrı ilerler: ürün 9', async () => {
    const k = await t.isAc(ONCULLU);
    await t.say(k.id, 9, 10, 20);
    const kol = await t.ayir(k.id, 30, 4, 40);
    for (const op of [null, 40, null]) await t.plan(kol, op);
    await t.hepsi(kol);
    await t.hepsi(k.id);
    await t.temiz(k);
  });
  for (const katil of [25, 30]) {
    test(`dallı rota, OP ${String(katil)}'ta katılacakken ayrı ilerler: öteki dal ana işte 9 yapılır, parti onu bekler`, async () => {
      const k = await t.isAc(DALLI);
      const once = await t.ihtiyac([k.id], k.ikinci);
      await t.say(k.id, 9, 10);
      const kol = await t.ayir(k.id, 20, 4, katil);
      await t.plan(kol);
      assert.equal((await t.hedefleri(k.id))[27], 9);
      const [ana, parti] = await t.ihtiyac([k.id, kol], k.ikinci) as [number, number];
      assert.deepEqual([ana + parti, once[0]], [18, 18]);
      await t.say(kol, 4, 20, 25);
      await assert.rejects(t.say(kol, 4, 30), BEKLER);
      await t.say(k.id, 9, 27);
      await t.hepsi(kol);
      await t.hepsi(k.id);
      await t.temiz(k);
    });
  }
  test('öteki dal yarım sayılmışken ayrılır: 9’a kalan sayılır, tamamlanınca iki iş de temiz biter', async () => {
    const k = await t.isAc(DALLI);
    await t.say(k.id, 9, 10);
    await t.basla(k.id, 27);
    await t.sayimYaz(k.id, 6);
    const kol = await t.ayir(k.id, 20, 4, 25);
    await t.plan(kol);
    assert.equal((await t.hedefleri(k.id))[27], 2);
    await t.sayimYaz(k.id, 2);
    await t.bitir(k.id);
    await t.hepsi(kol);
    await t.hepsi(k.id);
    await t.temiz(k);
  });
  // Rotadan gelen operasyonun kimin olduğu dal adına değil, partinin ona ulaşıp ulaşmadığına bakar.
  for (const [ad, son] of [['dalsız', null], ['A dalında', 'A'], ['B dalında', 'B']] as const) {
    test(`B dalı önde ve ondan bölünür, birleşme ${ad}: malzemenin dalı ana işte 9 yapılır`, async () => {
      const k = await t.isAc(bOnde(son));
      await t.say(k.id, 9, 10);
      const kol = await t.ayir(k.id, 12, 4, 30);
      await t.plan(kol);
      const h = await t.hedefleri(k.id);
      assert.deepEqual([h[15], h[20], h[30]], [9, 9, 5]);
      const [ana, parti] = await t.ihtiyac([k.id, kol], k.ham) as [number, number];
      assert.equal(ana + parti, 45);
      await t.say(kol, 4, 12);
      await assert.rejects(t.say(kol, 4, 30), BEKLER);
      await t.hepsi(k.id);
      await t.hepsi(kol);
      await t.temiz(k);
    });
  }
  test('partinin partisi de ana işin öteki dalını bekler', async () => {
    const k = await t.isAc(DALLI);
    await t.say(k.id, 9, 10);
    const parti = await t.ayir(k.id, 20, 4, 25);
    await t.plan(parti);
    await t.say(parti, 4, 20);
    const torun = await t.ayir(parti, 25, 2, 30);
    await t.plan(torun);
    assert.equal((await t.hedefleri(k.id))[27], 9);
    await t.say(torun, 2, 25);
    await assert.rejects(t.say(torun, 2, 30), BEKLER);
    await t.say(k.id, 9, 27);
    for (const e of [torun, parti, k.id]) await t.hepsi(e);
    await t.temiz(k);
  });
  test('dağıtılan partinin hedefi ve ihtiyacı değişmez: iki dalı da kendi yapar', async () => {
    const k = await t.isAc(DALLI);
    const partiler = await t.dagit(k.id, [4, 5]);
    for (const [i, e] of partiler.entries()) assert.deepEqual(Object.values(await t.hedefleri(e)), [10, 20, 25, 27, 30].map(() => [4, 5][i]));
    assert.deepEqual(await t.ihtiyac(partiler, k.ikinci), [8, 10]);
    for (const e of partiler) await t.hepsi(e);
    await t.temiz(k);
  });
});

describe('5532: ayrı ilerleyen partinin operasyonu fasonda', { timeout: 280_000 }, () => {
  const t = ayriIlerleyenOrtami(fasonOrtami('stok_ayri_ilerleyen_fason'));
  const s = () => t.o().sahip;
  const fasonda = async (x: Awaited<ReturnType<typeof t.isKur>>, e: number, op: number, adet: number): Promise<void> => {
    const y = { ...x, isEmriId: await t.adimi(e, op) };
    assert.equal(await t.gidis(y, adet), 0, 'hepsi taşınır');
    const urun = (await s().tek<{ no: number }>('SELECT malzeme_no AS no FROM uretim_emri WHERE id = $1', [e]))!.no;
    await t.donusYazildi({ ...y, k: { ...y.k, ham: urun } }, adet);
    assert.equal(await t.tamamla(y), 200);
  };
  for (const kolOnce of [true, false]) test(`son operasyon fason, ${kolOnce ? 'parti' : 'ana iş'} önce: önceki parça firmaya gider, ürün 9`, async () => {
    const x = await t.isKur({ adet: 9, stok: '45', adimlar: ONCULLU, fasonOp: 40 });
    t.kanalSec('terminal');
    await t.say(x.k.id, 9, 10, 20);
    const kol = await t.ayir(x.k.id, 30, 4, 40);
    await t.plan(kol);
    const isler = [[kol, 4], [x.k.id, 5]] as const;
    for (const [e, n] of kolOnce ? isler : [...isler].reverse()) { await t.say(e, n, 30); await fasonda(x, e, 40, n); }
    await t.temiz(x.k);
  });
  test('dalların birleştiği operasyon fason: öteki dal bitmeden gidiş yazılmaz, bitince ürün 9', async () => {
    const x = await t.isKur({ adet: 9, stok: '45', adimlar: DALLI, fasonOp: 30 });
    t.kanalSec('terminal');
    await t.say(x.k.id, 9, 10);
    const kol = await t.ayir(x.k.id, 20, 4, 25);
    await t.plan(kol);
    await t.say(kol, 4, 20, 25);
    await assert.rejects(fasonda(x, kol, 30, 4), BEKLER);
    await t.say(x.k.id, 9, 27);
    await fasonda(x, kol, 30, 4);
    await t.say(x.k.id, 5, 20, 25);
    await fasonda(x, x.k.id, 30, 5);
    await t.temiz(x.k);
  });
});
