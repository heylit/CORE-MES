import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { islemKilidiDene } from '#cekirdek/kilit.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { fazlaSevkAyrintisi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { FazlaSevkOnayi, FazlaSevkSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { binde } from './kurallar.ts';
import { bakiyeDegistir } from './servis/ortak.ts';

// 4819 D2: depo çıkışında satış siparişini aşan adet, stok düşmeden önce çıkan adetle sorulur; firmanın aldığı da araçla giden de. Bağlar
// kablolamadadır (uygulamaKur kurar). Veriler uydurmadır (ORN- kodlu).
const PAROLA = 'dogru-parola-1';
interface Cevap { kod?: string; mesaj?: string; alan?: string; ayrinti?: unknown; uyarilar?: string[]; hareketIdler?: number[]; is?: { id: number }; kalemIdleri?: number[] }
interface Yanit { durum: number; govde: Cevap }

describe('stok: siparişten fazla depo çıkışının onayı (4819, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiCerezi = '';
  let depoCerezi = '';
  let yonetici: Kullanici;
  let depocuId = 0;
  let firmaId = 0;
  let noktaId = 0;
  let raf = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let revizyonId = 0;
  let sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  async function istek(yol: string, govde?: unknown, cerez = yoneticiCerezi): Promise<Yanit> {
    const c = await app.inject({
      method: 'POST', url: `/api${yol}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as Cevap };
  }
  const tamam = (r: Yanit): Cevap => { assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
  const sorulan = (r: Yanit): FazlaSevkSatiri[] => {
    assert.deepEqual([r.durum, r.govde.kod], [409, 'ONAY_GEREKLI'], JSON.stringify(r.govde));
    return fazlaSevkAyrintisi.parse(r.govde.ayrinti).fazlaSevk;
  };
  const onay = (l: readonly FazlaSevkSatiri[]): FazlaSevkOnayi => l.map((f) => ({ satirId: f.satirId, takvimId: f.takvimId, fazla: f.fazla }));
  const ozet = (l: readonly FazlaSevkSatiri[]) => l.map((f) => [f.siparis, f.onceki, f.simdiki, f.fazla]);

  const kart = async (tur: 'mamul' | 'ticari_mal'): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`ornfd-${sayac}`, tur, sayac, JSON.stringify({ id: `ornfd-${sayac}`, com: { ad: 'Deneme ürün', birim: 'adet' } }), yonetici.id]))!.no;
  };
  const giris = (m: number, miktar: string): Promise<void> => o().vt.tx(async (db: Db) => {
    await db.sorgu(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $4) RETURNING id),
         h AS (INSERT INTO stok_hareketi (zaman, tur, malzeme_id, hedef_konum_id, miktar, kisi_id, giris_kaynagi)
               VALUES (now(), 'giris', $1, $2, $3, $4, 'mal_kabul') RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [m, raf, miktar, yonetici.id]);
    await bakiyeDegistir(db, { malzemeId: m, konumId: raf, partiId: null, kaliteDurumu: 'serbest', fark: binde(miktar) });
  });
  const stok = async (m: number): Promise<number> =>
    Number((await o().sahip.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [m]))!.m);

  interface Siparis { id: number; satirId: number; malzemeNo: number }
  const siparis = async (malzemeNo: number, miktar: number, karsilama: 'uret' | 'stok'): Promise<Siparis> => {
    sayac += 1;
    const id = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ($1, 'onayli', $2, current_date, current_date + 3, 20, $3, $3, now()) RETURNING id`, [`ORN-FD-${String(sayac).padStart(4, '0')}`, firmaId, yonetici.id]);
    const satirId = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, $3, 5, $4) RETURNING id',
      [id, malzemeNo, miktar, karsilama]);
    return { id, satirId, malzemeNo };
  };
  // Stokta hazır satış kalemi; firmanın alacağı serbest kalem depoda çıkış bekler. Adet kalandan büyük olabilsin diye doğrudan yazılır.
  const stokluSiparis = async (miktar: number, eldeki: number): Promise<Siparis> => {
    const m = await kart('ticari_mal');
    await giris(m, String(eldeki));
    return siparis(m, miktar, 'stok');
  };
  const kalem = (s: Siparis, adet: number, tasima: 'biz' | 'firma' = 'firma'): Promise<number> => tek(
    `INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, malzeme_no, adet, satis_siparis_satiri_id, serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani)
     VALUES ('siparis', 'gidis', $1, $2, $3, $4, now(), $5, $6, 'tum-isler', now()) RETURNING id`, [firmaId, s.malzemeNo, adet, s.satirId, tasima, yonetici.id]);
  // Başlamış, `sayilan` adedi stoğa girmiş emir; bitirilmez.
  async function emir(satirId: number | null, adet: number, sayilan = adet): Promise<number> {
    sayac += 1;
    const im = await tek('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`FDM${sayac}`, 'Deneme Merkezi']);
    const ist = await tek('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`FDI${sayac}`, `Deneme İstasyonu ${sayac}`, im]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    const makine = await tek('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`FDK${sayac}`, 'Tezgah', ist]);
    const { uretimEmriId } = await o().vt.tx((db) => uretimEmriAc(db, yonetici, {
      projeId, malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: revizyonId, isEmirleri: [{
        bilesenler: [], sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      }],
    }));
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [uretimEmriId, satirId]);
    await o().vt.tx((db) => emirBaslat(db, yonetici, uretimEmriId));
    if (sayilan > 0) await say(uretimEmriId, sayilan);
    return uretimEmriId;
  }
  async function say(emirId: number, adet: number): Promise<void> {
    await o().vt.tx((db) => emirSayim(db, yonetici, emirId, sayimGovdesi.parse({ tur: 'saglam', adet })));
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yonetici.id, emirId, 'onay'));
  }
  const bitir = (emirId: number) => o().vt.tx((db) => emirBitir(db, yonetici, emirId));
  const birak = async (anahtar: string, tasima: 'biz' | 'firma', ek: object = {}): Promise<number> =>
    tamam(await istek('/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [anahtar], tasima, ...ek })).kalemIdleri![0]!;
  const bugun = (): string => tesisGunu(Date.now()); // saat-serbest: iş tarihi sunucunun gerçek gününe göre denetlenir; ölçülen değer gün değildir
  const iseCevir = (kalemId: number): Promise<Yanit> => istek(`/sevkiyat/bekleyenler/${kalemId}/ise-cevir`, {
    tarih: bugun(), tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: noktaId, agirlikKilogram: 50, paletSayisi: 1, durakSuresiDakika: null,
    alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
  });
  const aracaYukle = async (kalemId: number): Promise<void> => {
    tamam(await istek(`/sevkiyat/isler/${tamam(await iseCevir(kalemId)).is!.id}/tetikle`));
  };
  const cikis = (kalemId: number, g?: { adet?: number; fazlaOnayi?: FazlaSevkOnayi }, cerez?: string): Promise<Yanit> => istek(`/stok/depo-sevk/${kalemId}/cikis`, g, cerez);
  const kayitlar = (s: Siparis) => o().sahip.sorgu<{ kalem: number; simdiki: number; fazla: number; kisi: number }>(
    'SELECT bekleyen_id AS kalem, simdiki_adet::float AS simdiki, fazla_adet::float AS fazla, kisi_id AS kisi FROM sevkiyat_fazla_onayi WHERE satis_siparis_satiri_id = $1 ORDER BY id', [s.satirId]);
  const emirKalemleri = (emirId: number) => o().sahip.sorgu<{ id: number; adet: number | null; cikti: boolean; serbest: boolean }>(
    'SELECT id, adet::float AS adet, depo_zamani IS NOT NULL AS cikti, serbest_zamani IS NOT NULL AS serbest FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1 ORDER BY id', [emirId]);
  // Çıkışın dokunduğu her tablo: onaysız istekte biri bile değişmez.
  const sayilar = () => o().sahip.tek<Record<string, unknown>>(
    `SELECT (SELECT count(*)::int FROM stok_hareketi) AS hareketler, (SELECT count(*)::int FROM stok_hareket_fisi) AS fisler, (SELECT COALESCE(sum(miktar), 0)::text FROM stok_bakiye) AS bakiye,
       (SELECT count(*)::int FROM sevkiyat_bekleyen) AS kalemler, (SELECT count(*)::int FROM sevkiyat_bekleyen WHERE depo_zamani IS NOT NULL) AS cikan, (SELECT COALESCE(sum(adet), 0)::text FROM sevkiyat_bekleyen) AS adetler,
       (SELECT count(*)::int FROM sevkiyat_fazla_onayi) AS onaylar, (SELECT count(*)::int FROM stok_ayirma_istegi WHERE durum = 'teslim') AS teslimler`);

  before(async () => {
    ortam = await testVeritabaniKur('stok_fazla_depo_cikisi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    const rolId = (kod: string) => tek('SELECT id FROM rol WHERE kod = $1', [kod]);
    const [depoRolu, yoneticiRolu] = [await rolId('depo'), await rolId('yonetici')];
    depocuId = await ortam.vt.tx(async (db) => {
      const kisi = await yoneticiOlustur(db, { ad: 'Deneme Depocu', kullaniciAdi: 'depocu', parola: PAROLA });
      await rolAta(db, yoneticiId, kisi, depoRolu);
      await rolAl(db, yoneticiId, kisi, yoneticiRolu);
      return kisi;
    });
    const girisYap = async (kullaniciAdi: string): Promise<string> => {
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
      assert.equal(g.statusCode, 200, g.body);
      return String(g.headers['set-cookie']).split(';')[0] ?? '';
    };
    depoCerezi = await girisYap('depocu');
    yoneticiCerezi = await girisYap('yonetici');
    firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]);
    noktaId = await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Müşteri Noktası', 'musteri', 39.95, 32.75, $1) RETURNING id", [firmaId]);
    projeId = await tek("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.FD', 'Deneme proje', $1) RETURNING id", [yoneticiId]);
    tipId = await tek("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('FD-T', 'Deneme tipi', 'TAL') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    raf = await tek("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ((SELECT depo_id FROM stok_konum WHERE kod = 'KABUL'), 'ORN-FD1', 'depo_zemini', 'Deneme zemini') RETURNING id");
    urunNo = await kart('mamul');
    revizyonId = await tek(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [urunNo, yoneticiId]);
  });
  after(async () => { await ortam?.kaldir(); });

  test('K7, T9, T10: firmanın aldığı satış kalemi: tam adet sormaz; fazlası stok düşmeden sorulur, onayla yazılır ve eksi stok uyarısı durur', async () => {
    const s = await stokluSiparis(10, 11);
    tamam(await cikis(await kalem(s, 10)));
    const fazla = await kalem(s, 3);
    const once = await sayilar();
    const f = sorulan(await cikis(fazla));
    assert.deepEqual(ozet(f), [[10, 10, 3, 3]]);
    assert.deepEqual(await sayilar(), once, 'onaysız istek stok, ayırma, kalem ve onay yazmaz');
    const c = tamam(await cikis(fazla, { fazlaOnayi: onay(f) }));
    assert.equal(c.hareketIdler?.length, 1);
    assert.match((c.uyarilar ?? []).join(' '), /2 adet stokta yoktu, eksiye düştü/);
    assert.equal(await stok(s.malzemeNo), -2);
    assert.deepEqual(await kayitlar(s), [{ kalem: fazla, simdiki: 3, fazla: 3, kisi: yonetici.id }]);
  });

  test('K7, K17, T9, T19: ürün kaleminde ölçü yazılan adettir: 13 sorar, 10 sormaz; kalan 3 yeni kalemde bekler ve çıkarken sorulur', async () => {
    const s = await siparis(urunNo, 10, 'uret');
    const emirId = await emir(s.satirId, 13);
    await bitir(emirId);
    const k = await birak(`urun:${emirId}`, 'firma');
    const once = await sayilar();
    assert.deepEqual(ozet(sorulan(await cikis(k))), [[10, 0, 13, 3]]);
    assert.deepEqual(ozet(sorulan(await cikis(k, { adet: 11 }))), [[10, 0, 11, 1]]);
    assert.deepEqual(await sayilar(), once);
    tamam(await cikis(k, { adet: 10 }));
    const kalan = (await emirKalemleri(emirId)).find((x) => !x.cikti);
    assert.deepEqual([kalan?.adet, kalan?.serbest], [3, false]);
    assert.equal(await birak(`kalem:${kalan!.id}`, 'firma'), kalan!.id);
    const f = sorulan(await cikis(kalan!.id));
    assert.deepEqual(ozet(f), [[10, 10, 3, 3]]);
    tamam(await cikis(kalan!.id, { fazlaOnayi: onay(f) }));
    assert.deepEqual((await kayitlar(s)).map((x) => [x.kalem, x.fazla]), [[kalan!.id, 3]]);
  });

  test('T17: onaylı çıkış geri alınıp aynı adetle yeniden yapılınca sorulmaz; araya giren sevkle fazla büyüdüyse yeniden sorulur', async () => {
    const s = await stokluSiparis(10, 30);
    const k = await kalem(s, 13);
    tamam(await cikis(k, { fazlaOnayi: onay(sorulan(await cikis(k))) }));
    tamam(await istek(`/stok/depo-sevk/${k}/geri-al`));
    tamam(await cikis(k));
    assert.equal((await kayitlar(s)).length, 1, 'aynı onay yeniden yazılmaz');
    tamam(await istek(`/stok/depo-sevk/${k}/geri-al`));
    await kalem(s, 2);
    const f = sorulan(await cikis(k));
    assert.deepEqual(ozet(f), [[10, 2, 13, 5]]);
    tamam(await cikis(k, { fazlaOnayi: onay(f) }));
    assert.deepEqual((await kayitlar(s)).map((x) => x.fazla), [3, 5]);
  });

  test('K10, T11: araca alınırken onaylanan fazla, bekleyen firma kalemi çıkarken yeniden sorulmaz', async () => {
    const s = await stokluSiparis(10, 30);
    const firmaninki = await kalem(s, 5);
    const arac = await kalem(s, 10, 'biz');
    const f = sorulan(await iseCevir(arac));
    assert.deepEqual(ozet(f), [[10, 5, 10, 5]]);
    const c = await istek(`/sevkiyat/bekleyenler/${arac}/ise-cevir`, {
      tarih: bugun(), tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: noktaId, agirlikKilogram: 50, paletSayisi: 1, durakSuresiDakika: null, alisEnErken: null, alisEnGec: null,
      birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null, fazlaOnayi: onay(f),
    });
    tamam(await istek(`/sevkiyat/isler/${tamam(c).is!.id}/tetikle`));
    tamam(await cikis(firmaninki));
    tamam(await cikis(arac));
    assert.equal((await kayitlar(s)).length, 1);
  });

  test('K11, T12: adedi işe girerken belli olmayan erken ürün araçta da çıkışta sorulur; emir çıkıştan önce bitip adet dolsa da', async () => {
    for (const once of [false, true]) {
      const s = await siparis(urunNo, 10, 'uret');
      const emirId = await emir(s.satirId, 13);
      const k = await birak(`urun:${emirId}`, 'biz', { erkenGerekce: 'Müşteri eldekini bugün istedi' });
      await aracaYukle(k);
      assert.deepEqual((await emirKalemleri(emirId)).map((x) => x.adet), [null], 'işe girerken adet yok, soru da yok');
      if (once) {
        await bitir(emirId);
        assert.deepEqual((await emirKalemleri(emirId)).map((x) => x.adet), [13]);
      }
      const f = sorulan(await cikis(k));
      assert.deepEqual(ozet(f), [[10, 0, 13, 3]], once ? 'emir bittikten sonra' : 'emir sürerken');
      tamam(await cikis(k, { fazlaOnayi: onay(f) }));
      assert.deepEqual((await kayitlar(s)).map((x) => [x.kalem, x.fazla]), [[k, 3]]);
    }
  });

  test('Risk K3: stoğu izlenmeyen, siparişe bağlı ürün adedi yazılmadan çıkmaz; yazılan adetle ölçülür; adedi bilineni ve siparişsizi eskisi gibi çıkar', async () => {
    const s = await siparis(urunNo, 10, 'uret');
    // Ürün kartı mamul ya da yarı mamul olmayan emrin ürününü stok izlemez.
    const ticari = await kart('ticari_mal');
    const izlenmeyen = (satirId: number | null) => tek(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, durum, malzeme_no, siparis_satiri_id) VALUES ('ORN-P', 'Deneme', 13, $1, 'planli', $2, $3) RETURNING id", [yonetici.id, ticari, satirId]);
    const [bagli, bagsiz] = [await izlenmeyen(s.satirId), await izlenmeyen(null)];
    const erken = { erkenGerekce: 'Müşteri eldekini bugün istedi' };
    const [k, serbest] = [await birak(`urun:${bagli}`, 'firma', erken), await birak(`urun:${bagsiz}`, 'firma', erken)];
    const once = await sayilar();
    const r = await cikis(k);
    assert.deepEqual([r.durum, r.govde.alan], [400, 'adet'], JSON.stringify(r.govde));
    assert.match(r.govde.mesaj ?? '', /Çıkan adedi Depo sevk ekranında yazın/);
    const f = sorulan(await cikis(k, { adet: 12 }));
    assert.deepEqual(ozet(f), [[10, 0, 12, 2]]);
    assert.deepEqual(await sayilar(), once);
    tamam(await cikis(k, { adet: 12, fazlaOnayi: onay(f) }));
    tamam(await cikis(serbest));

    // Adedi bilinen kalemde yeniden adet istenmez; kendi adediyle ölçülür.
    const t = await siparis(urunNo, 10, 'uret');
    const bilinen = await birak(`urun:${await izlenmeyen(t.satirId)}`, 'firma', erken);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET adet = 13 WHERE id = $1', [bilinen]);
    const g = sorulan(await cikis(bilinen));
    assert.deepEqual(ozet(g), [[10, 0, 13, 3]]);
    tamam(await cikis(bilinen, { fazlaOnayi: onay(g) }));
  });

  test('K21, T23: depo yetkilisi çıkışta sorulur ve onaylar; onay onun adıyla kaydolur', async () => {
    const s = await stokluSiparis(10, 30);
    const k = await kalem(s, 12);
    const f = sorulan(await cikis(k, undefined, depoCerezi));
    tamam(await cikis(k, { fazlaOnayi: onay(f) }, depoCerezi));
    assert.deepEqual((await kayitlar(s)).map((x) => [x.fazla, x.kisi]), [[2, depocuId]]);
  });

  // pid'in kilidinde (doğrudan ya da dolaylı) n bağlantı bekleyene kadar döner.
  const bekleyenOlana = async (pid: number, n: number): Promise<void> => {
    const say2 = async () => (await o().sahip.tek<{ n: number }>(
      `WITH RECURSIVE z(pid) AS (SELECT $1::int UNION SELECT a.pid FROM pg_stat_activity a JOIN z ON z.pid = ANY(pg_blocking_pids(a.pid))) SELECT count(*)::int - 1 AS n FROM z`, [pid]))!.n;
    for (let i = 0; i < 400 && await say2() < n; i += 1) await new Promise((r) => { setTimeout(r, 25); });
    assert.equal(await say2(), n, `${n} istek kilitte beklemeli`);
  };

  test('K6, T8: araca alma ile firmanın erken çıkışı aynı anda: biri sorulmadan geçer, öteki birlikte aşan toplamla sorulur', async () => {
    for (let tur = 0; tur < 3; tur += 1) {
      const s = await siparis(urunNo, 10, 'uret');
      const [biten, suren] = [await emir(s.satirId, 6), await emir(s.satirId, 6)];
      await bitir(biten);
      const arac = await birak(`urun:${biten}`, 'biz');
      const firma = await birak(`urun:${suren}`, 'firma', { erkenGerekce: 'Müşteri eldekini bugün istedi' });
      let bekleyen: Promise<Yanit[]> | undefined;
      await o().sahip.tx(async (db) => {
        const pid = (await db.sorgu<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM sevkiyat_bekleyen WHERE id = ANY($1::int[]) FOR UPDATE', [[arac, firma]]))[0]!.pid;
        bekleyen = Promise.all([iseCevir(arac), cikis(firma)]);
        await bekleyenOlana(pid, 2);
      });
      const iki = await bekleyen!;
      assert.deepEqual(iki.map((r) => r.durum).sort(), [200, 409], JSON.stringify(iki.map((r) => r.govde)));
      assert.deepEqual(ozet(sorulan(iki.find((r) => r.durum === 409)!)), [[10, 6, 6, 2]]);
    }
  });

  test('Risk K1: sipariş düzenlemesi satış satırı kilidini ayırma kilidinden önce alır; süren depo çıkışıyla birbirini kilitlemez', async () => {
    const s = await stokluSiparis(10, 30);
    const k = await kalem(s, 4);
    let bekleyen: Promise<Yanit[]> | undefined;
    await o().sahip.tx(async (db) => {
      // Çıkış satış satırını almış, stok satırında bekliyor.
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [s.malzemeNo]))!.pid;
      const cikan = cikis(k);
      await bekleyenOlana(pid, 1);
      const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [s.id]))!.surum;
      bekleyen = Promise.all([cikan, istek(`/siparisler/${s.id}/onay-geri-al`, { surum, neden: 'Deneme' })]);
      await bekleyenOlana(pid, 2);
      assert.equal(await o().vt.tx((t) => islemKilidiDene(t, 'stok_ayirma_istegi')), true, 'satış satırını bekleyen düzenleme ayırma kilidini tutmaz');
    });
    assert.deepEqual((await bekleyen!).map((r) => r.durum), [200, 200], JSON.stringify(await bekleyen));
  });
});
