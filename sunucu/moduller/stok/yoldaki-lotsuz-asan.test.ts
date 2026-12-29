import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import type { Emir, Teslim } from './karar-eksisi-ortak.test.ts';
import { hareketYaz } from './sorgular.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { lotsuz, yoldakiLotsuzOrtami } from './yoldaki-lotsuz-ortak.test.ts';

// İş, bir kısmı depoya yola çıkmışken frezedeki parçadan fazlasını sayar. 8 parçanın 4'ü frezeye gelmiştir, kalanı tornadadır. Veriler uydurmadır.
describe('stok: yoldakini aşan sayımda teslim yalnız alınanı yerine koyar (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = yoldakiLotsuzOrtami('stok_yoldaki_asan');
  const { al, alindi, basla, bitir, denge, emirAc, gonder, istek, kisiler, kolAyir, o, op10, say, sonuc, yer, yeniFreze, yola } = t;
  beforeEach(yeniFreze);
  const kur = async (gelen = 4): Promise<Emir> => {
    const e = await emirAc(8, { hamYeri: yer.depo });
    await op10(e, 8);
    await alindi(await gonder(e, gelen, lotsuz), gelen);
    return e;
  };
  const gelir = async (e: Emir, n: number): Promise<void> => { await alindi(await gonder(e, n, lotsuz), n); };
  const alinir = async (l: Teslim, n: number): Promise<void> => { assert.equal((await al(l, n)).durum, 200); };
  const donen = async (e: Emir, n: number): Promise<void> => { await alindi(await gonder(e, n, { ...lotsuz, kaynak: { konumId: yer.depo.konum }, hedef: { istasyonId: yer.freze.id } }), n); };
  const saglamBiter = async (e: Emir, n: number): Promise<void> => { await say(e.id, n); await bitir(e.id); assert.deepEqual(await sonuc(), { freze: [[20, 8]], hedef: [] }); await denge(); };

  test('1 yolda, 6 sayılır: eksi frezede kalır, kalan gelince kapanır', async () => {
    const e = await kur();
    const l = await yola(e, 1);
    await basla(e.id); await say(e.id, 6);
    await alinir(l, 1);
    assert.deepEqual(await sonuc(), { freze: [[10, -2], [20, 6]], hedef: [] });
    await gelir(e, 4);
    await saglamBiter(e, 2);
  });
  test('iki teslim yolda: ikisi arka arkaya ya da kalan araya girerek alınır', async () => {
    for (const araya of [false, true]) {
      await yeniFreze();
      const e = await kur();
      const [ilk, son] = [await yola(e, 1), await yola(e, 1)];
      await basla(e.id); await say(e.id, 7);
      await alinir(ilk, 1);
      assert.deepEqual(await sonuc(), { freze: [[10, -3], [20, 7]], hedef: [] });
      if (araya) {
        await gelir(e, 4);
        await alinir(son, 1);
        assert.deepEqual(await sonuc(), { freze: [[20, 7]], hedef: [[10, 1]] });
        await donen(e, 1);
      } else {
        await alinir(son, 1);
        assert.deepEqual(await sonuc(), { freze: [[10, -3], [20, 7]], hedef: [] });
        await gelir(e, 4);
      }
      await saglamBiter(e, 1);
    }
  });
  test('gönderilenden azı alınır: yalnız alınan yerine döner', async () => {
    const e = await kur();
    const l = await yola(e, 3);
    await basla(e.id); await say(e.id, 6);
    await alinir(l, 2);
    assert.deepEqual(await sonuc(), { freze: [[10, -2], [20, 6]], hedef: [] });
    await gelir(e, 4);
    await saglamBiter(e, 2);
  });
  test('hurda da aynıdır', async () => {
    const e = await kur();
    const l = await yola(e, 1);
    await basla(e.id); await say(e.id, 6, 'hurda');
    await alinir(l, 1);
    assert.deepEqual(await sonuc(), { freze: [[10, -2]], hedef: [] });
    await gelir(e, 4);
    await say(e.id, 2); await bitir(e.id);
    assert.deepEqual(await sonuc(), { freze: [[20, 2]], hedef: [] });
    await denge();
  });
  test('teslimden sonra sayım geri alınır: parçanın hepsi frezededir', async () => {
    const e = await kur();
    const l = await yola(e, 1);
    await basla(e.id); await say(e.id, 6);
    await alinir(l, 1);
    await say(e.id, -6);
    assert.deepEqual(await sonuc(), { freze: [[10, 4]], hedef: [] });
    await gelir(e, 4);
    await saglamBiter(e, 8);
  });
  test('gelenin hepsi yolda, işin hepsi sayılır', async () => {
    const e = await kur();
    const l = await yola(e, 4);
    await basla(e.id); await say(e.id, 8);
    await alinir(l, 4);
    assert.deepEqual(await sonuc(), { freze: [[10, -4], [20, 8]], hedef: [] });
    await gelir(e, 4);
    assert.deepEqual(await sonuc(), { freze: [[20, 8]], hedef: [] });
    await denge();
  });
  test('yoldaki geri çekilir: bugünkü sonuç, eksi frezededir', async () => {
    const e = await kur();
    const l = await yola(e, 1);
    await basla(e.id); await say(e.id, 6);
    assert.equal((await istek('yonetici', 'POST', `/stok/teslimler/${String(l.id)}/iptal-et`, { surum: l.surum })).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[10, -2], [20, 6]], hedef: [] });
    await gelir(e, 4);
    await saglamBiter(e, 2);
  });
  for (const gonderen of ['üst', 'parti'] as const) test(`${gonderen} gönderir, ikisi de sayar`, async () => {
    const e = await kur();
    const kol = await kolAyir(e.id, 3);
    const l = await yola(gonderen === 'üst' ? e : { ...e, id: kol }, 1);
    await basla(kol); await say(kol, 3);
    await basla(e.id); await say(e.id, 3);
    await alinir(l, 1);
    assert.deepEqual(await sonuc(), { freze: [[10, -2], [20, 6]], hedef: [] });
    for (const _ of [1, 2]) await gelir(e, 2);
    await say(e.id, 2);
    assert.deepEqual(await sonuc(), { freze: [[20, 8]], hedef: [] });
    await denge();
  });
  test('hammadde: 4 kg vardır, 1 kg yolda, 6 parça sayılır; eksi tornada kalır, gelen hammaddeyle kapanır', async () => {
    const e = await emirAc(8, { hamYeri: yer.depo });
    const hamGirer = (adet: number): Promise<void> => o().vt.tx(async (db) => {
      const satir = { malzemeId: yer.hm, konumId: e.ist.konum, partiId: null, statuId: null, kaliteDurumu: 'serbest' as const };
      await hareketYaz(db, hareket({
        tur: 'giris', girisKaynagi: 'mal_kabul', aciklama: 'ORN', malzemeId: yer.hm, partiId: null, partiSecimi: null, miktar: String(adet), kisiId: kisiler.get('yonetici')!, hedefKonumId: satir.konumId, hedefKaliteDurumu: 'serbest',
      }));
      await bakiyeDegistir(db, { ...satir, fark: BigInt(adet) * 1000n });
    });
    const ham = async (konum: number): Promise<number> => (await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND parti_id IS NULL', [yer.hm, konum]))!.m;
    await hamGirer(4);
    const l = await gonder(e, 1, { ...lotsuz, statuId: null, hedef: { konumId: yer.depo.konum } });
    await basla(e.id); await say(e.id, 6);
    await alinir(l, 1);
    assert.deepEqual([await ham(e.ist.konum), await ham(yer.depo.konum)], [-2, 0]);
    await hamGirer(4);
    await say(e.id, 2);
    assert.deepEqual([await ham(e.ist.konum), await ham(yer.depo.konum)], [0, 0]);
    await denge();
  });
  test('aynı satırdaki başka işin parçasına dokunulmaz', async () => {
    const oteki = await kur();
    const e = await kur();
    const l = await yola(e, 1);
    await basla(e.id); await say(e.id, 6);
    await alinir(l, 1);
    assert.deepEqual(await sonuc(), { freze: [[10, 2], [20, 6]], hedef: [] });
    await gelir(e, 4);
    await say(e.id, 2); await bitir(e.id);
    assert.deepEqual(await sonuc(), { freze: [[10, 4], [20, 8]], hedef: [] });
    await gelir(oteki, 4);
    await basla(oteki.id); await say(oteki.id, 8); await bitir(oteki.id);
    assert.deepEqual(await sonuc(), { freze: [[20, 16]], hedef: [] });
    await denge();
  });
});
