import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { islerCevabi, malKabulAyrintiCevabi, rafaYerlestirCevabi, type IsSatiri, type MalKabulCevabi, type RafaYerlestirCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { HEDEF_RAF_YALNIZ_GKK, RAFA_HEDEF_GECERSIZ } from './kurallar.ts';
import * as servis from './servis.ts';

// 4682 b: GKK'ya giden kalemin hedef rafı mal kabulde yazılır, onaydan sonra "Rafa yerleştir"de hazır gelir. Yalnız bilgidir: bakiye ve
// hareket değişmez. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { kod?: string; mesaj?: string; alan?: string } }

describe('mal kabulde hedef raf (gerçek PostgreSQL)', { timeout: 120_000 }, () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let kisiId = 0;
  let yonetici: Kullanici;
  let sira = 0;
  let gkkKart = 0;
  let duzKart = 0;
  let rafA = 0;
  let rafB = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  async function istek<T = unknown>(yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<Cevap<T>> {
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: cerez, ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) }, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as Cevap<T>['govde'] };
  }
  const kartAc = async (gkk: boolean, tur = 'hammadde'): Promise<number> => {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, gkk_gerekli, hizmet_yonu)
       VALUES ($1, $5, 'ORN-HR-', $2, 'aktif', $3, $4, $4, $6, CASE WHEN $5 = 'hizmet' THEN 'alinan' END) RETURNING no`,
      [`orn-hr-${String(sira)}`, sira, JSON.stringify({ id: `orn-hr-${String(sira)}`, com: { ad: `ORN Malzeme ${String(sira)}`, birim: 'adet' } }), kisiId, tur, gkk]))!.no;
  };
  const kabul = (satirlar: object[]) => istek<MalKabulCevabi>('POST', '/stok/mal-kabul', { tur: 'diger', satirlar });
  interface Satir { id: number; parti: number; hedef: number | null; konumTur: string }
  const satirlari = (belgeId: number): Promise<Satir[]> => o().vt.sorgu<Satir>(
    `SELECT s.id::int AS id, s.parti_id::int AS parti, s.hedef_konum_id AS hedef, k.tur AS "konumTur" FROM stok_mal_kabul_satiri s JOIN stok_konum k ON k.id = s.konum_id WHERE s.mal_kabul_id = $1 ORDER BY s.sira`, [belgeId]);
  const kabulEt = async (satir: object): Promise<Satir & { belge: number }> => {
    const c = await kabul([satir]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return { ...(await satirlari(c.govde.belge.id))[0]!, belge: c.govde.belge.id };
  };
  const gkkKarari = (s: Satir, miktar: string, sonuc: 'serbest' | 'sartli' | 'red') => o().vt.tx((db) => servis.girisKontroluUygula(db, kisiId, {
    malKabulSatirId: s.id, partiId: s.parti, kaynak: 'karar_bekliyor', miktar, sonuc, aciklama: 'ORN GKK' }));
  const bakiyeler = (partiId: number) => o().vt.sorgu<{ id: number; kod: string; kalite: string; miktar: string }>(
    `SELECT b.id::int AS id, k.kod, b.kalite_durumu AS kalite, b.miktar::text AS miktar FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.parti_id = $1 AND b.miktar > 0 ORDER BY k.kod, b.kalite_durumu`, [partiId]);
  const yerleri = async (partiId: number) => (await bakiyeler(partiId)).map((b) => [b.kod, b.kalite, b.miktar]);
  const bakiyesi = async (partiId: number, kod = 'KABUL') => (await bakiyeler(partiId)).find((b) => b.kod === kod)!.id;
  const pencere = async (bakiyeId: number): Promise<RafaYerlestirCevabi> => {
    const c = await istek('GET', `/stok/rafa-yerlestir/${String(bakiyeId)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return rafaYerlestirCevabi.parse(c.govde);
  };
  const isi = async (bakiyeId: number): Promise<IsSatiri | undefined> =>
    islerCevabi.parse((await istek('GET', '/stok/isler')).govde).satirlar.find((s) => s.anahtar === `rafa:${String(bakiyeId)}`);
  const zeminAc = async (kod: string): Promise<number> => (await o().vt.tx((db) => servis.konumAc(db, { tur: 'depo_zemini', kod }))).konum.id;

  before(async () => {
    ortam = await testVeritabaniKur('stok_hedef_raf');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    yonetici = (await istek<{ kullanici: Kullanici }>('GET', '/oturum')).govde.kullanici;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-HR-', 0) ON CONFLICT (onek) DO NOTHING");
    await malKabulAlaniCiz(ortam.vt);
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-KRN', 'karantina' FROM stok_depo WHERE kod = 'ANA'");
    gkkKart = await kartAc(true);
    duzKart = await kartAc(false);
    rafA = await zeminAc('ORN-HEDEF-A');
    rafB = await zeminAc('ORN-HEDEF-B');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('hedef satırda durur, stok karantinadadır; kısmi kabulde kabul edilen kısım kabul alanına geçer ve hedef orada hazır gelir, kendiliğinden taşınmaz', async () => {
    const s = await kabulEt({ malzemeId: gkkKart, miktar: '10', hedefKonumId: rafA });
    assert.deepEqual([s.hedef, s.konumTur], [rafA, 'karantina']);
    assert.deepEqual(await yerleri(s.parti), [['ORN-KRN', 'karar_bekliyor', '10.000']]);
    const belge = malKabulAyrintiCevabi.parse((await istek('GET', `/stok/mal-kabuller/${String(s.belge)}`)).govde);
    assert.deepEqual(belge.satirlar.map((x) => [x.konumKod, x.hedefKonum]), [['ORN-KRN', { konumId: rafA, kod: 'ORN-HEDEF-A' }]]);
    // Karar beklerken pencere hedefi göstermez: iş henüz yoktur.
    assert.equal((await pencere(await bakiyesi(s.parti, 'ORN-KRN'))).hedef, null);

    await gkkKarari(s, '3', 'red');
    await gkkKarari(s, '7', 'serbest');
    assert.deepEqual(await yerleri(s.parti), [['KABUL', 'serbest', '7.000'], ['ORN-KRN', 'red', '3.000']]);
    const id = await bakiyesi(s.parti);
    const p = await pencere(id);
    assert.deepEqual([p.miktar, p.engel, p.hedef], ['7', null, { konumId: rafA, kod: 'ORN-HEDEF-A', uygun: true, baskaMalzemeVar: false, farkliHedefVar: false }]);
    const is = await isi(id);
    assert.deepEqual([is?.nereye, is?.miktar], ['ORN-HEDEF-A', '7']);
    assert.match(is!.aciklama, /Hedef raf mal kabulde seçildi\./);

    // Depocu bir kısmını başka göze koyar; kalanda hedef yine gelir.
    const y = await istek('POST', '/stok/rafa-yerlestir', { bakiyeId: id, hedefKonumId: rafB, miktar: '2' });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    assert.deepEqual(await yerleri(s.parti), [['KABUL', 'serbest', '5.000'], ['ORN-HEDEF-B', 'serbest', '2.000'], ['ORN-KRN', 'red', '3.000']]);
    assert.equal((await pencere(id)).hedef?.konumId, rafA);
  });

  test('şartlı lotta hedef gelir; hedef seçilmeyen kalemde ve GKK\'sız kalemde hedef yoktur', async () => {
    const sartli = await kabulEt({ malzemeId: gkkKart, miktar: '4', hedefKonumId: rafB });
    await gkkKarari(sartli, '4', 'sartli');
    const p = await pencere(await bakiyesi(sartli.parti));
    assert.deepEqual([p.kaliteDurumu, p.hedef?.kod], ['sartli', 'ORN-HEDEF-B']);

    const bos = await kabulEt({ malzemeId: gkkKart, miktar: '4' });
    assert.equal(bos.hedef, null);
    await gkkKarari(bos, '4', 'serbest');
    const id = await bakiyesi(bos.parti);
    const b = await pencere(id);
    assert.deepEqual([b.hedef, (await isi(id))?.nereye], [null, b.oneri?.kod ?? null]);

    const duz = await kabulEt({ malzemeId: duzKart, miktar: '4' });
    assert.equal((await pencere(await bakiyesi(duz.parti))).hedef, null);
  });

  test('ret: GKK\'sız kalem, kalıcı depo yeri olmayan tür, pasif ve olmayan konum; belge ve stok yazılmaz', async () => {
    const say = async () => (await o().vt.tek<{ b: number; h: number }>('SELECT (SELECT count(*)::int FROM stok_mal_kabul) AS b, (SELECT count(*)::int FROM stok_hareketi) AS h'))!;
    const krn = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'ORN-KRN'"))!.id;
    const pasif = await zeminAc('ORN-HEDEF-P');
    await o().sahip.sorgu('UPDATE stok_konum SET aktif = false WHERE id = $1', [pasif]);
    const once = await say();
    for (const [malzemeId, hedefKonumId, mesaj] of [
      [duzKart, rafA, HEDEF_RAF_YALNIZ_GKK], [gkkKart, krn, RAFA_HEDEF_GECERSIZ], [gkkKart, pasif, 'Konum pasif; stok yazılamaz.'], [gkkKart, 999_999, 'Konum bulunamadı.'],
    ] as const) {
      // İlk kalem geçerlidir: ikinci kalem reddedilince o da yazılmaz.
      const c = await kabul([{ malzemeId: gkkKart, miktar: '1' }, { malzemeId, miktar: '1', hedefKonumId }]);
      assert.notEqual(c.durum, 200, mesaj);
      assert.ok(c.durum < 500, JSON.stringify(c.govde));
      assert.equal(c.govde.mesaj, mesaj);
    }
    assert.deepEqual(await say(), once);
  });

  test('ret: hizmet satırında hedef raf olmaz', async () => {
    const hizmet = await kartAc(false, 'hizmet');
    const [t, kl, tk] = [randomUUID(), randomUUID(), randomUUID()];
    const s = o().sahip;
    await s.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, 80001, 'Deneme talep', $2, $2, 'siparis_verildi')", [t, kisiId]);
    const katalog = randomUUID();
    await s.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [katalog, hizmet]);
    await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'Deneme kalem', $3)", [t, kl, katalog]);
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi, tedarikci_adi) VALUES ($1, $2, 'TRY', current_date, 'Deneme Tedarikçi')", [t, tk]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await s.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    const siparisSatirId = (await s.tek<{ id: number }>("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 1, 'adet') RETURNING id", [t, tk, kl]))!.id;
    const govde = (ek: object) => ({ tur: 'satin_alma', satirlar: [{ malzemeId: hizmet, miktar: '1', siparisSatirId, ...ek }] });
    const c = await istek('POST', '/stok/mal-kabul', govde({ hedefKonumId: rafA }));
    assert.deepEqual([c.durum, c.govde.mesaj], [400, HEDEF_RAF_YALNIZ_GKK]);
    // Aynı satır hedefsiz geçer: ret başka kuraldan gelmiyor.
    const gecer = await istek('POST', '/stok/mal-kabul', govde({}));
    assert.equal(gecer.durum, 200, JSON.stringify(gecer.govde));
  });

  test('hedef sonradan pasif olursa uygun değildir ve öneriye dönülür; hedefte başka malzeme varsa bilgi gelir', async () => {
    const raf = await zeminAc('ORN-HEDEF-C');
    const s = await kabulEt({ malzemeId: gkkKart, miktar: '2', hedefKonumId: raf });
    await gkkKarari(s, '2', 'serbest');
    const id = await bakiyesi(s.parti);
    assert.equal((await pencere(id)).hedef?.baskaMalzemeVar, false);
    const duz = await kabulEt({ malzemeId: duzKart, miktar: '1' });
    assert.equal((await istek('POST', '/stok/rafa-yerlestir', { bakiyeId: await bakiyesi(duz.parti), hedefKonumId: raf, miktar: '1' })).durum, 200);
    assert.deepEqual([(await pencere(id)).hedef?.baskaMalzemeVar, (await pencere(id)).hedef?.uygun], [true, true]);
    // Eksi bakiye gözde malzeme olduğunu göstermez.
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = -1 WHERE konum_id = $1', [raf]);
    assert.equal((await pencere(id)).hedef?.baskaMalzemeVar, false);
    // Türü rafa yerleştirmeye kapalı olan hedef uygun değildir.
    await o().sahip.sorgu("UPDATE stok_konum SET tur = 'ara_alan' WHERE id = $1", [raf]);
    assert.deepEqual([(await pencere(id)).hedef?.kod, (await pencere(id)).hedef?.uygun], ['ORN-HEDEF-C', false]);
    // Lot kabul alanındayken reddedilirse pencere yalnız nedeni gösterir.
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'red' WHERE id = $1", [id]);
    const red = await pencere(id);
    assert.deepEqual([red.engel === null, red.hedef], [false, null]);

    const bosRaf = await zeminAc('ORN-HEDEF-D');
    const s2 = await kabulEt({ malzemeId: gkkKart, miktar: '2', hedefKonumId: bosRaf });
    await gkkKarari(s2, '2', 'serbest');
    await o().sahip.sorgu('UPDATE stok_konum SET aktif = false WHERE id = $1', [bosRaf]);
    const id2 = await bakiyesi(s2.parti);
    const p = await pencere(id2);
    assert.deepEqual([p.hedef?.kod, p.hedef?.uygun], ['ORN-HEDEF-D', false]);
    const is = await isi(id2);
    assert.equal(is?.nereye, p.oneri?.kod ?? null);
    assert.doesNotMatch(is!.aciklama, /Hedef raf/);
  });

  test('Risk 1: aynı lot iki açık kabulde farklı hedefle gelirse en yenisi geçerlidir ve bilgi gelir; aynı hedefte bilgi yoktur', async () => {
    const ilk = await kabulEt({ malzemeId: gkkKart, miktar: '5', hedefKonumId: rafA });
    const ayni = await kabulEt({ malzemeId: gkkKart, miktar: '1', partiId: ilk.parti, hedefKonumId: rafA });
    assert.equal(ayni.parti, ilk.parti);
    await gkkKarari(ilk, '6', 'serbest');
    const id = await bakiyesi(ilk.parti);
    assert.deepEqual([(await pencere(id)).hedef?.kod, (await pencere(id)).hedef?.farkliHedefVar], ['ORN-HEDEF-A', false]);
    await kabulEt({ malzemeId: gkkKart, miktar: '1', partiId: ilk.parti, hedefKonumId: rafB });
    const p = await pencere(id);
    assert.deepEqual([p.hedef?.kod, p.hedef?.farkliHedefVar], ['ORN-HEDEF-B', true]);
    assert.equal((await isi(id))?.nereye, 'ORN-HEDEF-B');
  });

  test('düzeltme: hedef yeni belgenin satırından okunur, düzeltilen belgeninki sayılmaz; eski satır değişmez', async () => {
    const ilk = await kabulEt({ malzemeId: gkkKart, miktar: '3', hedefKonumId: rafA });
    const d = await istek<MalKabulCevabi>('POST', `/stok/mal-kabuller/${String(ilk.belge)}/duzelt`, { satirlar: [{ malzemeId: gkkKart, miktar: '2', partiId: ilk.parti, hedefKonumId: rafB }] });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    const [yeni] = await satirlari(d.govde.belge.id);
    assert.equal(yeni!.hedef, rafB);
    assert.equal((await satirlari(ilk.belge))[0]!.hedef, rafA);
    await gkkKarari(yeni!, '2', 'serbest');
    const p = await pencere(await bakiyesi(ilk.parti));
    assert.deepEqual([p.miktar, p.hedef?.kod, p.hedef?.farkliHedefVar], ['2', 'ORN-HEDEF-B', false]);
  });

  test('depoya teslimle geri gelen lotta kabuldeki hedef gösterilmez', async () => {
    const s = await kabulEt({ malzemeId: gkkKart, miktar: '4', hedefKonumId: rafA });
    await gkkKarari(s, '4', 'serbest');
    const kabulKonumu = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const zemin = await zeminAc('ORN-ZEMIN-T');
    // Alan, gönderenden başkasıdır.
    const alan: Kullanici = { ...yonetici, id: (await o().sahip.tek<{ id: number }>("INSERT INTO kisi (ad) VALUES ('Deneme Depocu') RETURNING id"))!.id };
    const c = await o().vt.tx((db) => servis.teslimGonder(db, yonetici, {
      malzemeId: gkkKart, miktar: '3', partiId: s.parti, statuId: null, kaynak: { konumId: kabulKonumu }, hedef: { konumId: zemin }, not: null, kaynakKimligi: 'orn-hr-teslim',
    }));
    await o().vt.tx((db) => servis.teslimAl(db, alan, c.teslim.id, { surum: c.teslim.surum, alinan: c.teslim.miktar }));
    const zeminde = await bakiyesi(s.parti, 'ORN-ZEMIN-T');
    const [z, k] = [await pencere(zeminde), await pencere(await bakiyesi(s.parti))];
    assert.deepEqual([z.engel, z.hedef, k.hedef?.kod], [null, null, 'ORN-HEDEF-A']);
    const is = await isi(zeminde);
    assert.ok(is, 'zemine teslimle gelen lot iş değil');
    assert.equal(is.nereye, z.oneri?.kod ?? null);
  });

  test('depo istasyonuna geçmiş lotta (4685) kabuldeki hedef gösterilmez', async () => {
    const s = await kabulEt({ malzemeId: gkkKart, miktar: '4', hedefKonumId: rafA });
    await gkkKarari(s, '4', 'serbest');
    const id = await bakiyesi(s.parti);
    const merkez = (await o().sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ORN-HRM', 'ORN merkez') RETURNING id"))!.id;
    const ist = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ('ORN-HRI', 'ORN depo istasyonu', $1, 'depo') RETURNING id", [merkez]))!.id;
    const yer = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'ORN-HRI', 'istasyon', $1 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [ist]))!.id;
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE id = $1', [id, yer]);
    const p = await pencere(id);
    assert.deepEqual([p.engel, p.hedef], [null, null]);
    const is = await isi(id);
    assert.ok(is, 'depo istasyonundaki lot iş değil');
    assert.equal(is.nereye, p.oneri?.kod ?? null);
    assert.doesNotMatch(is.aciklama, /Hedef raf/);
  });

  test('göç: hedef raf ve eskiden sabit olan sütunlar kabulden sonra değişmez, Logo alanı değişir; olmayan konum yazılamaz', async () => {
    const s = await kabulEt({ malzemeId: gkkKart, miktar: '1', hedefKonumId: rafA });
    for (const degisim of ['hedef_konum_id = NULL', `hedef_konum_id = ${String(rafB)}`, 'sayilan_miktar = 2', 'konum_id = NULL', 'parti_id = NULL', 'sira = 9', 'fason_is_emri_id = 1', 'siparis_satir_id = 1']) {
      await assert.rejects(o().vt.sorgu(`UPDATE stok_mal_kabul_satiri SET ${degisim} WHERE id = $1`, [s.id]), /yalnız Logo/, degisim);
    }
    await assert.rejects(o().sahip.sorgu('DELETE FROM stok_mal_kabul_satiri WHERE id = $1', [s.id]), /silinmez/);
    await o().vt.sorgu("UPDATE stok_mal_kabul_satiri SET logo_durumu = 'fark_var', logo_irsaliye_satir_no = 5, logo_irsaliye_miktari = 9 WHERE id = $1", [s.id]);
    assert.equal((await satirlari(s.belge))[0]!.hedef, rafA);
    await assert.rejects(o().sahip.sorgu('DELETE FROM stok_konum WHERE id = $1', [rafA]), /stok_mal_kabul_satiri_hedef_konum_var|foreign key/);
  });
});
