import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { malzemeIstegiCevabi, toplamaAyrintiCevabi, uretimLotlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { ToplamaAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirBitir, emirSayim, hataliKarariVer, isEmriKaynagiYaz, operatorTerminaliyle, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { karantinaAdetFarki, reworkPayiYok } from './servis.ts';
import { hurdaSayimiYansit } from './disari.ts';

// 4620 D7c: kalite kararıyla giren parça lota yazılır (KURGU T1, madde 5, 7 a; Risk D7c koşul 1-4): rework -W'ye, hurda -H'ye, kabul -K'ye.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = {
  depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama', 'etiket-merkezi.oku'],
  operator: ['stok.istek'],
};
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string }

describe('stok: kalite kararı lotta (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let hazirlikKonumu = 0;
  let projeId = 0;
  let tip = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(ad: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [ad]);
    const yonetici = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    kisiler.set(ad, await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kart(tur: 'hammadde' | 'mamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['ULK-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ULK-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`ulk-dnm-${sira}`, tur, sira, JSON.stringify({ id: `ulk-dnm-${sira}`, com: { ad: `ORN kalite ${sira}` } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KIM${sira}`, 'ORN merkez']);
    const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`KIS${sira}`, `ORN istasyon ${sira}`, im!.id]))!.id;
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist]);
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KMK${sira}`, 'Tezgah', ist]))!.id;
    return { id: ist, makine };
  }
  const revizyonlar = new Map<number, number>();
  async function emirAc(mm: number, hm: number | number[] | null, makine: number, adimSayisi = 1): Promise<number> {
    const bilesenler = (hm === null ? [] : Array.isArray(hm) ? hm : [hm]).map((no) => ({ malzemeNo: no, miktar: '1' }));
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const revizyon = revizyonlar.get(mm) ?? (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [mm, kisiler.get('yonetici')]))!.id;
    revizyonlar.set(mm, revizyon);
    return (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: mm, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri: Array.from({ length: adimSayisi }, (_, i) => ({
        sira: i + 1, opNo: (i + 1) * 10, ad: `Adım ${String(i + 1)}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: i === 0 ? bilesenler : [],
      })),
    }))).uretimEmriId;
  }
  const malKabul = async (malzemeId: number, miktar: string): Promise<number> => {
    const c = await istek<Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [malzemeId]))!.id;
  };
  async function toplaVeBitir(t: ToplamaAyrintiCevabi): Promise<void> {
    let surum = t.toplama.surum;
    for (const a of t.adimlar) {
      const c = await istek<ToplamaAyrintiCevabi>('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/adimlar/${a.id}/topla`, { surum });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      surum = c.govde.toplama.surum;
    }
    const k = await istek('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/kapat`, { surum, durum: 'bitti' });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
  }
  // Lotlu emir: HM kabulde, istek emre bağlı, hazırlıkta UL doğar, lot istasyona gider ve operatör alır.
  async function istasyondaLot(miktar = '6', onceki?: { mm: number; hm: number; a: { id: number; makine: number }; e: number; lt: number }, adimSayisi = 1) {
    const mm = onceki?.mm ?? await kart('mamul');
    const hm = onceki?.hm ?? await kart('hammadde');
    const a = onceki?.a ?? await istasyon();
    const e = onceki?.e ?? await emirAc(mm, hm, a.makine, adimSayisi);
    const lt = onceki?.lt ?? await malKabul(hm, '20');
    const i = await istek<Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: hm, miktar, istasyonId: a.id, uretimEmriId: e, not: null, kaynakKimligi: randomUUID() });
    assert.equal(i.durum, 200, JSON.stringify(i.govde));
    const t = await istek('depo', 'POST', '/stok/toplamalar', { ad: 'ORN hazirlik', kalemler: [], istekIdler: [malzemeIstegiCevabi.parse(i.govde).istek.id], hedef: { konumId: hazirlikKonumu } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    await toplaVeBitir(toplamaAyrintiCevabi.parse(t.govde));
    const ul = uretimLotlariCevabi.parse((await istek('depo', 'GET', '/stok/uretim-lotlari')).govde).lotlar.filter((x) => x.uretimEmriId === e && x.malzemeId === hm).at(-1)!;
    const g = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar, statuId: null, kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a.id }, refakatPartisiId: ul.id, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const al = await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: miktar });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const ulParti = (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE refakat_partisi_id = $1 AND malzeme_id = $2', [ul.id, hm]))!.id;
    const adim = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no LIMIT 1', [e]))!.id;
    return { mm, hm, a, e, lt, ul, ulParti, adim };
  }
  // Terminal komutlarının HTTP ucu yok (238 H3): Arkon uretim-emirleri/disari.ts ile yapar; operatör kaynağını Arkon açar.
  type Sayim = { tur: 'saglam'; adet: number; refakatPartisiId?: number } | { tur: 'hurda'; adet: number; hurdaNedeniId?: number; refakatPartisiId?: number };
  async function terminal(e: number, govde: Sayim, operator = true): Promise<{ durum: number; mesaj: string | null; uyari: string | null }> {
    const k = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
    try {
      const r = await o().vt.tx((db) => {
        const is = () => emirSayim(db, k, e, sayimGovdesi.parse(govde), { ilkParca: 'gerekmez' });
        return operator ? operatorTerminaliyle(db, is) : is();
      });
      return { durum: 200, mesaj: null, uyari: r.uyari };
    } catch (h) {
      if (h instanceof UygulamaHatasi) return { durum: h.durum, mesaj: h.mesaj, uyari: null };
      throw h;
    }
  }
  const baslat = async (e: number, ul: number) => {
    const k = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
    await o().vt.tx((db) => emirBaslat(db, k, e, undefined, undefined, undefined, { refakatPartisiId: ul, gerekce: null }));
  };
  before(async () => {
    ortam = await testVeritabaniKur('stok_ulot_kalite');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.ULKALITE', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    tip = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ULK-TIP', 'ORN tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ULK-KAL', 'ORN kalite', 'KAL')");
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ULK-HN', 'ORN neden', 994)");
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator', 'planlama_proje']) await kisiEkle(rol);
    await malKabulAlaniCiz(ortam.vt);
    hazirlikKonumu = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT depo_id, 'ORN-HZR', 'ORN hazirlik', 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL' RETURNING id"))!.id;
    await o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', 'true'::jsonb, min(id) FROM kisi
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`);
  });
  after(async () => { await ortam?.kaldir(); });


  const yonetici = async () => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('yonetici')!)))!;
  interface Hatali { kayit: number; kol: number; kolAcildi: boolean; kLot: { id: number; lotNo: string } }
  async function hataliAyir(e: number, ul: number, adet: number): Promise<Hatali> {
    const c = await istek<{ kayitId: number; hedefEmir: { id: number }; kolAcildi: boolean; karantinaLotu: { id: number; lotNo: string } | null }>(
      'operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'ULK-HN', adet, refakatPartisiId: ul });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.ok(c.govde.karantinaLotu !== null, JSON.stringify(c.govde));
    return { kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: c.govde.kolAcildi, kLot: c.govde.karantinaLotu };
  }
  const karar = async (kayit: number, k: 'rework' | 'hurda' | 'kabul' | 'sartli_kabul' | 'red') =>
    o().vt.tx(async (db) => hataliKarariVer(db, await yonetici(), kayit, { karar: k, not: k === 'sartli_kabul' ? 'ORN not' : null, ncrKimlik: null }));
  const neden = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'ULK-HN'"))!.id;
  const partiBakiyesi = async (partiId: number): Promise<string> =>
    (await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::numeric(18,3)::text AS m FROM stok_bakiye WHERE parti_id = $1', [partiId]))!.m;
  const fireler = (partiId: number) => o().vt.sorgu<{ emir: number; m: string }>(
    "SELECT uretim_emri_id AS emir, miktar::text AS m FROM stok_hareketi WHERE tur = 'cikis' AND cikis_nedeni = 'fire' AND parti_id = $1 ORDER BY id", [partiId]);
  // Lotlu emir, OP10 çalışırken 6'dan 2 sağlam, 1 hatalı: kol açılır (kalite ve rework adımları kolda), -K hatalı parçanın lotundan.
  async function koldaHatali(adimSayisi = 1) {
    const x = await istasyondaLot('6', undefined, adimSayisi);
    await baslat(x.e, x.ul.id);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 2, refakatPartisiId: x.ul.id })).durum, 200);
    const h = await hataliAyir(x.e, x.ul.id, 1);
    assert.equal(h.kolAcildi, true);
    return { ...x, h };
  }

  test('kolda hurda kararı: hammadde hatalı parçanın lotundan düşer, -H doğar; aynı üst kart kolun terminal ve elle yolunda hâlâ 400 (Risk D7c koşul 2)', async () => {
    const x = await koldaHatali();
    assert.equal(await partiBakiyesi(x.ulParti), '4.000');
    const r = await karar(x.h.kayit, 'hurda');
    assert.equal(r.kayit.karar, 'hurda');
    assert.equal(await partiBakiyesi(x.ulParti), '3.000', 'hurdanın hammaddesi lotun partisinden');
    assert.deepEqual(await fireler(x.ulParti), [{ emir: x.h.kol, m: '1.000' }]);
    const h = await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE lot_no = $1', [`${x.ul.lotNo}-H1`]);
    assert.equal(h!.n, 1);
    // Bayraksız yol (terminal, elle): kolda üst emrin kartı reddedilir.
    const k = (await o().vt.tek<{ id: number; ist: number }>('SELECT id, istasyon_id AS ist FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira LIMIT 1', [x.h.kol]))!;
    const hn = await neden();
    await assert.rejects(o().vt.tx((db) => hurdaSayimiYansit(db, {
      uretimEmriId: x.h.kol, isEmriId: k.id, istasyonId: x.a.id, kisiId: kisiler.get('operator')!, hurdaNedeniId: hn, fark: '1', refakatPartisiId: x.ul.id,
    })), /üst partinin/);
    const kart = await terminal(x.h.kol, { tur: 'hurda', adet: 1, hurdaNedeniId: hn, refakatPartisiId: x.ul.id }, false);
    assert.notEqual(kart.durum, 200);
    assert.equal(await partiBakiyesi(x.ulParti), '3.000');
  });

  test('iç bayrak yalnız üst emrin numaralı lot kartını açar: başka emrin lot kartı ve üst emrin numarasız kartı reddedilir (Risk D7c koşul 1-2)', async () => {
    const x = await koldaHatali();
    const baska = await istasyondaLot('6');
    const numarasiz = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id, adet)
       SELECT uretim_emri_id, (SELECT max(sira) + 1 FROM stok_refakat_partisi WHERE uretim_emri_id = $2), malzeme_id, parti_id, acan_kisi_id, 1
         FROM stok_refakat_partisi WHERE id = $1 RETURNING id`, [x.ul.id, x.e]))!.id;
    const k = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira LIMIT 1', [x.h.kol]))!;
    const hn = await neden();
    const dene = (refakatPartisiId: number) => o().vt.tx((db) => hurdaSayimiYansit(db, {
      uretimEmriId: x.h.kol, isEmriId: k.id, istasyonId: x.a.id, kisiId: kisiler.get('operator')!, hurdaNedeniId: hn, fark: '1', refakatPartisiId, kaliteKarariLotu: true,
    }));
    await assert.rejects(dene(baska.ul.id), /başka bir emrin/);
    await assert.rejects(dene(numarasiz), /üst partinin/);
    await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE stok_refakat_partisi SET durum = 'iptal', iptal_eden_kisi_id = acan_kisi_id, iptal_zamani = now() WHERE id = $1", [x.ul.id]);
    await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi ENABLE TRIGGER USER');
    await assert.rejects(dene(x.ul.id), /iptal edilmiş/, 'iç bayrakla iptal üst lot da reddedilir');
    assert.equal(await partiBakiyesi(x.ulParti), '4.000');
    assert.equal(await partiBakiyesi(baska.ulParti), '6.000');
    assert.equal((await fireler(x.ulParti)).length + (await fireler(baska.ulParti)).length, 0);
  });

  test('kolda rework kararı: -W kolun emrinde doğar; kabul alt lot doğurmaz ve stok yazmaz', async () => {
    const x = await koldaHatali();
    const r = await karar(x.h.kayit, 'rework');
    assert.match(r.uyari ?? '', new RegExp(`${x.ul.lotNo}-W1`));
    const w = (await o().vt.tek<{ emir: number }>('SELECT uretim_emri_id AS emir FROM stok_refakat_partisi WHERE lot_no = $1', [`${x.ul.lotNo}-W1`]))!;
    assert.equal(w.emir, x.h.kol, '-W kolun emrinde');
    const y = await koldaHatali();
    const once = await partiBakiyesi(y.ulParti);
    await karar(y.h.kayit, 'kabul');
    assert.equal(await partiBakiyesi(y.ulParti), once);
    assert.equal((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE lot_no LIKE $1 || '-%' AND ek ~ '^[HW]'", [y.ul.lotNo]))!.n, 0);
  });

  test('-K adedi hatalı kaydından farklıysa karar lotsuz yazılır, uyarı ve kalıcı iz; ikinci karar 409 ve stok yazmaz (Risk D7c koşul 1)', async () => {
    const x = await koldaHatali();
    await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi DISABLE TRIGGER USER');
    await o().sahip.sorgu('UPDATE stok_refakat_partisi SET adet = 2 WHERE id = $1', [x.h.kLot.id]);
    await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi ENABLE TRIGGER USER');
    const r = await karar(x.h.kayit, 'hurda');
    assert.ok((r.uyari ?? '').includes(karantinaAdetFarki(x.h.kLot.lotNo, 2, 1)), r.uyari ?? '');
    const k = (await o().vt.tek<{ karar: string | null }>('SELECT kalite_karari AS karar FROM stok_refakat_partisi WHERE id = $1', [x.h.kLot.id]))!;
    assert.equal(k.karar, null, '-K açık kalır');
    const iz = await o().vt.sorgu<{ govde: { lot: string; lotAdedi: number; kayitAdedi: number } }>("SELECT govde FROM denetim_kaydi WHERE yol = '/stok/uretim-lotlari/kalite-karari'");
    assert.ok(iz.some((i) => i.govde.lot === x.h.kLot.lotNo && i.govde.lotAdedi === 2 && i.govde.kayitAdedi === 1));
    const once = await partiBakiyesi(x.ulParti);
    await assert.rejects(karar(x.h.kayit, 'hurda'));
    assert.equal(await partiBakiyesi(x.ulParti), once, 'ikinci karar stok yazmaz');
  });

  test('eşzamanlı: üst emrin lot kartıyla sayım ve kolda hurda kararı aynı lot partisinden; eksiye düşmez, çift düşüm yok (Risk D7c koşul 3)', async () => {
    const x = await koldaHatali();
    const once = await partiBakiyesi(x.ulParti);
    const sonuc = await Promise.allSettled([terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: x.ul.id }), karar(x.h.kayit, 'hurda')]);
    assert.ok(sonuc.every((s) => s.status === 'fulfilled'), JSON.stringify(sonuc.map((s) => s.status === 'rejected' ? String(s.reason) : 'ok')));
    assert.equal(await partiBakiyesi(x.ulParti), (Number(once) - 2).toFixed(3));
    const negatif = await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE parti_id = $1 AND miktar < 0', [x.ulParti]);
    assert.equal(negatif!.n, 0);
    assert.equal((await fireler(x.ulParti)).length, 1);
  });

  // D7c2 (Risk D7c2 madde 8 koşul 1-4; Test D7c2 tablosu): rework kararında -W hatalı parçanın payıyla doğar.
  const lotPartisi = async (lotId: number, malzemeId: number): Promise<number | null> =>
    (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE refakat_partisi_id = $1 AND malzeme_id = $2', [lotId, malzemeId]))?.id ?? null;
  const rezerveler = async (malzemeId: number) => (await o().vt.sorgu<{ emir: number; m: string }>(
    'SELECT uretim_emri_id AS emir, miktar::text AS m FROM stok_rezerve WHERE malzeme_id = $1 ORDER BY uretim_emri_id', [malzemeId]));
  const wLotu = async (ulNo: string) => (await o().vt.tek<{ id: number; emir: number; birlestigi: number | null }>(
    'SELECT id::int, uretim_emri_id AS emir, birlestigi_refakat_partisi_id AS birlestigi FROM stok_refakat_partisi WHERE lot_no = $1', [`${ulNo}-W1`]))!;
  const operatorK = async () => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
  const bitir = async (e: number, adet: number) => o().vt.tx(async (db) => emirBitir(db, await operatorK(), e, adet));
  async function kolaIstasyon(kol: number, varOlan?: { id: number; makine: number }): Promise<{ id: number; makine: number }> {
    const y = await yonetici();
    const b = varOlan ?? await istasyon();
    for (const a of await o().vt.sorgu<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor'", [kol])) {
      await o().vt.tx((db) => isEmriKaynagiYaz(db, y, a.id, { tur: 'makine', id: b.makine }));
    }
    return b;
  }

  test('D7c2 kol yolu: -W hatalı parçanın payıyla doğar, kol uçtan uca biter ve katılır; -W birleşmez, ana emrin sonraki adımında kartı geçer; rezerve doğru emirde', async () => {
    const x = await koldaHatali(2);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 6)', [x.hm, x.e]);
    assert.equal(await partiBakiyesi(x.ulParti), '6.000');
    const r = await karar(x.h.kayit, 'rework');
    assert.match(r.uyari ?? '', /W1 kartı basılsın/);
    const w = await wLotu(x.ul.lotNo);
    assert.equal(w.emir, x.h.kol);
    const wParti = await lotPartisi(w.id, x.hm);
    assert.ok(wParti !== null, '-W partisi açıldı');
    assert.equal(await partiBakiyesi(x.ulParti), '5.000');
    assert.equal(await partiBakiyesi(wParti), '1.000', '-W bakiyesi kolun OP10 girdisi x hatalı adet');
    const yer = await o().vt.sorgu<{ k: number; s: number | null; q: string }>('SELECT konum_id AS k, statu_id AS s, kalite_durumu AS q FROM stok_bakiye WHERE parti_id = ANY($1::bigint[]) AND miktar > 0 ORDER BY parti_id', [[x.ulParti, wParti]]);
    assert.deepEqual(yer[0], yer[1], 'aynı yer, statü ve kalite');
    const tr = await o().vt.sorgu<{ m: string; emir: number }>("SELECT miktar::text AS m, uretim_emri_id AS emir FROM stok_hareketi WHERE tur = 'transfer' AND parti_id = $1 AND hedef_parti_id = $2", [x.ulParti, wParti]);
    assert.deepEqual(tr, [{ m: '1.000', emir: x.h.kol }], 'tek transfer');
    assert.deepEqual(await rezerveler(x.hm), [{ emir: x.e, m: '5.000' }, { emir: x.h.kol, m: '1.000' }], 'rezerve -W ile kola geçer (Risk koşul 3)');
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: w.id })).mesaj, 'Bu refakat kartı başka bir emrin; işin kartını okutun.', 'kol katılmadan ana emirde -W geçmez');
    // -W kartıyla kolun istasyonuna gider; kolun rework ve OP10 adımları -W'nin kendi partisinden biter.
    const b = await kolaIstasyon(x.h.kol);
    const g = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder', {
      malzemeId: x.hm, miktar: '1', statuId: null, kaynak: { istasyonId: x.a.id }, hedef: { istasyonId: b.id }, refakatPartisiId: w.id, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '1' })).durum, 200);
    await baslat(x.h.kol, w.id);
    await bitir(x.h.kol, 1);
    await baslat(x.h.kol, w.id);
    await bitir(x.h.kol, 1);
    assert.equal(await partiBakiyesi(wParti), '0.000', 'kol bitince -W hammaddesi 0 (Risk koşul 1)');
    assert.equal(await partiBakiyesi(x.ulParti), '5.000', 'kol üst lottan düşmez');
    assert.deepEqual(await rezerveler(x.hm), [{ emir: x.e, m: '5.000' }], 'kolun sarfı kendi rezervesinden; ana emrin rezervesi korunur');
    assert.equal((await o().vt.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [x.h.kol]))!.d, 'iptal', 'kol ana emre katıldı');
    assert.equal((await wLotu(x.ul.lotNo)).birlestigi, null, 'katılmada -W kendiliğinden birleşmez (madde 7 a)');
    await bitir(x.e, 8);
    await baslat(x.e, x.ul.id);
    const s = await terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: w.id });
    assert.equal(s.durum, 200, s.mesaj ?? '');
    await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE stok_refakat_partisi SET durum = 'iptal', iptal_eden_kisi_id = acan_kisi_id, iptal_zamani = now() WHERE id = $1", [w.id]);
    await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi ENABLE TRIGGER USER');
    const iptal = await terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: w.id });
    assert.equal(iptal.durum, 400);
    assert.match(iptal.mesaj ?? '', /iptal edilmiş/, 'katılmış kolun iptal lotu reddedilir');
  });

  test('D7c2 eşzamanlı: aynı üst lotta elle bölme ve rework kararı; ikisi de tamamlanır, miktar korunur (Risk D7c2 kod, kilit sırası)', async () => {
    const x = await koldaHatali();
    const sonuc = await Promise.allSettled([
      istek<Hata>('depo', 'POST', `/stok/uretim-lotlari/${x.ul.id}/bol`, { miktar: '1', malzemeId: x.hm }).then((c) => { if (c.durum !== 200) throw new Error(JSON.stringify(c.govde)); }),
      karar(x.h.kayit, 'rework'),
    ]);
    assert.ok(sonuc.every((r) => r.status === 'fulfilled'), JSON.stringify(sonuc.map((r) => r.status === 'rejected' ? String(r.reason) : 'ok')));
    const w = await wLotu(x.ul.lotNo);
    assert.equal(await partiBakiyesi(x.ulParti), '2.000', 'üst lot 4 - bölünen 1 - rework payı 1');
    assert.equal(await partiBakiyesi((await lotPartisi(w.id, x.hm))!), '1.000');
    const bolunen = (await o().vt.tek<{ id: number }>("SELECT id::int FROM stok_refakat_partisi WHERE kok_refakat_partisi_id = $1 AND ek ~ '^[A-Z]$' ORDER BY id DESC LIMIT 1", [x.ul.id]))!;
    assert.equal(await partiBakiyesi((await lotPartisi(bolunen.id, x.hm))!), '1.000', 'bölünen kısım');
  });

  test('D7c2 kök yolu: -W ana emirde payıyla doğar, tekrar adımı -W partisinden düşer', async () => {
    const x = await istasyondaLot('10');
    await baslat(x.e, x.ul.id);
    const h = await hataliAyir(x.e, x.ul.id, 10);
    assert.equal(h.kolAcildi, false, 'adımın bütün adedi hatalı: kök yolu');
    await karar(h.kayit, 'rework');
    const w = await wLotu(x.ul.lotNo);
    assert.equal(w.emir, x.e);
    const wParti = (await lotPartisi(w.id, x.hm))!;
    assert.equal(await partiBakiyesi(x.ulParti), '0.000');
    assert.equal(await partiBakiyesi(wParti), '10.000');
    await kolaIstasyon(x.e, x.a);
    for (let i = 0; i < 2; i += 1) {
      await baslat(x.e, w.id);
      await bitir(x.e, 10);
    }
    assert.equal(await partiBakiyesi(wParti), '0.000', 'tekrar adımı -W partisinden');
  });

  test('D7c2 üst lotta pay yoksa -W stoksuz doğar, uyarı ve iz; üst lot değişmez; kolun OP10 adımı bugünkü gibi hammadde ister', async () => {
    const x = await koldaHatali();
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 4, refakatPartisiId: x.ul.id })).durum, 200);
    assert.equal(await partiBakiyesi(x.ulParti), '0.000');
    const r = await karar(x.h.kayit, 'rework');
    assert.ok((r.uyari ?? '').includes(reworkPayiYok(`${x.ul.lotNo}-W1`, x.ul.lotNo)), r.uyari ?? '');
    const w = await wLotu(x.ul.lotNo);
    assert.equal(await lotPartisi(w.id, x.hm), null, '-W stoksuz, yarım transfer yok');
    const iz = await o().vt.sorgu<{ govde: { lot: string; ustLot: string } }>("SELECT govde FROM denetim_kaydi WHERE yol = '/stok/uretim-lotlari/rework-payi'");
    assert.ok(iz.some((i) => i.govde.lot === `${x.ul.lotNo}-W1` && i.govde.ustLot === x.ul.lotNo));
    await kolaIstasyon(x.h.kol);
    await baslat(x.h.kol, w.id);
    await bitir(x.h.kol, 1);
    await baslat(x.h.kol, w.id);
    await assert.rejects(bitir(x.h.kol, 1), /yetmiyor/);
  });

  test('D7c2 eşzamanlı: rework kararı ve üst lotun sayımı aynı partiden; eksiye düşmez, çift düşüm yok (Risk D7c2 koşul 2)', async () => {
    const x = await koldaHatali();
    const sonuc = await Promise.allSettled([terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: x.ul.id }), karar(x.h.kayit, 'rework')]);
    assert.ok(sonuc.every((s) => s.status === 'fulfilled'), JSON.stringify(sonuc.map((s) => s.status === 'rejected' ? String(s.reason) : 'ok')));
    const w = await wLotu(x.ul.lotNo);
    assert.equal(await partiBakiyesi(x.ulParti), '2.000');
    assert.equal(await partiBakiyesi((await lotPartisi(w.id, x.hm))!), '1.000');
    const negatif = await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE parti_id = $1 AND miktar < 0', [x.ulParti]);
    assert.equal(negatif!.n, 0);
  });
});
