import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KararEtiketi } from '#paylasilan/etiket-sabitleri.ts';
import { kmKarantinaSorusu, type KmOnaylaCevabi, type KmUygunsuzlukEtiketleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { emirBaslat, emirNolari, emirSayim, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { dilimleriIsle, karantinadanBirak, partiKaliteDurumuYap } from '../stok/disari.ts';
import * as servis from './servis.ts';

// 229 a: açık uygunsuzluk (NCR) lot ya da iş emri taşıyorsa ilgili stok partisi karantinaya (red) alınır; parça yerinde kalır.
describe('Kalite Merkezi NCR karantinası (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  let operator: Kullanici;
  let planlama: Kullanici;
  let yonetici: Kullanici;
  let tipId = 0;
  let urunNo = 0;
  let sayac = 0;
  let revizyonId = 0;
  let denemeProjeId = 0;
  let app: FastifyInstance;
  let cerez = '';

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function kisi(kullaniciAdi: string, rolKodu: string): Promise<Kullanici> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const k = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: 'dogru-parola-1' });
      await rolAta(db, yoneticiId, yeni, rol!.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu!.id);
      return kullaniciYukle(db, yeni);
    });
    return k!;
  }

  async function baslamisEmir(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KMN${sayac}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`KMNI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id],
    );
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist?.id]);
    const m = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KMNM${sayac}`, 'Tezgah', ist?.id]);
    const { uretimEmriId } = await o().vt.tx((db) => uretimEmriAc(db, planlama, {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyonId,
      isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: m!.id }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      }],
    }));
    await o().vt.tx((db) => emirBaslat(db, operator, uretimEmriId));
    return uretimEmriId;
  }

  // Sağlam sayım son adımda mamulü emrin partisiyle istasyona serbest girer; ilk parça onayına kadar kararda bekler (327 a).
  async function stokluEmir(adet: number): Promise<{ id: number; no: string; lot: string }> {
    const id = await baslamisEmir();
    await o().vt.tx((db) => emirSayim(db, operator, id, { tur: 'saglam', adet }));
    await o().vt.tx((db) => servis.ilkParcaKarari(db, yoneticiId, id, 'onay', null, 'Deneme gerekçesi'));
    const no = (await o().vt.tx((db) => emirNolari(db, [id]))).get(id)!;
    const lot = (await o().vt.tek<{ lot: string }>('SELECT lot_no AS lot FROM stok_parti WHERE uretim_emri_id = $1', [id]))!.lot;
    return { id, no, lot };
  }
  const kalite = async (emirId: number) => (await o().vt.sorgu<{ q: string; m: string }>(
    `SELECT b.kalite_durumu AS q, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
     WHERE p.uretim_emri_id = $1 AND b.miktar > 0 GROUP BY 1 ORDER BY 1`, [emirId])).map((r) => [r.q, r.m]);
  const parti = async (emirId: number) => (await o().vt.tek<{ id: number }>('SELECT id FROM stok_parti WHERE uretim_emri_id = $1', [emirId]))!.id;
  const defter = async (ncr: string) => (await o().vt.tek<{ n: number }>(
    'SELECT count(*)::int AS n FROM kalite_merkezi_karantina WHERE ncr_kimlik = $1', [ncr]))!.n;
  const ncr = (kimlik: string, govde: Record<string, unknown>, surum: number | null = null) =>
    o().vt.tx((db) => servis.yaz(db, yonetici, 'ncr', kimlik, { no: kimlik, durum: 'Açık', ...govde }, surum));

  before(async () => {
    ortam = await testVeritabaniKur('km_ncr_karantina');
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' } });
    cerez = String(giris.headers['set-cookie']).split(';')[0]!;
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('KALITE.NCR', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    operator = await kisi('operator', 'operator');
    planlama = await kisi('planlama', 'planlama_proje');
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KMN-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('KMN-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('kmn-dnm-1', 'mamul', 'KMN-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'kmn-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId],
    ))!.no;
    await ortam.sahip.sorgu(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('kmn-dnm-2', 'mamul', 'KMN-DNM-', 2, 'aktif', $1, $2, $2)`,
      [JSON.stringify({ id: 'kmn-dnm-2', com: { ad: 'Başka mamul' } }), yoneticiId],
    );
    // Emrin kaynak revizyonu gerçek bir rota revizyonu olmalıdır; iptal durumu açık revizyonun tekil dizinine çakışmaz.
    revizyonId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId],
    ))!.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('KM-K229 açık NCR emir ya da lotla stoğu redde alır, defter hareketi tutar; aynı kayıt yeniden almaz, bulunamayan ve kapalı stoğa dokunmaz', async () => {
    const a = await stokluEmir(4);
    const b = await stokluEmir(3);
    assert.deepEqual(await kalite(a.id), [['serbest', '4.000']]);

    const ilk = await ncr('ncr_emir', { emir: a.no, lot: '' });
    assert.deepEqual(await kalite(a.id), [['red', '4.000']]);
    assert.deepEqual(await kalite(b.id), [['serbest', '3.000']], 'başka emir değişmez');
    assert.equal(await defter('ncr_emir'), 1);
    await ncr('ncr_emir', { emir: a.no, lot: '', tanim: 'düzeltme' }, ilk.surum);
    assert.equal(await defter('ncr_emir'), 1, 'aynı emirle düzeltme yeniden istemez');

    await ncr('ncr_lot', { emir: '', lot: b.lot });
    assert.deepEqual(await kalite(b.id), [['red', '3.000']]);
    assert.equal(await defter('ncr_lot'), 1);

    const c = await stokluEmir(2);
    await ncr('ncr_yok', { emir: 'YOK-EMIR', lot: 'YOK-LOT' });
    await o().vt.tx((db) => servis.onayla(db, yonetici, 'ncr', 'ncr_kapali', { no: 'ncr_kapali', durum: 'Kapalı', mrb: 'Hurda', emir: c.no, lot: '' }, null));
    assert.deepEqual(await kalite(c.id), [['serbest', '2.000']], 'bulunamayan ve kapalı NCR stoğa dokunmaz');
    assert.equal(await defter('ncr_yok') + await defter('ncr_kapali'), 0);
  });

  const MRB = { mrb: 'Tamir (müşteri onaylı)', mrbGerekce: 'Müşteri onayı MO-1' };
  const adetle = (kimlik: string, govde: Record<string, unknown>, surum: number | null, miktarlar?: { partiId: number; miktar: string }[], karantinaHedefKonumId?: number) =>
    o().vt.tx((db) => servis.onayla(db, yonetici, 'ncr', kimlik, { no: kimlik, durum: 'Kapalı', ...govde }, surum, karantinaHedefKonumId, miktarlar));
  // Adedi bildirilmeyen kapanışın sorduğu lotlar; kapanış yazıldıysa ya da başka nedenle reddedildiyse düşer.
  const sorulan = async (kapanis: Promise<unknown>) => {
    const hata = await kapanis.then(() => assert.fail('adet sorulmadan kapandı'), (e: unknown) => e);
    if (!(hata instanceof UygulamaHatasi) || hata.kod !== 'ONAY_GEREKLI') throw hata;
    return kmKarantinaSorusu.parse(hata.ayrinti).karantinaPartileri;
  };
  // Pencerede adetlere dokunmadan kapatan kişi: sorulan her lotun bütününü yazar. Lot sorulmadıysa kapanış ilk istekte biter.
  const kapat = async (kimlik: string, govde: Record<string, unknown>, surum: number, karantinaHedefKonumId?: number) => {
    let kapandi: Awaited<ReturnType<typeof servis.onayla>> | null = null;
    const ilk = adetle(kimlik, govde, surum, undefined, karantinaHedefKonumId).then((c) => { kapandi = c; });
    const soru = await ilk.then(() => null, () => sorulan(ilk));
    return kapandi ?? await adetle(kimlik, govde, surum, soru!.map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })), karantinaHedefKonumId);
  };
  const belgeDurumu = async (kimlik: string) => (await o().vt.tek<{ d: string }>("SELECT govde->>'durum' AS d FROM kalite_merkezi_belge WHERE kimlik = $1", [kimlik]))?.d ?? null;

  // KM-11 a (kart 1848): NCR'deki etkilenen miktar karantinanın üst sınırıdır; parça no Malzemeler'deki bir karta denk geliyorsa
  // yalnız o malzemenin partisi alınır, kartsız parça no süzmez.
  test('KM-11 a karantina miktarı ve parça eşlemesi: yalnız NCR miktarı redde gider; başka malzemenin parça nosu partiye dokunmaz', async () => {
    const a = await stokluEmir(5);
    await ncr('ncr_m1', { emir: a.no, lot: '', miktar: 2 });
    assert.deepEqual(await kalite(a.id), [['red', '2.000'], ['serbest', '3.000']]);
    assert.equal(await defter('ncr_m1'), 1);

    const b = await stokluEmir(4);
    await ncr('ncr_m2', { emir: '', lot: b.lot, parcaNo: 'KMN-DNM-00002', miktar: '1' });
    assert.deepEqual(await kalite(b.id), [['serbest', '4.000']], 'başka malzemenin NCR\'si partiye dokunmaz');
    assert.equal(await defter('ncr_m2'), 0);
    await ncr('ncr_m3', { emir: '', lot: b.lot, parcaNo: 'kmn-dnm-00001 ', miktar: '10' });
    assert.deepEqual(await kalite(b.id), [['red', '4.000']], 'miktar bakiyeyi aşarsa bütün parti');

    const c = await stokluEmir(3);
    const { surum } = await ncr('ncr_m4', { emir: c.no, lot: '', parcaNo: 'KARTSIZ-PARCA', miktar: '0' });
    assert.deepEqual([await kalite(c.id), await defter('ncr_m4')], [[['serbest', '3.000']], 0], 'sıfır miktarda parça ayrılmaz');
    const cParti = await parti(c.id);
    assert.deepEqual([...(await o().vt.tx((db) => servis.acikNcrPartileri(db, [cParti])))], [cParti], 'sıfır miktarlı açık NCR de sevki tutar');
    await ncr('ncr_m4', { emir: c.no, lot: '', parcaNo: 'KARTSIZ-PARCA', miktar: '' }, surum);
    assert.deepEqual(await kalite(c.id), [['red', '3.000']], 'kartsız parça no süzmez, miktar boşsa bütün parti');
    const bParti = await parti(b.id);
    assert.deepEqual([...(await o().vt.tx((db) => servis.acikNcrPartileri(db, [bParti])))], [bParti], 'eşleşen açık NCR sevki tutar');
  });

  // KM-K90 (koordinatör kararı 19.10.2026): MRB "Olduğu gibi kullan" ya da "Tamir" ile kapanan NCR'nin partisi serbest kalır.
  test('5399 K19: sistemin yazdığı uygunsuzluk ileti taşımaz, kişinin yazdığı aynı kayıt taşır', async () => {
    const { lot } = await stokluEmir(3), govde = { durum: 'Açık', lot, miktar: 1 };
    assert.deepEqual(await o().vt.tx((db) => servis.sistemNcrYaz(db, yonetici, { kimlik: 'k19-sistem', govde: { ...govde, no: 'k19-sistem' }, surum: null })).then(({ uyari, bilgi }) => [uyari, bilgi]), [undefined, undefined]);
    assert.equal((await ncr('k19-kisi', govde)).bilgi, `Stokta bu kayıtla ayrılan: ${lot} lotundan 1 adet.`);
  });

  test('KM-K90 serbest bırakma: Tamir ile kapanan NCR partiyi serbest bırakır; başka açık NCR tutuyorsa ve Hurda kararında parti redde kalır', async () => {
    const a = await stokluEmir(4);
    const n1 = await ncr('ncr_s1', { emir: a.no, lot: '' });
    assert.deepEqual(await kalite(a.id), [['red', '4.000']]);
    assert.equal((await kapat('ncr_s1', { emir: a.no, lot: '', mrb: 'Tamir (müşteri onaylı)', mrbGerekce: 'Müşteri onayı MO-1' }, n1.surum)).uyari, undefined);
    assert.deepEqual(await kalite(a.id), [['serbest', '4.000']]);

    const b = await stokluEmir(3);
    const n2 = await ncr('ncr_s2', { emir: '', lot: b.lot });
    const n3 = await ncr('ncr_s3', { emir: b.no, lot: '' });
    const k2 = await kapat('ncr_s2', { emir: '', lot: b.lot, mrb: 'Olduğu gibi kullan (müşteri onaylı)', mrbGerekce: 'Müşteri onayı MO-1' }, n2.surum);
    assert.match(k2.uyari ?? '', /başka açık NCR/);
    assert.deepEqual(await kalite(b.id), [['red', '3.000']], 'başka açık NCR partiyi tutuyor');
    await kapat('ncr_s3', { emir: b.no, lot: '', mrb: 'Hurda' }, n3.surum);
    assert.deepEqual(await kalite(b.id), [['red', '3.000']], 'Hurda stoğa dokunmaz');

    // İkinci NCR parti zaten redken açıldı (defterine hareket düşmedi); ilk kapanınca tutar, kendisi kapanınca bırakır.
    const d = await stokluEmir(5);
    const n5 = await ncr('ncr_s5', { emir: d.no, lot: '' });
    const n6 = await ncr('ncr_s6', { emir: '', lot: d.lot });
    assert.equal(await defter('ncr_s6'), 0);
    await kapat('ncr_s5', { emir: d.no, lot: '', mrb: 'Tamir (müşteri onaylı)', mrbGerekce: 'Müşteri onayı MO-1' }, n5.surum);
    assert.deepEqual(await kalite(d.id), [['red', '5.000']]);
    await kapat('ncr_s6', { emir: '', lot: d.lot, mrb: 'Olduğu gibi kullan (müşteri onaylı)', mrbGerekce: 'Müşteri onayı MO-1' }, n6.surum);
    assert.deepEqual(await kalite(d.id), [['serbest', '5.000']]);
    // Kalitesi NCR dışında bir nedenle red olan parti (hiçbir NCR defterinde yok) NCR kapanışıyla serbest kalmaz.
    const e = await stokluEmir(2);
    const partiId = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_parti WHERE uretim_emri_id = $1', [e.id]))!.id;
    await o().vt.tx((db) => partiKaliteDurumuYap(db, yoneticiId, { partiId, hedef: 'red', aciklama: 'Deneme dışı red' }));
    const n7 = await ncr('ncr_s7', { emir: e.no, lot: '' });
    assert.match((await kapat('ncr_s7', { emir: e.no, lot: '', mrb: 'Tamir (müşteri onaylı)', mrbGerekce: 'Müşteri onayı MO-1' }, n7.surum)).uyari ?? '', /2 adet başka bir kararla ayrılmış, kırmızı kaldı\./);
    assert.deepEqual(await kalite(e.id), [['red', '2.000']]);
  });

  test('KM-K90 hedef konum: kapanışta verilen konum stoğa gider; stok reddederse kapanış da yazılmaz', async () => {
    const c = await stokluEmir(2);
    const n = await ncr('ncr_s4', { emir: c.no, lot: '' });
    await assert.rejects(kapat('ncr_s4', { emir: c.no, lot: '', mrb: 'Tamir' }, n.surum, 2_000_000_000));
    assert.deepEqual(await kalite(c.id), [['red', '2.000']]);
    const durum = await o().vt.tek<{ d: string }>("SELECT govde->>'durum' AS d FROM kalite_merkezi_belge WHERE kimlik = 'ncr_s4'");
    assert.equal(durum!.d, 'Açık', 'kapanış geri alındı');
    await kapat('ncr_s4', { emir: c.no, lot: '', mrb: 'Tamir' }, n.surum);
    assert.deepEqual(await kalite(c.id), [['serbest', '2.000']]);
  });

  const istek = (yol: string, payload: object) => app.inject({ method: 'POST', url: `/api/${yol}`, payload, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } });
  const yolla = async (yol: string, payload: object): Promise<void> => { const c = await istek(yol, payload); assert.equal(c.statusCode, 200, c.body); };

  // 4997: sayım red kararı vermez; sayımda bulunan red parça NCR'nin bırakmasını durdurmaz ama söylenir.
  const redSay = async (emirId: number, sayilan: string): Promise<void> => {
    const b = (await o().vt.tek<{ k: number; z: number; p: number; m: string }>(
      "SELECT malzeme_id AS k, konum_id AS z, parti_id AS p, miktar::text AS m FROM stok_bakiye WHERE parti_id = $1 AND kalite_durumu = 'red'", [await parti(emirId)]))!;
    await yolla('stok/sayim', { konumId: b.z, satirlar: [{ malzemeId: b.k, partiId: b.p, kaliteDurumu: 'red', beklenenMiktar: b.m, sayilanMiktar: sayilan }] });
    const f = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_sayim_farki WHERE durum = 'bekliyor'"))!;
    await yolla(`stok/sayim-farklari/${f.id}/onayla`, { surum: 1 });
  };
  test('4997 sayımdan sonra kapanış: eksikte duran kadar bırakılır; fazlada bırakılır, uyarı döner ve harekette yazar; yalnız sayımda bulunan red kalır', async () => {
    const mrb = { mrb: 'Tamir (müşteri onaylı)', mrbGerekce: 'Müşteri onayı MO-1' };
    const a = await stokluEmir(5), n1 = await ncr('ncr_y1', { emir: a.no, lot: '' });
    await redSay(a.id, '4');
    assert.equal((await kapat('ncr_y1', { emir: a.no, lot: '', ...mrb }, n1.surum)).uyari, undefined);
    assert.deepEqual(await kalite(a.id), [['serbest', '4.000']]);

    const b = await stokluEmir(5), n2 = await ncr('ncr_y2', { emir: b.no, lot: '' });
    await redSay(b.id, '6');
    assert.deepEqual((await o().vt.tx((db) => servis.karantinaPartileri(db, 'ncr_y2'))).partiler.map((x) => [x.redMiktar, x.sayimdaBulunan]), [['6', '1']]);
    assert.match((await kapat('ncr_y2', { emir: b.no, lot: '', ...mrb }, n2.surum)).uyari ?? '', /sayımda bulunan parça da vardı/);
    assert.deepEqual(await kalite(b.id), [['serbest', '6.000']]);
    const son = await o().vt.tek<{ a: string }>('SELECT aciklama AS a FROM stok_hareketi WHERE parti_id = $1 ORDER BY id DESC LIMIT 1', [await parti(b.id)]);
    assert.match(son!.a, /MRB kararı.*\(1 parça sayımda bulundu\)/);

    // Redin bütünü bırakılmıyorsa sayımda bulunan parça duruyor sayılır: not yazılmaz.
    const d = await stokluEmir(5), n4 = await ncr('ncr_y4', { emir: d.no, lot: '' });
    await redSay(d.id, '6');
    assert.equal((await adetle('ncr_y4', { emir: d.no, lot: '', ...mrb }, n4.surum, [{ partiId: await parti(d.id), miktar: '5' }])).uyari, `Lot ${d.lot}: 1 adet bırakılmadı, kırmızı kaldı. Sonradan bırakmak için bu lota yeni uygunsuzluk açın.`);
    assert.deepEqual(await kalite(d.id), [['red', '1.000'], ['serbest', '5.000']]);

    const c = await stokluEmir(5), n3 = await ncr('ncr_y3', { emir: c.no, lot: '' });
    // Hepsi eksik sayılmış; sonra gözde bir red parça bulunmuş (satır sayımda boş duruyordu).
    await redSay(c.id, '0');
    await o().sahip.sorgu(
      "INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) SELECT malzeme_id, COALESCE(hedef_konum_id, kaynak_konum_id), parti_id, 'red', 1, now() FROM stok_hareketi WHERE parti_id = $1 ORDER BY id DESC LIMIT 1 ON CONFLICT DO NOTHING", [await parti(c.id)]);
    await redSay(c.id, '3');
    assert.match((await kapat('ncr_y3', { emir: c.no, lot: '', ...mrb }, n3.surum)).uyari ?? '', /sayımda bulunmuş, bu uygunsuzluğa bağlı değil/);
    assert.deepEqual(await kalite(c.id), [['red', '3.000']]);
  });

  // 5380: adet sorulmadan parça serbest kalmaz; kapanış yazılmaz, sorulacak lotlar cevapta döner.
  const yazilanlar = async () => (await o().vt.tek<{ h: number; d: number }>(
    'SELECT (SELECT count(*) FROM stok_hareketi)::int AS h, (SELECT count(*) FROM kalite_merkezi_karantina)::int AS d'))!;
  test('5380 adedi bildirilmeyen kapanış yazılmaz: kayıt açık, stok, hareket ve defter aynı; cevap lotu ve red adedini taşır', async () => {
    const a = await stokluEmir(10), n = await ncr('ncr_a1', { emir: a.no, lot: '' });
    const pa = await parti(a.id), once = await yazilanlar();
    assert.deepEqual(await sorulan(adetle('ncr_a1', { emir: a.no, lot: '', ...MRB }, n.surum)), [{ partiId: pa, lotNo: a.lot, redMiktar: '10', sayimdaBulunan: null }]);
    assert.deepEqual([await belgeDurumu('ncr_a1'), await kalite(a.id), await yazilanlar()], ['Açık', [['red', '10.000']], once]);

    // İki lotu tutan kayıtta biri bildirilmediyse öteki de bırakılmaz; soru ikisini birden döner.
    const b = await stokluEmir(4), n2 = await ncr('ncr_a1', { emir: '', lot: b.lot }, n.surum);
    const pb = await parti(b.id);
    const soru = await sorulan(adetle('ncr_a1', { emir: '', lot: b.lot, ...MRB }, n2.surum, [{ partiId: pa, miktar: '3' }]));
    assert.deepEqual(soru.map((p) => [p.partiId, p.redMiktar]), [[pa, '10'], [pb, '4']]);
    assert.deepEqual([await kalite(a.id), await kalite(b.id)], [[['red', '10.000']], [['red', '4.000']]]);
    await adetle('ncr_a1', { emir: '', lot: b.lot, ...MRB }, n2.surum, [{ partiId: pa, miktar: '3' }, { partiId: pb, miktar: '4' }]);
    assert.deepEqual([await belgeDurumu('ncr_a1'), await kalite(a.id), await kalite(b.id)], ['Kapalı', [['red', '7.000'], ['serbest', '3.000']], [['serbest', '4.000']]]);
  });

  test('5380 kaydedilmeden doğrudan kapatılan kayıt ve lotu kapatırken yazılan kayıt da adedi sorar', async () => {
    // 10 redin 7'si önceki kapanıştan duruyor.
    const kalanli = async (kimlik: string) => {
      const e = await stokluEmir(10), n = await ncr(kimlik, { emir: e.no, lot: '' });
      await adetle(kimlik, { emir: e.no, lot: '', ...MRB }, n.surum, [{ partiId: await parti(e.id), miktar: '3' }]);
      return e;
    };
    const a = await kalanli('ncr_a2');
    assert.deepEqual((await sorulan(adetle('ncr_a3', { emir: a.no, lot: '', ...MRB }, null))).map((p) => p.redMiktar), ['7']);
    assert.deepEqual([await belgeDurumu('ncr_a3'), await kalite(a.id)], [null, [['red', '7.000'], ['serbest', '3.000']]]);

    const b = await kalanli('ncr_a4'), n = await ncr('ncr_a5', { emir: '', lot: '' }), once = await yazilanlar();
    assert.deepEqual((await sorulan(adetle('ncr_a5', { emir: '', lot: b.lot, ...MRB }, n.surum))).map((p) => [p.lotNo, p.redMiktar]), [[b.lot, '7']]);
    assert.deepEqual([await belgeDurumu('ncr_a5'), await kalite(b.id), await yazilanlar()], ['Açık', [['red', '7.000'], ['serbest', '3.000']], once]);
  });

  test('5380 yalnız red adet serbest kalır: aynı lotta ilk parça kararını bekleyen parça bekler, ret verilince red olur', async () => {
    const a = await stokluEmir(2), n = await ncr('ncr_a6', { emir: a.no, lot: '' });
    await o().vt.tx((db) => emirSayim(db, operator, a.id, { tur: 'saglam', adet: 3 }, { kararBekliyor: true }));
    assert.deepEqual(await kalite(a.id), [['karar_bekliyor', '3.000'], ['red', '2.000']]);
    assert.deepEqual((await sorulan(adetle('ncr_a6', { emir: a.no, lot: '', ...MRB }, n.surum))).map((p) => p.redMiktar), ['2']);
    await kapat('ncr_a6', { emir: a.no, lot: '', ...MRB }, n.surum);
    assert.deepEqual(await kalite(a.id), [['karar_bekliyor', '3.000'], ['serbest', '2.000']]);
    await o().vt.tx((db) => servis.ilkParcaKarari(db, yoneticiId, a.id, 'ret', null, 'Deneme gerekçesi'));
    assert.deepEqual(await kalite(a.id), [['red', '3.000'], ['serbest', '2.000']]);
  });

  test('5380 uç: adetsiz istek 409 ve soruyla döner, aynı oturumdan adetle yinelenen istek kapanışı yazar', async () => {
    const a = await stokluEmir(5), n = await ncr('ncr_a7', { emir: a.no, lot: '' });
    const govde = { govde: { no: 'ncr_a7', durum: 'Kapalı', emir: a.no, lot: '', ...MRB }, surum: n.surum };
    const ilk = await istek('kalite-merkezi/kayitlar/ncr/ncr_a7/onayla', govde);
    assert.equal(ilk.statusCode, 409, ilk.body);
    assert.equal(ilk.json().kod, 'ONAY_GEREKLI');
    const [p] = kmKarantinaSorusu.parse(ilk.json().ayrinti).karantinaPartileri;
    assert.deepEqual([p?.lotNo, p?.redMiktar], [a.lot, '5']);
    const ikinci = await istek('kalite-merkezi/kayitlar/ncr/ncr_a7/onayla', { ...govde, serbestMiktarlar: [{ partiId: p!.partiId, miktar: '4' }] });
    assert.equal(ikinci.statusCode, 200, ikinci.body);
    assert.deepEqual([await belgeDurumu('ncr_a7'), await kalite(a.id)], ['Kapalı', [['red', '1.000'], ['serbest', '4.000']]]);
  });

  test('5678 kaydın ve kapanışın cevabı parçanın yeni etiketini, liste bugün duranınkini söyler', async () => {
    const a = await stokluEmir(5);
    const kaliteleri = async (e: KararEtiketi[] | undefined) => (await o().vt.sorgu<{ q: string }>('SELECT kalite_durumu AS q FROM stok_bakiye WHERE id = ANY($1::bigint[]) ORDER BY 1', [(e ?? []).map((x) => x.id)])).map((x) => x.q);
    const listede = async () => (await app.inject({ method: 'GET', url: '/api/kalite-merkezi/uygunsuzluk-etiketleri', headers: { cookie: cerez } })).json<KmUygunsuzlukEtiketleriCevabi>().kayitlar.find((x) => x.kimlik === 'ncr_e1')?.etiketler;
    const kayit = { no: 'ncr_e1', durum: 'Açık', emir: a.no, lot: '' };
    const n = (await istek('kalite-merkezi/kayitlar/ncr/ncr_e1/yaz', { govde: kayit, surum: null })).json<KmOnaylaCevabi>();
    assert.deepEqual([await kaliteleri(n.etiketler), await kaliteleri(await listede())], [['red'], ['red']]);
    const n2 = (await istek('kalite-merkezi/kayitlar/ncr/ncr_e1/yaz', { govde: { ...kayit, tanim: 'ORN' }, surum: n.surum })).json<KmOnaylaCevabi>();
    assert.equal(n2.etiketler, undefined, 'stoğa dokunmayan yazmada etiket yoktur');
    const k = (await istek('kalite-merkezi/kayitlar/ncr/ncr_e1/onayla', { govde: { ...kayit, durum: 'Kapalı', ...MRB }, surum: n2.surum, serbestMiktarlar: [{ partiId: await parti(a.id), miktar: '5' }] })).json<KmOnaylaCevabi>();
    assert.deepEqual([await kaliteleri(k.etiketler), await kaliteleri(await listede())], [['serbest'], ['serbest']], 'eski kırmızı etiket artık söylenmez');
  });

  const oku = async <T>(yol: string): Promise<T> => (await app.inject({ method: 'GET', url: `/api/${yol}`, headers: { cookie: cerez } })).json<T>();
  const kagit = async (idler: readonly number[]) => (await o().vt.sorgu<{ q: string; m: string }>('SELECT kalite_durumu AS q, miktar::float::text AS m FROM stok_bakiye WHERE id = ANY($1::bigint[]) ORDER BY 1', [idler])).map((x) => `${x.q} ${x.m}`);
  const basilacak = async (lot: string) => (await oku<{ bekleyenler: { tur: string; id: number; baslik: string }[] }>('etiket-merkezi/bekleyenler')).bekleyenler.filter((b) => b.tur === 'kalite-durum' && b.baslik.startsWith(`${lot} `)).map((b) => b.id);
  let yazici = 0;
  const bas = async (idler: number[]): Promise<void> => {
    yazici ||= (await istek('etiket-merkezi/yazicilar/ac', { ad: 'ORN depo', dil: 'pplb', dpi: 203, baglanti: 'dosya', adres: null })).json<{ id: number }>().id;
    await yolla('etiket-merkezi/sablonlar/kalite-durum-100x50/indir', { yaziciId: yazici, adet: 1, kayit: { tur: 'kalite-durum', idler } });
  };
  test('5678 kapanışta bir kısmı bırakılınca kırmızı kalanın da yeni etiketi istenir: cevap ve liste ikisini söyler, basılmazsa ikisi de Basılacaklar\'da durur', async () => {
    const a = await stokluEmir(5);
    const cevapta = (c: KmOnaylaCevabi) => (c.etiketler ?? []).map((x) => x.id);
    const listede = async () => ((await oku<KmUygunsuzlukEtiketleriCevabi>('kalite-merkezi/uygunsuzluk-etiketleri')).kayitlar.find((x) => x.kimlik === 'ncr_e2')?.etiketler ?? []).map((x) => x.id);

    const kayit = { no: 'ncr_e2', durum: 'Açık', emir: a.no, lot: '' };
    const n = (await istek('kalite-merkezi/kayitlar/ncr/ncr_e2/yaz', { govde: kayit, surum: null })).json<KmOnaylaCevabi>();
    assert.deepEqual(await kagit(cevapta(n)), ['red 5']);
    await bas(cevapta(n));
    assert.deepEqual(await basilacak(a.lot), []);

    const k = (await istek('kalite-merkezi/kayitlar/ncr/ncr_e2/onayla', { govde: { ...kayit, durum: 'Kapalı', ...MRB }, surum: n.surum, serbestMiktarlar: [{ partiId: await parti(a.id), miktar: '2' }] })).json<KmOnaylaCevabi>();
    assert.deepEqual([await kagit(cevapta(k)), await kagit(await basilacak(a.lot))], [['red 3', 'serbest 2'], ['red 3', 'serbest 2']]);
    assert.deepEqual(await kagit(await listede()), ['red 3', 'serbest 2']);
    await bas(cevapta(k));
    assert.deepEqual(await basilacak(a.lot), []);
  });

  // Partinin konum ve kaliteye göre bakiyesi; konum adla verilir.
  const yerler = async (partiId: number, adlar: Record<number, string>) => (await o().vt.sorgu<{ k: number; q: string; m: string }>(
    'SELECT konum_id AS k, kalite_durumu AS q, sum(miktar)::text AS m FROM stok_bakiye WHERE parti_id = $1 AND miktar > 0 GROUP BY 1, 2', [partiId]))
    .map((r) => `${adlar[r.k] ?? String(r.k)} ${r.q} ${r.m}`).sort();
  // Lotun hepsi karantina konumuna taşınır (gerçek taşıma: eski yer hareketten okunur), sonra 3 adedine uygunsuzluk açılır; 4'ü şartlıdır.
  const karantinadaki = async (kimlik: string) => {
    const a = await stokluEmir(10), p = await parti(a.id);
    const eski = (await o().vt.tek<{ k: number }>('SELECT konum_id AS k FROM stok_bakiye WHERE parti_id = $1', [p]))!.k;
    const krn = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, $2, 'karantina' FROM stok_konum WHERE id = $1 RETURNING id", [eski, `KRN-N${sayac}`]))!.id;
    await yolla('stok/tasima', { malzemeId: urunNo, partiId: p, kaynakKonumId: eski, hedefKonumId: krn, miktar: '10' });
    await o().vt.tx((db) => partiKaliteDurumuYap(db, yoneticiId, { partiId: p, hedef: 'sartli', aciklama: 'Deneme şartlı', satirlar: [{ konumId: krn, statuId: null, kaliteDurumu: 'serbest', miktar: '4' }] }));
    const n = await ncr(kimlik, { emir: a.no, lot: '', miktar: 3 });
    return { a, p, eski, n, kapatan: (miktar: string, konumId?: number) => adetle(kimlik, { emir: a.no, lot: '', miktar: 3, ...MRB }, n.surum, [{ partiId: p, miktar }], konumId) };
  };
  test('5380 karantina konumundaki lot: sağlam ve şartlı parça kalitesi değişmeden eski yerine döner; kalan red karantinada durur', async () => {
    const x = await karantinadaki('ncr_a8'), ad = { [x.eski]: 'eski' };
    const krn = (await yerler(x.p, ad)).map((s) => s.split(' ')[0]!)[0]!;
    assert.deepEqual(await yerler(x.p, ad), [`${krn} red 3.000`, `${krn} sartli 4.000`, `${krn} serbest 3.000`]);
    await x.kapatan('2');
    assert.deepEqual(await yerler(x.p, ad), [`${krn} red 1.000`, 'eski sartli 4.000', 'eski serbest 5.000']);

    const y = await karantinadaki('ncr_a9');
    await y.kapatan('3');
    assert.deepEqual(await yerler(y.p, { [y.eski]: 'eski' }), ['eski sartli 4.000', 'eski serbest 6.000']);
  });

  test('5678 bırakılan parça eski yerine dönünce karantinada kırmızı kalanın etiketi yeniden istenir', async () => {
    const x = await karantinadaki('ncr_e3');
    await bas(await basilacak(x.a.lot));
    assert.deepEqual(await basilacak(x.a.lot), []);
    const k = (await istek('kalite-merkezi/kayitlar/ncr/ncr_e3/onayla', {
      govde: { no: 'ncr_e3', durum: 'Kapalı', emir: x.a.no, lot: '', miktar: 3, ...MRB }, surum: x.n.surum, serbestMiktarlar: [{ partiId: x.p, miktar: '2' }],
    })).json<KmOnaylaCevabi>();
    assert.deepEqual([await kagit((k.etiketler ?? []).map((e) => e.id)), await kagit(await basilacak(x.a.lot))], [['red 1', 'serbest 5'], ['red 1', 'serbest 5']]);
  });

  test('5678 kırmızının bir kısmı başka işlemde taşındıysa, sonra taşındığı yerden bırakılınca taşımanın kaynağında kalanın etiketi istenmez', async () => {
    const x = await karantinadaki('ncr_e4');
    await bas(await basilacak(x.a.lot));
    await o().vt.tx((db) => karantinadanBirak(db, yoneticiId, { partiId: x.p, miktar: '2', kaliteDurumu: 'red', aciklama: 'Deneme taşıma' }));
    assert.deepEqual(await basilacak(x.a.lot), [], 'yer değiştiren kırmızı sayılmaz');
    await o().vt.tx((db) => partiKaliteDurumuYap(db, yoneticiId, { partiId: x.p, hedef: 'serbest', aciklama: 'Deneme serbest', satirlar: [{ konumId: x.eski, statuId: null, kaliteDurumu: 'red', miktar: '1' }] }));
    assert.deepEqual(await kagit(await basilacak(x.a.lot)), ['red 1', 'serbest 1']);
    assert.equal((await yerler(x.p, { [x.eski]: 'eski' })).filter((y) => y.endsWith(' red 1.000')).length, 2, 'karantinada da bir kırmızı durur');
  });

  test('5380 eski yeri pasife alınmış lot kapanışı kilitlemez: konum istenir, seçilince kapanır', async () => {
    const x = await karantinadaki('ncr_b1');
    const yeni = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'ZEMIN-B1', 'depo_zemini' FROM stok_konum WHERE id = $1 RETURNING id", [x.eski]))!.id;
    await o().sahip.sorgu('UPDATE stok_konum SET aktif = false WHERE id = $1', [x.eski]);
    await assert.rejects(x.kapatan('3'), /önceki konumu bilinmiyor/);
    assert.equal(await belgeDurumu('ncr_b1'), 'Açık');
    await x.kapatan('3', yeni);
    assert.deepEqual(await yerler(x.p, { [yeni]: 'yeni' }), ['yeni sartli 4.000', 'yeni serbest 6.000']);
  });

  // Yoldaki teslime ayrılan red bırakılamaz: sorulan adet onu saymaz, kapanışın uyarısı kalanı söyler.
  const ayir = async (partiId: number, miktar: number) => {
    sayac += 1;
    await o().sahip.sorgu(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, parti_id, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, durum, kalite_durumu)
       SELECT $1, $1, b.malzeme_id, $3, b.parti_id, b.konum_id, (SELECT id FROM stok_konum WHERE id <> b.konum_id AND aktif ORDER BY id LIMIT 1), $4, 'yolda', 'red'
         FROM stok_bakiye b WHERE b.parti_id = $2 AND b.kalite_durumu = 'red'`, [`TS-NCR-${sayac}`, partiId, miktar, yoneticiId]);
  };
  test('5380 yoldaki teslime ayrılan red: tamamı ayrılmış lot sorulmadan kapanır, bir bölümü ayrılmış lotta kalanı sorulur; uyarı lotu ve adedi söyler', async () => {
    const a = await stokluEmir(4), n = await ncr('ncr_b2', { emir: a.no, lot: '' });
    // Teslim yoldayken eksik sayılan lotta ayrılan, bakiyeyi aşar.
    await ayir(await parti(a.id), 5);
    const tamami = await adetle('ncr_b2', { emir: a.no, lot: '', ...MRB }, n.surum);
    assert.equal(tamami.uyari, `Lot ${a.lot}: yoldaki teslime ayrılmış 4 red parça bırakılamadı, red kaldı.`);
    assert.deepEqual([await belgeDurumu('ncr_b2'), await kalite(a.id)], ['Kapalı', [['red', '4.000']]]);

    const b = await stokluEmir(4), n2 = await ncr('ncr_b3', { emir: b.no, lot: '' });
    await ayir(await parti(b.id), 1);
    assert.deepEqual((await sorulan(adetle('ncr_b3', { emir: b.no, lot: '', ...MRB }, n2.surum))).map((p) => p.redMiktar), ['3']);
    const bolumu = await kapat('ncr_b3', { emir: b.no, lot: '', ...MRB }, n2.surum);
    assert.equal(bolumu.uyari, `Lot ${b.lot}: yoldaki teslime ayrılmış 1 red parça bırakılamadı, red kaldı.`);
    assert.deepEqual(await kalite(b.id), [['red', '1.000'], ['serbest', '3.000']]);
  });

  // 320 a: kapanış parti başına serbest bırakılan miktarı alır; kalan red ve yerinde kalır.
  test('KM-K91 kısmi serbest bırakma: liste partinin red miktarını verir; verilen miktar serbest olur, kalan redde kalır; aşan miktar ve başka parti kapanışı yazdırmaz, yeni adetler sorulur', async () => {
    const a = await stokluEmir(5);
    const n = await ncr('ncr_k1', { emir: a.no, lot: '' });
    const partiId = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_parti WHERE uretim_emri_id = $1', [a.id]))!.id;
    assert.deepEqual(await o().vt.tx((db) => servis.karantinaPartileri(db, 'ncr_k1')), { partiler: [{ partiId, lotNo: a.lot, redMiktar: '5', sayimdaBulunan: null }] });
    assert.deepEqual(await o().vt.tx((db) => servis.karantinaPartileri(db, 'ncr_yok_k')), { partiler: [] });
    const kapatMiktarla = (miktarlar: { partiId: number; miktar: string }[]) => o().vt.tx((db) => servis.onayla(
      db, yonetici, 'ncr', 'ncr_k1', { no: 'ncr_k1', durum: 'Kapalı', emir: a.no, lot: '', mrb: 'Tamir (müşteri onaylı)', mrbGerekce: 'Müşteri onayı MO-1' }, n.surum, null, miktarlar));
    for (const miktarlar of [[{ partiId, miktar: '5.001' }], [{ partiId, miktar: '5' }, { partiId: partiId + 1000, miktar: '1' }]]) {
      await assert.rejects(kapatMiktarla(miktarlar), (e: UygulamaHatasi) => {
        assert.deepEqual([e.kod, e.message], ['ONAY_GEREKLI', 'Serbest bırakılabilecek adet bu arada değişti, uygunsuzluk kapatılmadı. Yeni adetleri onaylayın.']);
        assert.deepEqual(kmKarantinaSorusu.parse(e.ayrinti).karantinaPartileri, [{ partiId, lotNo: a.lot, redMiktar: '5', sayimdaBulunan: null }]);
        return true;
      });
    }
    const durum = await o().vt.tek<{ d: string }>("SELECT govde->>'durum' AS d FROM kalite_merkezi_belge WHERE kimlik = 'ncr_k1'");
    assert.equal(durum!.d, 'Açık', 'reddedilen kapanış yazılmadı');
    assert.deepEqual(await kalite(a.id), [['red', '5.000']]);
    await kapatMiktarla([{ partiId, miktar: '2' }]);
    assert.deepEqual(await kalite(a.id), [['red', '3.000'], ['serbest', '2.000']]);
    // 5365: kapanan kayıtta kırmızı kalan parça ve nedeni okunur; başka uygunsuzluğun aynı partide tuttuğu bu kaydın değildir.
    const kirmiziKalan = async (k: string) => (await o().vt.tx((db) => servis.kirmiziKalanlar(db))).kalanlar.find((x) => x.kimlik === k)?.miktar;
    assert.equal(await kirmiziKalan('ncr_k1'), '3');
    assert.match((await o().vt.tx((db) => servis.karantinaPartileri(db, 'ncr_k1'))).kalan!.join(' '), /3 adet/);
    const ikinci = await ncr('ncr_k1b', { emir: a.no, lot: '' });
    assert.deepEqual([await kirmiziKalan('ncr_k1'), await kirmiziKalan('ncr_k1b')], ['3', undefined], 'açık kayıt listeye girmez');
    await kapat('ncr_k1b', { emir: a.no, lot: '', mrb: 'Hurda', mrbGerekce: 'ORN' }, ikinci.surum);
    assert.equal(await kirmiziKalan('ncr_k1b'), undefined, 'bırakmayan kararda kırmızı kalması beklenendir');
  });

  test('KM-K91 karantina ve yerinde red birlikte: miktar önce karantinadan çıkar, hedefte yerindeki redle tek bakiyede serbest olur', async () => {
    const a = await stokluEmir(5);
    const n = await ncr('ncr_k2', { emir: a.no, lot: '' });
    const b = (await o().vt.tek<{ id: number; konum: number; parti: number }>(
      'SELECT b.id, b.konum_id AS konum, b.parti_id AS parti FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1', [a.id]))!;
    // Karantinaya taşıma bu testin konusu değil: bakiyenin 2'si doğrudan karantina konumuna bölünür.
    const krn = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'KRN-K91', 'karantina' FROM stok_konum WHERE id = $1 RETURNING id", [b.konum]))!.id;
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - 2 WHERE id = $1', [b.id]);
    // Karantina konumundaki serbest bakiye bırakılan redden sayılmaz ama lotla birlikte çıkar (önce yazılır: bakiye sırasıyla ilk o alınırdı).
    await o().sahip.sorgu(
      `INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris, statu_id, kalite_durumu)
       SELECT malzeme_id, $2, parti_id, 1, ilk_giris, statu_id, 'serbest' FROM stok_bakiye WHERE id = $1`, [b.id, krn]);
    await o().sahip.sorgu(
      `INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris, statu_id, kalite_durumu)
       SELECT malzeme_id, $2, parti_id, 2, ilk_giris, statu_id, kalite_durumu FROM stok_bakiye WHERE id = $1`, [b.id, krn]);
    assert.deepEqual(await o().vt.tx((db) => servis.karantinaPartileri(db, 'ncr_k2')), { partiler: [{ partiId: b.parti, lotNo: a.lot, redMiktar: '5', sayimdaBulunan: null }] });
    await o().vt.tx((db) => servis.onayla(
      db, yonetici, 'ncr', 'ncr_k2', { no: 'ncr_k2', durum: 'Kapalı', emir: a.no, lot: '', mrb: 'Tamir (müşteri onaylı)', mrbGerekce: 'Müşteri onayı MO-1' }, n.surum, b.konum, [{ partiId: b.parti, miktar: '4' }]));
    const yerler = await o().vt.sorgu<{ k: number; q: string; m: string }>(
      'SELECT konum_id AS k, kalite_durumu AS q, sum(miktar)::text AS m FROM stok_bakiye WHERE parti_id = $1 AND miktar > 0 GROUP BY 1, 2 ORDER BY 1, 2', [b.parti]);
    assert.deepEqual(yerler.map((r) => [r.k, r.q, r.m]), [[b.konum, 'red', '1.000'], [b.konum, 'serbest', '5.000']]);
  });

  // NCR'nin redde almadığı red (ilk parça reddi) NCR kapanışıyla kalkmaz, ama yalnız kendi adedi kadar kalır; nedeni döner (KM-K90, 5383).
  test('KM-K90 NCR dışı red: ilk parçada reddedilen 2 parça Tamir kapanışında redde kalır, öteki 3 serbest olur ve kapanış nedeni bildirir', async () => {
    const id = await baslamisEmir();
    await o().vt.tx((db) => emirSayim(db, operator, id, { tur: 'saglam', adet: 2 }, { kararBekliyor: true }));
    await o().vt.tx((db) => servis.ilkParcaKarari(db, yoneticiId, id, 'ret', null, 'Deneme gerekçesi'));
    await o().vt.tx((db) => emirSayim(db, operator, id, { tur: 'saglam', adet: 3 }));
    // Ret sonrası sayım da onaya kadar kararda bekler (327 a); yeniden deneme onaylanır.
    await o().vt.tx((db) => servis.ilkParcaKarari(db, yoneticiId, id, 'onay', null, 'Deneme gerekçesi'));
    const no = (await o().vt.tx((db) => emirNolari(db, [id]))).get(id)!;
    assert.deepEqual(await kalite(id), [['red', '2.000'], ['serbest', '3.000']]);
    const n = await ncr('ncr_s8', { emir: no, lot: '' });
    assert.deepEqual(await kalite(id), [['red', '5.000']]);
    const sonuc = await kapat('ncr_s8', { emir: no, lot: '', mrb: 'Tamir (müşteri onaylı)', mrbGerekce: 'Müşteri onayı MO-1' }, n.surum);
    assert.deepEqual(await kalite(id), [['red', '2.000'], ['serbest', '3.000']]);
    assert.match(sonuc.uyari ?? '', /2 adet ilk parçada reddedildi, kırmızı kaldı\./);
  });

  // 5563 (gölge): uygunsuzluğun stokta yaptığı tutma ve bırakma, stoktaki tutma kaydına da düşer; dilimler kırmızı bakiyeyle aynı toplamı verir.
  test('5563 tutma kaydı: tutan, bırakan ve hurda ile kapanan uygunsuzluk dilimlere işlenir, kırmızı bakiyeyle tutar', async () => {
    const a = await stokluEmir(4), b = await stokluEmir(3);
    const na = await ncr('ncr_t1', { emir: a.no, lot: '' }), nb = await ncr('ncr_t2', { emir: b.no, lot: '' });
    const olaylar = async (kayit: string) => (await o().sahip.sorgu<{ o: string }>(
      "SELECT olay || COALESCE(':' || hukum, '') AS o FROM stok_tutan_olayi WHERE tur = 'uygunsuzluk' AND kayit = $1 ORDER BY id", [kayit])).map((x) => x.o);
    const dilimler = async () => {
      await o().vt.tx((db) => dilimleriIsle(db, urunNo));
      return (await o().sahip.sorgu<{ d: string }>(
        `SELECT format('%s %s %s [%s]', p.lot_no, d.kalite_durumu, d.miktar::float8,
                (SELECT string_agg((t->>'kayit') || ':' || COALESCE(t->>'hukum', 'acik'), ',' ORDER BY t->>'kayit') FROM jsonb_array_elements(d.tutanlar) t)) AS d
           FROM stok_tutan_dilim d JOIN stok_parti p ON p.id = d.parti_id WHERE p.lot_no = ANY($1::text[]) ORDER BY 1`, [[a.lot, b.lot]])).map((x) => x.d);
    };
    assert.deepEqual(await olaylar('ncr_t1'), ['tut']);
    assert.deepEqual(await dilimler(), [`${a.lot} red 4 [ncr_t1:acik]`, `${b.lot} red 3 [ncr_t2:acik]`]);
    await kapat('ncr_t2', { emir: b.no, lot: '', mrb: 'Hurda' }, nb.surum);
    assert.deepEqual(await olaylar('ncr_t2'), ['tut', 'kapanis:birakmayan']);
    assert.deepEqual(await dilimler(), [`${a.lot} red 4 [ncr_t1:acik]`, `${b.lot} red 3 [ncr_t2:birakmayan]`]);
    await kapat('ncr_t1', { emir: a.no, lot: '', ...MRB }, na.surum);
    assert.deepEqual(await olaylar('ncr_t1'), ['tut', 'birak', 'kapanis:birakan']);
    assert.deepEqual(await dilimler(), [`${b.lot} red 3 [ncr_t2:birakmayan]`]);
    assert.deepEqual(await kalite(a.id), [['serbest', '4.000']]);
    assert.deepEqual(await kalite(b.id), [['red', '3.000']]);
  });
});
