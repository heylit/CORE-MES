import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { kmGirisBekleyenCevabi, kmGirisCevabi, kmGirisKayitlariCevabi, kmKararOzetleriCevabi, kmKarantinaSorusu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KmGirisKaydi, KmGirisOzeti, KmGkkKontrolu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { GKK_STANDART_SABLONLARI, gkkIskeleti } from '#paylasilan/gkk-sablonlari.ts';
import { malKabulCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { karneOzetleri, lotAdediCozucusuKaydet } from '../musteri-tedarikci/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { GIRIS_KARNE_ANAHTARI, GIRIS_NCR_KAYNAGI } from './kurallar.ts';
import { kmTedarikciHataliParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { girisLotAdetleri } from './disari.ts';
import { kararOzetleri } from './karar-ozetleri/servis.ts';
import * as sorgular from './sorgular.ts';
import { dilimleriIsle } from '../stok/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { izleriDenetle } from './izler/iz-tam-ortak.test.ts';

const PAROLA = 'dogru-parola-1';

// 1246 (1247 d, 1251 a, 1252, 1253 a): kartı GKK isteyen satın alma lotu karantinaya karar bekliyor girer; GKK kabul ve hatalı verir,
// hatalının kalite kararı NCR açar ve kabul, şartlı kabul ya da tedarikçiye iade yazar. Her kural için izinli ve reddedilen durum.
describe('Kalite Merkezi giriş kontrolü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let sira = 0;
  const cerezler = new Map<string, string>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function giris(kullaniciAdi: string): Promise<void> {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    cerezler.set(kullaniciAdi, String(r.headers['set-cookie']).split(';')[0] ?? '');
  }

  async function kisi(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol!.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu!.id);
    });
    await giris(kullaniciAdi);
  }

  const istek = (ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown) => app.inject({
    method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
    ...(govde === undefined ? {} : { payload: govde as object }),
  });

  async function kart(tur: 'hammadde' | 'sarf' | 'yarimamul', gkk: boolean | null = null, ek: Record<string, unknown> = {}): Promise<number> {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, gkk_gerekli)
       VALUES ($1, $2, 'GKK-DNM-', $3, 'aktif', $4, $5, $5, $6) RETURNING no`,
      [`gkk-dnm-${sira}`, tur, sira, JSON.stringify({ id: `gkk-dnm-${sira}`, com: { ad: `Deneme ${tur} ${sira}` }, ...ek }), yoneticiId, gkk ?? (tur === 'yarimamul' ? true : null)],
    ))!.no;
  }

  async function siparisSatiri(miktar: string, firmaId: number | null = null, birim = 'adet'): Promise<number> {
    sira += 1;
    const [t, kl, tk] = [randomUUID(), randomUUID(), randomUUID()];
    const s = o().sahip;
    await s.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'Deneme talep', $3, $3, 'siparis_verildi')",
      [t, 80000 + sira, yoneticiId]);
    await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad) VALUES ($1, $2, 1, 'Deneme kalem')", [t, kl]);
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi, tedarikci_adi, firma_id) VALUES ($1, $2, 'TRY', current_date, 'Deneme Tedarikçi', $3)", [t, tk, firmaId]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await s.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    return (await s.tek<{ id: number }>("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, $4, $5) RETURNING id",
      [t, tk, kl, miktar, birim]))!.id;
  }

  const malKabul = async (malzemeId: number, miktar: string, firmaId: number | null = null, birim = 'adet') =>
    istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId, miktar, siparisSatirId: await siparisSatiri(miktar, firmaId, birim) }] });

  async function kabulEt(malzemeId: number, miktar: string, firmaId: number | null = null, birim = 'adet'): Promise<KmGirisKaydi> {
    const r = await malKabul(malzemeId, miktar, firmaId, birim);
    assert.equal(r.statusCode, 200, r.body);
    const no = malKabulCevabi.parse(r.json()).belge.no;
    const k = (await bekleyenler()).find((x) => x.malKabulNo === no);
    assert.ok(k, 'GKK satırı bekleyenlerde');
    return k;
  }

  const bekleyenler = async (): Promise<KmGirisKaydi[]> => {
    const r = await istek('kaliteci', 'GET', '/kalite-merkezi/giris/bekleyenler');
    assert.equal(r.statusCode, 200, r.body);
    return kmGirisBekleyenCevabi.parse(r.json()).kayitlar;
  };

  // Partinin bakiyesi konum türü ve kalite durumuna göre: 'karantina:red' -> '3.000'.
  const bakiye = async (partiId: number): Promise<Record<string, string>> => Object.fromEntries((await o().sahip.sorgu<{ a: string; m: string }>(
    `SELECT k.tur || ':' || b.kalite_durumu AS a, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.parti_id = $1 AND b.miktar <> 0 GROUP BY 1 ORDER BY 1`, [partiId])).map((r) => [r.a, r.m]));

  before(async () => {
    ortam = await testVeritabaniKur('km_giris_kontrolu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await kisi('kaliteci', 'kalite');
    await kisi('operator', 'operator');
    await kisi('planlama', 'planlama_proje');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('GKK-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('kabul: GKK kartı karantina konumu yoksa girmez; varsa karar bekliyor girer, GKK\'sız kart ve sarf serbest girer', async () => {
    await o().sahip.sorgu("UPDATE stok_konum SET aktif = false WHERE tur = 'karantina'");
    const ham = await kart('hammadde');
    const yok = await malKabul(ham, '5');
    assert.equal(yok.statusCode, 400, yok.body);
    assert.match(yok.json().mesaj, /Karantina alanı tanımlanmamış/);
    await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-GKK', 'karantina' FROM stok_depo WHERE kod = 'ANA'");

    const k = await kabulEt(ham, '5');
    assert.deepEqual([k.durum, k.miktar, k.tedarikciAdi, k.kabulMiktar], ['gkk_bekliyor', '5', 'Deneme Tedarikçi', null]);
    assert.deepEqual(await bakiye(k.partiId), { 'karantina:karar_bekliyor': '5.000' });

    for (const [m, gkk] of [[await kart('hammadde', false), false], [await kart('sarf'), null]] as const) {
      const r = await malKabul(m, '2');
      assert.equal(r.statusCode, 200, `${gkk}: ${r.body}`);
      const no = malKabulCevabi.parse(r.json()).belge.no;
      assert.ok(!(await bekleyenler()).some((x) => x.malKabulNo === no));
      const kalite = await o().sahip.tek<{ k: string; t: string }>(
        `SELECT b.kalite_durumu AS k, s.tur AS t FROM stok_mal_kabul_satiri ms JOIN stok_mal_kabul mk ON mk.id = ms.mal_kabul_id
           JOIN stok_bakiye b ON b.malzeme_id = ms.malzeme_id JOIN stok_konum s ON s.id = b.konum_id WHERE mk.no = $1`, [no]);
      assert.deepEqual([kalite?.k, kalite?.t], ['serbest', 'kabul']);
    }
  });

  test('GKK: kabul ve hatalı toplamı bekleyene eşittir; yetkisiz 403; kabul mal kabul alanına serbest, hatalı karantinada red; ikinci kez 409', async () => {
    const k = await kabulEt(await kart('hammadde'), '10');
    const yol = `/kalite-merkezi/giris/${k.malKabulSatirId}/gkk`;
    assert.equal((await istek('operator', 'POST', yol, { kabul: '7', hatali: '3' })).statusCode, 403);
    const eksik = await istek('kaliteci', 'POST', yol, { kabul: '5', hatali: '4' });
    assert.equal(eksik.statusCode, 400, eksik.body);
    assert.match(eksik.json().mesaj, /bekleyen miktara eşit/);
    assert.equal((await istek('kaliteci', 'POST', yol, { kabul: '0', hatali: '0' })).statusCode, 400);
    assert.deepEqual(await bakiye(k.partiId), { 'karantina:karar_bekliyor': '10.000' });

    const r = await istek('kaliteci', 'POST', yol, { kabul: '7', hatali: '3', not: 'yüzey çizik' });
    assert.equal(r.statusCode, 200, r.body);
    const c = kmGirisCevabi.parse(r.json()).kayit;
    assert.deepEqual([c.durum, c.kabulMiktar, c.hataliMiktar, c.gkkKisiAd], ['karar_bekliyor', '7.000', '3.000', 'Deneme kaliteci']);
    assert.deepEqual(await bakiye(k.partiId), { 'kabul:serbest': '7.000', 'karantina:red': '3.000' });
    assert.equal((await istek('kaliteci', 'POST', yol, { kabul: '0', hatali: '3' })).statusCode, 409);
    assert.ok((await bekleyenler()).some((x) => x.malKabulSatirId === k.malKabulSatirId && x.durum === 'karar_bekliyor'));
  });

  // Lota açılan uygunsuzluk (miktar null: lotun bütünü) ve "Tamir" ile kapanışı; pencere ilk kapanışta adetleri sorar.
  async function lotaUygunsuzluk(k: KmGirisKaydi, miktar: number | null) {
    const kimlik = `ncr-gkk-lot-${String(k.partiId)}`;
    const lot = (await o().vt.tek<{ no: string }>('SELECT lot_no AS no FROM stok_parti WHERE id = $1', [k.partiId]))!.no;
    const govde = { no: `ORN-${kimlik}`, durum: 'Açık', lot, emir: '', ...(miktar === null ? {} : { miktar }) };
    const acik = await istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`, { govde, surum: null });
    assert.equal(acik.statusCode, 200, acik.body);
    const kapat = (ek: object = {}) => istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`,
      { govde: { ...govde, durum: 'Kapalı', mrb: 'Tamir (müşteri onaylı)', mrbGerekce: 'Müşteri onayı MO-1' }, surum: acik.json().surum, ...ek });
    const soru = async () => {
      const r = await kapat();
      assert.equal(r.statusCode, 409, r.body);
      const [p, ...baska] = kmKarantinaSorusu.parse(r.json().ayrinti).karantinaPartileri;
      assert.ok(p && baska.length === 0 && p.partiId === k.partiId, 'yalnız bu lot sorulur');
      return { redMiktar: p.redMiktar, onerilen: p.onerilen, notlar: p.notlar };
    };
    const adet = (n: string) => ({ serbestMiktarlar: [{ partiId: k.partiId, miktar: n }] });
    return { kapat, soru, adet };
  }
  const gkk = async (k: KmGirisKaydi, kabul: string, hatali: string) => {
    const r = await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${k.malKabulSatirId}/gkk`, { kabul, hatali });
    assert.equal(r.statusCode, 200, r.body);
  };
  const gkkBekler = async (k: KmGirisKaydi) => (await bekleyenler()).some((x) => x.malKabulSatirId === k.malKabulSatirId && x.durum === 'gkk_bekliyor');

  for (const [ad, miktar, sorulan, acikken] of [
    ['bütünü', null, '10', { 'karantina:red': '10.000' }],
    ['3 parçası', 3, '3', { 'karantina:karar_bekliyor': '7.000', 'karantina:red': '3.000' }],
  ] as const) {
    test(`5383 giriş kontrolü yapılmamış lotun ${ad} uygunsuzluktaydı: "Tamir" ile kapanınca karantinada giriş kontrolünü yeniden bekler`, async () => {
      const k = await kabulEt(await kart('hammadde'), '10');
      const { kapat, soru, adet } = await lotaUygunsuzluk(k, miktar);
      assert.deepEqual(await bakiye(k.partiId), acikken);
      assert.deepEqual(await soru(), { redMiktar: sorulan, onerilen: undefined, notlar: [`${sorulan} adet giriş kontrolünü bekler.`] });
      const r = await kapat(adet(sorulan));
      assert.equal(r.statusCode, 200, r.body);
      assert.match(r.json().uyari, new RegExp(`${sorulan} adet giriş kontrolünü bekliyor\\.`));
      assert.deepEqual([await bakiye(k.partiId), await gkkBekler(k)], [{ 'karantina:karar_bekliyor': '10.000' }, true]);
      await gkk(k, '9', '1');
      assert.deepEqual(await bakiye(k.partiId), { 'kabul:serbest': '9.000', 'karantina:red': '1.000' });
    });
  }

  test('5383 aynı lota iki mal kabul, birinin giriş kontrolü uygunsuzluk sürerken verildi: kapanınca kalan parça öteki kontrolü bekler, kontrolsüz sayılmaz', async () => {
    const malzeme = await kart('hammadde'), k = await kabulEt(malzeme, '4');
    const r = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: malzeme, miktar: '6', partiId: k.partiId, siparisSatirId: await siparisSatiri('6', null) }] });
    assert.equal(r.statusCode, 200, r.body);
    const { kapat, soru, adet } = await lotaUygunsuzluk(k, 6);
    assert.deepEqual(await bakiye(k.partiId), { 'karantina:karar_bekliyor': '4.000', 'karantina:red': '6.000' });
    await gkk(k, '4', '0');
    assert.deepEqual(await soru(), { redMiktar: '6', onerilen: undefined, notlar: ['6 adet giriş kontrolünü bekler.'] });
    assert.equal((await kapat(adet('6'))).statusCode, 200);
    assert.deepEqual(await bakiye(k.partiId), { 'kabul:serbest': '4.000', 'karantina:karar_bekliyor': '6.000' });
    const oteki = (await bekleyenler()).find((x) => x.partiId === k.partiId && x.durum === 'gkk_bekliyor');
    assert.ok(oteki);
    await gkk(oteki, '6', '0');
    assert.deepEqual(await bakiye(k.partiId), { 'kabul:serbest': '10.000' });
  });

  test('5383 düzeltilmiş mal kabul belgesinin eski satırı kontrol istemez: yenisinin kontrolü verildiyse uygunsuzluktaki parça kontrol beklemez, kapatan bilerek bırakır', async () => {
    const malzeme = await kart('hammadde'), ilk = await kabulEt(malzeme, '10');
    const belge = (await o().sahip.tek<{ id: number }>('SELECT mal_kabul_id::int AS id FROM stok_mal_kabul_satiri WHERE id = $1', [ilk.malKabulSatirId]))!.id;
    const r = await istek('yonetici', 'POST', `/stok/mal-kabuller/${belge}/duzelt`, { satirlar: [{ malzemeId: malzeme, miktar: '8', partiId: ilk.partiId, siparisSatirId: await siparisSatiri('8', null) }] });
    assert.equal(r.statusCode, 200, r.body);
    const yeni = (await bekleyenler()).find((x) => x.partiId === ilk.partiId)!;
    assert.notEqual(yeni.malKabulSatirId, ilk.malKabulSatirId);
    const { soru } = await lotaUygunsuzluk(yeni, 3);
    await gkk(yeni, '5', '0');
    assert.deepEqual(await soru(), { redMiktar: '3', onerilen: undefined, notlar: ['3 adet giriş kontrolü görmedi.'] });
  });

  // Lotun ikinci giriş kontrolü yazılamaz: uygunsuzluktaki parça kontrol görmediyse kapatan bilerek bırakır (5383, T32).
  for (const [ad, hatali, beklenen, son] of [
    ['kabul edildi', '0', { redMiktar: '3', onerilen: undefined, notlar: ['3 adet giriş kontrolü görmedi.'] }, { 'kabul:serbest': '10.000' }],
    ['2 hatalı çıktı', '2', {
      redMiktar: '3', onerilen: '0', notlar: ['2 adet giriş kontrolünde hatalı çıktı, kırmızı kalır.', '3 adet giriş kontrolü görmedi; lotun kontrolünde hatalı parça çıkmıştı.'],
    }, { 'kabul:serbest': '8.000', 'karantina:red': '2.000' }],
  ] as const) {
    test(`5383 uygunsuzluk sürerken lotun öteki 7 parçasının giriş kontrolü verildi (${ad}): kontrol görmeyen 3 parça sorulur, bırakılırsa harekette yazar`, async () => {
      const k = await kabulEt(await kart('hammadde'), '10');
      const { kapat, soru, adet } = await lotaUygunsuzluk(k, 3);
      await gkk(k, String(7 - Number(hatali)), hatali);
      assert.deepEqual(await soru(), beklenen);
      // Mal kabulde doğrudan karantinaya giren lotun eski yeri yoktur; konum ayrıca istenir.
      const konumsuz = await kapat(adet('3'));
      assert.equal(konumsuz.statusCode, 422, konumsuz.body);
      const kabul = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'kabul' AND aktif ORDER BY id LIMIT 1"))!.id;
      const r = await kapat({ ...adet('3'), karantinaHedefKonumId: kabul });
      assert.equal(r.statusCode, 200, r.body);
      assert.match(r.json().uyari, /3 adet giriş kontrolü görmeden serbest bırakıldı\./);
      assert.deepEqual([await bakiye(k.partiId), await gkkBekler(k)], [son, false]);
      const hareket = await o().sahip.tek<{ a: string }>('SELECT aciklama AS a FROM stok_hareketi WHERE parti_id = $1 ORDER BY id DESC LIMIT 1', [k.partiId]);
      assert.match(hareket!.a, /MRB kararı: Tamir.* · giriş kontrolsüz 3$/);
      // 5563: serbest kalan 3 parçayı mal kabul satırı da tutmaz; hatalı çıkanı tutar.
      const no = (await o().sahip.tek<{ no: number }>('SELECT malzeme_id::int AS no FROM stok_parti WHERE id = $1', [k.partiId]))!.no;
      await o().vt.tx((db) => dilimleriIsle(db, no));
      assert.deepEqual(await o().sahip.sorgu("SELECT kalite_durumu AS k, sum(miktar)::float8 AS m FROM stok_tutan_dilim WHERE malzeme_id = $1 GROUP BY 1", [no]), hatali === '0' ? [] : [{ k: 'red', m: 2 }]);
    });
  }

  test('karar: GKK\'sız ya da hatalısız satırda 409; şartlı kabul şart ister; red NCR açar ve tedarikçiye iade çıkışı yazar', async () => {
    const k = await kabulEt(await kart('hammadde'), '4');
    const karar = (id: number, g: object) => istek('kaliteci', 'POST', `/kalite-merkezi/giris/${id}/karar`, { ncrKimlik: `ncr-gkk-${id}`, ncrNo: `NCR-GKK-${id}`, ciddiyet: 'Majör', ...g });
    assert.equal((await karar(k.malKabulSatirId, { karar: 'red' })).statusCode, 409, 'GKK verilmeden');

    const temiz = await kabulEt(await kart('hammadde'), '2');
    assert.equal((await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${temiz.malKabulSatirId}/gkk`, { kabul: '2', hatali: '0' })).statusCode, 200);
    assert.equal((await karar(temiz.malKabulSatirId, { karar: 'kabul' })).statusCode, 409, 'hatalısız');
    assert.ok(!(await bekleyenler()).some((x) => x.malKabulSatirId === temiz.malKabulSatirId), 'hatalısız GKK kapanır');

    assert.equal((await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${k.malKabulSatirId}/gkk`, { kabul: '1', hatali: '3' })).statusCode, 200);
    const sartsiz = await karar(k.malKabulSatirId, { karar: 'sartli_kabul' });
    assert.equal(sartsiz.statusCode, 400, sartsiz.body);
    assert.equal(sartsiz.json().alan, 'not');

    const r = await karar(k.malKabulSatirId, { karar: 'red', not: 'ölçü dışı', yenisiBeklenir: true });
    assert.equal(r.statusCode, 200, r.body);
    const c = kmGirisCevabi.parse(r.json()).kayit;
    assert.deepEqual([c.durum, c.karar, c.ncrNo], ['kapandi', 'red', `NCR-GKK-${k.malKabulSatirId}`]);
    assert.deepEqual(await bakiye(k.partiId), { 'kabul:serbest': '1.000' });
    const iade = await o().sahip.tek<{ m: string; n: string }>(
      "SELECT miktar::text AS m, cikis_nedeni AS n FROM stok_hareketi WHERE parti_id = $1 AND tur = 'cikis'", [k.partiId]);
    assert.deepEqual([iade?.m, iade?.n], ['3.000', 'tedarikci_iade']);
    const ncr = await o().vt.tx((db) => sorgular.kayitGovdesi(db, 'ncr', `ncr-gkk-${k.malKabulSatirId}`));
    assert.deepEqual([ncr?.kaynak, ncr?.durum, ncr?.mrb, ncr?.miktar, ncr?.lot], [GIRIS_NCR_KAYNAGI, 'Açık', 'Tedarikçiye iade', 3, '']);
    assert.equal((await karar(k.malKabulSatirId, { karar: 'kabul' })).statusCode, 409, 'ikinci karar');
    assert.ok(!(await bekleyenler()).some((x) => x.malKabulSatirId === k.malKabulSatirId));
  });

  test('4733: numara verilmeyen karar NCR numarasını sunucudan alır; kayıt, karar ve cevap aynı numarayı taşır', async () => {
    const nolar = [];
    for (const n of [1, 2]) {
      const k = await kabulEt(await kart('hammadde'), '2');
      const karar = { karar: 'red', ncrKimlik: `ncr-sira-${n}`, ciddiyet: 'Minör', not: 'çatlak', yenisiBeklenir: true };
      const r = await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${k.malKabulSatirId}/gkk`, { kabul: '0', hatali: '2', karar });
      assert.equal(r.statusCode, 200, r.body);
      const no = (r.json() as { kayit: { ncrNo: string } }).kayit.ncrNo;
      assert.equal((await o().vt.tx((db) => sorgular.kayitGovdesi(db, 'ncr', karar.ncrKimlik)))?.no, no);
      nolar.push(no);
    }
    assert.match(nolar[0]!, /^NCR-\d{4}-\d{4}$/);
    assert.notEqual(nolar[0], nolar[1]);
  });

  test('karar: şartlı kabul hatalıyı mal kabul alanına şartlı geçirir ve NCR\'yi kapatır; GKK verilen belge düzeltilemez; elle iade çıkışı yok', async () => {
    const k = await kabulEt(await kart('hammadde'), '2');
    assert.equal((await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${k.malKabulSatirId}/gkk`, { kabul: '0', hatali: '2' })).statusCode, 200);
    const r = await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${k.malKabulSatirId}/karar`, {
      karar: 'sartli_kabul', ncrKimlik: 'ncr-gkk-sartli', ncrNo: 'NCR-GKK-S', ciddiyet: 'Minör', not: 'yalnız kaba işlemede',
    });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(await bakiye(k.partiId), { 'kabul:sartli': '2.000' });
    const ncr = await o().vt.tx((db) => sorgular.kayitGovdesi(db, 'ncr', 'ncr-gkk-sartli'));
    assert.deepEqual([ncr?.durum, ncr?.mrb, ncr?.mrbGerekce], ['Kapalı', 'Şartlı kabul', 'yalnız kaba işlemede']);

    const belge = await o().sahip.tek<{ id: number; m: number }>(
      'SELECT m.id, s.malzeme_id AS m FROM stok_mal_kabul m JOIN stok_mal_kabul_satiri s ON s.mal_kabul_id = m.id WHERE s.id = $1', [k.malKabulSatirId]);
    const d = await istek('yonetici', 'POST', `/stok/mal-kabuller/${belge!.id}/duzelt`, { satirlar: [{ malzemeId: belge!.m, miktar: '1' }] });
    assert.equal(d.statusCode, 409, d.body);
    assert.match(d.json().mesaj, /giriş kontrolü kararı/);

    const elle = await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: belge!.m, konumId: 1, miktar: '1', cikisNedeni: 'tedarikci_iade' });
    assert.equal(elle.statusCode, 400, elle.body);
    assert.equal(elle.json().alan, 'cikisNedeni');
  });

  test('5678: giriş kontrolünün ve kararının cevabı kullanıma açılan kısmın etiketini verir; karar bekleyen hatalı ile iade edilen kısım etiket almaz', async () => {
    const etiketi = async (k: KmGirisKaydi, uc: string, govde: object) => {
      const r = await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${k.malKabulSatirId}/${uc}`, govde);
      assert.equal(r.statusCode, 200, r.body);
      const etiketler = kmGirisCevabi.parse(r.json()).etiketler ?? [];
      return o().sahip.sorgu<{ kalite: string; miktar: string }>(
        `SELECT b.kalite_durumu AS kalite, b.miktar::text AS miktar FROM unnest($1::text[], $2::int[]) WITH ORDINALITY e(tur, id, sira)
           LEFT JOIN stok_bakiye b ON b.id = e.id AND b.parti_id = $3 AND e.tur = 'kalite-durum' ORDER BY e.sira`,
        [etiketler.map((e) => e.tur), etiketler.map((e) => e.id), k.partiId]);
    };
    const karar = (ne: string, ek: object = {}) => ({ karar: ne, ncrKimlik: `ncr-etk-${randomUUID()}`, ciddiyet: 'Minör', not: 'ORN gerekçe', ...ek });
    const serbest = (miktar: string) => ({ kalite: 'serbest', miktar });

    const kabul = await kabulEt(await kart('hammadde'), '10');
    assert.deepEqual(await etiketi(kabul, 'gkk', { kabul: '10', hatali: '0' }), [serbest('10.000')]);

    const kismi = await kabulEt(await kart('hammadde'), '10');
    assert.deepEqual(await etiketi(kismi, 'gkk', { kabul: '7', hatali: '3' }), [serbest('7.000')], 'hatalı 3 karar bekler');
    assert.deepEqual(await etiketi(kismi, 'karar', karar('sartli_kabul')), [{ kalite: 'sartli', miktar: '3.000' }]);

    const birlesen = await kabulEt(await kart('hammadde'), '10');
    await etiketi(birlesen, 'gkk', { kabul: '7', hatali: '3' });
    assert.deepEqual(await etiketi(birlesen, 'karar', karar('kabul')), [serbest('10.000')], 'aynı yerde birleşen lotun etiketi tektir, adedi bütünüdür');

    const tekte = await kabulEt(await kart('hammadde'), '10');
    assert.deepEqual(await etiketi(tekte, 'gkk', { kabul: '7', hatali: '3', karar: karar('red', { yenisiBeklenir: true }) }), [serbest('7.000')]);
    const ret = await kabulEt(await kart('hammadde'), '4');
    assert.deepEqual(await etiketi(ret, 'gkk', { kabul: '0', hatali: '4', karar: karar('red', { yenisiBeklenir: true }) }), []);
  });
  // 4477 (kullanıcı 14.12 a): siparişsiz "diğer" girişte de kartın GKK ayarı geçerlidir (iade: stok/musteri-iadesi.test.ts). Red getirene iadedir, karne yazılmaz.
  test('4477 diğer: GKK kartı karantinaya karar bekliyor girer, GKK\'sız kart serbest; konum Kabul 400; red getirene iade, karne yok; karar öncesi düzeltme geri alır', async () => {
    const elle = (tur: 'diger', malzemeId: number, miktar: string, ek: Record<string, unknown> = {}) =>
      istek('yonetici', 'POST', '/stok/mal-kabul', { tur, aciklama: 'Deneme müşteri malı', satirlar: [{ malzemeId, miktar, ...ek }] });
    const satiri = async (no: string) => (await o().sahip.tek<{ id: number; parti: number | null; konum: string | null }>(
      `SELECT ms.id, ms.parti_id AS parti, k.tur AS konum FROM stok_mal_kabul_satiri ms JOIN stok_mal_kabul mk ON mk.id = ms.mal_kabul_id
         LEFT JOIN stok_konum k ON k.id = ms.konum_id WHERE mk.no = $1`, [no]))!;
    const olaySayisi = async () => Number((await o().sahip.tek<{ n: string }>(
      "SELECT count(*)::text AS n FROM musteri_tedarikci_karne_olayi WHERE kaynak = 'kalite-merkezi'"))!.n);

    const ham = await kart('hammadde');
    const r = await elle('diger', ham, '6');
    assert.equal(r.statusCode, 200, r.body);
    const no = malKabulCevabi.parse(r.json()).belge.no;
    const k = (await bekleyenler()).find((x) => x.malKabulNo === no);
    assert.ok(k, 'diğer GKK satırı bekleyenlerde');
    assert.deepEqual([k.durum, k.miktar, k.siparisNo, k.tedarikciAdi], ['gkk_bekliyor', '6', null, null]);
    assert.deepEqual(await bakiye(k.partiId), { 'karantina:karar_bekliyor': '6.000' });

    // Mal kabul formu "GKK'ya gider" notunu malzeme özetinin gkk alanından çizer: GKK kartında true, GKK'sız kartta false.
    const gkksiz = await kart('hammadde', false);
    const ozetGkk = async (id: number) => ((await istek('yonetici', 'GET', `/stok/malzemeler/${String(id)}/ozet`)).json() as { ozet: { gkk?: boolean } }).ozet.gkk;
    assert.deepEqual([await ozetGkk(ham), await ozetGkk(gkksiz)], [true, false]);

    const x = await elle('diger', gkksiz, '2');
    assert.equal(x.statusCode, 200, x.body);
    const xs = await satiri(malKabulCevabi.parse(x.json()).belge.no);
    assert.equal(xs.konum, 'kabul', 'GKK\'sız kart serbest Kabul\'e girer');
    assert.ok(!(await bekleyenler()).some((y) => y.malKabulSatirId === xs.id));

    const kabulKonumu = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'kabul' AND aktif ORDER BY id LIMIT 1"))!.id;
    const yanlis = await elle('diger', ham, '1', { konumId: kabulKonumu });
    assert.equal(yanlis.statusCode, 400, yanlis.body);

    const once = await olaySayisi();
    assert.equal((await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${k.malKabulSatirId}/gkk`, { kabul: '4', hatali: '2' })).statusCode, 200);
    const red = await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${k.malKabulSatirId}/karar`,
      { karar: 'red', ncrKimlik: `ncr-diger-${k.malKabulSatirId}`, ncrNo: `NCR-DGR-${k.malKabulSatirId}`, ciddiyet: 'Minör', not: 'çatlak' });
    assert.equal(red.statusCode, 200, red.body);
    assert.deepEqual(await bakiye(k.partiId), { 'kabul:serbest': '4.000' });
    const iade = await o().sahip.tek<{ m: string }>("SELECT miktar::text AS m FROM stok_hareketi WHERE parti_id = $1 AND tur = 'cikis'", [k.partiId]);
    assert.equal(iade?.m, '2.000', 'red iade çıkışı yazar');
    const ncr = await o().vt.tx((db) => sorgular.kayitGovdesi(db, 'ncr', `ncr-diger-${k.malKabulSatirId}`));
    assert.equal(ncr?.mrb, 'Getirene iade');
    assert.doesNotMatch(String(ncr?.tanim), /tedarikçi/);
    assert.equal(await olaySayisi(), once, 'siparişsiz satır karne yazmaz');

    const ikinci = await elle('diger', await kart('hammadde'), '3');
    const ikinciNo = malKabulCevabi.parse(ikinci.json()).belge.no;
    const mk = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_mal_kabul WHERE no = $1', [ikinciNo]))!.id;
    const ikinciSatir = await satiri(ikinciNo);
    const d = await istek('yonetici', 'POST', `/stok/mal-kabuller/${mk}/duzelt`, { satirlar: [] });
    assert.equal(d.statusCode, 200, d.body);
    assert.deepEqual(await bakiye(ikinciSatir.parti!), {}, 'karar verilmeden düzeltme karantinadaki lotu geri alır');
    assert.ok(!(await bekleyenler()).some((y) => y.malKabulSatirId === ikinciSatir.id));
  });

  test('rezerve: karantinadaki GKK lotu bekleyen emre ayrılmaz; GKK kabulünde serbest kalan miktar emre ayrılır', async () => {
    const hm = await kart('hammadde');
    sira += 1;
    const ym = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'yarimamul', 'GKK-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`gkk-dnm-${sira}`, sira, JSON.stringify({ id: `gkk-dnm-${sira}`, com: { ad: 'Deneme yarı mamul' } }), yoneticiId],
    ))!.no;
    const s = o().sahip;
    const im = (await s.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('GKKIM', 'Deneme Merkezi') RETURNING id"))!.id;
    const ist = (await s.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('GKKIS', 'Deneme istasyon', $1) RETURNING id", [im]))!.id;
    const makine = (await s.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('GKKM', 'Tezgah', $1) RETURNING id", [ist]))!.id;
    const tip = (await s.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('GKK-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    const proje = (await s.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('KALITE.GKK', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    const revizyon = (await s.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'yarimamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [ym, yoneticiId]))!.id;
    const planlamaId = (await s.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'planlama'"))!.id;
    const emir = await o().vt.tx(async (db) => (await uretimEmriAc(db, (await kullaniciYukle(db, planlamaId))!, {
      projeId: proje, malzemeNo: ym, adet: 2, teslim: null, kaynakRotaRevizyonId: revizyon, stoktanRezerve: true,
      isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '2' }],
      }],
    })).uretimEmriId);
    const ayrilan = async () => (await s.sorgu<{ m: string }>('SELECT miktar::text AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2', [hm, emir])).map((x) => Number(x.m));

    const k = await kabulEt(hm, '5');
    assert.deepEqual(await ayrilan(), [], 'karar bekleyen lot ayrılmaz');
    assert.equal((await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${k.malKabulSatirId}/gkk`, { kabul: '3', hatali: '2' })).statusCode, 200);
    assert.deepEqual(await ayrilan(), [3], 'serbest kalan kabul miktarı emre ayrılır, hatalı ayrılmaz');
  });
  // Kart 2406 (1259 c): lotu kapatan aşama tedarikçi karnesine lot olayı yazar; geri doldurma göçü karne-geri-doldurma-goc.test.ts'te.
  test('karne: hatalısız GKK kabul, hatalı lot kararıyla (hatalı kabul, şartlı kabul, red) olay yazar; bekleyen ve firmasız yazmaz; karne puanı hesaplanır', async () => {
    const firmaId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Karne Deneme GKK', 'tedarikci', $1) RETURNING id", [yoneticiId]))!.id;
    await o().sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1)', [firmaId]);
    const olaylar = async () => o().sahip.sorgu<{ anahtar: string; firma: number; karar: string; zaman: string }>(
      `SELECT anahtar, firma_id AS firma, lot_karari AS karar, zaman::text AS zaman FROM musteri_tedarikci_karne_olayi
        WHERE kaynak = 'kalite-merkezi' AND tur = 'lot' ORDER BY anahtar`);
    const gkk = (id: number, kabul: string, hatali: string) => istek('kaliteci', 'POST', `/kalite-merkezi/giris/${id}/gkk`, { kabul, hatali });
    const karar = (id: number, k: string) => istek('kaliteci', 'POST', `/kalite-merkezi/giris/${id}/karar`, {
      karar: k, ncrKimlik: `ncr-karne-${id}`, ncrNo: `NCR-KRN-${id}`, ciddiyet: 'Minör', not: 'deneme şartı', ...(k === 'red' ? { yenisiBeklenir: true } : {}),
    });
    const anahtarlar = async () => (await olaylar()).map((x) => [x.anahtar, x.karar]);

    const temiz = await kabulEt(await kart('hammadde'), '2', firmaId);
    const red = await kabulEt(await kart('hammadde'), '2', firmaId);
    const sartli = await kabulEt(await kart('hammadde'), '2', firmaId);
    const hatali = await kabulEt(await kart('hammadde'), '2', firmaId);
    const firmasiz = await kabulEt(await kart('hammadde'), '2');
    assert.deepEqual(await anahtarlar(), [], 'GKK verilmeden olay yok');

    assert.equal((await gkk(temiz.malKabulSatirId, '2', '0')).statusCode, 200);
    for (const k of [red, sartli, hatali]) assert.equal((await gkk(k.malKabulSatirId, '1', '1')).statusCode, 200);
    assert.equal((await gkk(firmasiz.malKabulSatirId, '2', '0')).statusCode, 200);
    const ana = (k: KmGirisKaydi) => GIRIS_KARNE_ANAHTARI(k.malKabulSatirId);
    assert.deepEqual(await anahtarlar(), [[ana(temiz), 'kabul']], 'karar bekleyen ve firmasız lot olay yazmaz');

    assert.equal((await karar(red.malKabulSatirId, 'red')).statusCode, 200);
    assert.equal((await karar(sartli.malKabulSatirId, 'sartli_kabul')).statusCode, 200);
    assert.equal((await karar(hatali.malKabulSatirId, 'kabul')).statusCode, 200);
    const beklenen = [[ana(temiz), 'kabul'], [ana(red), 'red'], [ana(sartli), 'sartli_kabul'], [ana(hatali), 'hatali_kabul']]
      .sort((a, b) => a[0]!.localeCompare(b[0]!));
    assert.deepEqual(await anahtarlar(), beklenen);
    assert.ok((await olaylar()).every((x) => x.firma === firmaId));
    const ozet = (await o().vt.tx((db) => karneOzetleri(db, [firmaId]))).get(firmaId);
    assert.equal(ozet?.kalite.lot, 4);
    assert.equal(ozet?.kalite.puan, 50, 'kabul 1 + şartlı 0,5 + hatalı kabul 0,5 + red 0 = 2 / 4');
  });
  test('5579: karne lotlarının gelen ve hatalı adedi yalnız kontrolü verilmiş, adetle sayılan malzemede döner; tanınmayan anahtar yoktur', async () => {
    const firmaId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN 5579 tedarikçi', 'tedarikci', $1) RETURNING id", [yoneticiId]))!.id;
    await o().sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1)', [firmaId]);
    const adetli = await kabulEt(await kart('sarf', true, { com: { ad: 'ORN sarf', birim: 'Adet' } }), '10', firmaId);
    const kilolu = await kabulEt(await kart('sarf', true, { com: { ad: 'ORN sarf', birim: 'kg' } }), '10', null, 'kg');
    const kontrolsuz = await kabulEt(await kart('sarf', true, { com: { ad: 'ORN sarf', birim: 'Adet' } }), '10');
    for (const k of [adetli, kilolu]) {
      const r = await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${k.malKabulSatirId}/gkk`, { kabul: '7', hatali: '3' });
      assert.equal(r.statusCode, 200, r.body);
    }
    const anahtar = (k: KmGirisKaydi) => GIRIS_KARNE_ANAHTARI(k.malKabulSatirId);
    const adetler = await o().vt.tx((db) => girisLotAdetleri(db, [...[adetli, kilolu, kontrolsuz].map(anahtar), 'baska:1', '']));
    assert.deepEqual([...adetler], [[anahtar(adetli), { gelen: 10, hatali: 3 }]]);
    const karar = await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${adetli.malKabulSatirId}/karar`, { karar: 'kabul', ncrKimlik: 'ncr-5579', ncrNo: 'NCR-5579', ciddiyet: 'Minör', not: 'deneme' });
    assert.equal(karar.statusCode, 200, karar.body);
    const kararli = await o().vt.tx((db) => girisLotAdetleri(db, [anahtar(adetli)]));
    assert.deepEqual([...kararli], [[anahtar(adetli), { gelen: 10, hatali: 3 }]], 'kabul edilen hatalı lot orandan düşmez');
    lotAdediCozucusuKaydet(girisLotAdetleri);
    try {
      const c = await istek('kaliteci', 'GET', '/kalite-merkezi/tedarikci-hatali-parca');
      assert.equal(c.statusCode, 200, c.body);
      assert.deepEqual(kmTedarikciHataliParcaCevabi.parse(c.json()).firmalar.filter((x) => x.firmaId === firmaId), [{ firmaId, lot: 1, gelen: 10, hatali: 3, milyonda: 300_000 }]);
    } finally { lotAdediCozucusuKaydet(null); }
    assert.equal((await istek('operator', 'GET', '/kalite-merkezi/tedarikci-hatali-parca')).statusCode, 403);
  });
  // 3117: Yapılan sekmesi kapanan GKK'ları gün aralığıyla, en yeni üstte verir; karar bekleyen girmez. Form tek satırı okur.
  test('kayıtlar: kapanan GKK aralıkta, karar bekleyen yok, aralık dışı yok; tek satır okunur; yetkisiz 403, ters aralık 400', async () => {
    const ilk = await kabulEt(await kart('hammadde'), '2');
    const ikinci = await kabulEt(await kart('hammadde'), '3');
    const acik = await kabulEt(await kart('hammadde'), '2');
    const gkk = (id: number, kabul: string, hatali: string) => istek('kaliteci', 'POST', `/kalite-merkezi/giris/${id}/gkk`, { kabul, hatali });
    assert.equal((await gkk(ilk.malKabulSatirId, '2', '0')).statusCode, 200);
    assert.equal((await gkk(ikinci.malKabulSatirId, '3', '0')).statusCode, 200);
    assert.equal((await gkk(acik.malKabulSatirId, '1', '1')).statusCode, 200);
    const gun = tesisGunu(Date.now());
    const liste = async (baslangic: string, bitis: string, ad = 'kaliteci') => istek(ad, 'GET', `/kalite-merkezi/giris/kayitlar?baslangic=${baslangic}&bitis=${bitis}`);

    const r = await liste(gun, gun);
    assert.equal(r.statusCode, 200, r.body);
    const c = kmGirisKayitlariCevabi.parse(r.json());
    const idler = c.kayitlar.map((k) => k.malKabulSatirId);
    assert.ok(idler.indexOf(ikinci.malKabulSatirId) < idler.indexOf(ilk.malKabulSatirId) && idler.includes(ilk.malKabulSatirId), 'en yeni üstte');
    assert.ok(!idler.includes(acik.malKabulSatirId), 'karar bekleyen Yapılan\'da yok');
    assert.ok(c.kayitlar.every((k) => k.durum === 'kapandi'));
    assert.equal(c.sinirda, false);
    assert.deepEqual(kmGirisKayitlariCevabi.parse((await liste('2000-01-01', '2000-01-31')).json()).kayitlar, []);
    assert.equal((await liste(gun, '2000-01-01')).statusCode, 400);
    assert.equal((await liste(gun, gun, 'operator')).statusCode, 403);

    const tek = await istek('kaliteci', 'GET', `/kalite-merkezi/giris/${acik.malKabulSatirId}`);
    assert.equal(tek.statusCode, 200, tek.body);
    assert.deepEqual([kmGirisCevabi.parse(tek.json()).kayit.durum, kmGirisCevabi.parse(tek.json()).kayit.hataliMiktar], ['karar_bekliyor', '1.000']);
    assert.equal((await istek('operator', 'GET', `/kalite-merkezi/giris/${acik.malKabulSatirId}`)).statusCode, 403);
    assert.equal((await istek('kaliteci', 'GET', '/kalite-merkezi/giris/2147483000')).statusCode, 404);
  });

  test('5365 karar özetleri: kapanan giriş kontrolü ayrıntılı listeyle aynı sonucu verir, karar bekleyen yoktur; sınırdan fazlası kesilir ve söylenir; yetkisiz 403', async () => {
    const temiz = await kabulEt(await kart('hammadde'), '2');
    const redli = await kabulEt(await kart('hammadde'), '3');
    const acik = await kabulEt(await kart('hammadde'), '2');
    for (const [k, kabul, hatali] of [[temiz, '2', '0'], [redli, '1', '2'], [acik, '1', '1']] as const) {
      assert.equal((await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${k.malKabulSatirId}/gkk`, { kabul, hatali })).statusCode, 200);
    }
    const karar = await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${redli.malKabulSatirId}/karar`, { karar: 'red', ncrKimlik: 'ncr-5365-1', ncrNo: 'NCR-5365-1', ciddiyet: 'Minör', not: 'deneme', yenisiBeklenir: false });
    assert.equal(karar.statusCode, 200, karar.body);
    const r = await istek('kaliteci', 'GET', '/kalite-merkezi/karar-ozetleri');
    assert.equal(r.statusCode, 200, r.body);
    const c = kmKararOzetleriCevabi.parse(r.json());
    assert.deepEqual([c.kesilen, c.girisler.some((k) => k.malKabulSatirId === acik.malKabulSatirId)], [[], false]);
    assert.ok(c.girisler.findIndex((k) => k.malKabulSatirId === redli.malKabulSatirId) < c.girisler.findIndex((k) => k.malKabulSatirId === temiz.malKabulSatirId), 'en yeni üstte');
    const ayrintili = kmGirisKayitlariCevabi.parse((await istek('kaliteci', 'GET', '/kalite-merkezi/giris/kayitlar?baslangic=2000-01-01&bitis=2099-12-31')).json()).kayitlar;
    assert.ok(ayrintili.length > 2);
    const ozu = (k: Omit<KmGirisOzeti, 'iade' | 'musteriAdi' | 'gkkZaman' | 'iadeKarari'> & { iade?: boolean | undefined; gkkZaman: string | null; iadeKarari?: KmGirisOzeti['iadeKarari'] | undefined }) => [
      k.malKabulSatirId, k.gkkNo, k.malKabulNo, k.iade, k.malzemeKod, k.malzemeAd, k.birim, k.partiEtiketi, k.tedarikciAdi, k.siparisNo, k.miktar, k.kabulMiktar, k.hataliMiktar, k.gkkKisiAd, k.gkkZaman,
      k.karar, k.ncrNo, k.kararKisiAd, k.kararZaman, k.iadeKarari?.ozet ?? null, (k.iadeKarari?.satirlar ?? []).map((x) => [x.karar, x.miktar, x.saglam])];
    assert.deepEqual(c.girisler.map(ozu), ayrintili.map(ozu));

    const kesik = await o().vt.tx((db) => kararOzetleri(db, 2));
    assert.deepEqual([kesik.kesilen, kesik.girisler.map((k) => k.malKabulSatirId)], [['giris'], [redli.malKabulSatirId]], 'son iki kontrolden biri karar bekliyor');
    // Kalite Merkezi'ni okuyan ama karar veremeyen kişi de göremez.
    const okur = (await o().sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('km_okur_5365', 'ORN okur') RETURNING id"))!.id;
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'kalite-merkezi.oku')", [okur]);
    await kisi('okur5365', 'km_okur_5365');
    assert.equal((await istek('okur5365', 'GET', '/kalite-merkezi/olcum-isleri')).statusCode, 200);
    for (const kim of ['operator', 'okur5365']) assert.equal((await istek(kim, 'GET', '/kalite-merkezi/karar-ozetleri')).statusCode, 403, kim);
  });

  test('3118: GKK numara alır, şablonlu kontrol listesi ve hatalının kararı tek istekte yazılır; değişen şablon 409, zorunlu alan 400', async () => {
    const hm = await kabulEt(await kart('hammadde', null, { form: 'cubuk', dims: { d: 40, l: 3000 }, grade: 'DNM-1' }), '4');
    const oku = async (id: number) => kmGirisCevabi.parse((await istek('kaliteci', 'GET', `/kalite-merkezi/giris/${id}`)).json());
    const yil = tesisGunu(Date.now()).slice(0, 4);
    const once = await oku(hm.malKabulSatirId);
    assert.deepEqual([once.kayit.gkkTuru, once.kayit.gkkNo, once.ayrinti.kartTuruKodu, once.ayrinti.gkkNoBicimi], ['hammadde', null, 'hammadde', `GKK-${yil}-0001`]);
    assert.deepEqual(once.ayrinti.olculer, [{ ad: 'Çap', deger: '40 mm' }, { ad: 'Boy', deger: '3000 mm' }]);
    assert.equal(once.ayrinti.kalite, 'DNM-1');
    assert.equal(once.ayrinti.kontrol, null);

    const doldur = (kod: string, ek: Partial<KmGkkKontrolu> = {}, rev = '00', dsl?: string): KmGkkKontrolu => {
      const st = GKK_STANDART_SABLONLARI.find((x) => x.kod === kod)!;
      return {
        sablon: { kod, rev, ad: st.ad },
        bolumler: gkkIskeleti(dsl ?? st.dsl).map((b) => ({ baslik: b.baslik, maddeler: b.liste.map((m) => ({ metin: m, sonuc: 'uygun' as const })), alanlar: b.alanlar.map((x) => ({ etiket: x.etiket, deger: '' })) })),
        olcumler: [], islemler: [], seriler: [], ...ek,
      };
    };
    const yol = (id: number) => `/kalite-merkezi/giris/${id}/gkk`;
    // 4645: ölçüm satırı sınır ve sonuçla gider; kayıttan aynı döner (sözleşme alanı düşürürse ayrıntı eşitliği kırılır).
    const kontrol = doldur('GKK-01', { olcumler: [
      { ad: 'Çap', istenen: '40 mm', olculen: '40,3', alt: '39,95', ust: '40,05', sonuc: 'uygun_degil' },
      { ad: 'Sertlik', istenen: '28-32 HRC', olculen: '30', alt: null, ust: null, sonuc: 'uygun' },
    ] });
    kontrol.bolumler[1]!.maddeler[0]!.sonuc = 'uygun_degil';
    const karar = { karar: 'red', ncrKimlik: `ncr-gkk-${hm.malKabulSatirId}`, ncrNo: `NCR-GKK-${hm.malKabulSatirId}`, ciddiyet: 'Majör', not: 'Çap dışı', yenisiBeklenir: true };
    const gonder = (id: number, g: Record<string, unknown>) => istek('kaliteci', 'POST', yol(id), { kabul: '3', hatali: '1', ...g });
    const madde = structuredClone(kontrol);
    madde.bolumler[0]!.maddeler[0]!.metin = 'Başka madde';
    assert.equal((await gonder(hm.malKabulSatirId, { kontrol: madde })).statusCode, 409, 'şablonda olmayan madde');
    assert.equal((await gonder(hm.malKabulSatirId, { kontrol: { ...kontrol, sablon: { ...kontrol.sablon, rev: '07' } } })).statusCode, 409, 'eski revizyon');
    assert.equal((await gonder(hm.malKabulSatirId, { kontrol: { ...kontrol, seriler: [{ no: 'S-1', hatali: false }] } })).statusCode, 409, 'hammadde formunda seri bölümü kapalı');
    assert.equal((await gonder(hm.malKabulSatirId, { kontrol: { ...kontrol, sablon: { ...kontrol.sablon, kod: 'GKK-99' } } })).statusCode, 409, 'olmayan form');
    const iki = structuredClone(kontrol);
    iki.bolumler[0]!.maddeler[1]!.metin = iki.bolumler[0]!.maddeler[0]!.metin;
    assert.equal((await gonder(hm.malKabulSatirId, { kontrol: iki })).statusCode, 400, 'aynı madde iki kez');
    assert.equal((await gonder(hm.malKabulSatirId, { kabul: '4', hatali: '0', karar })).statusCode, 400, 'hatalısız karar');
    assert.equal((await sorgular.girisKararlari(o().sahip, [hm.malKabulSatirId])).length, 0, 'reddedilen istek iz bırakmaz');

    const r = await gonder(hm.malKabulSatirId, { kontrol, karar });
    assert.equal(r.statusCode, 200, r.body);
    const c = kmGirisCevabi.parse(r.json());
    assert.match(c.kayit.gkkNo ?? '', new RegExp(`^GKK-${yil}-\\d{4}$`));
    assert.deepEqual([c.kayit.durum, c.kayit.karar, c.kayit.ncrNo, c.kayit.kabulMiktar, c.kayit.hataliMiktar], ['kapandi', 'red', `NCR-GKK-${hm.malKabulSatirId}`, '3.000', '1.000']);
    assert.deepEqual(c.ayrinti.kontrol, kontrol);
    assert.deepEqual(await bakiye(hm.partiId), { 'kabul:serbest': '3.000' }, 'ret iade çıkışıyla düşer');

    const s = o().sahip;
    await assert.rejects(s.sorgu("INSERT INTO kalite_merkezi_giris_karari (mal_kabul_satiri_id, asama, karar, ncr_kimlik, ncr_no, kisi_id, gkk_no) VALUES ($1, 'karar', 'red', 'x', 'y', $2, 'GKK-X')",
      [hm.malKabulSatirId, yoneticiId]), /kalite_merkezi_giris_karari_gkk_alanlari|kalite_merkezi_giris_karari_tek/);
    await assert.rejects(s.sorgu("INSERT INTO kalite_merkezi_giris_karari (mal_kabul_satiri_id, asama, kabul_miktar, hatali_miktar, kisi_id, gkk_no) VALUES ($1, 'gkk', 1, 0, $2, $3)",
      [(await kabulEt(await kart('hammadde'), '1')).malKabulSatirId, yoneticiId, c.kayit.gkkNo]), /kalite_merkezi_giris_karari_gkk_no_tek/);

    // Formlar'da düzenlenen şablon aynı kodla standardın yerine geçer: yeni revizyon ve zorunlu alan sunucuda da istenir.
    const dsl = '# Belgeler\n? İrsaliye ve sipariş uyumlu\nÖlçüm aleti *';
    await sorgular.yaz(s, 'tpl', 'gkk-dnm-sablon', { kod: 'GKK-01', rev: '01', ad: 'Deneme hammadde', kat: 'Giriş kontrolü', dsl, gkk: { turler: ['hammadde'], olcu: false, islem: false, seri: false } }, yoneticiId);
    const hm2 = await kabulEt(await kart('hammadde'), '2');
    const yeni = doldur('GKK-01', {}, '01', dsl);
    assert.equal((await gonder(hm2.malKabulSatirId, { kabul: '2', hatali: '0', kontrol: doldur('GKK-01') })).statusCode, 409, 'açıkken şablon değişti');
    const eksik = await gonder(hm2.malKabulSatirId, { kabul: '2', hatali: '0', kontrol: yeni });
    assert.equal(eksik.statusCode, 400, eksik.body);
    assert.match(eksik.body, /Ölçüm aleti/);
    yeni.bolumler[0]!.alanlar[0]!.deger = 'DNM-K-01';
    assert.equal((await gonder(hm2.malKabulSatirId, { kabul: '2', hatali: '0', kontrol: yeni })).statusCode, 200);
    assert.deepEqual((await oku(hm2.malKabulSatirId)).ayrinti.kontrol, yeni, 'kayıt şablonun o anki halini saklar');

    const ayar = await istek('yonetici', 'POST', '/ayarlar/kalite-merkezi.gkk-no/degistir', { deger: 'G-{TUR}-{SAYAC:3}' });
    assert.equal(ayar.statusCode, 200, ayar.body);
    const ym = await kabulEt(await kart('yarimamul'), '2');
    const ymOnce = await oku(ym.malKabulSatirId);
    assert.deepEqual([ymOnce.kayit.gkkTuru, ymOnce.ayrinti.gkkNoBicimi], ['yari_mamul', 'G-YM-001']);
    const ymKontrol = doldur('GKK-02', { islemler: [{ ad: 'OP10 Deneme', sonuc: 'uygun' }], seriler: [{ no: 'S-1', hatali: false }, { no: 'S-2', hatali: true }] });
    assert.equal((await gonder(ym.malKabulSatirId, { kabul: '1', kontrol: { ...ymKontrol, seriler: [{ no: 'S-1', hatali: false }, { no: 'S-1', hatali: true }] } })).statusCode, 400, 'aynı seri iki kez');
    const y = await gonder(ym.malKabulSatirId, { kabul: '1', kontrol: ymKontrol });
    assert.equal(y.statusCode, 200, y.body);
    const yc = kmGirisCevabi.parse(y.json());
    assert.match(yc.kayit.gkkNo ?? '', /^G-YM-\d{3}$/);
    assert.equal(yc.kayit.durum, 'karar_bekliyor', 'karar sonraya kaldı');
    assert.deepEqual(yc.ayrinti.kontrol, ymKontrol);
    assert.equal((await gonder(ym.malKabulSatirId, { kabul: '1' })).statusCode, 409);

    // 4645: ölçüm sınırı 40 satır; 41. satır 400 ve iz bırakmaz. Şablonda ölçü kapalı olsa da (deneme şablonu olcu: false) elle
    // eklenen ölçüm yazılır: ölçüm formun her GKK'da açılabilen bölümüdür.
    const olcum = (n: number) => Array.from({ length: n }, (_, i) => ({ ad: `K${String(i + 1)}`, istenen: null, olculen: '1', alt: '0', ust: '2', sonuc: 'uygun' as const }));
    const hm3 = await kabulEt(await kart('hammadde'), '1');
    const fazla = await gonder(hm3.malKabulSatirId, { kabul: '1', hatali: '0', kontrol: doldur('GKK-01', { olcumler: olcum(41) }, '01', dsl) });
    assert.equal(fazla.statusCode, 400, fazla.body);
    assert.equal((await sorgular.girisKararlari(s, [hm3.malKabulSatirId])).length, 0);
    const kirk = doldur('GKK-01', { olcumler: olcum(40) }, '01', dsl);
    kirk.bolumler[0]!.alanlar[0]!.deger = 'DNM-K-01';
    const tam = await gonder(hm3.malKabulSatirId, { kabul: '1', hatali: '0', kontrol: kirk });
    assert.equal(tam.statusCode, 200, tam.body);
    assert.equal((await oku(hm3.malKabulSatirId)).ayrinti.kontrol?.olcumler.length, 40);
  });

  test('5364: bu dosyadaki her kayıt yazmasının izi vardır, izi yazan kaydı yazandır', async () => {
    assert.ok(await izleriDenetle(ortam!, ['tpl/gkk-dnm-sablon']) > 0);
  });
});
