import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { sayiUyusmazligiDinle, type SayiUyusmazligi } from '#cekirdek/sorun-bildirimi.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { defterDenetimiCevabi, defterFarklariCevabi, isKutusuCevabi, type DefterDenetimiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import * as servis from './servis.ts';
import * as sorgular from './sorgular.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// Gece defter karşılaştırması (1692 a). Roller göçlerden gelir: farkları müdür görür (stok.eksi-onayla), depo görmez.
describe('stok gece defter karşılaştırması (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: kimlik } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const id = await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      const yonetici = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    });
    kisiler.set(ad, id);
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  let kartSira = 0;
  async function kart(): Promise<number> {
    kartSira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['DK-DNM-']);
    const r = await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'sarf', 'DK-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`dk-dnm-${kartSira}`, kartSira, JSON.stringify({ id: `dk-dnm-${kartSira}`, com: { ad: `Deneme sarf ${kartSira}` } }), kisiler.get('yonetici')],
    );
    return r!.no;
  }

  before(async () => {
    ortam = await testVeritabaniKur('stok_defter_karsilastirma');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    for (const [ad, rol] of [['depo', 'depo'], ['mudur', 'mudur']] as const) await kisiEkle(ad, rol);
  });
  after(async () => { sayiUyusmazligiDinle(null); await ortam?.kaldir(); });

  test('1692 a: karşılaştırma yokken liste boş ve sayaç null; fark kaydedilir, müdür görür, depo görmez; aynı gün ikinci tur koşmaz', async () => {
    const bos = await istek('mudur', 'GET', '/stok/defter-farklari');
    assert.equal(bos.durum, 200, JSON.stringify(bos.govde));
    const { parcaSahibi, lotSayilari: _, ...defter } = defterFarklariCevabi.parse(bos.govde);
    delete (defter as { elleVeris?: unknown }).elleVeris;
    assert.deepEqual(defter, { kararIzleri: [], isler: null, lotSayaclari: null, karsilastirma: null, farklar: [], stokSatiri: 0, siparissizTeslimler: [], tutanKaydi: null });
    assert.equal(parcaSahibi?.zaman, null, 'parça sahibi de henüz karşılaştırılmadı');
    const once = isKutusuCevabi.parse((await istek('mudur', 'GET', '/stok/is-kutusu')).govde);
    assert.equal(once.defterFarki ?? null, null, 'hiç karşılaştırma yokken sıfır uydurulmaz');

    // Hareketsiz bakiye yalnız tablo sahibiyle açılabilir (1692 b tetiği uygulama kullanıcısını reddeder): geçmişte oluşmuş farkın benzeri.
    const k = await kart();
    const z = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, '4', now())", [k, z]);

    const bildirilen: SayiUyusmazligi[] = [];
    sayiUyusmazligiDinle((u) => { bildirilen.push(u); });
    const tur = await o().vt.tx((db) => servis.geceDefterKarsilastirmasi(db, 0));
    assert.deepEqual(bildirilen, [{ denetim: 'stok-defter', farkSayisi: 1 }], 'gece turunun farkı Sorunlar\'a bildirilir');
    assert.ok(tur, 'eşik saati geçti, bugün tur yok: karşılaştırır');
    assert.equal(await o().vt.tx((db) => servis.geceDefterKarsilastirmasi(db, 0)), null, 'aynı gün ikinci tur koşmaz');
    assert.equal(await o().vt.tx((db) => servis.geceDefterKarsilastirmasi(db, 24)), null, 'eşik saatinden önce koşmaz');

    const c = await istek('mudur', 'GET', '/stok/defter-farklari');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const l = defterFarklariCevabi.parse(c.govde);
    assert.equal(l.karsilastirma?.farkSayisi, tur.farkSayisi);
    const f = l.farklar.find((x) => x.malzemeId === k);
    assert.deepEqual(f && { konumId: f.konumId, partiId: f.partiId, kaliteDurumu: f.kaliteDurumu, bakiye: f.bakiye, defter: f.defter },
      { konumId: z, partiId: null, kaliteDurumu: 'serbest', bakiye: '4.000', defter: '0.000' });
    assert.equal(f?.malzemeAd, `Deneme sarf ${kartSira}`);

    const kutu = isKutusuCevabi.parse((await istek('mudur', 'GET', '/stok/is-kutusu')).govde);
    assert.equal(kutu.defterFarki, tur.farkSayisi);
    assert.equal((await istek('depo', 'GET', '/stok/defter-farklari')).durum, 403);
    assert.equal(isKutusuCevabi.parse((await istek('depo', 'GET', '/stok/is-kutusu')).govde).defterFarki ?? null, null);
  });

  // Son karşılaştırma beş dakikadan eskiymiş gibi: kayıt yalnız eklenir, zamanı tablo sahibi değiştirir.
  async function eskit(): Promise<void> {
    await o().sahip.sorgu('ALTER TABLE stok_defter_karsilastirma DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE stok_defter_karsilastirma SET zaman = zaman - interval '10 minutes'");
    await o().sahip.sorgu('ALTER TABLE stok_defter_karsilastirma ENABLE TRIGGER USER');
  }
  const turSayisi = async (): Promise<number> => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_defter_karsilastirma'))!.n;
  const denetle = (kim = 'mudur') => istek<DefterDenetimiCevabi>(kim, 'POST', '/stok/defter-farklari/denetle');
  const stokOzeti = () => o().vt.tek<{ bakiye: string; hareket: string }>(
    `SELECT (SELECT md5(string_agg(b::text, '|' ORDER BY b::text)) FROM stok_bakiye b) AS bakiye, (SELECT coalesce(md5(string_agg(h::text, '|' ORDER BY h.id)), '') FROM stok_hareketi h) AS hareket`);

  test('K10: istenince denetim aynı farkı bulur, stoğa dokunmaz, farkı bildirir; beş dakika içinde ikinci tur yazılmaz', async () => {
    await eskit();
    const [once, tur] = [await stokOzeti(), await turSayisi()];
    const bildirilen: SayiUyusmazligi[] = [];
    sayiUyusmazligiDinle((u) => { bildirilen.push(u); });
    const c = await denetle();
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const d = defterDenetimiCevabi.parse(c.govde);
    assert.deepEqual([d.kostu, d.farklar.length, d.karsilastirma?.farkSayisi, d.stokSatiri], [true, 1, 1, 1]);
    assert.deepEqual(bildirilen, [{ denetim: 'stok-defter', farkSayisi: 1 }]);
    const { lotSayilari, lotSayaclari, siparissizTeslimler, tutanKaydi, elleVeris: _e, ...liste } = defterFarklariCevabi.parse((await istek('mudur', 'GET', '/stok/defter-farklari')).govde);
    assert.deepEqual({ ...liste, kostu: true }, d, 'Stok Merkezi aynı sonucu gösterir');
    assert.equal(lotSayilari?.malKabul.gun, 30, 'lot sayıları yalnız sayfanın okumasında gelir');
    assert.equal(lotSayaclari, null, 'gece karşılaştırması kapalıyken sayaç yoktur');
    assert.equal(tutanKaydi, null, 'tutma kaydının gece karşılaştırması kapalıyken sonucu yoktur');
    assert.deepEqual(siparissizTeslimler, [], 'siparişsiz teslimler de yalnız sayfanın okumasında gelir');
    const ikinci = (await denetle()).govde;
    assert.deepEqual([ikinci.kostu, ikinci.karsilastirma, bildirilen.length], [false, d.karsilastirma, 1]);
    assert.deepEqual([await stokOzeti(), await turSayisi()], [once, tur + 1]);
  });

  test('yinelenen istek saklı sonucu alır, yeni tur yazmaz', async () => {
    await eskit();
    const [tur, kimlik] = [await turSayisi(), randomUUID()];
    const ilk = await istek('mudur', 'POST', '/stok/defter-farklari/denetle', undefined, kimlik);
    await eskit();
    assert.deepEqual(await istek('mudur', 'POST', '/stok/defter-farklari/denetle', undefined, kimlik), ilk);
    assert.equal(await turSayisi(), tur + 1);
  });

  test('K23: stok yetkisi olmayan denetleyemez', async () => {
    assert.equal((await denetle('depo')).durum, 403);
  });

  test('K12: denetim sürerken ikincisi, süresi dolan da kayıt yazmaz; son sonuç durur', async () => {
    await eskit();
    const tur = await turSayisi();
    await o().vt.tx(async (db) => {
      assert.equal(await sorgular.defterKarsilastirmaKilidi(db), true);
      const c = await denetle();
      assert.deepEqual([c.durum, (c.govde as unknown as { mesaj: string }).mesaj], [409, 'Stok denetimi zaten sürüyor. Bitince sonucu burada görünür.']);
      assert.equal(await o().vt.tx((d) => servis.geceDefterKarsilastirmasi(d, 0)), null, 'gece işi de beklemez');
    });
    await o().sahip.tx(async (sahip) => {
      await sahip.sorgu('LOCK TABLE stok_hareketi IN ACCESS EXCLUSIVE MODE');
      await assert.rejects(o().vt.tx((db) => servis.defterDenetle(db, 200)), (h) => h instanceof UygulamaHatasi && h.durum === 409 && h.message.startsWith('Denetim bitmedi'));
    });
    assert.equal(await turSayisi(), tur);
    assert.equal(defterFarklariCevabi.parse((await istek('mudur', 'GET', '/stok/defter-farklari')).govde).karsilastirma?.farkSayisi, 1);
  });

  test('K11: denetim sürerken yazılan ve henüz bitmemiş stok hareketi uyuşmazlık sayılmaz', async () => {
    await eskit();
    const k = await kart();
    const z = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    await o().vt.tx(async (db) => {
      await db.sorgu(
        `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $2) RETURNING id),
           h AS (INSERT INTO stok_hareketi (tur, malzeme_id, miktar, kisi_id, hedef_konum_id, giris_kaynagi) VALUES ('giris', $1, 5, $2, $3, 'mal_kabul') RETURNING id)
         INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [k, kisiler.get('yonetici'), z]);
      await db.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, '5', now())", [k, z]);
      assert.equal((await denetle()).govde.farklar.length, 1, 'yalnız önceki fark');
    });
    await eskit();
    const son = (await denetle()).govde;
    assert.deepEqual([son.farklar.some((f) => f.malzemeId === k), son.stokSatiri], [false, 2]);
  });

  test('T11: paket dökümü en büyük farktan başlar, hareketi eksenleri tutan satıra yazar, ad ve numara döndürmez', async () => {
    const [k, z, kisi] = [await kart(), (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id, kisiler.get('yonetici')];
    for (const miktar of [5, 7]) {
      await o().vt.tx(async (db) => {
        await db.sorgu(
          `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $2) RETURNING id),
             h AS (INSERT INTO stok_hareketi (tur, malzeme_id, miktar, kisi_id, hedef_konum_id, giris_kaynagi) VALUES ('giris', $1, $4, $2, $3, 'mal_kabul') RETURNING id)
           INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [k, kisi, z, miktar]);
        await db.sorgu(miktar === 5 ? "INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, '5', now())" : 'UPDATE stok_bakiye SET miktar = 12 WHERE malzeme_id = $1 AND konum_id = $2', [k, z]);
      });
    }
    // Geçmişte hareketsiz değişmiş bakiyenin ve başka kalitede açılmış satırın benzeri; tetik yalnız tablo sahibini geçirir.
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 112 WHERE malzeme_id = $1', [k]);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris, kalite_durumu) VALUES ($1, $2, '2', now(), 'red')", [k, z]);
    await eskit();
    assert.equal((await denetle()).durum, 200);
    const d = await o().vt.tx((db) => servis.defterFarkDokumu(db));
    assert.deepEqual(d?.farklar.map(({ hareketler, ...f }) => [f, hareketler.map((h) => [h.tur, h.miktar])]), [
      [{ kalem: 1, lotlu: false, statulu: false, kaliteDurumu: 'serbest', bakiye: '112.000', defter: '12.000', hareketSayisi: 2 }, [['giris', '7.000'], ['giris', '5.000']]],
      [{ kalem: 2, lotlu: false, statulu: false, kaliteDurumu: 'serbest', bakiye: '4.000', defter: '0.000', hareketSayisi: 0 }, []],
      [{ kalem: 1, lotlu: false, statulu: false, kaliteDurumu: 'red', bakiye: '2.000', defter: '0.000', hareketSayisi: 0 }, []],
    ]);
    const son = (await o().vt.tx((db) => sorgular.sonDefterKarsilastirmasi(db)))!;
    const kisa = await o().vt.tx((db) => sorgular.defterFarkDokumu(db, son.id, 1, 1));
    assert.deepEqual(kisa.map((f) => [f.bakiye, f.hareketler.length, f.hareketSayisi]), [['112.000', 1, 2]], 'sınır uygulanır, sayılar kalanı söyler');
  });

  test('T11: lot değiştiren hareket iki lotun dökümünde de yazar; çıkan eksi, en yenisi önce', async () => {
    const [k, z, kisi] = [await kart(), (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id, kisiler.get('yonetici')];
    const lot = async (no: string): Promise<number> => (await o().sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3) RETURNING id', [k, no, kisi]))!.id;
    const [a, b] = [await lot('DNM-A'), await lot('DNM-B')];
    const yaz = (tur: string, miktar: number, kaynak: number | null, hedefParti: number | null, bakiyeler: readonly [number, number][]): Promise<void> => o().vt.tx(async (db) => {
      await db.sorgu(
        `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ($5, pg_current_xact_id(), $2) RETURNING id),
           h AS (INSERT INTO stok_hareketi (tur, malzeme_id, miktar, kisi_id, kaynak_konum_id, hedef_konum_id, parti_id, parti_secimi, hedef_parti_id, giris_kaynagi)
             VALUES ($5, $1, $4, $2, $6, $3, $7, 'kisi', $8, CASE WHEN $5 = 'giris' THEN 'mal_kabul' END) RETURNING id)
         INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [k, kisi, z, miktar, tur, kaynak, a, hedefParti]);
      for (const [parti, kalan] of bakiyeler) {
        await db.sorgu(
          `INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, now())
           ON CONFLICT (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu) DO UPDATE SET miktar = EXCLUDED.miktar`, [k, z, parti, kalan]);
      }
    });
    await yaz('giris', 10, null, null, [[a, 10]]);
    await yaz('transfer', 4, z, b, [[a, 6], [b, 4]]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = CASE WHEN parti_id = $2 THEN 1006 ELSE 504 END WHERE malzeme_id = $1', [k, a]);
    await eskit();
    assert.equal((await denetle()).durum, 200);
    const son = (await o().vt.tx((db) => sorgular.sonDefterKarsilastirmasi(db)))!;
    const dokum = async (hareketSiniri: number) => (await o().vt.tx((db) => sorgular.defterFarkDokumu(db, son.id, 2, hareketSiniri)))
      .map((f) => [f.lotlu, f.defter, f.hareketSayisi, f.hareketler.map((h) => [h.tur, h.miktar])]);
    assert.deepEqual(await dokum(5), [
      [true, '6.000', 2, [['transfer', '-4.000'], ['giris', '10.000']]],
      [true, '4.000', 1, [['transfer', '4.000']]],
    ]);
    assert.deepEqual(await dokum(1), [[true, '6.000', 2, [['transfer', '-4.000']]], [true, '4.000', 1, [['transfer', '4.000']]]], 'sınırda en yeni hareket kalır');
  });

  test('1692 a: karşılaştırma kaydı değiştirilmez ve silinmez', async () => {
    await assert.rejects(o().vt.sorgu('DELETE FROM stok_defter_karsilastirma'), /yalnız ekleme/);
    await assert.rejects(o().vt.sorgu("UPDATE stok_defter_farki SET bakiye = '0'"), /yalnız ekleme/);
  });
});
