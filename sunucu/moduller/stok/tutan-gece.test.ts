import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { defterFarklariCevabi, type TutanKaydiKarti } from '#paylasilan/sozlesme/stok.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { ilkParcaKaydi, tutmaHareketiniYaz } from './servis/tutan.ts';
import { serbesteGirenler } from './sorgular/tutan/sorgular.ts';
import { type GeceSecenegi, tutanGeceIsi, tutanKaydiKarti } from './tutan-gece.ts';

// 5563 3b-1c: gece işi. Her gece aynı günde koşar; sıradaki geceden önce yazılmış geceler bir gün eskitilir. Veriler uydurmadır (ORN-).
describe('5563 tutulan parça kaydının gece karşılaştırması (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = gecenKararOrtami('stok_tutan_gece');
  const { ac, adimaSay, ayarla, ekle, gecir, istek, kapat, kararVer, o, olur, sorulan, tamir, uygunsuzlukAc, yer } = t;
  const sahip = () => o().sahip;
  const AYAR = 'stok.gece-is-karsilastirmasi';
  type Sonuc = NonNullable<TutanKaydiKarti['sonuc']>;
  const eskit = async (): Promise<void> => { for (const tablo of ['stok_tutan_gece', 'stok_tutan_gece_malzeme']) for (const n of [1001, -1000]) await sahip().sorgu(`UPDATE ${tablo} SET gun = gun - $1::int`, [n]); };
  const kos = async (g: GeceSecenegi = {}): Promise<Sonuc> => {
    await ayarla(AYAR, true);
    await eskit();
    await tutanGeceIsi(o().vt, undefined, { surecBasi: 0, ...g });
    return (await o().vt.okumaTx((db) => tutanKaydiKarti(db)))!.sonuc!;
  };
  const farki = (s: Sonuc): unknown => [s.durum, Object.fromEntries(s.turler.map((x) => [x.tur, Number(x.miktar)]))];
  // Son gecede sonucu yazılan kapanışlar.
  const kapanislar = async (): Promise<string[]> => (await sahip().tek<{ k: { sinif: string; fazla: string; az: string; bekleyen: string }[] }>('SELECT kapanislar AS k FROM stok_tutan_gece ORDER BY gun DESC LIMIT 1'))!.k
    .map((k) => [k.sinif, ...(['fazla', 'az', 'bekleyen'] as const).flatMap((ad) => (Number(k[ad]) === 0 ? [] : [`${ad} ${String(Number(k[ad]))}`]))].join(' '));
  let sira = 0;
  const kimlik = (): string => `ORN-TG-${String(sira += 1)}`;
  // Önceki denemenin kaydı silinir, parçası bakiyede kalır: başlangıç gecesi onu "kayıttan önce" sayar.
  const bastan = async (adimlar: 2 | 4 = 2): Promise<Emir> => {
    await sahip().tx(async (db) => {
      for (const tablo of ['gece', 'gece_malzeme', 'dilim', 'islenen', 'tasinan', 'donusum', 'olayi']) {
        await db.sorgu(`ALTER TABLE stok_tutan_${tablo} DISABLE TRIGGER USER`);
        await db.sorgu(`DELETE FROM stok_tutan_${tablo}`);
        await db.sorgu(`ALTER TABLE stok_tutan_${tablo} ENABLE TRIGGER USER`);
      }
    });
    const e = await ac({ adimlar });
    await kos();
    return e;
  };
  // Tutması yazılmamış gibi: olayları ve kaydı yok, sıradaki gece ilktir.
  const kayittanOnce = (e: Emir): Promise<void> => sahip().tx(async (db) => {
    await db.sorgu('ALTER TABLE stok_tutan_olayi DISABLE TRIGGER USER');
    await db.sorgu('DELETE FROM stok_tutan_olayi o USING stok_hareketi h WHERE h.id = o.hareket_id AND h.parti_id = $1', [e.parti]);
    await db.sorgu('ALTER TABLE stok_tutan_olayi ENABLE TRIGGER USER');
    await db.sorgu('DELETE FROM stok_tutan_gece');
  });
  const dilimle = (sql: string, e: Emir): Promise<unknown> => sahip().sorgu(sql, [e.parti]);
  afterEach(async () => { await ayarla(AYAR, null); });

  test('ayar kapalıyken koşmaz, hiçbir şey yazmaz, kart yoktur (1)', async () => {
    const e = await ac({ adimlar: 2 });
    await adimaSay(e, 10, 3, true);
    await ayarla(AYAR, false);
    assert.equal((await tutanGeceIsi(o().vt))?.durum, 'bekliyor');
    assert.equal(await ekle('SELECT ((SELECT count(*) FROM stok_tutan_gece) + (SELECT count(*) FROM stok_tutan_gece_malzeme) + (SELECT count(*) FROM stok_tutan_dilim))::int AS id', []), 0);
    assert.equal(await o().vt.okumaTx((db) => tutanKaydiKarti(db)), null);
    await ayarla(AYAR, true);
    assert.deepEqual(await o().vt.okumaTx((db) => tutanKaydiKarti(db)), { zaman: null, guncel: false, sonuc: null });
  });
  test('gelmeden sayılan parça teslimle lotuna kavuşunca gece fark bulmaz', async () => {
    const e = await bastan(4);
    await adimaSay(e, 10, 4); await adimaSay(e, 20, 2, true); await gecir(e, 1);
    assert.deepEqual(farki(await kos()), ['temiz', {}], 'karardan önce');
    await kararVer(e, 20, 'ret'); await gecir(e, 1);
    assert.deepEqual(farki(await kos()), ['temiz', {}], 'retten sonra');
  });
  for (const bilinir of [true, false]) test(`gelmeden sayılıp kayıttan önce tutulmuş parça lotuna kavuşunca ancak önceden biliniyorsa açıklanır: ${bilinir ? 'biliniyor' : 'bilinmiyor'}`, async () => {
    const e = await bastan(4);
    await adimaSay(e, 10, 4); await adimaSay(e, 20, 1, true);
    await sahip().tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_tutan_olayi DISABLE TRIGGER USER');
      await db.sorgu('DELETE FROM stok_tutan_olayi');
      await db.sorgu('ALTER TABLE stok_tutan_olayi ENABLE TRIGGER USER');
      await db.sorgu('DELETE FROM stok_tutan_gece');
    });
    await kos();
    if (!bilinir) await sahip().sorgu(`UPDATE stok_tutan_gece SET bilinen = jsonb_set(bilinen, '{satirlar}', jsonb_path_query_array(bilinen, '$.satirlar[*] ? (@.p != null)'))`);
    await gecir(e, 1);
    assert.deepEqual((await kos()).turler.map((x) => [x.tur, Number(x.miktar)]), bilinir ? [] : [['kayitsiz', 1]]);
  });
  test('önceki operasyonda kırmızı duran parça gelmeden sayılınca kırmızı yazılır; nedeni bilinir', async () => {
    const e = await bastan(4), k = kimlik();
    await adimaSay(e, 10, 3); await uygunsuzlukAc(k, e.parti, 3, e); await gecir(e, 1, 'red');
    await adimaSay(e, 20, 2);
    assert.equal(Number(await ekle(`SELECT sum(miktar)::int AS id FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL AND kalite_durumu = 'red' AND miktar > 0`, [yer.hm])), 1);
    assert.deepEqual(farki(await kos()), ['temiz', {}]);
  });
  // Aynı giriş, onaylı eksiden gelmemiş ya da kendi kararını bekliyor olsaydı tutması yazılmış olmalıydı: olaysız yol sayılıp örtülmez.
  for (const [ad, sql] of [
    ['onaylı eksiden gelmemişse', 'UPDATE stok_hareketi SET onayli_eksi = false, eksi_onay_kaynagi = NULL WHERE id = $1'],
    ['kendi kararını bekliyorsa', "UPDATE stok_hareketi SET aciklama = aciklama || ' · kararını bekler' WHERE id = $1"],
  ] as const) test(`tutması yazılmamış kırmızı giriş ${ad} farktır`, async () => {
    const e = await bastan(4), k = kimlik();
    await adimaSay(e, 10, 3); await uygunsuzlukAc(k, e.parti, 3, e); await gecir(e, 1, 'red');
    await adimaSay(e, 20, 2);
    const id = await ekle(`SELECT max(id)::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND onayli_eksi AND hedef_kalite_durumu = 'red' AND hedef_statu_id IS NOT NULL`, [yer.hm]);
    assert.ok(id > 0);
    await sahip().tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
      await db.sorgu(sql, [id]);
      await db.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
    });
    assert.deepEqual((await kos()).turler.map((x) => [x.tur, Number(x.miktar)]), [['kayitsiz', 1]]);
  });

  test('temiz stokta fark yok; aynı gün ikinci koşu bir şey yazmaz; stok hareketi, bakiye ve kalite değişmez (2, 10, 11)', async () => {
    const e = await bastan(), k = kimlik();
    await adimaSay(e, 10, 6);
    await adimaSay(e, 10, 4, true);
    await gecir(e, 2, 'karar_bekliyor');
    await uygunsuzlukAc(k, e.parti, 3, e);
    const stok = () => sahip().sorgu('SELECT * FROM stok_bakiye ORDER BY id'), hareket = () => ekle('SELECT count(*)::int AS id FROM stok_hareketi', []);
    const once = [await stok(), await hareket()];
    const s = await kos();
    assert.deepEqual([farki(s), s.artArda, Number(s.kayitli) > 0], [['temiz', {}], 1, true]);
    assert.deepEqual([await stok(), await hareket()], once);
    await tutanGeceIsi(o().vt, undefined, { surecBasi: 0 });
    assert.equal(await ekle('SELECT count(*)::int AS id FROM stok_tutan_gece', []), 2);
    // Hareketsiz gece bir şey kanıtlamaz: ne ekler ne koparır (22).
    const bos = await kos();
    assert.deepEqual([bos.durum, bos.artArda], ['bos', 1]);
  });
  for (const [ad, sql, beklenen] of [
    ['silinen', 'DELETE FROM stok_tutan_dilim WHERE parti_id = $1', { kayitsiz: 4 }],
    ['büyütülen', 'UPDATE stok_tutan_dilim SET miktar = miktar + 1 WHERE parti_id = $1', { 'stokta-yok': 1 }],
    ['serbeste kopyalanan', "INSERT INTO stok_tutan_dilim (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, tutanlar, yas) SELECT malzeme_id, konum_id, parti_id, statu_id, 'serbest', 1, tutanlar, yas FROM stok_tutan_dilim WHERE parti_id = $1", { serbestte: 1 }],
    ['bilinmeyen yapılan', 'UPDATE stok_tutan_dilim SET bilinmiyor = true WHERE parti_id = $1', { bilinmeyen: 4 }],
  ] as const) {
    test(`kaydın ${ad} parçası açıklanamayan farktır ve sayıyı koparır (3)`, async () => {
      const e = await bastan();
      await adimaSay(e, 10, 4, true);
      assert.deepEqual(farki(await kos()), ['temiz', {}]);
      // İşleme fazlayı kendisi de "bilinmiyor"a çevirir; karşılaştırmanın gördüğü, işlemeden sonraki bozmadır.
      const s = await kos({ karsilastirmadanOnce: async () => { await dilimle(sql, e); } });
      assert.deepEqual([farki(s), s.artArda, s.farklar.length], [['farkli', beklenen], 0, 1]);
      if (s.farklar[0]!.tur !== 'bilinmeyen') assert.deepEqual([s.farklar[0]!.konumKod === null, s.farklar[0]!.hareketler.length > 0], [false, true]);
    });
  }
  test('kayıttan önce tutulmuş parça bilinendir, ertesi gece artamaz; sayım fazlası olaysız yoldur (4, 14)', async () => {
    const e = await bastan();
    await adimaSay(e, 10, 4, true);
    await kayittanOnce(e);
    const ilk = await kos();
    assert.deepEqual([farki(ilk), Number(ilk.onceden) >= 4], [['ilk', {}], true]);
    assert.deepEqual((await kos()).turler, []);
    await sahip().sorgu("UPDATE stok_bakiye SET miktar = miktar + 1 WHERE parti_id = $1 AND kalite_durumu = 'karar_bekliyor'", [e.parti]);
    assert.deepEqual(farki(await kos()), ['farkli', { kayitsiz: 1 }]);
  });
  test('kilidi başkasında olan malzeme işlenemez, ötekiler işlenir; gece temiz sayılmaz ve sayı kopar (5)', async () => {
    const e = await bastan();
    await adimaSay(e, 10, 4, true);
    assert.equal((await kos()).artArda, 1);
    await adimaSay(e, 10, 1, true);
    let s!: Sonuc;
    await sahip().tx(async (db) => { await islemKilidiAl(db, 'stok_tutan', yer.hm); s = await kos(); });
    assert.deepEqual([farki(s), s.artArda, s.islenemeyen], [['yarim', {}], 0, 1]);
    assert.deepEqual(farki(await kos()), ['temiz', {}]);
  });
  test('işleme ile karşılaştırma arasında sayılan parça fark değildir, malzemesi işlenemedi sayılır (6, 16)', async () => {
    const e = await bastan();
    await adimaSay(e, 10, 4, true);
    const s = await kos({ karsilastirmadanOnce: async () => { await adimaSay(e, 10, 2, true); } });
    assert.deepEqual([farki(s), s.islenemeyen], [['yarim', {}], 1]);
    assert.deepEqual(farki(await kos()), ['temiz', {}]);
  });
  // Karşılaştırılamayan gecede işlenirken bulunan sayılar, malzeme karşılaştırıldığı gece okunur.
  test('tutmayan kayıt parça bıraktı, o gece karşılaştırılamadı: fark ertesi gece görünür, bir kez (23)', async () => {
    const e = await bastan(), k = kimlik();
    await adimaSay(e, 10, 6);
    await uygunsuzlukAc(k, e.parti, 2, e);
    await kos();
    await tamir(k);
    // Bırakan hareket, parçayı hiç tutmamış bir kaydın adını taşır.
    await sahip().tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_tutan_olayi DISABLE TRIGGER USER');
      await db.sorgu("UPDATE stok_tutan_olayi SET kayit = 'ORN-TG-yabanci' WHERE kayit = $1 AND olay <> 'tut'", [k]);
      await db.sorgu('ALTER TABLE stok_tutan_olayi ENABLE TRIGGER USER');
    });
    assert.equal((await kos({ karsilastirmadanOnce: async () => { await adimaSay(e, 10, 1); } })).durum, 'yarim');
    const s = await kos();
    assert.deepEqual([s.durum, s.turler.some((x) => x.tur === 'tutmayani-birakan')], ['farkli', true]);
    assert.equal((await kos()).turler.some((x) => x.tur === 'tutmayani-birakan'), false);
  });
  test('ilk gece karşılaştırılamayan malzemenin kayıttan önceki parçası ertesi gece fark değildir (23)', async () => {
    const e = await bastan();
    await adimaSay(e, 10, 4, true);
    await kayittanOnce(e);
    const ara = { karsilastirmadanOnce: async () => { await adimaSay(e, 10, 1, true); } };
    assert.equal((await kos(ara)).durum, 'yarim');
    assert.deepEqual((await kos(ara)).turler, []);
    const s = await kos();
    assert.deepEqual([s.turler, Number(s.onceden) >= 4], [[], true]);
  });
  test('süre dolunca kalan malzeme ertesi geceye kalır ve sıra ondan başlar (7)', async () => {
    const e = await bastan();
    await adimaSay(e, 10, 4, true);
    const s = await kos({ sureMs: 0 });
    assert.deepEqual([s.durum, s.islenemeyen > 0, s.turler], ['yarim', true, []]);
    assert.deepEqual(farki(await kos()), ['temiz', {}]);
  });
  test('yutulan yazma hatası gece satırına bir kez girer; yeniden başlayan gün temiz değildir ama sayıyı koparmaz (18)', async () => {
    const e = await bastan();
    await adimaSay(e, 10, 4, true);
    assert.equal((await kos()).artArda, 1);
    await adimaSay(e, 10, 1, true);
    const y = await kos({ surecBasi: Date.now() });
    assert.deepEqual([y.durum, y.artArda], ['yeniden', 1]);
    assert.equal(await o().vt.tx((db) => tutmaHareketiniYaz(db, { ...ilkParcaKaydi(e.id, null), olay: 'tut', hareketId: 2_000_000_000, kisiId: null })), false);
    const s = await kos();
    assert.deepEqual([s.durum, s.yutulan, s.artArda], ['yarim', 1, 0]);
    assert.equal((await kos()).yutulan, 0);
  });
  for (const [mrb, adet, sinif] of [['Tamir (müşteri onaylı)', 8, 'esit'], ['Tamir (müşteri onaylı)', 3, 'kismi'], ['Olduğu gibi kullan', 8, 'esit'], ['Yeniden işle', 8, 'esit'], ['Hurda', 0, 'birakmayan'], ['İade', 0, 'birakmayan']] as const) {
    test(`kapanış: 8 parçanın ${String(adet)} tanesi "${mrb}" ile bırakılır, iki hesap aynıdır (8, 15)`, async () => {
      const e = await bastan(), k = kimlik();
      await adimaSay(e, 10, 8);
      await uygunsuzlukAc(k, e.parti, 8, e);
      const p = (await sorulan(k))[0]!;
      await kapat(k, mrb, adet === 0 ? [] : [{ partiId: p.partiId, miktar: String(adet) }]);
      const s = await kos();
      assert.deepEqual([s.turler, await kapanislar(), s.kapanis[sinif]], [[], [sinif], 1]);
      await kos();
      assert.deepEqual(await kapanislar(), [], 'kapanış bir kez karşılaştırılır');
    });
  }
  test('kapanıştan önce bozulan kayıt doğru yöne yazılır: çok ve az (8)', async () => {
    for (const [ek, beklenen] of [['miktar + 2', 'fark fazla 2'], ['miktar - 2', 'fark az 2']] as const) {
      const e = await bastan(), k = kimlik();
      await adimaSay(e, 10, 10);
      await uygunsuzlukAc(k, e.parti, 8, e);
      await kos();
      await dilimle(`UPDATE stok_tutan_dilim SET miktar = ${ek} WHERE parti_id = $1`, e);
      await tamir(k);
      await kos();
      assert.deepEqual(await kapanislar(), [beklenen]);
    }
  });
  test('kararını bekleyen parça kapanışta yeniden bekler: iki hesapta da ayrı sütundur (15)', async () => {
    const e = await bastan(), k = kimlik();
    await adimaSay(e, 10, 3);
    await adimaSay(e, 10, 4, true);
    await uygunsuzlukAc(k, e.parti, 7, e);
    await tamir(k);
    const s = await kos();
    assert.deepEqual([farki(s), await kapanislar()], [['temiz', {}], ['esit']]);
  });
  test('kayıttan önce tutulmuş parça uygunsuzluğa alınınca gece temizdir, kapanışı karşılaştırılamaz (22)', async () => {
    const e = await bastan(), k = kimlik();
    await adimaSay(e, 10, 5, true);
    await kayittanOnce(e);
    await kos();
    await uygunsuzlukAc(k, e.parti, 2, e);
    assert.deepEqual((await kos()).turler, []);
    await tamir(k);
    const s = await kos();
    assert.deepEqual([s.turler, await kapanislar()], [[], ['karsilastirilamadi']]);
  });
  // Lotta başka açık uygunsuzluk varken stok hiçbir parçayı bırakmaz; kayıt birincinin parçasını bırakırdı.
  test('iki uygunsuzluk aynı gün kapanır: her kapanış kendi anıyla karşılaştırılır (15)', async () => {
    const e = await bastan(), [a, b] = [kimlik(), kimlik()];
    await adimaSay(e, 10, 9);
    await uygunsuzlukAc(a, e.parti, 4, e);
    await uygunsuzlukAc(b, e.parti, 3, e);
    await tamir(a);
    await tamir(b);
    const s = await kos();
    assert.deepEqual([s.turler, await kapanislar()], [[], ['aciklanan', 'esit']]);
  });
  // Kırmızı malzemeden sayılan ürün de aynı uygunsuzluktadır: kapanışın iki malzemesi vardır.
  const ikiMalzemeli = async (): Promise<string> => {
    const e = await ac({ adimlar: 2 }), k = kimlik();
    await adimaSay(e, 10, 5);
    await uygunsuzlukAc(k, e.parti, 37);
    await gecir(e, 3);
    await gecir(e, 2, 'red');
    await adimaSay(e, 20, 5);
    await tamir(k);
    return k;
  };
  test('kapanışın iki malzemesinden biri işlenemezse ertesi geceye kalır; sonuç tek koşudakiyle aynıdır (15, 17)', async () => {
    await bastan();
    await ikiMalzemeli();
    const tek = await kos(), beklenen = await kapanislar();
    assert.deepEqual([tek.turler, beklenen.length, beklenen[0]!.startsWith('fark')], [[], 1, false]);
    await bastan();
    await ikiMalzemeli();
    let s!: Sonuc;
    await sahip().tx(async (db) => { await islemKilidiAl(db, 'stok_tutan', yer.hm); s = await kos(); });
    assert.deepEqual([s.durum, s.bekleyenKapanis, await kapanislar()], ['yarim', 1, []]);
    const sonraki = await kos();
    assert.deepEqual([sonraki.turler, sonraki.bekleyenKapanis, await kapanislar()], [[], 0, beklenen]);
  });
  test('işlenirken düşen malzeme sayılır, yarım yazılmaz, ötekiler işlenir; ertesi gece tamamlanır (17)', async () => {
    const e = await bastan(), m = await ekle('SELECT malzeme_id AS id FROM stok_parti WHERE id = $1', [e.parti]), urunsuz = await ac({ girdisiz: true, adimlar: 2 });
    await adimaSay(e, 10, 4, true);
    await adimaSay(urunsuz, 10, 3, true);
    await adimaSay(urunsuz, 20, 3);
    const dilimi = () => ekle('SELECT count(*)::int AS id FROM stok_tutan_dilim WHERE malzeme_id = $1', [m]), once = await dilimi();
    await sahip().sorgu(`CREATE FUNCTION orn_dusur() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.malzeme_id = ${String(m)} THEN RAISE EXCEPTION 'ORN'; END IF; RETURN NEW; END $$`);
    await sahip().sorgu('CREATE TRIGGER orn_dusur BEFORE INSERT ON stok_tutan_dilim FOR EACH ROW EXECUTE FUNCTION orn_dusur()');
    let s!: Sonuc;
    try { s = await kos(); } finally { await sahip().sorgu('DROP FUNCTION orn_dusur CASCADE'); }
    assert.deepEqual([farki(s), s.islenemeyen, await dilimi() - once], [['yarim', {}], 1, 0]);
    assert.deepEqual([farki(await kos()), await dilimi() > once], [['temiz', {}], true]);
  });
  test('karşılaştırılmış kapanıştan sonra hurdaya giden parça yeni kapanış açmaz, fark üretmez (15)', async () => {
    const e = await bastan(), k = kimlik();
    await adimaSay(e, 10, 6);
    await uygunsuzlukAc(k, e.parti, 6, e);
    await tamir(k);
    assert.deepEqual([(await kos()).kapanis.esit, await kapanislar()], [1, ['esit']]);
    await t.elleDus(e, 2, 'serbest');
    const s = await kos();
    assert.deepEqual([s.turler, s.kapanis.esit, await kapanislar()], [[], 1, []]);
  });
  test('kayıt silinince ("Sıfırdan başla") eski geceler yeni sayıya karışmaz (21)', async () => {
    const e = await bastan();
    await adimaSay(e, 10, 4, true);
    assert.equal((await kos()).artArda, 1);
    await bastan();
    const s = (await o().vt.okumaTx((db) => tutanKaydiKarti(db)))!.sonuc!;
    assert.deepEqual([s.durum, s.artArda, s.gece], ['ilk', 0, 1]);
  });
  test('kapanışın bırakması gecenin sırasından bağımsızdır: her adımda işlemek ile bir kez işlemek aynı sonucu verir (20)', async () => {
    const sonuclar: unknown[] = [];
    for (const herAdimda of [true, false]) {
      const e = await bastan(), k = kimlik(), ara = async (): Promise<void> => { if (herAdimda) await kos(); };
      await adimaSay(e, 10, 5); await ara();
      await adimaSay(e, 10, 3, true); await ara();
      await uygunsuzlukAc(k, e.parti, 6, e); await ara();
      await kararVer(e, 10, 'onay'); await ara();
      await tamir(k, 2);
      sonuclar.push([farki(await kos()), await kapanislar()]);
    }
    assert.deepEqual(sonuclar[0], sonuclar[1]);
  });
  test('önce kimin tuttuğu bilinmeyen parça son operasyonda sayılınca nedeni ürüne geçer: geceler temiz kalır, fazlası farktır (24)', async () => {
    const e = await bastan();
    await adimaSay(e, 10, 5, true);
    await kayittanOnce(e);
    await kos();
    await uygunsuzlukAc(kimlik(), e.parti, 3, e);
    // Üçü gece bilinir, sonra sayılır; aynı ara içinde alınıp sayılan da öyledir.
    for (const once of [true, false]) {
      if (once) assert.deepEqual((await kos()).turler, []);
      else await uygunsuzlukAc(kimlik(), e.parti, 2, e);
      await gecir(e, once ? 2 : 3, 'red');
      await adimaSay(e, 20, once ? 2 : 3);
      for (const ne of ['sayıldığı gece', 'ertesi gece']) assert.deepEqual((await kos()).turler, [], `${String(once)} ${ne}`);
    }
    const urunun = (n: number): Promise<unknown> => sahip().sorgu("UPDATE stok_tutan_dilim d SET miktar = miktar + $2::int WHERE id = (SELECT id FROM stok_tutan_dilim x WHERE x.parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $1) AND x.kalite_durumu = 'red' ORDER BY id LIMIT 1)", [e.id, n]);
    assert.deepEqual(farki(await kos({ karsilastirmadanOnce: async () => { await urunun(1); } })), ['farkli', { bilinmeyen: 1 }]);
    await urunun(-1);
    // Sayım azaltılınca parça ham maddeye döner, nedeni de.
    await adimaSay(e, 20, -2);
    for (const ne of ['azaltıldığı gece', 'ertesi gece']) assert.deepEqual((await kos()).turler, [], ne);
  });
  test('önce kimin tuttuğu bilinmeyen parçayı veren malzeme o gece karşılaştırılamazsa ürün de bekler, ertesi gece ikisi de temizdir (24)', async () => {
    for (const hangisi of ['ham madde', 'ürün']) {
      const e = await bastan(), urun = await ekle('SELECT malzeme_no AS id FROM uretim_emri WHERE id = $1', [e.id]);
      await adimaSay(e, 10, 5, true);
      await kayittanOnce(e);
      await kos();
      await uygunsuzlukAc(kimlik(), e.parti, 3, e);
      await kos();
      await gecir(e, 2, 'red');
      await adimaSay(e, 20, 2);
      let s!: Sonuc;
      if (hangisi === 'ham madde') s = await kos({ karsilastirmadanOnce: async () => { await adimaSay(e, 10, 1); } });
      else await sahip().tx(async (db) => { await islemKilidiAl(db, 'stok_tutan', urun); s = await kos(); });
      assert.deepEqual([s.durum, s.turler, s.islenemeyen], ['yarim', [], hangisi === 'ham madde' ? 2 : 1], hangisi);
      for (const ne of ['ertesi', 'sonraki']) assert.deepEqual((await kos()).turler, [], `${hangisi} ${ne}`);
    }
  });
  test('kapanışta kararı verilemediği için açılan parça satırda da bilinir: fazlası farktır (25)', async () => {
    const e = await bastan(), k = kimlik();
    await kararVer(e, 10, 'onay');
    await adimaSay(e, 20, 4);
    await kararVer(e, 10, 'ret');
    await adimaSay(e, 10, 2, true);
    await uygunsuzlukAc(k, e.parti, 2, e);
    await kos();
    await tamir(k);
    for (const ne of ['kapandığı gece', 'ertesi gece']) assert.deepEqual((await kos()).turler, [], ne);
    const acik = (): Promise<number> => ekle("SELECT COALESCE(sum(miktar), 0)::int AS id FROM stok_tutan_dilim WHERE parti_id = $1 AND kalite_durumu = 'serbest'", [e.parti]);
    const boz = (n: number): Promise<unknown> => dilimle(`UPDATE stok_tutan_dilim SET miktar = miktar + ${String(n)} WHERE id = (SELECT id FROM stok_tutan_dilim WHERE parti_id = $1 AND kalite_durumu = 'serbest' ORDER BY id LIMIT 1)`, e);
    assert.equal(await acik(), 2);
    assert.deepEqual(farki(await kos({ karsilastirmadanOnce: async () => { await boz(1); } })), ['farkli', { serbestte: 1 }]);
    await boz(-1);
    // Geçirilince bekleyen eksi onunla kapanır: parça da kaydı da gider.
    await gecir(e, 1);
    assert.deepEqual([(await kos()).turler, await acik()], [[], 0]);
  });
  test('bir malzeme karşılaştırılamadı: ötekilerin önceki gece okunmuş girişi yeniden okunmaz, eksiği örtmez (23)', async () => {
    const e = await bastan(), oteki = await ac({ adimlar: 2, girdisiz: true });
    await adimaSay(e, 10, 4, true);
    const once = Number((await kos()).olaysiz);
    // Ötekinin ürünü: önceki adımın kararını bekleyen iki parça olaysız girer.
    await adimaSay(oteki, 10, 5, true);
    await adimaSay(oteki, 20, 2);
    await adimaSay(oteki, 20, 3, true);
    const s = await kos({ karsilastirmadanOnce: async () => { await adimaSay(e, 10, 1, true); } });
    assert.deepEqual([s.durum, s.turler, Number(s.olaysiz) - once], ['yarim', [], 2]);
    const bozuk = await kos({ karsilastirmadanOnce: async () => { await sahip().sorgu("UPDATE stok_tutan_dilim SET miktar = miktar - 1 WHERE id = (SELECT max(id) FROM stok_tutan_dilim WHERE parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $1))", [oteki.id]); } });
    assert.deepEqual(farki(bozuk), ['farkli', { kayitsiz: 1 }]);
  });
  test('sonuç hesaplanırken yutulan hata bu gecenin değil ertesi gecenindir (18)', async () => {
    const e = await bastan(), vt = o().vt;
    await adimaSay(e, 10, 4, true);
    await ayarla(AYAR, true);
    await eskit();
    const hata = (): Promise<unknown> => vt.tx((db) => tutmaHareketiniYaz(db, { ...ilkParcaKaydi(e.id, null), olay: 'tut', hareketId: 2_000_000_000, kisiId: null }));
    // Ayar, malzeme listesi ve karşılaştırma okunur; sonuncusunun hatası sayı okunduktan sonradır.
    await tutanGeceIsi({ tx: (f) => vt.tx(f), okumaTx: async (f) => { const s = await vt.okumaTx(f); await hata(); return s; } }, undefined, { surecBasi: 0 });
    assert.equal((await vt.okumaTx((db) => tutanKaydiKarti(db)))!.sonuc!.yutulan, 2);
    assert.deepEqual([(await kos()).yutulan, (await kos()).yutulan], [1, 0]);
  });
  // Kararı verilemediği için kapanışta açılan iki parça: kaydın beklettiği, stokta serbest.
  const acilanIki = async (): Promise<Emir> => {
    const e = await bastan(), k = kimlik();
    await kararVer(e, 10, 'onay'); await adimaSay(e, 20, 4); await kararVer(e, 10, 'ret'); await adimaSay(e, 10, 2, true); await uygunsuzlukAc(k, e.parti, 2, e);
    await kos();
    await tamir(k);
    assert.deepEqual((await kos()).turler, []);
    return e;
  };
  const serbestDilim = (e: Emir): Promise<{ konumId: number; statuId: number | null; miktar: number }[]> =>
    sahip().sorgu(`SELECT konum_id AS "konumId", statu_id AS "statuId", sum(miktar)::float8 AS miktar FROM stok_tutan_dilim WHERE parti_id = $1 AND kalite_durumu = 'serbest' GROUP BY 1, 2 ORDER BY 3`, [e.parti]);
  test('açılan parçanın taşınması lotun serbeste giren hareketlerinden okunur: yalnız o lot, yalnız sonrakiler (25)', async () => {
    const e = await acilanIki(), oku = (son: number, partiler: number[]) => o().vt.okumaTx((db) => serbesteGirenler(db, { son, partiler }));
    const l = await oku(0, [e.parti]), [d] = await serbestDilim(e);
    assert.ok(l.length > 0 && l.every((x) => x.malzemeId === yer.hm && x.partiId === e.parti && x.kalite === 'serbest'));
    assert.ok(l.filter((x) => x.konumId === d!.konumId && x.statuId === d!.statuId).reduce((t, x) => t + Number(x.miktar), 0) >= d!.miktar);
    assert.deepEqual([(await oku(Math.max(...l.map((x) => x.id)), [e.parti])).length, (await oku(0, [])).length], [0, 0]);
  });
  test('malzemesi karşılaştırılamayan gecede açılan parçanın nedeni saklanır (25)', async () => {
    const e = await acilanIki(), s = await kos({ karsilastirmadanOnce: async () => { await adimaSay(e, 10, 1, true); } });
    assert.deepEqual([s.durum, s.turler], ['yarim', []]);
    assert.deepEqual((await kos()).turler, []);
    assert.equal((await serbestDilim(e)).reduce((t, x) => t + x.miktar, 0), 2);
  });
  test('önceki adımın kararını bekleyen girişin tutanla gelen kısmı olaysız sayılmaz: eksiği farktır (14)', async () => {
    const e = await bastan();
    await adimaSay(e, 10, 5, true); await gecir(e, 2, 'karar_bekliyor'); await adimaSay(e, 20, 2);
    const s = await kos({ karsilastirmadanOnce: async () => { await sahip().sorgu('UPDATE stok_tutan_dilim SET miktar = miktar - 1 WHERE id = (SELECT max(id) FROM stok_tutan_dilim WHERE parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $1))', [e.id]); } });
    assert.deepEqual(farki(s), ['farkli', { kayitsiz: 1 }]);
  });
  test('ürün iki gece üst üste karşılaştırılamazsa iki gecede geçen bilinmeyenin nedeni de saklanır (24)', async () => {
    const e = await bastan(), urun = await ekle('SELECT malzeme_no AS id FROM uretim_emri WHERE id = $1', [e.id]);
    await adimaSay(e, 10, 5, true); await kayittanOnce(e); await kos();
    await uygunsuzlukAc(kimlik(), e.parti, 3, e); await kos();
    for (const n of [2, 1]) {
      await gecir(e, n, 'red'); await adimaSay(e, 20, n);
      await sahip().tx(async (db) => { await islemKilidiAl(db, 'stok_tutan', urun); assert.equal((await kos()).durum, 'yarim'); });
    }
    for (const ne of ['ertesi', 'sonraki']) assert.deepEqual((await kos()).turler, [], ne);
  });
  test('kart Defter farkları cevabındadır; yetkisiz kişiye gelmez (13)', async () => {
    const e = await bastan();
    await adimaSay(e, 10, 2, true);
    await kos();
    const c = defterFarklariCevabi.parse(await olur(istek('yonetici', 'GET', '/stok/defter-farklari')));
    assert.deepEqual([c.tutanKaydi?.guncel, c.tutanKaydi?.sonuc?.durum], [true, 'temiz']);
    assert.equal((await istek('operator', 'GET', '/stok/defter-farklari')).durum, 403);
  });
});
