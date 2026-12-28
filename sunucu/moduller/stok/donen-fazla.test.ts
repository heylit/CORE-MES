import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import type { Emir } from './sartli-fason-ortak.test.ts';
import { donenParcaOrtami, type Kol, type Model } from './donen-parca-ortak.test.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import * as sorgular from './sorgular.ts';

// 5255: ailede fazla sayım düzeltilince, dönen parça bitti diye yazılmış yeni giriş boşa çıkan dönen parçayla değişir. Veriler uydurmadır (ORN-).
// Bölümler: her biri kendi veritabanında koşar, yavaş makinede süre sınırına yaklaşmaz.
for (const bolum of [1, 2, 3, 4] as const) describe(`stok: fazla sayım düzeltilince yeni giriş dönen parçayla değişir (gerçek PostgreSQL), ${String(bolum)}. bölüm`, { timeout: 240_000 }, () => {
  const {
    tekFason, bolunmus, donmus, ayriTezgah, istasyona, baslat, hurda, stokta, say, kapat, denge, karar, hatali, kolBaslat, toplam, yolla, sonIstasyon, oda, olur, istek, kabul, ekle, o, kolAdimi, parti, surum, gonder, kisi, eskiHurda,
  } = donenParcaOrtami(`stok_donen_fazla_${String(bolum)}`);
  type Uclu = { e: Emir; bes: Kol; uc: Kol; iki: Kol };
  // Dönüşten sonra bölünmüş 10'luk iş: 5, 3, 2. Parça kabulde ya da hepsi son istasyonda.
  const kur = async (teslimli = false, model: Model = 'rota'): Promise<Uclu> => {
    const e = await tekFason(model);
    await donmus(e, 10, model);
    if (teslimli) await istasyona(e, 10);
    const [bes, uc, iki] = await bolunmus(e, [5, 3, 2]) as [Kol, Kol, Kol];
    for (const k of [bes, uc, iki]) { await ayriTezgah(k); await baslat(k); }
    return { e, bes, uc, iki };
  };
  // Geri alınmamış yeni girişler, iş başına.
  const yeni = async (...isler: { id: number }[]): Promise<number[]> => Promise.all(isler.map(async ({ id }) => Number((await o().vt.tek<{ m: string }>(
    `SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_hareketi h WHERE uretim_emri_id = $1 AND tur = 'giris' AND giris_kaynagi = 'uretim' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [id]))!.m)));

  if (bolum < 3) {
    for (const model of [bolum === 1 ? 'rota' : 'karantina'] as const) for (const teslimli of [false, true]) {
      const hal = `${model}, parça ${teslimli ? 'istasyonda' : 'kabulde'}`;
      test(`1, 8: kardeşin yeni girişi kalkar, yeniden artırıp azaltmak aynı sayıya döner; ${hal}`, async () => {
        const { e, bes, uc, iki } = await kur(teslimli, model);
        await say(uc, 4); await say(iki, 2); await say(bes, 5);
        assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [11, [1, 0, 0]]);
        assert.equal(await say(uc, -1), null);
        assert.deepEqual([await stokta(e), await yeni(bes, uc, iki)], [{ istasyon: 10 }, [0, 0, 0]]);
        await say(uc, 1);
        assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [11, [0, 1, 0]]);
        await say(uc, -1);
        assert.deepEqual(await stokta(e), { istasyon: 10 });
        await denge();
      });
      test(`2: fazla olan hurdaysa da kalkar; ${hal}`, async () => {
        const { e, bes, uc, iki } = await kur(teslimli, model);
        await say(uc, 3); await hurda(uc, 1); await say(iki, 2); await say(bes, 5);
        assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [10, [1, 0, 0]]);
        await hurda(uc, -1);
        assert.deepEqual([await stokta(e), await yeni(bes, uc, iki)], [{ istasyon: 10 }, [0, 0, 0]]);
        await denge();
      });
      test(`5: iki kardeşte birer yeni giriş; önce son sayanınki kalkar; ${hal}`, async () => {
        const { e, bes, uc, iki } = await kur(teslimli, model);
        await say(uc, 5); await say(bes, 4); await say(iki, 1); await say(iki, 1); await say(bes, 1);
        assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [12, [1, 0, 1]]);
        await say(uc, -1);
        assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [11, [0, 0, 1]]);
        await say(uc, -1);
        assert.deepEqual([await stokta(e), await yeni(bes, uc, iki)], [{ istasyon: 10 }, [0, 0, 0]]);
        await denge();
      });
      test(`6: gerçekten fazla üretilen yeni giriş kalır, giriş bölünür; ${hal}`, async () => {
        const { e, bes, uc, iki } = await kur(teslimli, model);
        await say(uc, 4); await say(iki, 2); await say(bes, 6);
        assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [12, [2, 0, 0]]);
        await say(uc, -1);
        assert.deepEqual([await stokta(e), await yeni(bes, uc, iki)], [{ istasyon: 11 }, [1, 0, 0]]);
        await denge();
      });
    }
  } else if (bolum === 3) {
    for (const teslimli of [false, true]) {
      test(`3: dönüşten önce bölünmüş işte kardeşin girişi değişmez; parça ${teslimli ? 'istasyonda' : 'kabulde'}`, async () => {
        const e = await tekFason('rota');
        const [bes, uc, iki] = await bolunmus(e, [5, 3, 2]) as [Kol, Kol, Kol];
        for (const k of [bes, uc, iki]) { await donmus(k, k.adet, 'rota'); if (teslimli) await istasyona(k, k.adet); await ayriTezgah(k); await baslat(k); }
        await say(uc, 4); await say(iki, 2); await say(bes, 6);
        assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [12, [1, 1, 0]]);
        await say(uc, -1);
        assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [11, [1, 0, 0]]);
        assert.equal(await say(uc, -1), null);
        assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [11, [1, 0, 0]], 'boşa çıkan parça 3 adetlik partinin kendi dönenidir');
        await denge();
      });
    }
    // Önceki kurulumun yazdığı gibi, dönen parça dururken yazılmış yeni giriş; ornek işin girişi gibi.
    const eskiGiris = async (e: Emir, ornek: Kol, k: Kol, adet: number): Promise<void> => {
      const [g] = await o().vt.tx((db) => sorgular.sayimGirisSatirlari(db, e.malzeme, [ornek.id]));
      const { id: kisiId } = await kisi('operator');
      await o().vt.tx(async (db) => {
        await sorgular.hareketYaz(db, hareket({
          tur: 'giris', malzemeId: e.malzeme, miktar: String(adet), kisiId, partiId: g!.partiId, partiSecimi: 'giris', hedefKonumId: g!.konumId, hedefStatuId: null, hedefKaliteDurumu: 'serbest', girisKaynagi: 'uretim', uretimEmriId: k.id, aciklama: g!.aciklama,
        }));
        await bakiyeDegistir(db, { malzemeId: e.malzeme, konumId: g!.konumId, partiId: g!.partiId, statuId: null, kaliteDurumu: 'serbest', fark: BigInt(adet) * 1000n });
      });
    };
    test('2: önceki kurulumdan iki kez yazılmış stokta işin kendi girişi ya da hurdası düştüyse kardeşinki kalkmaz', async () => {
      const { e, bes, uc, iki } = await kur();
      await say(bes, 6); await say(iki, 2); await say(uc, 2); await say(uc, 1); await say(iki, 1);
      await eskiGiris(e, iki, iki, 4);
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [16, [0, 1, 5]]);
      await say(uc, -1);
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [15, [0, 0, 5]]);
      await eskiHurda(uc, 1);
      await say(uc, -1);
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [14, [0, 0, 5]]);
      await denge();
    });
    test('2: azaltılan adetten fazlası kalkmaz; önceki kurulumdan iki kez yazılmış stok yalnız azaltılan kadar düşer', async () => {
      const { e, bes, uc, iki } = await kur();
      await say(uc, 3); await say(iki, 2); await say(bes, 6);
      await eskiGiris(e, bes, iki, 5);
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [16, [1, 0, 5]]);
      await say(uc, -1);
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [15, [1, 0, 4]]);
      await denge();
    });
    test('4: yeni giriş kabul kararı verilen hatalı koldaysa üst iş azaltınca kalkar', async () => {
      for (const teslimli of [false, true]) {
        const { e, bes, uc, iki } = await kur(teslimli);
        const h = await hatali(uc.id, 1);
        await say(uc, 3); await say(iki, 2); await say(bes, 5);
        await karar(h, 'kabul');
        assert.deepEqual([await toplam(e), await yeni(bes, uc, iki, { id: h.kol })], [11, [0, 0, 0, 1]]);
        await say(uc, -1);
        assert.deepEqual([await stokta(e), await yeni(bes, uc, iki, { id: h.kol })], [{ istasyon: 10 }, [0, 0, 0, 0]]);
        await denge();
      }
    });
    test('2: iki kardeşin düşmemiş hurdası varken azaltılan sağlam yalnız gerçek fazlayı bırakır', async () => {
      const { e, bes, uc, iki } = await kur(true);
      await say(uc, 4); await hurda(bes, 3); await say(bes, 4);
      await hurda(iki, 1); await hurda(uc, 1);
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [8, [1, 0, 0]]);
      await say(bes, -2);
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [6, [0, 0, 0]]);
      await denge();
    });
    test('4: işin hatalı kolunun girişi, sonradan yazılmış kardeşinkinden önce kalkar', async () => {
      const { e, bes, uc, iki } = await kur();
      const h = await hatali(uc.id, 1);
      await say(uc, 4); await say(iki, 2); await say(bes, 4);
      await karar(h, 'kabul');
      await say(bes, 1);
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki, { id: h.kol })], [12, [1, 0, 0, 1]]);
      await say(uc, -1);
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki, { id: h.kol })], [11, [1, 0, 0, 0]]);
      await denge();
    });
    test('4: yeni giriş rework kolunun kendi sayımındaysa da kalkar', async () => {
      const { e, bes, uc, iki } = await kur();
      const h = await hatali(uc.id, 1);
      await say(uc, 3); await say(iki, 2); await say(bes, 5);
      await karar(h, 'rework');
      for (let i = 0; i < 2; i += 1) await kolAdimi(h.kol, uc, 1);
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki, { id: h.kol })], [11, [0, 0, 0, 1]]);
      await say(uc, -1);
      assert.deepEqual([await stokta(e), await yeni(bes, uc, iki, { id: h.kol })], [{ istasyon: 10 }, [0, 0, 0, 0]]);
      await denge();
    });
    test('4: yeni giriş hatalı kolun hatalı kolundaysa da kalkar', async () => {
      const { e, bes, uc, iki } = await kur();
      const h = await hatali(bes.id, 2);
      await say(bes, 4); await say(uc, 3); await say(iki, 2);
      await karar(h, 'rework');
      await kolAdimi(h.kol, bes, 2);
      const k = await kolBaslat(h.kol, bes);
      const h2 = await hatali(k.id, 1);
      assert.notEqual(h2.kol, h.kol);
      await say(k, 1);
      await karar(h2, 'kabul');
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki, k, { id: h2.kol })], [11, [0, 0, 0, 0, 1]]);
      await say(bes, -1);
      assert.deepEqual([await stokta(e), await yeni(bes, uc, iki, k, { id: h2.kol })], [{ istasyon: 10 }, [0, 0, 0, 0, 0]]);
      await denge();
    });
    test('4: üste katılmış kolun işinde fazla sayım düzeltilince bir kez düşer', async () => {
      const e = await tekFason('rota');
      const b = await istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 2, adet: 4, birlesmeOpNo: 30, surum: await surum(e.id) });
      assert.equal(b.durum, 200, JSON.stringify(b.govde));
      for (const k of [await parti(e, b.govde.altEmirId, 4), { ...e, adet: 6 }]) await donmus(k, k.adet, 'rota');
      await baslat(e);
      await say(e, 10); await say(e, 2);
      for (const beklenen of [11, 10, 10]) { await say(e, -1); assert.equal(await toplam(e), beklenen); }
      await denge();
    });
  } else {
    // Yeni girişin parçası kendi lotundadır; istasyondan rafa gider.
    const cikar = async (k: Kol, adet: number, teslim = true): Promise<() => Promise<void>> => {
      const { p } = (await o().vt.tek<{ p: number }>("SELECT parti_id::int AS p FROM stok_hareketi WHERE uretim_emri_id = $1 AND giris_kaynagi = 'uretim' ORDER BY id LIMIT 1", [k.id]))!;
      const teslimAl = await yolla({ ...k, parti: p }, (await sonIstasyon(k)).konum, { konumId: await oda() }, adet);
      if (teslim) await teslimAl();
      return teslimAl;
    };
    test('7: girişin parçası istasyondan çıkmışsa giriş kalır; sayım geçer, uyarılır', async () => {
      const { e, bes, uc, iki } = await kur();
      await say(uc, 4); await say(iki, 2); await say(bes, 5);
      await cikar(bes, 1);
      assert.match(await say(uc, -1) ?? '', /^1 parça stokta fazla kaldı/);
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [11, [1, 0, 0]]);
      await denge();
    });
    test('7: çıkmış girişin yerine istasyonda parçası duran öteki kardeşin girişi kalkar', async () => {
      const { e, bes, uc, iki } = await kur();
      await say(uc, 5); await say(bes, 4); await say(iki, 1); await say(iki, 1); await say(bes, 1);
      await cikar(bes, 1);
      assert.equal(await say(uc, -1), null);
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [11, [1, 0, 0]]);
      assert.match(await say(uc, -1) ?? '', /^1 parça stokta fazla kaldı/);
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [11, [1, 0, 0]]);
      await denge();
    });
    test('3: girişin parçası işi yazılmadan yola çıkarıldıysa da ayrılan bakiyeyi aşmaz', async () => {
      const { e, bes, uc, iki } = await kur();
      await say(uc, 4); await say(iki, 2); await say(bes, 5);
      const [g] = await o().vt.tx((db) => sorgular.sayimGirisSatirlari(db, e.malzeme, [bes.id]));
      const c = await istek('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId: e.malzeme, miktar: '1', statuId: null, partiId: g!.partiId, kaliteDurumu: 'serbest', kaynak: { konumId: g!.konumId }, hedef: { konumId: await oda() }, uretimEmriId: null, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
      });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.match(await say(uc, -1) ?? '', /^1 parça stokta fazla kaldı/);
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [11, [1, 0, 0]]);
      await denge();
    });
    test('3: girişin parçası yoldaki teslime bağlıysa giriş kalır; ayrılan bakiyeyi aşmaz', async () => {
      const { e, bes, uc, iki } = await kur();
      await say(uc, 4); await say(iki, 2); await say(bes, 5);
      const teslimAl = await cikar(bes, 1, false);
      assert.match(await say(uc, -1) ?? '', /^1 parça stokta fazla kaldı/);
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [11, [1, 0, 0]]);
      await teslimAl();
      assert.equal(await toplam(e), 11);
      await denge();
    });
    test('6: önce serbest parça geçer; yalnız şartlı kaldıysa geçer ve uyarılır', async () => {
      const e = await tekFason('karantina');
      await gonder(e.id, e.op20, 10);
      await olur(kabul(e, e.op20, 10));
      await olur(istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.op20)}/karar`, { serbest: 9, sartli: 1 }));
      const [bes, uc, iki] = await bolunmus(e, [5, 3, 2]) as [Kol, Kol, Kol];
      for (const k of [bes, uc, iki]) { await ayriTezgah(k); await baslat(k); }
      await say(iki, 2); await say(bes, 5); await say(uc, 3); await say(iki, 1);
      assert.deepEqual([await toplam(e), await yeni(bes, uc, iki)], [11, [0, 0, 1]]);
      assert.equal(await say(uc, -1), '1 şartlı parça, serbest sayılan parçanın yerine geçti.');
      assert.deepEqual([await stokta(e), await yeni(bes, uc, iki)], [{ istasyon: 10 }, [0, 0, 0]]);
      await denge();
    });
    test('5: kapanmış kardeşin girişi de kalkar; sayımı ve durumu değişmez', async () => {
      const { e, bes, uc, iki } = await kur();
      await say(uc, 4); await say(iki, 2); await say(bes, 5); await kapat(bes);
      const hali = () => o().vt.tek("SELECT durum, (SELECT sum(adet)::int FROM uretim_sayimi WHERE emir_id = e.id) AS sayilan FROM uretim_emri e WHERE id = $1", [bes.id]);
      const once = await hali();
      assert.equal(await say(uc, -1), null);
      assert.deepEqual([await stokta(e), await yeni(bes), await hali()], [{ istasyon: 10 }, [0], once]);
      await denge();
    });
    test('5: kardeşin karar bekleyen dönüşü azaltmayı reddettirmez', async () => {
      const { e, bes, uc, iki } = await kur(false, 'karantina');
      await say(uc, 4); await say(iki, 2); await say(bes, 5);
      await o().sahip.sorgu(`INSERT INTO stok_bakiye (ilk_giris, malzeme_id, konum_id, parti_id, kalite_durumu, miktar)
        SELECT now(), $1, (SELECT id FROM stok_konum WHERE tur = 'karantina' AND aktif LIMIT 1), parti_id, 'karar_bekliyor', 1 FROM stok_hareketi WHERE uretim_emri_id = $2 AND giris_kaynagi = 'uretim'`, [e.malzeme, bes.id]);
      assert.equal(await say(uc, -1), null);
      assert.deepEqual([await stokta(e), await yeni(bes)], [{ istasyon: 10, karantina: 1 }, [0]]);
      await o().sahip.sorgu("DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'karar_bekliyor'", [e.malzeme]);
    });
    test('4: kardeş başka istasyondaysa parça onun istasyonuna geçer', async () => {
      const e = await tekFason('rota');
      await donmus(e, 10, 'rota');
      const [bes, uc, iki] = await bolunmus(e, [5, 3, 2]) as [Kol, Kol, Kol];
      const { istasyon, konum } = await sonIstasyon(bes);
      for (const k of [bes, uc, iki]) await ayriTezgah(k);
      const id = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) SELECT 'ORN-DFZ', 'ORN DFZ', is_merkezi_id, tip FROM istasyon WHERE id = $1 RETURNING id", [istasyon]);
      await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [id]);
      const digeri = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-DFZ', 'istasyon', $1 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [id]);
      await o().sahip.sorgu('UPDATE makine SET istasyon_id = $2 WHERE id = (SELECT makine_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30)', [bes.id, id]);
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2 WHERE uretim_emri_id = $1 AND op_no = 30', [bes.id, id]);
      await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [bes.id, id]);
      for (const k of [bes, uc, iki]) await baslat(k);
      await say(uc, 4); await say(iki, 2); await say(bes, 5);
      await say(uc, -1);
      const yerler = await o().vt.sorgu<{ konum: number; m: string }>('SELECT konum_id AS konum, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = ANY($2)) GROUP BY 1 HAVING sum(miktar) <> 0', [e.malzeme, [e.id, bes.id, uc.id, iki.id]]);
      assert.deepEqual(new Map(yerler.map((y) => [y.konum, Number(y.m)])), new Map([[konum, 5], [digeri, 5]]));
      await denge();
    });
    test('9: kardeşlerin satırları tek sırayla kilitlenir; öncekini beklerken sonrakini tutmaz', async () => {
      const { e, bes, uc, iki } = await kur();
      await say(uc, 5); await say(bes, 4); await say(iki, 1); await say(iki, 1); await say(bes, 1);
      const satir = async (k: Kol): Promise<number> => ekle("SELECT id::int AS id FROM stok_bakiye WHERE parti_id = (SELECT parti_id FROM stok_hareketi WHERE uretim_emri_id = $1 AND giris_kaynagi = 'uretim')", [k.id]);
      const [once, sonra] = [await satir(iki), await satir(bes)];
      assert.ok(once < sonra);
      let bekleyen: Promise<string | null> | undefined;
      await o().vt.tx(async (db) => {
        await db.sorgu('SELECT id FROM stok_bakiye WHERE id = $1 FOR UPDATE', [once]);
        bekleyen = say(uc, -2);
        const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
        while ((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid]))!.n === 0) await setImmediate();
        await db.sorgu('SELECT id FROM stok_bakiye WHERE id = $1 FOR UPDATE NOWAIT', [sonra]);
      });
      assert.equal(await bekleyen, null);
      assert.deepEqual(await stokta(e), { istasyon: 10 });
      await denge();
    });
    test('9: parça taşınırken azaltmak kilitlenmez; toplam her koşuda doğru', async () => {
      for (let i = 0; i < 5; i += 1) {
        const { e, bes, uc, iki } = await kur();
        await say(uc, 4); await say(iki, 2); await say(bes, 5);
        // Azaltma önce biterse girişin tek parçası kalkmıştır: gönderme "0 var" ile reddedilir, sayım uyarısız geçer.
        const [uyari, ret] = await Promise.all([say(uc, -1), cikar(bes, 1).then(() => null, (h: unknown) => String(h))]);
        if (ret !== null) { assert.match(ret, /Burada 0 var; fazlası gönderilemez/); assert.equal(uyari, null); }
        const kalan = uyari === null ? 10 : 11;
        assert.equal(await toplam(e), kalan);
        await denge();
      }
    });
    test('9: iki kardeş aynı anda azaltır; toplam her koşuda doğru', async () => {
      for (let i = 0; i < 5; i += 1) {
        const { e, bes, uc, iki } = await kur(i % 2 === 1);
        await say(uc, 4); await say(iki, 3); await say(bes, 5);
        assert.equal(await toplam(e), 12);
        await Promise.all([say(uc, -1), say(iki, -1)]);
        assert.deepEqual([await stokta(e), await yeni(bes, uc, iki)], [{ istasyon: 10 }, [0, 0, 0]]);
        await denge();
      }
    });
  }
});
