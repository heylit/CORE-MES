import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { islerCevabi, rafaYerlestirCevabi, type HareketCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { RAFA_HEDEF_GECERSIZ, RAFA_KABULDE_DEGIL, RAFA_KALITE_BEKLIYOR } from './kurallar.ts';
import * as servis from './servis.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4592 D6 (kart a, madde 5): kabul alanındaki kullanılabilir lot Depo işleri'nde lot başına "Rafa yerleştir" satırıdır; komut kalite durumunu
// korur, bakiyeyi aşmaz ve eksiye düşmez (eşzamanlı iki depocu dahil, Risk 1-2). Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { kod?: string; mesaj?: string } }

describe('stok rafa yerleştir (gerçek PostgreSQL)', { timeout: 120_000 }, () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  let yoneticiId = 0;
  let depocu: Kullanici;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as Cevap<T>['govde'] };
  }
  const konumId = async (kod: string): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id FROM stok_konum WHERE kod = $1', [kod]))!.id;
  const bakiyeler = async (malzemeId: number): Promise<string[][]> => (await o().vt.sorgu<{ k: string; q: string; m: string }>(
    `SELECT k.kod AS k, b.kalite_durumu AS q, b.miktar::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 ORDER BY k.kod, b.kalite_durumu`,
    [malzemeId])).map((r) => [r.k, r.q, r.m]);
  const bakiyeId = async (malzemeId: number, kod: string, kalite: string): Promise<number> => (await o().vt.tek<{ id: number }>(
    'SELECT b.id::int AS id FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.kod = $2 AND b.kalite_durumu = $3', [malzemeId, kod, kalite]))!.id;
  async function giris(ad: string, rol: string | null): Promise<void> {
    if (rol !== null) {
      const r = (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]))!.id;
      const yon = (await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
      await o().vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        await rolAta(db, yoneticiId, k, r);
        await rolAl(db, yoneticiId, k, yon);
      });
    }
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }

  let kart = 0;
  let zemin = 0;
  let ikinciKabul = 0;
  before(async () => {
    ortam = await testVeritabaniKur('stok_rafa_yerlestir');
    // GKK'sız kart: "diğer" giriş kabul alanına serbest girer; kalite durumları testte kaliteDegistir ile açılır.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici', null);
    await giris('depo', 'depo');
    await giris('operator', 'operator');
    depocu = ((await app.inject({ method: 'GET', url: '/api/oturum', headers: { cookie: cerezler.get('depo')! } })).json() as { kullanici: Kullanici }).kullanici;
    await ortam.sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['ORN-RY-']);
    kart = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-ry-1', 'hammadde', 'ORN-RY-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'orn-ry-1', com: { ad: 'ORN Çubuk', birim: 'kg' } }), yoneticiId]))!.no;
    zemin = (await ortam.vt.tx((db) => servis.konumAc(db, { tur: 'depo_zemini', kod: 'ORN-ZEMIN' }))).konum.id;
    ikinciKabul = (await ortam.vt.tx((db) => servis.konumAc(db, { tur: 'kabul', kod: 'ORN-KABUL2' }))).konum.id;
    await malKabulAlaniCiz(ortam.vt);
    const mk = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: kart, miktar: '10' }] });
    assert.equal(mk.durum, 200, JSON.stringify(mk.govde));
    // Kısmi kabul: 3 şartlı, 2 karar bekliyor, 5 serbest (aynı lot, aynı kabul alanı).
    const kabul = await konumId('KABUL');
    const partiId = (await o().vt.tek<{ p: number }>('SELECT parti_id AS p FROM stok_bakiye WHERE malzeme_id = $1', [kart]))!.p;
    for (const [hedef, miktar] of [['sartli', 3000n], ['karar_bekliyor', 2000n]] as const) {
      await o().vt.tx((db) => servis.kaliteDegistir(db, yoneticiId, {
        malzemeId: kart, konumId: kabul, partiId, statuId: null, kaynak: 'serbest', hedef, miktar, uretimEmriId: null, aciklama: 'ORN kalite',
      }));
    }
    assert.deepEqual(await bakiyeler(kart), [['KABUL', 'karar_bekliyor', '2.000'], ['KABUL', 'sartli', '3.000'], ['KABUL', 'serbest', '5.000']]);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('T-D6-3: Depo işleri lot başına satır verir; karar bekleyen satır olmaz, kabul alanı özet satırı yok, iş kutusu sayısı uyar', async () => {
    const c = await istek('depo', 'GET', '/stok/isler');
    assert.equal(c.durum, 200);
    const g = islerCevabi.parse(c.govde);
    const rafa = g.satirlar.filter((s) => s.anahtar.startsWith('rafa:'));
    assert.deepEqual(rafa.map((s) => [s.tur, s.ozet, s.malzeme, s.miktar, s.birim, s.nereden, s.durum]).sort(), [
      ['mal_kabul', 'Rafa yerleştir', 'ORN Çubuk', '3', 'kg', 'KABUL', 'Şartlı'],
      ['mal_kabul', 'Rafa yerleştir', 'ORN Çubuk', '5', 'kg', 'KABUL', 'Rafa yerleşecek'],
    ]);
    // 4682: serbest lot üretime de verilebilir, şartlı lot yalnız rafa yerleşir.
    assert.deepEqual(rafa.map((s) => [s.lotKalite, ...s.eylemler.map((e) => e.anahtar)]).sort(), [['sartli', 'rafa-yerlestir'], ['serbest', 'rafa-yerlestir', 'uretime-ver']]);
    assert.ok(!g.satirlar.some((s) => s.anahtar === 'pano:kabulde'));
    // 4643: kartta kalite ve ölçü yazmıyorsa null (uydurulmaz); lotun kalite durumu satırda.
    assert.deepEqual(rafa.map((s) => [s.kalite, s.olcu, s.lotKalite]).sort(), [[null, null, 'sartli'], [null, null, 'serbest']]);
    // 4690: malzeme kartının kodu (Depo işleri aramasında aranır).
    const kod = (await o().vt.tek<{ kod: string }>('SELECT stok_kodu AS kod FROM malzeme_katalog_karti WHERE no = $1', [kart]))!.kod;
    assert.deepEqual(rafa.map((s) => s.malzemeKod), [kod, kod]);
    // İş kutusu "rafa yerleşecek" sayısı yalnız kullanılabilir kabul bakiyesini sayar (malzeme başına).
    assert.equal((await o().vt.tx((db) => servis.isKutusu(db, depocu.islemler, depocu.id))).kabuldeBekleyen, 1);
    // Okuma yetkisi olmayan eylemi görmez: operatörün Depo işleri okuması yok.
    assert.equal((await istek('operator', 'GET', '/stok/isler')).durum, 403);
  });

  test('4643: emre bağlı olmayan rafa satırı malzeme kartının kalitesini ve ölçüsünü taşır', async () => {
    await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET kalite_adi = 'S235 deneme', kayit = kayit || '{"form":"cubuk","dims":{"d":50,"l":3000}}' WHERE no = $1`, [kart]);
    try {
      const g = islerCevabi.parse((await istek('depo', 'GET', '/stok/isler')).govde);
      const rafa = g.satirlar.filter((s) => s.anahtar.startsWith('rafa:'));
      assert.equal(rafa.length, 2);
      assert.deepEqual(rafa.map((s) => [s.emir ?? null, s.kalite, s.olcu]), [[null, 'S235 deneme', 'Ø50×3000 mm'], [null, 'S235 deneme', 'Ø50×3000 mm']]);
    } finally {
      await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET kalite_adi = NULL, kayit = kayit - 'form' - 'dims' WHERE no = $1`, [kart]);
    }
  });

  test('T-D6-4: pencere bilgisi: serbest lot önerisiyle, karar bekleyen engelle; yetkisiz 403', async () => {
    const serbest = await istek('depo', 'GET', `/stok/rafa-yerlestir/${await bakiyeId(kart, 'KABUL', 'serbest')}`);
    assert.equal(serbest.durum, 200, JSON.stringify(serbest.govde));
    const b = rafaYerlestirCevabi.parse(serbest.govde);
    assert.deepEqual([b.konumKod, b.kaliteDurumu, b.miktar, b.engel, b.malzemeAd, b.birim], ['KABUL', 'serbest', '5', null, 'ORN Çubuk', 'kg']);
    const karar = rafaYerlestirCevabi.parse((await istek('depo', 'GET', `/stok/rafa-yerlestir/${await bakiyeId(kart, 'KABUL', 'karar_bekliyor')}`)).govde);
    assert.deepEqual([karar.engel, karar.oneri], [RAFA_KALITE_BEKLIYOR, null]);
    assert.equal((await istek('operator', 'GET', `/stok/rafa-yerlestir/${b.bakiyeId}`)).durum, 403);
  });

  test('T-D6-5: komut reddeder: karar bekleyen lot, kabul olmayan hedef, bakiyeyi aşan miktar; hiçbir şey yazılmaz', async () => {
    const once = await bakiyeler(kart);
    const karar = await istek('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId: await bakiyeId(kart, 'KABUL', 'karar_bekliyor'), hedefKonumId: zemin, miktar: '1' });
    assert.notEqual(karar.durum, 200);
    assert.equal(karar.govde.mesaj, RAFA_KALITE_BEKLIYOR);
    const serbestId = await bakiyeId(kart, 'KABUL', 'serbest');
    const kabulHedef = await istek('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId: serbestId, hedefKonumId: ikinciKabul, miktar: '1' });
    assert.equal(kabulHedef.durum, 400);
    assert.equal(kabulHedef.govde.mesaj, RAFA_HEDEF_GECERSIZ);
    const fazla = await istek('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId: serbestId, hedefKonumId: zemin, miktar: '5.001' });
    assert.notEqual(fazla.durum, 200);
    assert.equal(fazla.govde.mesaj, 'Bu yerde bu lottan 5 var; fazlası yerleştirilmez.');
    // Eksi onayı alanı yoktur; gövdede verilse de eksiye düşürmez (şema fazlasını atar ya da reddeder).
    const eksi = await istek('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId: serbestId, hedefKonumId: zemin, miktar: '6', eksiOnay: true });
    assert.notEqual(eksi.durum, 200);
    assert.equal((await istek('operator', 'POST', '/stok/rafa-yerlestir', { bakiyeId: serbestId, hedefKonumId: zemin, miktar: '1' })).durum, 403);
    assert.deepEqual(await bakiyeler(kart), once);
  });

  test('T-D6-6: şartlı lot rafta da şartlı; hareket kaynak ve hedef kaliteyi taşır', async () => {
    const c = await istek<HareketCevabi>('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId: await bakiyeId(kart, 'KABUL', 'sartli'), hedefKonumId: zemin, miktar: '3' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.onayliEksi, false);
    const h = await o().vt.tek<{ t: string; k: string; h: string }>('SELECT tur AS t, kaynak_kalite_durumu AS k, hedef_kalite_durumu AS h FROM stok_hareketi WHERE id = $1', [c.govde.hareketIdler[0]]);
    assert.deepEqual(h, { t: 'transfer', k: 'sartli', h: 'sartli' });
    assert.deepEqual(await bakiyeler(kart), [['KABUL', 'karar_bekliyor', '2.000'], ['KABUL', 'serbest', '5.000'], ['ORN-ZEMIN', 'sartli', '3.000']]);
  });

  test('T-D6-7 (Risk 1-2): iki depocu aynı satırı aynı anda yerleştirir; biri geçer, kabul eksiye düşmez, satır listeden düşer', async () => {
    const id = await bakiyeId(kart, 'KABUL', 'serbest');
    const [a, b] = await Promise.all([1, 2].map(() => istek('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId: id, hedefKonumId: zemin, miktar: '5' })));
    assert.deepEqual([a!.durum, b!.durum].filter((d) => d === 200).length, 1, JSON.stringify([a!.govde, b!.govde]));
    const red = [a!, b!].find((x) => x.durum !== 200)!;
    assert.equal(red.govde.mesaj, RAFA_KABULDE_DEGIL);
    assert.deepEqual(await bakiyeler(kart), [['KABUL', 'karar_bekliyor', '2.000'], ['ORN-ZEMIN', 'sartli', '3.000'], ['ORN-ZEMIN', 'serbest', '5.000']]);
    const g = islerCevabi.parse((await istek('depo', 'GET', '/stok/isler')).govde);
    assert.ok(!g.satirlar.some((s) => s.anahtar.startsWith('rafa:')), 'yerleşen lot listede');
    assert.equal((await o().vt.tx((db) => servis.isKutusu(db, depocu.islemler, depocu.id))).kabuldeBekleyen, 0);
  });

  test('T-D6-8 (Test tur 1, Denetim #35): yoldaki teslime ayrılan pay rafa taşınmaz; pencere ve satır kullanılabilir miktarı yazar', async () => {
    const kart2 = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-ry-2', 'hammadde', 'ORN-RY-', 2, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'orn-ry-2', com: { ad: 'ORN Levha', birim: 'adet' } }), yoneticiId]))!.no;
    const mk = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: kart2, miktar: '5' }] });
    assert.equal(mk.durum, 200, JSON.stringify(mk.govde));
    const kabul = await konumId('KABUL');
    const partiId = (await o().vt.tek<{ p: number }>('SELECT parti_id AS p FROM stok_bakiye WHERE malzeme_id = $1', [kart2]))!.p;
    // 5'in 2'si kabul alanından yola çıkmış teslimde (aynı lot, serbest).
    await o().sahip.sorgu(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, parti_id, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id)
       VALUES ('ORN-TS-RY-1', 'orn-ry-teslim-1', $1, 2, $2, $3, $4, $5)`, [kart2, partiId, kabul, zemin, yoneticiId]);
    const id = await bakiyeId(kart2, 'KABUL', 'serbest');
    const b = rafaYerlestirCevabi.parse((await istek('depo', 'GET', `/stok/rafa-yerlestir/${id}`)).govde);
    assert.deepEqual([b.miktar, b.engel], ['3', null]);
    const satir = islerCevabi.parse((await istek('depo', 'GET', '/stok/isler')).govde).satirlar.find((x) => x.anahtar === `rafa:${String(id)}`);
    assert.equal(satir?.miktar, '3');
    const fazla = await istek('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId: id, hedefKonumId: zemin, miktar: '5' });
    assert.notEqual(fazla.durum, 200);
    assert.equal(fazla.govde.mesaj, 'Bu yerde bu lottan 3 var; fazlası yerleştirilmez.');
    assert.deepEqual(await bakiyeler(kart2), [['KABUL', 'serbest', '5.000']], 'reddedilen komut yazmaz');
    const c = await istek('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId: id, hedefKonumId: zemin, miktar: '3' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await bakiyeler(kart2), [['KABUL', 'serbest', '2.000'], ['ORN-ZEMIN', 'serbest', '3.000']]);
    // Kalan 2 tümüyle yolda: lot artık rafa yerleştir satırı değildir.
    const sonra = islerCevabi.parse((await istek('depo', 'GET', '/stok/isler')).govde);
    assert.ok(!sonra.satirlar.some((x) => x.anahtar === `rafa:${String(id)}`));
  });

  test('4656 (kart c): depocunun kendi gönderdiği yoldaki teslim iştir; depo zeminine teslimle gelen lot rafa konana kadar Rafa yerleştir, başka yoldan zemine gelen iş değil', async () => {
    const kart3 = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-ry-3', 'hammadde', 'ORN-RY-', 3, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'orn-ry-3', com: { ad: 'ORN Boru', birim: 'adet' } }), yoneticiId]))!.no;
    assert.equal((await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: kart3, miktar: '6' }] })).durum, 200);
    const kabul = await konumId('KABUL');
    const zemin2 = (await o().vt.tx((db) => servis.konumAc(db, { tur: 'depo_zemini', kod: 'ORN-ZEMIN-T' }))).konum.id;
    const yonetici = ((await app.inject({ method: 'GET', url: '/api/oturum', headers: { cookie: cerezler.get('yonetici')! } })).json() as { kullanici: Kullanici }).kullanici;
    const c = await o().vt.tx((db) => servis.teslimGonder(db, depocu, {
      malzemeId: kart3, miktar: '4', statuId: null, kaynak: { konumId: kabul }, hedef: { konumId: zemin2 }, not: null, kaynakKimligi: 'orn-ry-4656',
    }));
    const isler = async () => islerCevabi.parse((await istek('depo', 'GET', '/stok/isler')).govde).satirlar;
    assert.ok((await isler()).some((x) => x.anahtar === `teslim:${String(c.teslim.id)}`), 'kendi gönderdiği yoldaki teslim listede değil');
    await o().vt.tx((db) => servis.teslimAl(db, yonetici, c.teslim.id, { surum: c.teslim.surum, alinan: c.teslim.miktar }));
    const zid = await bakiyeId(kart3, 'ORN-ZEMIN-T', 'serbest');
    const satir = (await isler()).find((x) => x.anahtar === `rafa:${String(zid)}`);
    assert.ok(satir, 'zemine teslimle gelen lot Rafa yerleştir değil');
    assert.deepEqual([satir.ozet, satir.miktar, satir.nereden], ['Rafa yerleştir', '4', 'ORN-ZEMIN-T']);
    assert.match(satir.aciklama, /ile depoya teslim edildi\./);
    assert.ok(!(await isler()).some((x) => x.anahtar === `teslim:${String(c.teslim.id)}`), 'alınmış teslim listede');
    // Zeminden rafa (başka zemine) konunca satır düşer; oraya taşımayla gelen bakiye iş olmaz.
    const y = await istek('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId: zid, hedefKonumId: zemin, miktar: '4' });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    const sonra = await isler();
    assert.ok(!sonra.some((x) => x.anahtar === `rafa:${String(zid)}`), 'yerleşen lot listede');
    const tasinan = await bakiyeId(kart3, 'ORN-ZEMIN', 'serbest');
    assert.ok(!sonra.some((x) => x.anahtar === `rafa:${String(tasinan)}`), 'taşımayla zemine gelen bakiye iş oldu');
    // Test 4656: aynı zemine önce teslimle gelip rafa konan malzeme sonra taşımayla gelirse iş olmaz (eski teslim yeni gelişten önce).
    const kabuldeki = await bakiyeId(kart3, 'KABUL', 'serbest');
    assert.equal((await istek('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId: kabuldeki, hedefKonumId: zemin2, miktar: '2' })).durum, 200);
    const yeniden = await bakiyeId(kart3, 'ORN-ZEMIN-T', 'serbest');
    assert.ok(!(await isler()).some((x) => x.anahtar === `rafa:${String(yeniden)}`), 'taşımayla aynı zemine gelen bakiye eski teslim yüzünden iş oldu');
    // Reddedilmiş (kapanmış ama alınmamış) ve yoldaki teslim de bakiyeyi iş yapmaz.
    const partiId = (await o().vt.tek<{ p: number }>('SELECT parti_id AS p FROM stok_bakiye WHERE id = $1', [yeniden]))!.p;
    await o().sahip.sorgu(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, parti_id, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, durum, red_nedeni, kapanis, gonderim)
       VALUES ('ORN-TS-RY-RED', 'orn-ry-red-1', $1, 1, $2, $3, $4, $5, 'red', 'ORN red', now() + interval '1 minute', now())`, [kart3, partiId, kabul, zemin2, yoneticiId]);
    await o().sahip.sorgu(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, parti_id, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id)
       VALUES ('ORN-TS-RY-YOL', 'orn-ry-yol-1', $1, 1, $2, $3, $4, $5)`, [kart3, partiId, kabul, zemin2, yoneticiId]);
    assert.ok(!(await isler()).some((x) => x.anahtar === `rafa:${String(yeniden)}`), 'alınmamış teslim bakiyeyi iş yaptı');
  });

  test('4656 (Test): kapsamı tek istasyonla sınırlı depocu, kapsamı dışındaki istasyona yoldaki teslimi Depo işlerinde görmez', async () => {
    const yeni = async (kod: string) => {
      const im = (await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`IM-${kod}`, 'Deneme merkez']))!.id;
      const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [kod, `Deneme ${kod}`, im]))!.id;
      const konum = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO stok_konum (depo_id, tur, kod, istasyon_id) SELECT depo_id, 'istasyon', $1, $2 FROM stok_konum WHERE kod = 'KABUL' RETURNING id", [`K-${kod}`, ist]))!.id;
      return { im, konum };
    };
    const a = await yeni('ORN-IST-A');
    const b = await yeni('ORN-IST-B');
    const kabul = await konumId('KABUL');
    const ekle = (no: string, hedef: number) => o().sahip.sorgu(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id) VALUES ($1, $2, $3, 1, $4, $5, $6)`,
      [no, `k-${no}`, kart, kabul, hedef, yoneticiId]);
    await ekle('ORN-TS-A', a.konum);
    await ekle('ORN-TS-B', b.konum);
    const nolar = async () => islerCevabi.parse((await istek('depo', 'GET', '/stok/isler')).govde).satirlar.filter((x) => x.tur === 'teslim').map((x) => x.no);
    assert.deepEqual((await nolar()).filter((n) => n.startsWith('ORN-TS-') && n.length === 8).sort(), ['ORN-TS-A', 'ORN-TS-B'], 'kapsamsız depocu ikisini de görür');
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [depocu.id, a.im]);
    try {
      assert.deepEqual((await nolar()).filter((n) => n.startsWith('ORN-TS-') && n.length === 8), ['ORN-TS-A']);
    } finally {
      await o().sahip.sorgu('DELETE FROM kisi_is_merkezi WHERE kisi_id = $1', [depocu.id]);
      await o().sahip.sorgu("UPDATE stok_teslim SET durum = 'iptal', kapanis = now() WHERE no IN ('ORN-TS-A', 'ORN-TS-B')");
    }
  });
});
