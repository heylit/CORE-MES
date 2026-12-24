import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Emir, Teslim } from './karar-eksisi-ortak.test.ts';
import { stokDurumlari } from './kapanis.ts';
import { ortakLotsuzOrtami } from './ortak-lotsuz-satir-ortak.test.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import * as sorgular from './sorgular.ts';

// 4919 D2: C'nin lotsuz parçası istasyonda dururken A kendi parçasını almadan sayar. Satırın toplamı artıda kalır; A'nın eksiği yine onaylı
// eksidir, lotu gelince kapanır. Eksinin önce, C'nin parçasının sonra geldiği sıra ortak-lotsuz-satir'dadır. Veriler uydurmadır (ORN-).
describe('stok: başka işin parçası dururken almadan sayılan iş (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, ayriMakine, basla, denge, emirAc, emirsiz, gonder, hareketSayisi, istasyon, kisiler, kolAyir, lotsuzParcali, net, o, op10, satir, say, statu, tx, yeniFreze, ACIK, KAPALI, YERINDE, LOTLU } = ortakLotsuzOrtami('stoksonrasayilan');

  // A'nın parçası OP 10'dan çıkmış, `yollar` kadar parça parça yoldadır; sayılmamıştır.
  const yolda = async (...yollar: number[]): Promise<{ e: Emir; t: Teslim[] }> => {
    const adet = yollar.reduce((x, n) => x + n, 0);
    const e = await emirAc(adet);
    await op10(e, adet);
    const t: Teslim[] = [];
    for (const n of yollar) t.push(await gonder(e, n));
    await ayriMakine(e.id);
    await basla(e.id);
    return { e, t };
  };
  const once = async (c: number, ...a: number[]) => { await yeniFreze(); return { c: await lotsuzParcali(c), a: await yolda(...a) }; };
  // İşin frezedeki OP 10'dan çevirdikleri, eskiden yeniye: [miktar, onaylı eksi mi].
  const cevrilenler = async (id: number): Promise<[number, boolean][]> => (await o().vt.sorgu<{ m: string; e: boolean }>(
    `SELECT miktar::text AS m, onayli_eksi AS e FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'transfer' AND kaynak_konum_id = $2 AND kaynak_statu_id = $3 AND hedef_statu_id = $4 ORDER BY id`,
    [id, yer.freze.konum, statu.get(10), statu.get(20)])).map((x) => [Number(x.m), x.e]);
  // Kapatma maddesinin bu iş için söylediği istasyon eksisi.
  const kapanisEksisi = async (id: number): Promise<number | null> => {
    const m = /istasyonda eksi: [^;]*? (-[\d.]+)/.exec((await stokDurumlari(o().vt, [id])).get(id)?.ayrinti ?? '');
    return m === null ? null : Number(m[1]);
  };

  test('L1, L2: A nın lotu gelince A kapanır, C nin parçası durur; C nin hammaddesi önce de gelse sonra da', async () => {
    for (const [c, a] of [[3, 2], [2, 2], [1, 3]] as const) for (const ilk of ['a', 'c'] as const) {
      const x = await once(c, a);
      await say(x.a.e.id, a);
      assert.deepEqual([await net(x.a.e), await net(x.c.e), await satir()], [ACIK(a), YERINDE(c), c === a ? null : c - a]);
      if (ilk === 'c') await alindi(x.c.ham, c);
      await alindi(x.a.t[0]!, a);
      assert.deepEqual([await net(x.a.e), await net(x.c.e)], [KAPALI(a), ilk === 'c' ? LOTLU(c) : YERINDE(c)], `${String(c)} ${String(a)} ${ilk}`);
      if (ilk === 'a') await alindi(x.c.ham, c);
      assert.deepEqual([await net(x.a.e), await net(x.c.e), await satir()], [KAPALI(a), LOTLU(c), null]);
    }
  });
  test('L5: emirsiz parça kullanılır, yalnız yetmeyen kısım eksidir', async () => {
    await yeniFreze();
    await emirsiz(2);
    const a = await yolda(2);
    await say(a.e.id, 2);
    assert.deepEqual([await cevrilenler(a.e.id), await satir()], [[[2, false]], null]);
    const x = await once(3, 2);
    await emirsiz(1);
    await say(x.a.e.id, 2);
    assert.deepEqual([await cevrilenler(x.a.e.id), await net(x.c.e), await satir()], [[[1, false], [1, true]], YERINDE(3), 2]);
  });
  test('L6: kol üstünün lotsuz parçasını sayar, eksi yazılmaz', async () => {
    await yeniFreze();
    const c = await lotsuzParcali(4);
    const kol = await kolAyir(c.e.id, 2);
    await basla(kol);
    await say(kol, 2);
    assert.deepEqual([await cevrilenler(kol), await satir()], [[[2, false]], 2]);
  });
  test('L7: kapatma maddesi A nın eksisini satır artıda, boş ve eksideyken de söyler', async () => {
    for (const [c, kalan] of [[3, 1], [2, null], [1, -1]] as const) {
      const x = await once(c, 2);
      await say(x.a.e.id, 2);
      assert.deepEqual([await satir(), await kapanisEksisi(x.a.e.id), await kapanisEksisi(x.c.e.id)], [kalan, -2, -c], 'C ninki kendi hammaddesidir');
      await alindi(x.a.t[0]!, 2);
      assert.equal(await kapanisEksisi(x.a.e.id), null);
    }
  });
  test('L8: A sayımını geri alınca ayrılan ve bakiye başa döner; lotunu alıp yeniden sayar', async () => {
    const x = await once(3, 2);
    const bas = await denge();
    await say(x.a.e.id, 2);
    await say(x.a.e.id, -1);
    assert.deepEqual([await net(x.a.e), await satir()], [ACIK(1), 2]);
    await say(x.a.e.id, -1);
    assert.deepEqual([await denge(), (await net(x.a.e)).op10, await net(x.c.e), await satir()], [bas, [0, 0], YERINDE(3), 3]);
    await alindi(x.a.t[0]!, 2);
    assert.deepEqual([await net(x.a.e), await net(x.c.e)], [LOTLU(2), YERINDE(3)]);
    await say(x.a.e.id, 2);
    assert.deepEqual([await net(x.a.e), await net(x.c.e), await satir()], [KAPALI(2), YERINDE(3), 3]);
  });
  test('L8: C de saymışken önce A geri alır; ikisi de kendi parçasına döner', async () => {
    const x = await once(3, 2);
    await say(x.a.e.id, 2);
    await basla(x.c.e.id);
    await say(x.c.e.id, 3);
    await say(x.a.e.id, -2);
    assert.deepEqual([(await net(x.a.e)).op10, (await net(x.c.e)).op20, await satir()], [[0, 0], [0, 3], null]);
    await alindi(x.a.t[0]!, 2);
    assert.deepEqual([await net(x.a.e), (await net(x.c.e)).op20], [LOTLU(2), [0, 3]]);
    await say(x.c.e.id, -3);
    assert.deepEqual([await net(x.c.e), await satir()], [YERINDE(3), 3]);
  });
  test('L8, hammadde: C nin hammaddesi dururken A almadan sayar; geri alınca başa döner, hammaddesi gelince kapanır', async () => {
    await yeniFreze();
    const ist = await istasyon('talasli');
    const [c, a] = [await emirAc(3, { ist, hamYeri: yer.depo }), await emirAc(2, { ist, hamYeri: yer.depo })];
    await tx(async (db) => {
      await sorgular.hareketYaz(db, hareket({ tur: 'giris', girisKaynagi: 'uretim', malzemeId: yer.hm, miktar: '3', kisiId: kisiler.get('yonetici')!, uretimEmriId: c.id, hedefKonumId: ist.konum }));
      await bakiyeDegistir(db, { malzemeId: yer.hm, konumId: ist.konum, partiId: null, statuId: null, fark: 3000n });
    });
    const t = await gonder(a, 2, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: ist.id } });
    const bas = await denge();
    const isaretli = async () => (await o().vt.sorgu<{ m: string }>('SELECT miktar::text AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND onayli_eksi ORDER BY id', [a.id])).map((x) => Number(x.m));
    await basla(a.id);
    await say(a.id, 2);
    assert.deepEqual([await isaretli(), (await net(a)).ham], [[2], -2]);
    await say(a.id, -2);
    assert.deepEqual([await denge(), (await net(a)).ham, (await net(c)).ham], [bas, 0, 3]);
    await say(a.id, 2);
    await alindi(t, 2);
    assert.deepEqual([(await net(a)).ham, (await net(c)).ham], [0, 3]);
  });
  test('A eksiğinin yarısını alır: o kadarı kapanır, kalanı açık durur', async () => {
    const x = await once(3, 1, 1);
    await say(x.a.e.id, 2);
    await alindi(x.a.t[0]!, 1);
    assert.deepEqual([await net(x.a.e), await kapanisEksisi(x.a.e.id), await net(x.c.e)], [{ op10: [0, -1], op20: [1, 1], ham: 0 }, -1, YERINDE(3)]);
    await alindi(x.a.t[1]!, 1);
    assert.deepEqual([await net(x.a.e), await net(x.c.e)], [KAPALI(2), YERINDE(3)]);
  });
  test('malzeme yokken sayım durdurulacaksa A nın sayımı yazılmaz', async () => {
    const x = await once(3, 2);
    const onceki = await hareketSayisi();
    await o().sahip.sorgu(`UPDATE ayar SET deger = '"durdur"' WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'`);
    try { await assert.rejects(say(x.a.e.id, 2), /istasyon/u); } finally { await o().sahip.sorgu(`UPDATE ayar SET deger = '"gec"' WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'`); }
    assert.deepEqual([await hareketSayisi(), await satir()], [onceki, 3]);
  });
  test('kurulumdan önce işaretsiz yazılmış eksi durur, yenisi kapanır; sayım geri alınıp yeniden girilince eskisi de düzelir', async () => {
    const x = await once(5, 4);
    await say(x.a.e.id, 2);
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
      await db.sorgu('UPDATE stok_hareketi SET onayli_eksi = false, eksi_onay_kaynagi = NULL WHERE uretim_emri_id = $1 AND onayli_eksi', [x.a.e.id]);
      await db.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
    });
    await say(x.a.e.id, 2);
    await alindi(x.a.t[0]!, 4);
    assert.deepEqual([await net(x.a.e), await net(x.c.e)], [{ op10: [2, -2], op20: [2, 2], ham: 0 }, YERINDE(5)]);
    await say(x.a.e.id, -4);
    await say(x.a.e.id, 4);
    assert.deepEqual([await net(x.a.e), await net(x.c.e), await satir()], [KAPALI(4), YERINDE(5), 5]);
  });
});
