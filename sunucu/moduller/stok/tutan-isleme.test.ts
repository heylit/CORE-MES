import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { payTemizliginiDurdur } from '#cekirdek/test-pay.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import * as sorgular from './sorgular.ts';
import { dilimleriIsle, tutmaDonusumunuYaz, tutmayiDevret, tutmaHareketiniYaz, tutmaKapanisiniYaz } from './servis/tutan.ts';

// 5563 3b-1: dilimler hareket defterinden işlenir. Veriler uydurmadır.
describe('tutulan parçanın dilimleri: defterden işleme (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yonetici = 0, kart = 0, urun = 0, konum = 0, ikinci = 0, ucuncu = 0, sira = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    return ortam;
  };
  const ekle = async (sql: string, p: readonly unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const yeniKart = async (): Promise<number> => (await o().sahip.tek<{ no: number }>(
    `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
     VALUES ($1, 'sarf', 'TT-', $2, 'aktif', $3, $4, $4) RETURNING no`, [`tt-${String(++sira)}`, sira, JSON.stringify({ id: `tt-${String(sira)}`, com: { ad: 'Deneme' } }), yonetici]))!.no;
  type Uc = { konum: number; kalite: 'serbest' | 'red' };
  const bakiye = async (db: Db, malzeme: number, u: Uc, fark: number): Promise<void> => {
    const eski = await db.tek<{ id: number; miktar: string }>('SELECT id, miktar FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND parti_id IS NULL AND kalite_durumu = $3 FOR UPDATE', [malzeme, u.konum, u.kalite]);
    if (eski === null) await db.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris, kalite_durumu) VALUES ($1, $2, $3, now(), $4)', [malzeme, u.konum, fark, u.kalite]);
    else if (Number(eski.miktar) + fark === 0) await db.sorgu('DELETE FROM stok_bakiye WHERE id = $1', [eski.id]);
    else await db.sorgu('UPDATE stok_bakiye SET miktar = miktar + $2::numeric WHERE id = $1', [eski.id, fark]);
  };
  const hareketYaz = async (db: Db, malzeme: number, miktar: number, kaynak: Uc | null, hedef: Uc | null, geriAlinanId: number | null = null): Promise<number> => {
    const id = await sorgular.hareketYaz(db, {
      tur: geriAlinanId !== null ? 'geri_alma' : kaynak === null ? 'giris' : hedef === null ? 'cikis' : 'transfer', malzemeId: malzeme, partiId: null, partiSecimi: null, kaynakKonumId: kaynak?.konum ?? null, hedefKonumId: hedef?.konum ?? null,
      miktar: String(miktar), onayliEksi: false, girisKaynagi: kaynak !== null || geriAlinanId !== null ? null : 'mal_kabul', cikisNedeni: kaynak !== null && hedef === null && geriAlinanId === null ? 'diger' : null, uretimEmriId: null, geriAlinanId,
      kisiId: yonetici, aciklama: null, kaynakStatuId: null, hedefStatuId: null, kaynakKaliteDurumu: kaynak?.kalite ?? null, hedefKaliteDurumu: hedef?.kalite ?? null, isEmriId: null,
    });
    if (kaynak !== null) await bakiye(db, malzeme, kaynak, -miktar);
    if (hedef !== null) await bakiye(db, malzeme, hedef, miktar);
    return id;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);
  const hareket = (miktar: number, kaynak: Uc | null, hedef: Uc | null, malzeme = kart): Promise<number> => tx((db) => hareketYaz(db, malzeme, miktar, kaynak, hedef));
  const tut = (kayit: string, miktar: number, kaynak: Uc, hedef: Uc): Promise<number> => tx(async (db) => {
    const id = await hareketYaz(db, kart, miktar, kaynak, hedef);
    assert.equal(await tutmaHareketiniYaz(db, { tur: 'uygunsuzluk', olay: 'kaliteden', kayit, hareketId: id, kisiId: yonetici }), true);
    return id;
  });
  // Olayı çağıran söyler: kırmızıdan kırmızıya giden hareket kaliteden anlaşılmaz.
  const olayli = (olay: 'tut' | 'birak' | 'cek', tur: 'uygunsuzluk' | 'hatali', kayit: string, miktar: number, kaynak: Uc, hedef: Uc): Promise<number> => tx(async (db) => {
    const id = await hareketYaz(db, kart, miktar, kaynak, hedef);
    assert.equal(await tutmaHareketiniYaz(db, { tur, olay, kayit, hareketId: id, kisiId: yonetici }), true);
    return id;
  });
  const isle = (malzeme = kart): ReturnType<typeof dilimleriIsle> => tx((db) => dilimleriIsle(db, malzeme));
  const dilimler = async (malzeme = kart): Promise<string[]> => (await o().sahip.sorgu<{ d: string }>(
    `SELECT format('%s@%s %s%s [%s]', d.kalite_durumu, CASE d.konum_id WHEN $2 THEN 'bir' ELSE 'iki' END, d.miktar::float8, CASE WHEN d.bilinmiyor THEN ' ?' ELSE '' END,
            (SELECT string_agg((t->>'kayit') || ':' || COALESCE(t->>'hukum', 'acik'), ',' ORDER BY t->>'kayit') FROM jsonb_array_elements(d.tutanlar) t)) AS d
       FROM stok_tutan_dilim d WHERE d.malzeme_id = $1 ORDER BY 1`, [malzeme, konum])).map((x) => x.d);
  const S = (k: number): Uc => ({ konum: k, kalite: 'serbest' }), R = (k: number): Uc => ({ konum: k, kalite: 'red' });

  before(async () => {
    ortam = await testVeritabaniKur('stok_tutan_isleme', { elleStok: true });
    const { sahip, vt } = o();
    await payTemizliginiDurdur(sahip);
    yonetici = await vt.tx((db) => yoneticiOlustur(db, { ad: 'Tutan Yazan', kullaniciAdi: 'tutan-isleme', parola: 'dogru-parola-1' }));
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TT-', 0)");
    const depo = await ekle("INSERT INTO stok_depo (kod, ad) VALUES ($1, 'Deneme depo') RETURNING id", ['TT']);
    konum = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, 'TT-01', 'depo_zemini', 'Deneme') RETURNING id", [depo]);
    ikinci = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, 'TT-02', 'depo_zemini', 'Deneme iki') RETURNING id", [depo]);
    ucuncu = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, 'TT-03', 'depo_zemini', 'Deneme üç') RETURNING id", [depo]);
  });
  beforeEach(async () => { kart = await yeniKart(); urun = await yeniKart(); });
  after(async () => { await ortam?.kaldir(); });

  test('tutulan parça hiç olmamış malzemede iş yapılmaz; ilk tutmadan önceki hareket işlenmez', async () => {
    await hareket(10, null, S(konum));
    assert.deepEqual(await isle(), { atlandi: false, hareket: 0, belirsiz: 0n, tutmayaniBirakti: 0n, bilinmeyeniBirakti: 0n, gecKalanTasima: 0, bakiyeyiAsan: 0, tutanHareket: 0, oncedenBilinmeyen: 0n, takaslanan: 0n });
    await tut('a', 4, S(konum), R(konum));
    assert.equal((await isle()).hareket, 1);
    assert.deepEqual(await dilimler(), ['red@bir 4 [a:acik]']);
    assert.equal((await isle()).hareket, 0, 'işlenen hareket ikinci kez işlenmez');
  });

  test('taşıma, ikinci tutan, hurda kapanışı ve bırakma defterden okunur', async () => {
    await hareket(10, null, S(konum));
    await tut('a', 4, S(konum), R(konum));
    await hareket(3, R(konum), R(ikinci));
    await tut('b', 2, S(konum), R(konum));
    await isle();
    assert.deepEqual(await dilimler(), ['red@bir 1 [a:acik]', 'red@bir 2 [b:acik]', 'red@iki 3 [a:acik]']);
    // b hurda ile kapanır: parça yerinde ve kırmızı kalır, dilim hükmüyle durur.
    await tx((db) => tutmaKapanisiniYaz(db, { tur: 'uygunsuzluk', kayit: 'b', hukum: 'birakmayan', kisiId: yonetici }));
    await isle();
    assert.deepEqual(await dilimler(), ['red@bir 1 [a:acik]', 'red@bir 2 [b:birakmayan]', 'red@iki 3 [a:acik]']);
    // a bırakır: iki yerdeki parçası serbest olur.
    await tut('a', 3, R(ikinci), S(ikinci));
    await tut('a', 1, R(konum), S(konum));
    const s = await isle();
    assert.deepEqual(await dilimler(), ['red@bir 2 [b:birakmayan]']);
    assert.equal(s.tutmayaniBirakti, 0n);
  });

  test('geç biten işlemin hareketi kaçmaz: küçük kimlikli hareket sonradan görünür', async () => {
    await hareket(10, null, S(konum));
    await tut('a', 4, S(konum), R(konum));
    // A işlemi taşımayı yazar ve bekler; B işlemi sonraki hareketi yazıp biter; okuyan B'yi işler; A sonra biter.
    let birak!: () => void, yazildi!: () => void;
    const bekle = new Promise<void>((c) => { birak = c; }), hazir = new Promise<void>((c) => { yazildi = c; });
    const a = tx(async (db) => { await hareketYaz(db, kart, 3, R(konum), R(ikinci)); yazildi(); await bekle; });
    await Promise.race([hazir, a]);
    await hareket(1, null, S(ikinci));
    assert.equal((await isle()).hareket, 2, 'tutma ve sonraki giriş işlenir; bekleyen işlemin hareketi görünmez');
    assert.deepEqual(await dilimler(), ['red@bir 4 [a:acik]']);
    birak(); await a;
    assert.equal((await isle()).hareket, 1);
    assert.deepEqual(await dilimler(), ['red@bir 1 [a:acik]', 'red@iki 3 [a:acik]']);
  });

  test('geri alınan işlem kimlikte boşluk bırakır, işleme takılmaz', async () => {
    await hareket(10, null, S(konum));
    await tut('a', 4, S(konum), R(konum));
    await assert.rejects(tx(async (db) => { await hareketYaz(db, kart, 3, R(konum), R(ikinci)); throw new Error('vazgeçildi'); }));
    await hareket(2, R(konum), R(ikinci));
    await isle();
    assert.deepEqual(await dilimler(), ['red@bir 2 [a:acik]', 'red@iki 2 [a:acik]']);
  });

  test('dönüşüm: tutulan malzemeden yapılan ürün tutanı taşır', async () => {
    await hareket(10, null, S(konum));
    await tut('a', 4, S(konum), R(konum));
    await tx(async (db) => {
      const cikis = await hareketYaz(db, kart, 4, R(konum), null);
      const giris = await hareketYaz(db, urun, 2, null, R(ikinci));
      assert.equal(await tutmaDonusumunuYaz(db, { cikisHareketId: cikis, girisHareketId: giris, miktar: '4', urunMiktari: '2' }), true);
    });
    await isle();
    assert.deepEqual(await dilimler(), []);
    await isle(urun);
    assert.deepEqual(await dilimler(urun), ['red@iki 2 [a:acik]']);
  });

  // Sonuç, işlemenin ne sıklıkta koştuğuna bağlı değildir: her dizi iki kipte (her adımdan sonra, yalnız sonda) aynı dilimi verir.
  const kapanis = (kayit: string, hukum: 'birakan' | 'birakmayan' | 'yeniden_isle'): Promise<boolean> => tx((db) => tutmaKapanisiniYaz(db, { tur: 'uygunsuzluk', kayit, hukum, kisiId: yonetici }));
  const ikiKipte = async (adimlar: readonly (() => Promise<unknown>)[], beklenen: readonly string[]): Promise<void> => {
    for (const herAdimda of [true, false]) {
      kart = await yeniKart();
      for (const adim of adimlar) { await adim(); if (herAdimda) await isle(); }
      await isle();
      assert.deepEqual(await dilimler(), beklenen, herAdimda ? 'her adımdan sonra işlenince' : 'yalnız sonda işlenince');
    }
  };
  test('iki kip: yeniden işle ile kapanan kaydın parçasını sonraki kayıt bırakır', () => ikiKipte([
    () => hareket(10, null, S(konum)), () => tut('a', 4, S(konum), R(konum)), () => kapanis('a', 'yeniden_isle'), () => tut('b', 4, R(konum), S(konum)),
  ], []));
  test('iki kip: hurda ile kapanan kayıt yeniden açılıp bırakan kararla kapanır ve bırakır', () => ikiKipte([
    () => hareket(10, null, S(konum)), () => tut('a', 4, S(konum), R(konum)), () => kapanis('a', 'birakmayan'), () => tut('a', 4, R(konum), S(konum)), () => kapanis('a', 'birakan'),
  ], []));
  test('iki kip: kısmi bırakmada kalan kırmızı parçanın dilimi hükmüyle durur', () => ikiKipte([
    () => hareket(10, null, S(konum)), () => tut('a', 4, S(konum), R(konum)), () => tut('a', 3, R(konum), S(konum)), () => kapanis('a', 'birakan'),
  ], ['red@bir 1 [a:birakan]']));
  test('iki kip: yaş sırası kayıtta korunur, gidip gelen parçadan sonra da eski dilim taşınır', () => ikiKipte([
    () => hareket(10, null, S(konum)), () => tut('a', 2, S(konum), R(konum)), () => tut('b', 2, S(konum), R(konum)),
    () => hareket(4, R(konum), R(ikinci)), () => hareket(4, R(ikinci), R(konum)), () => hareket(2, R(konum), R(ikinci)),
  ], ['red@bir 2 [b:acik]', 'red@iki 2 [a:acik]']));
  test('iki kip: kapanış, kendisinden sonra tutan aynı kaydı kapatmaz', () => ikiKipte([
    () => hareket(10, null, S(konum)), () => tut('a', 4, S(konum), R(konum)), () => kapanis('a', 'birakmayan'), () => tut('a', 2, S(konum), R(konum)),
  ], ['red@bir 2 [a:acik]', 'red@bir 4 [a:birakmayan]']));

  test('kayıt başladıktan sonra öğrenilen eski giriş: taşınan tutma girişin yerinde bilinmiyor olarak açılır', async () => {
    await hareket(10, null, S(konum));
    await tut('a', 4, S(konum), R(konum));
    const girisId = await tx(async (db) => {
      const cikis = await hareketYaz(db, kart, 4, R(konum), null);
      const giris = await hareketYaz(db, urun, 2, null, R(ikinci));
      await tutmaDonusumunuYaz(db, { cikisHareketId: cikis, girisHareketId: giris, miktar: '4', urunMiktari: '2' });
      return giris;
    });
    await hareket(1, null, S(ikinci), urun);
    await tx(async (db) => {
      const h = await hareketYaz(db, urun, 1, S(ikinci), R(ikinci));
      await tutmaHareketiniYaz(db, { tur: 'uygunsuzluk', olay: 'kaliteden', kayit: 'u', hareketId: h, kisiId: yonetici });
    });
    // Ürünün kaydı kendi tutmasından başlamış ve giriş işlenmeden kalmış gibi: kaynak sonradan işlenir.
    await o().sahip.sorgu("INSERT INTO stok_tutan_islenen (malzeme_id, hareket_id) SELECT malzeme_id, id FROM stok_hareketi WHERE malzeme_id = $1 AND id > $2", [urun, girisId]);
    await o().sahip.sorgu("INSERT INTO stok_tutan_dilim (malzeme_id, konum_id, kalite_durumu, miktar, tutanlar) VALUES ($1, $2, 'red', 1, $3::jsonb)", [urun, ikinci, JSON.stringify([{ tur: 'uygunsuzluk', kayit: 'u', hukum: null, kaldirildi: false }])]);
    assert.equal((await isle(urun)).gecKalanTasima, 1);
    assert.deepEqual(await dilimler(urun), ['red@iki 1 [u:acik]', 'red@iki 2 ? [a:acik]']);
  });

  // Risk G1: ürünün kaydı dönüşümden sonraki bir tutmayla başlasa da sonuç, hangi malzemenin önce işlendiğine bağlı değildir.
  for (const once of ['hammadde', 'urun'] as const) test(`dönüşümden sonra ürün ayrıca tutulur, önce ${once} işlenir: sonuç aynı`, async () => {
    await hareket(10, null, S(konum));
    await tut('a', 4, S(konum), R(konum));
    await tx(async (db) => {
      const cikis = await hareketYaz(db, kart, 4, R(konum), null);
      const giris = await hareketYaz(db, urun, 2, null, R(ikinci));
      await tutmaDonusumunuYaz(db, { cikisHareketId: cikis, girisHareketId: giris, miktar: '4', urunMiktari: '2' });
    });
    await hareket(2, R(ikinci), R(konum), urun);
    await hareket(1, null, S(ikinci), urun);
    await tx(async (db) => {
      const h = await hareketYaz(db, urun, 1, S(ikinci), R(ikinci));
      await tutmaHareketiniYaz(db, { tur: 'uygunsuzluk', olay: 'kaliteden', kayit: 'u', hareketId: h, kisiId: yonetici });
    });
    if (once === 'hammadde') await isle();
    await isle(urun);
    assert.deepEqual(await dilimler(urun), ['red@bir 2 [a:acik]', 'red@iki 1 [u:acik]']);
  });

  // Geri alma: ters olay değil, önceki hâldir. Hareketin kimliği adımlar arasında taşınır.
  const geriAl = (asil: () => number, miktar: number, kaynak: Uc | null, hedef: Uc | null): Promise<number> => tx((db) => hareketYaz(db, kart, miktar, kaynak, hedef, asil()));
  test('iki kip: tutmanın geri alınması yalnız o tutanı siler, "yeniden işle" hükmü durur (15)', async () => {
    let h = 0;
    await ikiKipte([
      () => hareket(10, null, S(konum)), () => tut('z', 4, S(konum), R(konum)), () => kapanis('z', 'yeniden_isle'),
      async () => { h = await olayli('tut', 'uygunsuzluk', 'x', 4, R(konum), R(ikinci)); }, () => geriAl(() => h, 4, R(ikinci), R(konum)),
    ], ['red@bir 4 [z:yeniden_isle]']);
  });
  test('iki kip: bırakmanın geri alınması bütün tutanları önceki hâliyle geri koyar (15)', async () => {
    let h = 0;
    await ikiKipte([
      () => hareket(10, null, S(konum)), () => tut('z', 4, S(konum), R(konum)), () => kapanis('z', 'yeniden_isle'), () => olayli('tut', 'uygunsuzluk', 'x', 4, R(konum), R(ikinci)),
      async () => { h = await tut('x', 4, R(ikinci), S(ikinci)); }, () => geriAl(() => h, 4, S(ikinci), R(ikinci)),
    ], ['red@iki 4 [x:acik,z:yeniden_isle]']);
  });
  test('iki kip: tutulan parçanın çıkışı geri alınır, arada kapanan kayıt son hükmüyle döner (13)', async () => {
    let h = 0;
    await ikiKipte([
      () => hareket(10, null, S(konum)), () => tut('a', 2, S(konum), R(konum)), () => tut('b', 3, S(konum), R(konum)),
      async () => { h = await hareket(5, R(konum), null); }, () => kapanis('a', 'birakmayan'), () => geriAl(() => h, 5, null, R(konum)),
    ], ['red@bir 2 [a:birakmayan]', 'red@bir 3 [b:acik]']);
  });
  test('iki kip: iki tutanlı çıkışın bir kısmı döner, hangisinin döndüğü iki koşuda aynıdır (33)', async () => {
    let h = 0;
    await ikiKipte([
      () => hareket(10, null, S(konum)), () => tut('a', 2, S(konum), R(konum)), () => tut('b', 3, S(konum), R(konum)),
      async () => { h = await hareket(5, R(konum), null); }, () => geriAl(() => h, 2, null, R(konum)),
    ], ['red@bir 2 [a:acik]']);
  });
  test('kayıttan önceki hareketin geri alınması: tutanı bilinmez, uydurulmaz (26)', async () => {
    await hareket(10, null, S(konum));
    await hareket(4, S(konum), R(konum));
    const h = await hareket(4, R(konum), null);
    await tut('a', 1, S(konum), R(konum));
    await tx((db) => hareketYaz(db, kart, 4, null, R(konum), h));
    await isle();
    assert.deepEqual(await dilimler(), ['red@bir 1 [a:acik]', 'red@bir 4 ? []']);
  });

  test('kurulumdan önce tutulmuş parça: bırakma, bölünme ve ret işi düşürmez, eksi dilim doğmaz, ayrıca sayılır (26)', async () => {
    await hareket(20, null, S(konum));
    await hareket(1, null, S(ikinci));
    await hareket(9, S(konum), R(konum)); // olayı olmayan eski tutma
    await olayli('birak', 'hatali', 'eski', 1, R(konum), S(konum));
    assert.deepEqual([(await isle()).hareket, await dilimler()], [0, []], 'malzemede tutma yazılmadan kayıt başlamaz');
    await tut('u', 1, S(ikinci), R(ikinci));
    await olayli('birak', 'hatali', 'eski', 2, R(konum), S(konum));
    const s = await isle();
    assert.deepEqual([s.tutmayaniBirakti, await dilimler()], [2000n, ['red@iki 1 [u:acik]']]);
    // Bölünme: kalan pay yeni kayda geçer; ret yerinde tutar.
    await tx(async (db) => {
      const h = await hareketYaz(db, kart, 2, R(konum), R(ikinci));
      await tutmayiDevret(db, { hareketId: h, kisiId: yonetici, eski: { tur: 'hatali', kayit: 'eski' }, yeni: { tur: 'hatali', kayit: 'yeni' } });
    });
    await olayli('cek', 'hatali', 'eski', 4, R(konum), S(konum));
    await olayli('tut', 'hatali', 'eski', 4, S(konum), R(konum));
    const t = await isle();
    assert.deepEqual([t.bakiyeyiAsan, t.belirsiz, await dilimler()], [0, 0n, ['red@bir 4 [eski:acik]', 'red@iki 1 [u:acik]', 'red@iki 2 [yeni:acik]']]);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_tutan_dilim WHERE miktar <= 0'))!.n, 0);
  });

  test('oranlı girdi: 1 parçaya 2 malzeme, 1 malzemeden 3 parça, kesirli miktar; tutulan ürün sayımı aşmaz (32)', async () => {
    for (const [cikan, giren] of [[4, 2], [2, 6], [0.75, 3], [2.5, 1]] as const) {
      kart = await yeniKart(); urun = await yeniKart();
      await hareket(10, null, S(konum));
      await tut('a', cikan, S(konum), R(konum));
      await tx(async (db) => {
        const cikis = await hareketYaz(db, kart, cikan, R(konum), null), giris = await hareketYaz(db, urun, giren, null, R(ikinci));
        await tutmaDonusumunuYaz(db, { cikisHareketId: cikis, girisHareketId: giris, miktar: String(cikan), urunMiktari: String(giren) });
      });
      await isle();
      assert.equal((await isle(urun)).bakiyeyiAsan, 0);
      assert.deepEqual([await dilimler(), await dilimler(urun)], [[], [`red@iki ${String(giren)} [a:acik]`]]);
    }
  });

  test('işleme hata verirse çağıranın işi sürer, yarım kayıt kalmaz (36)', async () => {
    await hareket(10, null, S(konum));
    await tut('a', 4, S(konum), R(konum));
    await o().sahip.sorgu("ALTER TABLE stok_tutan_dilim ADD CONSTRAINT orn_bozuk CHECK (miktar < 0) NOT VALID");
    try {
      const { ozet, id } = await tx(async (db) => { const s = await dilimleriIsle(db, kart); return { ozet: s, id: await hareketYaz(db, kart, 1, null, S(ikinci)) }; });
      assert.equal(ozet.dustu, true);
      assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE id = $1', [id]))!.n, 1);
      assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_tutan_islenen WHERE malzeme_id = $1', [kart]))!.n, 0);
    } finally { await o().sahip.sorgu('ALTER TABLE stok_tutan_dilim DROP CONSTRAINT orn_bozuk'); }
    await isle();
    assert.deepEqual(await dilimler(), ['red@bir 4 [a:acik]']);
  });

  test('Risk G2: ilk tutma geç biterse kaybolmaz', async () => {
    await hareket(10, null, S(konum));
    let birak!: () => void, yazildi!: () => void;
    const bekle = new Promise<void>((c) => { birak = c; }), hazir = new Promise<void>((c) => { yazildi = c; });
    const a = tx(async (db) => {
      const id = await hareketYaz(db, kart, 4, S(konum), R(konum));
      await tutmaHareketiniYaz(db, { tur: 'uygunsuzluk', olay: 'kaliteden', kayit: 'a', hareketId: id, kisiId: yonetici });
      yazildi(); await bekle;
    });
    await Promise.race([hazir, a]);
    await hareket(5, null, S(ikinci));
    await tut('b', 2, S(ikinci), R(ikinci));
    await isle();
    assert.deepEqual(await dilimler(), ['red@iki 2 [b:acik]']);
    birak(); await a;
    await isle();
    assert.deepEqual(await dilimler(), ['red@bir 4 [a:acik]', 'red@iki 2 [b:acik]']);
  });

  test('Risk G4: montajda iki ayrı malzemenin tutanları aynı ürünün üstüne biner', async () => {
    const ikinciMalzeme = await yeniKart();
    await hareket(10, null, S(konum));
    await tut('a', 2, S(konum), R(konum));
    await hareket(10, null, S(konum), ikinciMalzeme);
    await tx(async (db) => {
      const h = await hareketYaz(db, ikinciMalzeme, 2, S(konum), R(konum));
      await tutmaHareketiniYaz(db, { tur: 'uygunsuzluk', olay: 'kaliteden', kayit: 'b', hareketId: h, kisiId: yonetici });
    });
    await tx(async (db) => {
      const c1 = await hareketYaz(db, kart, 2, R(konum), null), c2 = await hareketYaz(db, ikinciMalzeme, 2, R(konum), null);
      const giris = await hareketYaz(db, urun, 2, null, R(ikinci));
      await tutmaDonusumunuYaz(db, { cikisHareketId: c1, girisHareketId: giris, miktar: '2', urunMiktari: '2' });
      await tutmaDonusumunuYaz(db, { cikisHareketId: c2, girisHareketId: giris, miktar: '2', urunMiktari: '2' });
    });
    await isle(urun);
    assert.deepEqual(await dilimler(urun), ['red@iki 2 [a:acik,b:acik]']);
  });

  test('H1: ilk tutması geç biten işlem parçayı da taşımışsa dilim yeni yerdedir (22)', async () => {
    await hareket(10, null, S(konum));
    let birak!: () => void, yazildi!: () => void;
    const bekle = new Promise<void>((c) => { birak = c; }), hazir = new Promise<void>((c) => { yazildi = c; });
    const a = tx(async (db) => {
      const id = await hareketYaz(db, kart, 4, S(konum), R(konum));
      await tutmaHareketiniYaz(db, { tur: 'uygunsuzluk', olay: 'kaliteden', kayit: 'a', hareketId: id, kisiId: yonetici });
      await hareketYaz(db, kart, 3, R(konum), R(ikinci));
      yazildi(); await bekle;
    });
    await Promise.race([hazir, a]);
    await hareket(5, null, S(ucuncu));
    await tut('b', 2, S(ucuncu), R(ucuncu));
    await isle();
    assert.deepEqual(await dilimler(), ['red@iki 2 [b:acik]']);
    birak(); await a;
    assert.equal((await isle()).bakiyeyiAsan, 0);
    assert.deepEqual(await dilimler(), ['red@bir 1 [a:acik]', 'red@iki 2 [b:acik]', 'red@iki 3 [a:acik]']);
  });

  test('dilim toplamı yerin bakiyesini aşarsa o yerin dilimleri bilinmiyor olur (yutulan olay, silinen hareket)', async () => {
    await hareket(10, null, S(konum));
    await tut('a', 4, S(konum), R(konum));
    assert.equal((await isle()).bakiyeyiAsan, 0);
    // Bırakma olayı yazılamamış gibi: hareket var, olayı yok; dilim serbest yere taşınır. Kırmızı bakiye defter dışı azalırsa dilim tutmaz.
    await o().sahip.sorgu("UPDATE stok_bakiye SET miktar = 1 WHERE malzeme_id = $1 AND kalite_durumu = 'red'", [kart]);
    assert.equal((await isle()).bakiyeyiAsan, 1);
    assert.deepEqual(await dilimler(), ['red@bir 4 ? [a:acik]']);
  });

  test('olay yazımı hata verirse stok işlemi sürer', async () => {
    await hareket(10, null, S(konum));
    const id = await tx(async (db) => {
      const h = await hareketYaz(db, kart, 4, S(konum), R(konum));
      assert.equal(await tutmaHareketiniYaz(db, { tur: 'uygunsuzluk', olay: 'kaliteden', kayit: ' ', hareketId: h, kisiId: yonetici }), false, 'boş kayıt kimliği kısıta takılır');
      return h;
    });
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE id = $1', [id]))!.n, 1);
  });
});
