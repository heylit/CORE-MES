import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { istasyonEtiketleriCevabi, malzemeIstegiCevabi, refakatPartisiKartiCevabi, toplamaAyrintiCevabi, uretimLotlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { hataliListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { IstasyonSepetleriCevabi, ToplamaAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { type HataliLotSecimi, sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirBitir, emirSayim, hataliKarariVer, hataliKayitlari, hataliLotlariCozucusuKaydet, isEmriKaynagiYaz, operatorTerminaliyle, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../test-ortak.ts';
import { adimStatusuCozucusuKaydet, elleBol, istasyonKonumuBul, karantinaAdetFarki, reworkPayiYok, teslimAl, teslimGonder } from './servis.ts';
import { DEFTER_FARKI_SECIMI } from './sorgular/ortak/sorgular.ts';
import { konumaSonGirisler } from './sorgular.ts';
import { verisHazirla, verisPartisi } from './servis/uretim-lotu.ts';
import { BIRLESMIS_LOT, HATALI_LOTLA_CALISILMAZ, numaraDegismedi, reworkAyriSurer } from './uretim-lotu-kurallar.ts';
import { emirBirlestiYansit, emirIptalYansit, emrinRefakatKartlari, etiketRefakatVerilisleri, hataliKayitLotlari, hataliSaglamLotu, hurdaSayimiYansit, refakatPartisi } from './disari.ts';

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
    const ul = uretimLotlariCevabi.parse((await istek('depo', 'GET', '/stok/uretim-lotlari')).govde).lotlar.filter((x) => x.uretimEmriId === e && x.malzemeId === hm).sort((p, q) => p.id - q.id).at(-1)!;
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
  const lotPartisi = async (lotId: number, malzemeId: number): Promise<number | null> =>
    (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE refakat_partisi_id = $1 AND malzeme_id = $2', [lotId, malzemeId]))?.id ?? null;
  // Lotlu emir, OP10 çalışırken 6'dan 2 sağlam, 1 hatalı: kol açılır (kalite ve rework adımları kolda), -K hatalı parçanın lotundan.
  // rezerve: emrin hammaddesinde hatalı kayıttan önce ayrılan (4641 D2: kolun payı bölmede kola geçer).
  async function koldaHatali(adimSayisi = 1, rezerve?: string) {
    const x = await istasyondaLot('6', undefined, adimSayisi);
    if (rezerve !== undefined) await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, $3)', [x.hm, x.e, rezerve]);
    await baslat(x.e, x.ul.id);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 2, refakatPartisiId: x.ul.id })).durum, 200);
    const h = await hataliAyir(x.e, x.ul.id, 1);
    assert.equal(h.kolAcildi, true);
    // 4694 b: hatalı ayrılınca kalan sağlamların lotu yeni numara alır; ul bugünkü lottur, eski numara (kök) eski'dedir.
    const a = (await o().vt.tek<{ id: number; lotNo: string }>(
      'SELECT a.id, a.lot_no AS "lotNo" FROM stok_refakat_partisi r JOIN stok_refakat_partisi a ON a.id = r.birlestigi_refakat_partisi_id WHERE r.id = $1', [x.ul.id]))!;
    return { ...x, eski: x.ul, ul: { ...x.ul, ...a }, ulParti: (await lotPartisi(a.id, x.hm))!, h };
  }

  test('kolda hurda kararı: hammadde hatalı parçanın lotundan düşer, hatalı lotu -H hurda lotu olur; aynı üst kart kolun terminal ve elle yolunda hâlâ 400 (Risk D7c koşul 2)', async () => {
    const x = await koldaHatali();
    assert.equal(await partiBakiyesi(x.ulParti), '3.000', 'hatalı parçanın payı -H\'de bekler');
    const r = await karar(x.h.kayit, 'hurda');
    assert.equal(r.kayit.karar, 'hurda');
    assert.equal(await partiBakiyesi(x.ulParti), '3.000', 'hurdanın hammaddesi lotun partisinden');
    assert.deepEqual(await fireler(x.ulParti), [{ emir: x.h.kol, m: '1.000' }]);
    assert.equal(x.h.kLot.lotNo, `${x.eski.lotNo}-H`);
    const h = await o().vt.sorgu<{ lot: string; karar: string | null }>(
      'SELECT lot_no AS lot, kalite_karari AS karar FROM stok_refakat_partisi WHERE kok_refakat_partisi_id = $1 AND id <> $1 ORDER BY id', [x.eski.id]);
    assert.deepEqual(h, [{ lot: `${x.eski.lotNo}-H`, karar: 'hurda' }, { lot: `${x.eski.lotNo}-A`, karar: null }], 'hurdada ikinci lot doğmaz');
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

  test('4694 kalite istasyonu tanımlıyken kolda hurda kararı: hammadde yine hatalı parçanın lotundan, işlendiği istasyondan düşer', async () => {
    const kalite = await istasyon();
    await o().sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [kalite.id]);
    try {
      const x = await koldaHatali();
      assert.equal((await karar(x.h.kayit, 'hurda')).kayit.karar, 'hurda');
      assert.equal(await partiBakiyesi(x.ulParti), '3.000');
      const yer = await o().vt.sorgu<{ emir: number; ist: number; m: string }>(
        `SELECT h.uretim_emri_id AS emir, k.istasyon_id AS ist, h.miktar::text AS m FROM stok_hareketi h JOIN stok_konum k ON k.id = h.kaynak_konum_id
          WHERE h.cikis_nedeni = 'fire' AND h.parti_id = $1`, [x.ulParti]);
      assert.deepEqual(yer, [{ emir: x.h.kol, ist: x.a.id, m: '1.000' }]);
    } finally { await o().sahip.sorgu('UPDATE istasyon SET aktif = false WHERE id = $1', [kalite.id]); }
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
    assert.equal(await partiBakiyesi(x.ulParti), '3.000');
    assert.equal(await partiBakiyesi(baska.ulParti), '6.000');
    assert.equal((await fireler(x.ulParti)).length + (await fireler(baska.ulParti)).length, 0);
  });

  test('kolda rework kararı: -W kolun emrinde doğar; kabul alt lot doğurmaz, parça kendi lotundan düşüp ürün o lota girer', async () => {
    const x = await koldaHatali();
    const r = await karar(x.h.kayit, 'rework');
    assert.match(r.uyari ?? '', new RegExp(`${x.eski.lotNo}-W1`));
    const w = (await o().vt.tek<{ emir: number }>('SELECT uretim_emri_id AS emir FROM stok_refakat_partisi WHERE lot_no = $1', [`${x.eski.lotNo}-W1`]))!;
    assert.equal(w.emir, x.h.kol, '-W kolun emrinde');
    const y = await koldaHatali();
    assert.equal(await partiBakiyesi(y.ulParti), '3.000');
    await karar(y.h.kayit, 'kabul');
    assert.equal(await partiBakiyesi(y.ulParti), '3.000');
    assert.equal(await partiBakiyesi((await lotPartisi(y.ul.id, y.mm))!), '3.000', '2 sağlam ve kabul edilen 1');
    assert.equal((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE lot_no LIKE $1 || '-%' AND ek ~ '^([HW][0-9]+)$' AND id <> $2", [y.eski.lotNo, y.h.kLot.id]))!.n, 0);
  });

  test('4694 kabul son operasyonda: kalan sağlamlar lotla sayılıp hatalı sonra kabul edilince ürün emrin adedi kadardır (kol ve kök); hiçbir parça iki kez yazılmaz', async () => {
    const urun = async (mm: number) => (await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [mm]))!.m;
    // Emir 10, lot 10: 2 sağlam, 1 hatalı ayrılır, kalan 7 sayılıp adım 9 ile biter; hatalı en son kabul edilir.
    const x = await istasyondaLot('10');
    await baslat(x.e, x.ul.id);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 2, refakatPartisiId: x.ul.id })).durum, 200);
    const h = await hataliAyir(x.e, x.ul.id, 1);
    await bitir(x.e, 9);
    assert.equal(await urun(x.mm), '9.000');
    await karar(h.kayit, 'kabul');
    assert.equal(await urun(x.mm), '10.000');
    // Bütün lot hatalı: kabulde hepsi aynı lota ürün girer.
    const y = await istasyondaLot('10');
    await baslat(y.e, y.ul.id);
    const k = await hataliAyir(y.e, y.ul.id, 10);
    assert.equal(k.kolAcildi, false);
    await karar(k.kayit, 'kabul');
    assert.equal(await urun(y.mm), '10.000');
    for (const z of [x, y]) {
      const kalan = await o().vt.sorgu("SELECT b.miktar FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.tur = 'istasyon'", [z.hm]);
      assert.deepEqual(kalan, [], 'istasyonda hammadde kalmaz, eksi yok');
      const lotsuz = await o().vt.sorgu('SELECT b.miktar FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND p.refakat_partisi_id IS NULL', [z.mm]);
      assert.deepEqual(lotsuz, [], 'ürün lota bağlı partide');
    }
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
    assert.equal(await partiBakiyesi(x.ulParti), (Number(once) - 1).toFixed(3), 'yalnız sayım düşer; hurdanın payı -H\'dendi');
    const negatif = await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE parti_id = $1 AND miktar < 0', [x.ulParti]);
    assert.equal(negatif!.n, 0);
    assert.equal((await fireler(x.ulParti)).length, 1);
  });

  // 4742: birleşmeyecek kolda (hata son operasyonda) da karar üst emri stoktan önce kilitler. Karar stoğu beklerken üstün sayımı araya girer;
  // sıra ters olsaydı sayım emri tutup stoğu, karar stoğu tutup emri beklerdi.
  for (const k of ['hurda', 'kabul', 'rework'] as const) test(`4742 kilit sırası: kolda ${k} kararı stoğu beklerken üst emrin sayımı gelir; ikisi de yazılır, parça bir kez düşer`, async () => {
    const x = await koldaHatali();
    const once = Number(await partiBakiyesi(x.ulParti));
    let kararSonucu: Promise<unknown> | undefined;
    let sayim: ReturnType<typeof terminal> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE parti_id = $1 FOR UPDATE', [x.ulParti]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      kararSonucu = karar(x.h.kayit, k).then(() => 'yazıldı', String);
      await kilitteBekleyenler(o().sahip, pid, 1);
      sayim = terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: x.ul.id }).catch((h: unknown) => ({ durum: 0, mesaj: String(h), uyari: null }));
      await kilitteBekleyenler(o().sahip, pid, 2);
    });
    assert.deepEqual([await kararSonucu, (await sayim!).durum, (await sayim!).mesaj], ['yazıldı', 200, null]);
    assert.equal(Number(await partiBakiyesi(x.ulParti)), once - 1, 'yalnız sayım düşer; hatalının payı -H\'dendi');
  });

  // D7c2 (Risk D7c2 madde 8 koşul 1-4; Test D7c2 tablosu): rework kararında -W hatalı parçanın payıyla doğar.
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
    const x = await koldaHatali(2, '6');
    assert.equal(await partiBakiyesi(x.ulParti), '5.000');
    const r = await karar(x.h.kayit, 'rework');
    assert.match(r.uyari ?? '', /W1 kartı basılsın/);
    const w = await wLotu(x.eski.lotNo);
    assert.equal(w.emir, x.h.kol);
    const wParti = await lotPartisi(w.id, x.hm);
    assert.ok(wParti !== null, '-W partisi açıldı');
    assert.equal(await partiBakiyesi(x.ulParti), '5.000');
    assert.equal(await partiBakiyesi(wParti), '1.000', '-W bakiyesi kolun OP10 girdisi x hatalı adet');
    const yer = await o().vt.sorgu<{ k: number; s: number | null; q: string }>('SELECT konum_id AS k, statu_id AS s, kalite_durumu AS q FROM stok_bakiye WHERE parti_id = ANY($1::bigint[]) AND miktar > 0 ORDER BY parti_id', [[x.ulParti, wParti]]);
    assert.deepEqual(yer[0], yer[1], 'aynı yer, statü ve kalite');
    const tr = await o().vt.sorgu<{ m: string; emir: number }>("SELECT miktar::text AS m, uretim_emri_id AS emir FROM stok_hareketi WHERE tur = 'transfer' AND parti_id = $1 AND hedef_parti_id = $2", [x.ulParti, wParti]);
    assert.deepEqual(tr, [{ m: '1.000', emir: x.h.kol }], 'tek transfer');
    assert.deepEqual(await rezerveler(x.hm), [{ emir: x.e, m: '5.000' }, { emir: x.h.kol, m: '1.000' }], 'kolun payı bölmede kola geçti; -W kararı ayrılana dokunmaz, iki kez geçmez (4641 Risk D2 koşul 3)');
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: w.id })).mesaj, 'Bu malzeme kartı başka bir emrin; işin kartını okutun.', 'kol katılmadan ana emirde -W geçmez');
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
    // 4641: statüsüz rotada kolun OP10 kopyası ilk adımdır; hammadde parçayla taşınır, ana emrin OP20'sinde bir kez düşer.
    assert.equal(await partiBakiyesi(wParti), '1.000', 'kol bitince -W hammaddesi parçayla kalır');
    assert.equal(await partiBakiyesi(x.ulParti), '5.000', 'kol üst lottan düşmez');
    assert.equal((await o().vt.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [x.h.kol]))!.d, 'iptal', 'kol ana emre katıldı');
    assert.equal((await wLotu(x.eski.lotNo)).birlestigi, null, 'katılmada -W kendiliğinden birleşmez (madde 7 a)');
    const geri = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder', {
      malzemeId: x.hm, miktar: '1', statuId: null, kaynak: { istasyonId: b.id }, hedef: { istasyonId: x.a.id }, refakatPartisiId: w.id, kaynakKimligi: randomUUID(),
    });
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${geri.govde.teslim.id}/teslim-al`, { surum: geri.govde.teslim.surum, alinan: '1' })).durum, 200);
    await bitir(x.e, 8);
    await baslat(x.e, x.ul.id);
    const s = await terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: w.id });
    assert.equal(s.durum, 200, s.mesaj ?? '');
    assert.deepEqual([await partiBakiyesi(wParti), await partiBakiyesi(x.ulParti)], ['0.000', '5.000'], 'hatalı parçanın hammaddesi -W\'den bir kez düştü');
    assert.deepEqual(await rezerveler(x.hm), [{ emir: x.e, m: '5.000' }], 'kolun rezervesi katılmada üste geçer ve -W düşümüyle kapanır; kalan üst lotla aynı');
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
    const w = await wLotu(x.eski.lotNo);
    assert.equal(await partiBakiyesi(x.ulParti), '2.000', 'üst lot 4 - bölünen 1 - rework payı 1');
    assert.equal(await partiBakiyesi((await lotPartisi(w.id, x.hm))!), '1.000');
    const bolunen = (await o().vt.tek<{ id: number }>("SELECT id::int FROM stok_refakat_partisi WHERE kok_refakat_partisi_id = $1 AND ek ~ '^[A-Z]$' AND ek <> 'H' ORDER BY id DESC LIMIT 1", [x.eski.id]))!;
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
    // Hatalı girildiğinde lotun parçası bitmişti (hammadde yolda ya da eksik verilmiş): -H de stoksuzdur.
    const l = await istasyondaLot('6');
    await baslat(l.e, l.ul.id);
    assert.equal((await terminal(l.e, { tur: 'saglam', adet: 6, refakatPartisiId: l.ul.id })).durum, 200);
    const x = { ...l, eski: l.ul, h: await hataliAyir(l.e, l.ul.id, 1) };
    assert.deepEqual([await partiBakiyesi(x.ulParti), await lotPartisi(x.h.kLot.id, x.hm)], ['0.000', null]);
    const r = await karar(x.h.kayit, 'rework');
    assert.ok((r.uyari ?? '').includes(reworkPayiYok(`${x.eski.lotNo}-W1`, `${x.eski.lotNo}-A`)), r.uyari ?? '');
    const w = await wLotu(x.eski.lotNo);
    assert.equal(await lotPartisi(w.id, x.hm), null, '-W stoksuz, yarım transfer yok');
    const iz = await o().vt.sorgu<{ govde: { lot: string; ustLot: string } }>("SELECT govde FROM denetim_kaydi WHERE yol = '/stok/uretim-lotlari/rework-payi'");
    assert.ok(iz.some((i) => i.govde.lot === `${x.eski.lotNo}-W1` && i.govde.ustLot === `${x.eski.lotNo}-A`));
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
    const w = await wLotu(x.eski.lotNo);
    assert.equal(await partiBakiyesi(x.ulParti), '2.000');
    assert.equal(await partiBakiyesi((await lotPartisi(w.id, x.hm))!), '1.000');
    const negatif = await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE parti_id = $1 AND miktar < 0', [x.ulParti]);
    assert.equal(negatif!.n, 0);
  });
  // 4620 D8: Etiketler penceresinde lot kartları, lot kartını yeniden basma, Kalite listesinde lot numaraları (Risk D8 koşul 1-3, Test D8 tablosu).
  const yoneticiGirisi = async (): Promise<void> => {
    if (cerezler.has('yonetici')) return;
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set('yonetici', String(g.headers['set-cookie']).split(';')[0] ?? '');
  };
  type Etiketler = { etiketler: unknown[]; lotKartlari?: { id: number; lotNo: string; miktar: string; kisiAd: string | null }[] };
  const etiketler = async (istasyonId: number, emir: number): Promise<Etiketler> => {
    const c = await istek<Etiketler>('operator', 'GET', `/stok/teslim-kutusu/istasyon-etiketleri?istasyonId=${istasyonId}&uretimEmriId=${emir}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.ok(istasyonEtiketleriCevabi.safeParse(c.govde).success);
    return c.govde;
  };
  const lotNolari = (e: Etiketler) => (e.lotKartlari ?? []).map((l) => [l.lotNo, l.miktar]);
  const lotGuncelle = async (id: number, sql: string, p: unknown[] = []) => {
    await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi DISABLE TRIGGER USER');
    await o().sahip.sorgu(`UPDATE stok_refakat_partisi SET ${sql} WHERE id = $1`, [id, ...p]);
    await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi ENABLE TRIGGER USER');
  };
  const IPTAL = "durum = 'iptal', iptal_eden_kisi_id = acan_kisi_id, iptal_zamani = now()";
  const ACIK = "durum = 'acik', iptal_eden_kisi_id = NULL, iptal_zamani = NULL";

  test('D8 Etiketler: istasyonda stoğu olan açık lot kartları en yeni önce; stoksuz -K, başka emir ve istasyon, iptal ve birleşmiş lot yok; -W kolun emrinde', async () => {
    const x = await koldaHatali();
    await karar(x.h.kayit, 'rework');
    const ikinci = await istasyondaLot('5', x);
    const baska = await istasyondaLot('6');
    const e = await etiketler(x.a.id, x.e);
    assert.deepEqual(lotNolari(e), [[ikinci.ul.lotNo, '5.000'], [x.ul.lotNo, '2.000']], 'en yeni önce; miktar lotun istasyondaki son malzemesi (x: 2 mamul, 3 hammadde kalır); -K stoksuz, -W kolda, başka emir yok');
    assert.equal(e.lotKartlari![0]!.kisiAd, 'Deneme depo');
    assert.deepEqual(lotNolari(await etiketler(x.a.id, x.h.kol)), [[`${x.eski.lotNo}-W1`, '1.000']], 'rework lotu kolun emrinde görünür');
    assert.deepEqual(lotNolari(await etiketler(baska.a.id, x.e)), [], 'başka istasyonda bu emrin lotu yok');
    await lotGuncelle(ikinci.ul.id, IPTAL);
    assert.deepEqual(lotNolari(await etiketler(x.a.id, x.e)), [[x.ul.lotNo, '2.000']], 'iptal lot yok');
    await lotGuncelle(ikinci.ul.id, ACIK);
    await lotGuncelle(ikinci.ul.id, 'birlestigi_refakat_partisi_id = $2, birlesme_zamani = now()', [x.ul.id]);
    assert.deepEqual(lotNolari(await etiketler(x.a.id, x.e)), [[x.ul.lotNo, '2.000']], 'birleşmiş lot yok');
    // Hurda kararı: -H stoksuz ve kapalı doğar, listede yok.
    const y = await koldaHatali();
    await karar(y.h.kayit, 'hurda');
    assert.deepEqual(lotNolari(await etiketler(y.a.id, y.e)), [[y.ul.lotNo, '2.000']]);
    assert.deepEqual(lotNolari(await etiketler(y.a.id, y.h.kol)), []);
  });

  test('D8 Etiketler: lot akışında olmayan ve lotu olmayan emirde cevap bugünkü gibi (lotKartlari alanı yok)', async () => {
    const x = await istasyondaLot('6');
    const lotsuz = await emirAc(x.mm, x.hm, x.a.makine);
    const c = await etiketler(x.a.id, lotsuz);
    assert.equal('lotKartlari' in c, false);
    assert.deepEqual(c.etiketler, []);
    assert.equal((await etiketler(x.a.id, x.e)).lotKartlari?.length, 1, 'önce verinin geldiği görülür');
  });

  async function yenidenBas<T = unknown>(kim: string | null, id: number, kimlik = randomUUID(), govde: unknown = { neden: 'kayip', aciklama: 'ORN düştü' }): Promise<Cevap<T>> {
    const c = await app.inject({ method: 'POST', url: `/api/stok/uretim-lotlari/${id}/yeniden-bas`, headers: { cookie: kim === null ? '' : cerezler.get(kim) ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik }, payload: govde as object });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const yenidenBasIzleri = async (id: number) => (await o().vt.sorgu<{ govde: { neden: string; aciklama: string } }>(
    "SELECT govde FROM denetim_kaydi WHERE yol = '/stok/uretim-lotlari/:id/yeniden-bas' AND parametre->>'id' = $1 ORDER BY id", [String(id)]));

  test('D8 yeniden bas: açık lotun kartı aynı lot kimliğiyle, GET kart ile aynı; iz tam gövdeyle; aynı istek kimliği ilk cevabı verir (Risk D8 koşul 2)', async () => {
    const x = await istasyondaLot('6');
    const kimlik = randomUUID();
    const c = await yenidenBas<{ lotNo: string | null; id: number }>('operator', x.ul.id, kimlik);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.ok(refakatPartisiKartiCevabi.safeParse(c.govde).success);
    const kart = await istek('depo', 'GET', `/stok/refakat-partileri/${x.ul.id}/kart`);
    assert.equal(kart.durum, 200);
    assert.deepEqual(c.govde, kart.govde, 'kart verisi GET kart ile aynı, aynı lot kimliği');
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE uretim_emri_id = $1', [x.e]))!.n, 1, 'yeni lot açılmaz');
    assert.deepEqual((await yenidenBasIzleri(x.ul.id)).map((i) => [i.govde.neden, i.govde.aciklama]), [['kayip', 'ORN düştü']]);
    const tekrar = await yenidenBas('operator', x.ul.id, kimlik);
    assert.deepEqual([tekrar.durum, tekrar.govde], [200, c.govde]);
    assert.equal((await yenidenBasIzleri(x.ul.id)).length, 1, 'tekrar iz yazmaz');
    // Stoksuz doğan -W (üst lotta pay yok) açık lottur: kartı basılır (VARSAYIM, Bütün yollar a).
    const y = await koldaHatali();
    assert.equal((await terminal(y.e, { tur: 'saglam', adet: 4, refakatPartisiId: y.ul.id })).durum, 200);
    await karar(y.h.kayit, 'rework');
    const w = await wLotu(y.eski.lotNo);
    assert.equal((await yenidenBas('operator', w.id)).durum, 200);
    assert.deepEqual(lotNolari(await etiketler(y.a.id, y.e)), [[y.ul.lotNo, '6.000']], 'hammaddesi biten lot işlenmiş parçasıyla (6 mamul) görünür');
  });

  test('D8 yeniden bas: birleşmiş 409 birleştiği lot no ile, iptal 409, numarasız refakat ve bilinmeyen 404, geçersiz neden 400; iz yok', async () => {
    const x = await istasyondaLot('6');
    const ikinci = await istasyondaLot('5', x);
    await lotGuncelle(ikinci.ul.id, 'birlestigi_refakat_partisi_id = $2, birlesme_zamani = now()', [x.ul.id]);
    const b = await yenidenBas<Hata>('operator', ikinci.ul.id);
    assert.equal(b.durum, 409);
    assert.ok(b.govde.mesaj.includes(x.ul.lotNo), b.govde.mesaj);
    await lotGuncelle(ikinci.ul.id, 'birlestigi_refakat_partisi_id = NULL, birlesme_zamani = NULL');
    await lotGuncelle(ikinci.ul.id, IPTAL);
    const ip = await yenidenBas<Hata>('operator', ikinci.ul.id);
    assert.equal(ip.durum, 409);
    assert.match(ip.govde.mesaj, /iptal/);
    const numarasiz = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id, adet)
       SELECT uretim_emri_id, (SELECT max(sira) + 1 FROM stok_refakat_partisi WHERE uretim_emri_id = $2), malzeme_id, parti_id, acan_kisi_id, 1
         FROM stok_refakat_partisi WHERE id = $1 RETURNING id`, [x.ul.id, x.e]))!.id;
    assert.equal((await yenidenBas('operator', numarasiz)).durum, 404);
    assert.equal((await yenidenBas('operator', 99999999)).durum, 404);
    assert.equal((await yenidenBas('operator', x.ul.id, randomUUID(), { neden: 'baska' })).durum, 400);
    for (const id of [ikinci.ul.id, numarasiz, x.ul.id]) assert.equal((await yenidenBasIzleri(id)).length, 0);
  });

  test('D8 yeniden bas yetkisi: stok.istek olmayan 403, oturumsuz 401, stok.istek olan 200 (Risk D8 koşul 2)', async () => {
    const x = await istasyondaLot('6');
    const rol = (await o().vt.tek<{ kod: string }>(
      `SELECT kod FROM rol r WHERE kod <> 'yonetici' AND NOT EXISTS (SELECT 1 FROM rol_islemi ri WHERE ri.rol_id = r.id AND ri.islem = 'stok.istek') ORDER BY kod LIMIT 1`))!.kod;
    if (!cerezler.has(rol)) await kisiEkle(rol);
    assert.equal((await yenidenBas(rol, x.ul.id)).durum, 403, rol);
    assert.equal((await yenidenBas(null, x.ul.id)).durum, 401);
    assert.equal((await yenidenBas('operator', x.ul.id)).durum, 200);
  });

  type HataliListe = { kayitlar: { id: number; lot?: { karantina: string | null; dogan: string | null } }[] };
  const kaliteLotu = async (kayit: number, emir: number) => {
    await yoneticiGirisi();
    const c = await istek<HataliListe>('yonetici', 'GET', `/hatali-parcalar?emirId=${emir}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.ok(hataliListeCevabi.safeParse(c.govde).success);
    const lot = c.govde.kayitlar.find((k) => k.id === kayit)?.lot;
    return lot && { karantina: lot.karantina, dogan: lot.dogan };
  };

  test('D8 Kalite listesi: -H lot no, reworkten sonra doğan -W; ikinci karar reddinde tek kalır; bağ yoksa iki alan null (Risk D8 koşul 3)', async () => {
    const x = await koldaHatali();
    const K = `${x.eski.lotNo}-H`;
    assert.deepEqual(await kaliteLotu(x.h.kayit, x.e), { karantina: K, dogan: null });
    await karar(x.h.kayit, 'rework');
    assert.deepEqual(await kaliteLotu(x.h.kayit, x.e), { karantina: K, dogan: `${x.eski.lotNo}-W1` });
    await assert.rejects(karar(x.h.kayit, 'hurda'));
    assert.deepEqual(await kaliteLotu(x.h.kayit, x.e), { karantina: K, dogan: `${x.eski.lotNo}-W1` }, 'ikinci karar reddi doğan alanını değiştirmez');
    const y = await koldaHatali();
    await karar(y.h.kayit, 'hurda');
    assert.deepEqual(await kaliteLotu(y.h.kayit, y.e), { karantina: `${y.eski.lotNo}-H`, dogan: null }, 'hurdada -H kendisi hurda lotudur');
    hataliLotlariCozucusuKaydet(null);
    try {
      assert.deepEqual(await kaliteLotu(y.h.kayit, y.e), { karantina: null, dogan: null }, 'bağ yoksa uydurma yok');
    } finally {
      hataliLotlariCozucusuKaydet(hataliKayitLotlari);
    }
    assert.deepEqual(await kaliteLotu(y.h.kayit, y.e), { karantina: `${y.eski.lotNo}-H`, dogan: null }, 'bağ geri gelince dolu');
  });

  test('4694 inceleme formu: hatalının ayrıldığı lot ve kalan sağlamların bugünkü lotu ile adedi; ikinci hatalıda zincir izlenir; lotsuz kayıtta null', async () => {
    const x = await koldaHatali();
    const oku = (kayit: number) => o().vt.tx(async (db) => ({ kaynak: (await hataliKayitLotlari(db, [kayit])).get(kayit)?.kaynak, saglam: await hataliSaglamLotu(db, kayit) }));
    const ilk = await oku(x.h.kayit);
    assert.equal(ilk.kaynak, x.eski.lotNo);
    assert.equal(ilk.saglam?.lotNo, `${x.eski.lotNo}-A`);
    const dogum = (await o().vt.tek<{ adet: number; hatali: number }>(
      'SELECT u.adet, k.adet AS hatali FROM stok_refakat_partisi k JOIN stok_uretim_lotu_soyu s ON s.alt_refakat_partisi_id = k.id JOIN stok_refakat_partisi u ON u.id = s.ust_refakat_partisi_id WHERE k.hatali_kaydi_id = $1',
      [x.h.kayit]))!;
    assert.equal(ilk.saglam?.adet, dogum.adet - dogum.hatali, 'hatalı düşülmüş adet');
    const soy = await o().vt.tek<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE lot_no = $1', [ilk.saglam!.lotNo]);
    const cocuk = await o().vt.tx(async (db) => {
      const { id } = (await db.tek<{ id: number }>(
        `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id, adet, lot_no, kok_refakat_partisi_id, ek)
         SELECT uretim_emri_id, (SELECT max(sira) + 1 FROM stok_refakat_partisi WHERE uretim_emri_id = u.uretim_emri_id), malzeme_id, parti_id, acan_kisi_id, adet, $2, kok_refakat_partisi_id, 'B'
           FROM stok_refakat_partisi u WHERE id = $1 RETURNING id`, [soy!.id, `${x.eski.lotNo}-B`]))!;
      await db.sorgu("INSERT INTO stok_uretim_lotu_soyu (ust_refakat_partisi_id, alt_refakat_partisi_id, tur, miktar, kisi_id) SELECT $1, $2, 'birlesme', 1, acan_kisi_id FROM stok_refakat_partisi WHERE id = $1", [soy!.id, id]);
      return id;
    });
    assert.ok(cocuk > 0);
    assert.equal((await oku(x.h.kayit)).saglam?.lotNo, `${x.eski.lotNo}-B`, 'numara yine değişince bugünkü lot');
    assert.deepEqual(await oku(2147483647), { kaynak: undefined, saglam: null });
  });

  test('D8 Kalite listesi: lotsuz (eski akış) kaydında iki alan null; lot numarası ve parçanın yeri kayıt sayısıyla artmayan sorguyla gelir', async () => {
    // Lot akışına girmemiş emir (bugünkü yol): kartsız başlar, hatalı kaydı -K'sız açılır.
    const x = await istasyondaLot('6');
    const eski = await emirAc(x.mm, x.hm, x.a.makine);
    const k = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
    await o().vt.tx((db) => emirBaslat(db, k, eski));
    const h = await istek<{ kayitId: number; karantinaLotu: unknown }>('operator', 'POST', `/uretim-emirleri/${eski}/hatali`, { hurdaNedeniKodu: 'ULK-HN', adet: 1 });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    assert.equal(h.govde.karantinaLotu, null);
    assert.deepEqual(await kaliteLotu(h.govde.kayitId, eski), { karantina: null, dogan: null });
    const say = async (): Promise<{ kayit: number; lot: number }> => {
      let lot = 0;
      const r = await o().vt.tx(async (db) => {
        const sayan = new Proxy(db, { get: (h, ad, al) => {
          const d = Reflect.get(h, ad, al) as unknown;
          if ((ad === 'sorgu' || ad === 'tek') && typeof d === 'function') return (sql: string, p?: unknown[]) => { if (sql.includes('stok_refakat_partisi') && sql.includes('hatali_kaydi_id = ANY')) lot += 1; return (d as (s: string, p?: unknown[]) => unknown).call(h, sql, p); };
          return typeof d === 'function' ? (d as (...a: unknown[]) => unknown).bind(h) : d;
        } });
        return hataliKayitlari(sayan, { acik: false, emirId: null });
      });
      return { kayit: r.length, lot };
    };
    await koldaHatali();
    const once = await say();
    assert.ok(once.kayit >= 3, String(once.kayit));
    await koldaHatali();
    const sonra = await say();
    assert.ok(sonra.kayit > once.kayit);
    assert.deepEqual([once.lot, sonra.lot], [3, 3], 'numara, yer ve sonraki yer için birer toplu sorgu');
  });
  // 4620 D7c2b: -W ana lota katılır (D6 birleştirme; Risk D7c2b koşul 1-2, Test D7c2b tablosu). Kolun katılması burada doğrudan yazılır:
  // statüsüz rotada kol bitince -W'nin hammaddesi biter (stoksuz lot birleşmez, T9); katılmanın stok yansıması gerçek yoldan (emirBirlestiYansit).
  const kolKatildi = async (kol: number, ana: number): Promise<void> => {
    await o().sahip.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [kol, ana]);
    await o().sahip.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    await o().vt.tx((db) => emirBirlestiYansit(db, { uretimEmriId: kol, hedefEmirId: ana, kisiId: kisiler.get('yonetici')! }));
  };
  const birlestir = (idler: number[]) => istek<{ yeni: { id: number; lotNo: string }; birlesenler: string[] } & Hata>('depo', 'POST', '/stok/uretim-lotlari/birlestir', { lotIdler: idler });
  const lotKaydi = async (id: number) => (await o().vt.tek<{ emir: number; birlestigi: number | null }>(
    'SELECT uretim_emri_id AS emir, birlestigi_refakat_partisi_id AS birlestigi FROM stok_refakat_partisi WHERE id = $1', [id]))!;

  test('D7c2b ana lota kat: katılmış kolun -W\'si aynı son adımdaki ana lotla birleşir; yeni harf ana emirde, soy iki birleşme, miktar ve rezerve korunur', async () => {
    const x = await koldaHatali(2, '6');
    await karar(x.h.kayit, 'rework');
    const w = await wLotu(x.eski.lotNo);
    assert.deepEqual(await rezerveler(x.hm), [{ emir: x.e, m: '5.000' }, { emir: x.h.kol, m: '1.000' }]);
    assert.match((await birlestir([x.ul.id, w.id])).govde.mesaj, /başka emrin lotu/, 'kol katılmadan -W ana lota katılmaz');
    await kolKatildi(x.h.kol, x.e);
    assert.deepEqual(await rezerveler(x.hm), [{ emir: x.e, m: '6.000' }], 'kolun rezervesi katılmada ana emre döner (Risk koşul 2)');
    const ilk = await birlestir([x.ul.id, w.id]);
    assert.deepEqual([ilk.durum, ilk.govde.mesaj], [409, reworkAyriSurer(10)], '-W adımı yeniden yapmadan katılmaz (son adımı üstünden devralınmaz)');
    const s = await terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: w.id });
    assert.equal(s.durum, 200, s.mesaj ?? '');
    const k = await birlestir([x.ul.id, x.h.kLot.id]);
    assert.equal(k.durum, 400);
    assert.match(k.govde.mesaj, new RegExp(x.h.kLot.lotNo), '-H birleşmez');
    const on = await istek<{ engel: string | null; sonrakiNo: string | null; miktar: string }>('depo', 'GET', `/stok/uretim-lotlari/birlestirme?idler=${w.id},${x.ul.id}`);
    assert.deepEqual([on.durum, on.govde.engel, on.govde.sonrakiNo, on.govde.miktar], [200, null, `${x.eski.lotNo}-B`, '6']);
    const once = { ul: await partiBakiyesi(x.ulParti), w: await partiBakiyesi((await lotPartisi(w.id, x.hm))!) };
    assert.deepEqual(once, { ul: '5.000', w: '1.000' });
    const b = await birlestir([w.id, x.ul.id]);
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    assert.equal(b.govde.yeni.lotNo, `${x.eski.lotNo}-B`, 'yeni harf ana lotun kökünden');
    assert.deepEqual(await lotKaydi(b.govde.yeni.id), { emir: x.e, birlestigi: null }, 'yeni lot ana emirde');
    assert.equal(await partiBakiyesi((await lotPartisi(b.govde.yeni.id, x.hm))!), '6.000', 'miktar korunur');
    assert.deepEqual([await partiBakiyesi(x.ulParti), await partiBakiyesi((await lotPartisi(w.id, x.hm))!)], ['0.000', '0.000']);
    assert.deepEqual((await lotKaydi(w.id)).birlestigi, b.govde.yeni.id);
    const soy = await o().vt.sorgu<{ ust: number }>("SELECT ust_refakat_partisi_id::int AS ust FROM stok_uretim_lotu_soyu WHERE alt_refakat_partisi_id = $1 AND tur = 'birlesme' ORDER BY ust", [b.govde.yeni.id]);
    assert.deepEqual(soy.map((r) => r.ust), [x.ul.id, w.id].sort((p, q) => p - q));
    assert.deepEqual(await rezerveler(x.hm), [{ emir: x.e, m: '6.000' }], 'kol rezervesi 0, ana toplam korunur');
  });

  // 4694 D2: lot kartı lotta kalan adedi yazar; ayrılan ya da dönen parçadan sonra kart yeniden basılacaklara düşer.
  const kartAdedi = async (id: number): Promise<number | null | undefined> => (await o().vt.tx((db) => refakatPartisi(db, id)))?.adet;
  const dogumAdedi = async (id: number): Promise<number> => (await o().vt.tek<{ adet: number }>('SELECT adet FROM stok_refakat_partisi WHERE id = $1', [id]))!.adet;
  const basilacaklar = async (id: number, baslangic: string) => (await o().vt.tx((db) => etiketRefakatVerilisleri(db, baslangic))).filter((x) => x.refakatPartisiId === id);
  const basimOlayi = async (id: number): Promise<number> => {
    const v = await basilacaklar(id, '2026-01-01T00:00:00Z');
    assert.equal(v.length, 1, 'lot basılacaklarda tek satır');
    return Date.parse(v[0]!.verilis);
  };

  test('4694 kart adedi: hatalı ayrılınca düşer; hurda ve rework kararında düşük kalır, kabul, şartlı kabul ve iptalde doğum adedine döner', async () => {
    for (const [k, fark] of [['hurda', 1], ['rework', 1], ['red', 1], ['kabul', 0], ['sartli_kabul', 0]] as const) {
      const x = await koldaHatali();
      const dogum = await dogumAdedi(x.ul.id);
      assert.equal(await kartAdedi(x.ul.id), dogum - 1, `${k}: karar beklerken`);
      assert.equal(await kartAdedi(x.h.kLot.id), 1, `${k}: -K kendi adedi`);
      const ayrilma = await basimOlayi(x.ul.id);
      await karar(x.h.kayit, k);
      assert.equal(await kartAdedi(x.ul.id), dogum - fark, k);
      const sonra = await basimOlayi(x.ul.id);
      if (fark === 0) assert.ok(sonra > ayrilma, `${k}: adet değişti, kart yeniden basılır`);
      else assert.equal(sonra, ayrilma, `${k}: ana lotun adedi değişmedi, ikinci kez basılmaz`);
    }
    const y = await koldaHatali();
    const ayrilma = await basimOlayi(y.ul.id);
    await lotGuncelle(y.h.kLot.id, IPTAL);
    assert.equal(await kartAdedi(y.ul.id), await dogumAdedi(y.ul.id), 'iptal edilen -K ana lota döner');
    assert.ok(await basimOlayi(y.ul.id) > ayrilma, 'iptalde de adet değişti, kart yeniden basılır');
  });

  test('4694 kart adedi: bölünen lot kalanı yazar, yeni kart giden adedi; geri birleştirilince doğum adedine döner; stok hareketi yazılmaz', async () => {
    const x = await istasyondaLot('6');
    const dogum = await dogumAdedi(x.ul.id);
    const once = await basimOlayi(x.ul.id);
    // Lotun doğumundan sonra, bölmeden önce açılan pencere: kart bölmeye kadar basılacaklarda yok, bölmeyle düşer.
    const pencere = (await o().vt.tek<{ z: string }>("SELECT to_json(clock_timestamp()) #>> '{}' AS z"))!.z;
    assert.equal((await basilacaklar(x.ul.id, pencere)).length, 0);
    const b = await istek<{ yeni: { id: number } } & Hata>('depo', 'POST', `/stok/uretim-lotlari/${x.ul.id}/bol`, { miktar: '2', malzemeId: x.hm });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    assert.deepEqual([await kartAdedi(x.ul.id), await kartAdedi(b.govde.yeni.id), await dogumAdedi(x.ul.id)], [dogum - 2, 2, dogum]);
    assert.ok(await basimOlayi(x.ul.id) > once, 'üst lotun eski kartı eskidi');
    assert.deepEqual([(await basilacaklar(x.ul.id, pencere)).length, (await basilacaklar(b.govde.yeni.id, pencere)).length], [1, 1], 'pencereden önce doğmuş lotun kartı da düşer');
    const hareket = async () => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi'))!.n;
    const n = await hareket();
    await kartAdedi(x.ul.id);
    await basimOlayi(x.ul.id);
    assert.equal(await hareket(), n);
    const c = await birlestir([x.ul.id, b.govde.yeni.id]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await kartAdedi(c.govde.yeni.id), dogum, 'böl ve birleştir adedi büyütmez');
  });

  test('4694 kart adedi: bölmede doğan lotun kartı iptal edilemez, emir iptalinde de açık kalır; üst lotun kalanı büyümez', async () => {
    const x = await istasyondaLot('6');
    const b = await istek<{ yeni: { id: number } } & Hata>('depo', 'POST', `/stok/uretim-lotlari/${x.ul.id}/bol`, { miktar: '2', malzemeId: x.hm });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const kart = async () => (await o().vt.tek<{ durum: string; surum: number }>('SELECT durum, surum FROM stok_refakat_partisi WHERE id = $1', [b.govde.yeni.id]))!;
    const once = { kart: await kart(), adet: await kartAdedi(x.ul.id) };
    const r = await istek<Hata>('depo', 'POST', `/stok/refakat-partileri/${b.govde.yeni.id}/iptal-et`, { surum: once.kart.surum });
    assert.equal(r.durum, 409, JSON.stringify(r.govde));
    await o().vt.tx((db) => emirIptalYansit(db, { uretimEmriId: x.e, kisiId: kisiler.get('yonetici')! }));
    assert.deepEqual({ kart: await kart(), adet: await kartAdedi(x.ul.id) }, once);
    assert.equal(once.kart.durum, 'acik');
  });

  test('4694 kart adedi: ayrılanın adedi bilinmiyorsa kart adedi boş; ayrılan doğum adedini aşarsa sıfır, eksi yazılmaz', async () => {
    const x = await istasyondaLot('6');
    const b = await istek<{ yeni: { id: number } } & Hata>('depo', 'POST', `/stok/uretim-lotlari/${x.ul.id}/bol`, { miktar: '2', malzemeId: x.hm });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    for (const [ayrilan, beklenen] of [[null, null], [await dogumAdedi(x.ul.id) + 1, 0]] as const) {
      await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi DISABLE TRIGGER USER');
      await o().sahip.sorgu('UPDATE stok_refakat_partisi SET adet = $2 WHERE id = $1', [b.govde.yeni.id, ayrilan]);
      await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi ENABLE TRIGGER USER');
      assert.equal(await kartAdedi(x.ul.id), beklenen);
    }
  });

  test('D7c2b ana lot ilerlediyse 409 ve yazma yok; -W ayrı sürer', async () => {
    const x = await koldaHatali(3);
    await karar(x.h.kayit, 'rework');
    const w = await wLotu(x.eski.lotNo);
    await kolKatildi(x.h.kol, x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: w.id })).durum, 200);
    await bitir(x.e, 7);
    await baslat(x.e, x.ul.id);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: x.ul.id })).durum, 200);
    const lotSayisi = async () => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE kok_refakat_partisi_id = $1', [x.eski.id]))!.n;
    const n = await lotSayisi();
    const b = await birlestir([x.ul.id, w.id]);
    assert.equal(b.durum, 409, JSON.stringify(b.govde));
    assert.equal(b.govde.mesaj, reworkAyriSurer(20), '-W OP10\'da, ana lot OP20\'de');
    assert.equal(await lotSayisi(), n, 'yeni lot açılmaz');
    assert.deepEqual([(await lotKaydi(x.ul.id)).birlestigi, (await lotKaydi(w.id)).birlestigi], [null, null]);
  });

  test('D7c2b -W kartıyla hurda: kökün sayacıyla -H02, hurda lotu odur; hammadde -W partisinden (madde 7)', async () => {
    const x = await koldaHatali();
    await karar(x.h.kayit, 'rework');
    const w = await wLotu(x.eski.lotNo);
    const wParti = (await lotPartisi(w.id, x.hm))!;
    const b = await kolaIstasyon(x.h.kol);
    const g = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder', {
      malzemeId: x.hm, miktar: '1', statuId: null, kaynak: { istasyonId: x.a.id }, hedef: { istasyonId: b.id }, refakatPartisiId: w.id, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '1' })).durum, 200);
    await baslat(x.h.kol, w.id);
    const ulOnce = await partiBakiyesi(x.ulParti);
    const h = await hataliAyir(x.h.kol, w.id, 1);
    assert.equal(h.kLot.lotNo, `${x.eski.lotNo}-H02`, 'kökün H sayacı');
    await karar(h.kayit, 'hurda');
    const soy = await o().vt.sorgu<{ ust: number; tur: string }>('SELECT ust_refakat_partisi_id::int AS ust, tur FROM stok_uretim_lotu_soyu WHERE alt_refakat_partisi_id IN (SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND id <> $2) ORDER BY id', [x.h.kol, w.id]);
    assert.deepEqual(soy, [{ ust: w.id, tur: 'karantina' }], 'soy -W -> -H02; -W numarasını korur, hurda ikinci lot doğurmaz');
    assert.equal(await partiBakiyesi(wParti), '0.000', 'hammadde -W partisinden düşer');
    assert.equal(await partiBakiyesi(x.ulParti), ulOnce, 'ana lot değişmez');
  });

  // Risk koşul 1: son adım kilit altında yeniden okunur. Birleşme önce biterse eski kartla yazılan sayım birleşmiş lotundur, ikisi de geçer;
  // sayım önce biterse birleşme geçmez. Eşzamanlı istekte hangisinin önce biteceği belli değildir, sonuç ikisinden biridir.
  for (const sira of ['önce birleşme', 'önce sayım', 'eşzamanlı'] as const) test(`D7c2b birleştirme ve ana lotun sonraki adım sayımı, ${sira}: sayım ve hammadde geçerli lottadır`, async () => {
    const x = await koldaHatali(3);
    await karar(x.h.kayit, 'rework');
    const w = await wLotu(x.eski.lotNo);
    await kolKatildi(x.h.kol, x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: w.id })).durum, 200);
    await bitir(x.e, 7);
    await baslat(x.e, x.ul.id);
    const sonSayim = async () => (await o().vt.tek<{ id: number; lot: number; op: number }>(
      'SELECT s.id::int AS id, s.refakat_partisi_id::int AS lot, i.op_no AS op FROM uretim_sayimi s JOIN uretim_emirleri_is_emri i ON i.id = s.is_emri_id WHERE s.emir_id = $1 ORDER BY s.id DESC LIMIT 1', [x.e]))!;
    const once = await sonSayim();
    const say = () => terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: x.ul.id });
    const birles = () => birlestir([x.ul.id, w.id]);
    let [b, s]: [Awaited<ReturnType<typeof birles>> | null, Awaited<ReturnType<typeof say>> | null] = [null, null];
    if (sira === 'eşzamanlı') [b, s] = await Promise.all([birles(), say()]);
    else if (sira === 'önce birleşme') { b = await birles(); s = await say(); } else { s = await say(); b = await birles(); }
    assert.equal(s!.durum, 200, s!.mesaj ?? '');
    if (sira !== 'eşzamanlı') assert.equal(b!.durum, sira === 'önce birleşme' ? 200 : 409, JSON.stringify(b!.govde));
    const hammadde = await o().vt.sorgu<{ lot: number; m: string }>(
      `SELECT r.id::int AS lot, sum(b.miktar)::numeric(18,3)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
        WHERE p.malzeme_id = $1 AND (r.id = $2 OR r.kok_refakat_partisi_id = $2) GROUP BY r.id HAVING sum(b.miktar) <> 0 ORDER BY r.id`, [x.hm, x.eski.id]);
    const { id, ...sayim } = await sonSayim();
    assert.ok(id > once.id, 'sayım yazıldı');
    const birlestigi = [(await lotKaydi(x.ul.id)).birlestigi, (await lotKaydi(w.id)).birlestigi];
    if (b!.durum === 200) {
      const yeni = b!.govde.yeni.id;
      assert.deepEqual([birlestigi, sayim, hammadde], [[yeni, yeni], { lot: yeni, op: 20 }, [{ lot: yeni, m: '6.000' }]], 'eski kartla yazılan sayım birleşmiş lotundur');
    } else {
      assert.deepEqual([b!.durum, b!.govde.mesaj], [409, reworkAyriSurer(20)], 'OP20\'ye geçen ana lot OP10\'daki -W ile birleşmez');
      assert.deepEqual([birlestigi, sayim, hammadde], [[null, null], { lot: x.ul.id, op: 20 }, [{ lot: x.ul.id, m: '5.000' }, { lot: w.id, m: '1.000' }]]);
    }
  });

  // ---- 4694 b (Risk D7 K1-K4): hatalı ayrılınca kalan sağlamların numarası değişir -------------------------------------------------
  const hataliYaz = async (e: number, ul: number, adet: number) => {
    const c = await istek<{ kayitId: number; uyari: string | null; karantinaLotu: { id: number; lotNo: string } | null; saglamLotu: { id: number; lotNo: string } | null } & Hata>(
      'operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'ULK-HN', adet, refakatPartisiId: ul });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const kokunLotlari = async (kokId: number) => (await o().vt.sorgu<{ lot: string; durum: string; birlesti: boolean }>(
    `SELECT lot_no AS lot, durum, birlestigi_refakat_partisi_id IS NOT NULL AS birlesti FROM stok_refakat_partisi
      WHERE id = $1 OR kok_refakat_partisi_id = $1 ORDER BY id`, [kokId])).map((r) => `${r.lot.split('-').slice(2).join('-')}:${r.birlesti ? 'kapandi' : r.durum}`);
  const lotKimligi = async (lotNo: string): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE lot_no = $1', [lotNo]))!.id;
  const lotSatirlari = async (lotId: number) => (await o().vt.sorgu<{ malzeme: number; yer: number; statu: number | null; kalite: string; m: string }>(
    `SELECT b.malzeme_id AS malzeme, b.konum_id AS yer, b.statu_id AS statu, b.kalite_durumu AS kalite, b.miktar::text AS m
       FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.refakat_partisi_id = $1 AND b.miktar <> 0 ORDER BY 1, 2, 3, 4`, [lotId]));
  const defterFarki = (malzemeId: number) => o().vt.sorgu(`SELECT * FROM (${DEFTER_FARKI_SECIMI}) f WHERE f.malzeme_id = $1`, [malzemeId]);
  const numaraIzi = async (lotNo: string) => (await o().vt.sorgu<{ neden: string }>(
    "SELECT govde ->> 'neden' AS neden FROM denetim_kaydi WHERE yol = '/stok/uretim-lotlari/numara' AND govde ->> 'lot' = $1 ORDER BY id", [lotNo])).map((r) => r.neden);

  test('4694 b: her satır yer, statü ve kalitesiyle yeni numaraya taşınır; rezerve ve toplam aynı, sepetteki satır yeni partiye geçer (Risk D7 K1)', async () => {
    const x = await istasyondaLot('6');
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 5)', [x.hm, x.e]);
    await baslat(x.e, x.ul.id);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 2, refakatPartisiId: x.ul.id })).durum, 200);
    // Lotun bir parçası kalite bekler: aynı yerde ikinci satır.
    await o().sahip.sorgu("UPDATE stok_bakiye SET miktar = miktar - 1 WHERE parti_id = $1 AND miktar > 1", [x.ulParti]);
    await o().sahip.sorgu(`INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris)
      SELECT malzeme_id, konum_id, parti_id, statu_id, 'karar_bekliyor', 1, ilk_giris FROM stok_bakiye WHERE parti_id = $1 AND miktar > 0 LIMIT 1`, [x.ulParti]);
    await o().sahip.sorgu(`INSERT INTO stok_sepet_satiri (kisi_id, malzeme_id, kaynak_konum_id, parti_id, refakat_partisi_id, miktar)
      SELECT $3, malzeme_id, konum_id, parti_id, $2, 1 FROM stok_bakiye WHERE parti_id = $1 AND kalite_durumu = 'serbest' AND miktar > 0`, [x.ulParti, x.ul.id, kisiler.get('depo')]);
    const once = { satirlar: await lotSatirlari(x.ul.id), rezerve: (await rezerveler(x.hm)).reduce((t, r) => t + Number(r.m), 0) };
    assert.ok(once.satirlar.length >= 2, JSON.stringify(once.satirlar));
    const h = await hataliYaz(x.e, x.ul.id, 1);
    assert.match(h.uyari ?? '', new RegExp(`lotu artık ${x.ul.lotNo}-A; ${x.ul.lotNo} kartı kapandı`));
    const a = await lotKimligi(`${x.ul.lotNo}-A`);
    assert.deepEqual(h.saglamLotu, { id: a, lotNo: `${x.ul.lotNo}-A` }, 'terminal yeni kartı bu cevaptan basar');
    assert.deepEqual(await lotSatirlari(a), once.satirlar.map((s) => (s.kalite === 'serbest' && s.malzeme === x.hm ? { ...s, m: (Number(s.m) - 1).toFixed(3) } : s)), 'hatalının payı dışında bütün satırlar aynen');
    assert.deepEqual((await lotSatirlari(h.karantinaLotu!.id)).map((s) => [s.malzeme, s.kalite, s.m]), [[x.hm, 'karar_bekliyor', '1.000']]);
    assert.deepEqual(await lotSatirlari(x.ul.id), []);
    assert.equal((await rezerveler(x.hm)).reduce((t, r) => t + Number(r.m), 0), once.rezerve, 'emre ayrılan toplam değişmez');
    assert.deepEqual(await o().vt.tek('SELECT parti_id::int AS parti, refakat_partisi_id AS kart FROM stok_sepet_satiri WHERE malzeme_id = $1', [x.hm]),
      { parti: await lotPartisi(a, x.hm), kart: a });
    assert.deepEqual(await kokunLotlari(x.ul.id), [':kapandi', 'H:acik', 'A:acik']);
  });

  test('4694: istasyonda iki lot varken terminal lotu sorar: 409 ve adaylar, kayıt yazılmaz; seçilen lotla ayrılır, soramayan gönderende lotsuz yazılır', async () => {
    const x = await istasyondaLot('6');
    const y = await istasyondaLot('4', x);
    await baslat(x.e, x.ul.id);
    const yolla = (ek: object) => istek<{ karantinaLotu: { lotNo: string } | null; ayrinti?: HataliLotSecimi } & Hata>(
      'operator', 'POST', `/uretim-emirleri/${x.e}/hatali`, { hurdaNedeniKodu: 'ULK-HN', adet: 1, ...ek });
    const kayitSayisi = async () => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [x.e]))!.n;
    const r = await yolla({ lotSorulur: true });
    assert.equal(r.durum, 409, JSON.stringify(r.govde));
    assert.equal(r.govde.ayrinti?.neden, 'lot-secilmeli');
    assert.deepEqual(r.govde.ayrinti?.lotlar.map((l) => l.lotNo), [x.ul.lotNo, y.ul.lotNo]);
    assert.equal(await kayitSayisi(), 0, 'lot seçilmeden kayıt yazılmaz');
    const secili = await yolla({ refakatPartisiId: y.ul.id });
    assert.equal(secili.durum, 200, JSON.stringify(secili.govde));
    assert.equal(secili.govde.karantinaLotu?.lotNo, `${y.ul.lotNo}-H`);
    const lotsuz = await yolla({});
    assert.equal(lotsuz.durum, 200, JSON.stringify(lotsuz.govde));
    assert.equal(lotsuz.govde.karantinaLotu, null);
  });

  test('4988: önce lot, sonra sayılmayanın nedeni sorulur; ikisi de cevaplanınca tek kayıt yazılır', async () => {
    const x = await istasyondaLot('6', undefined, 2);
    const y = await istasyondaLot('4', x);
    const ikinciMakine = (await o().sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('KMK4988', 'Tezgah', $1) RETURNING id", [x.a.id]))!.id;
    // OP 20, OP 10 sürerken aynı istasyonun öteki makinesinde çalışır.
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1, makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 20", [x.e, ikinciMakine]);
    await baslat(x.e, x.ul.id);
    for (const lot of [x, y]) assert.equal((await terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: lot.ul.id })).durum, 200);
    const isEmriId = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [x.e]))!.id;
    await o().vt.tx(async (db) => emirBaslat(db, (await kullaniciYukle(db, kisiler.get('operator')!))!, x.e, undefined, undefined, isEmriId, { refakatPartisiId: x.ul.id, gerekce: null }));
    const yolla = (ek: object) => istek<{ karantinaLotu: { lotNo: string } | null; ayrinti?: { neden: string; adet?: number; opNo?: number } } & Hata>(
      'operator', 'POST', `/uretim-emirleri/${x.e}/hatali`, { isEmriId, hurdaNedeniKodu: 'ULK-HN', adet: 3, lotSorulur: true, ...ek });
    const kayitlar = () => o().vt.sorgu('SELECT adet, sayilmayan_adet AS sayilmayan, sayilmayan_nedeni AS neden FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [x.e]);
    const ilk = await yolla({});
    assert.deepEqual([ilk.durum, ilk.govde.ayrinti?.neden], [409, 'lot-secilmeli'], JSON.stringify(ilk.govde));
    const ikinci = await yolla({ refakatPartisiId: x.ul.id });
    assert.deepEqual([ikinci.durum, ikinci.govde.ayrinti?.neden, ikinci.govde.ayrinti?.adet, ikinci.govde.ayrinti?.opNo],
      [409, 'onceki-operasyonda-sayilmadi', 1, 10], JSON.stringify(ikinci.govde));
    assert.deepEqual(await kayitlar(), []);
    const son = await yolla({ refakatPartisiId: x.ul.id, sayilmayanNedeni: 'ORN sayım sonra girilecek' });
    assert.equal(son.durum, 200, JSON.stringify(son.govde));
    assert.equal(son.govde.karantinaLotu?.lotNo, `${x.ul.lotNo}-H`);
    assert.deepEqual(await kayitlar(), [{ adet: 3, sayilmayan: 1, neden: 'ORN sayım sonra girilecek' }]);
  });

  test('4694 b: ikinci hatalı -H02 ve yeni harf; eski kartla gelen sayım bugünkü lota yazılır, geri alınan sayımın girdisi ona döner (Risk D7 K3)', async () => {
    const x = await koldaHatali();
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: x.eski.id })).durum, 200, 'kapanan numaranın kartı elde kalmış olabilir');
    assert.equal(await partiBakiyesi(x.ulParti), '2.000', 'girdi bugünkü lottan');
    assert.equal((await o().vt.tek<{ k: number }>('SELECT refakat_partisi_id AS k FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id DESC LIMIT 1', [x.e]))!.k, x.ul.id);
    const h = await hataliYaz(x.e, x.eski.id, 1);
    assert.equal(h.karantinaLotu?.lotNo, `${x.eski.lotNo}-H02`);
    const b = await lotKimligi(`${x.eski.lotNo}-B`);
    assert.deepEqual(await kokunLotlari(x.eski.id), [':kapandi', 'H:acik', 'A:kapandi', 'H02:acik', 'B:acik']);
    assert.equal(await kartAdedi(b), await dogumAdedi(x.eski.id) - 2, 'iki hatalı da kart adedinden düşer');
    // Numara değişmeden önce yazılmış sayım geri alınır: girdi kapanan partide kalmaz.
    const bParti = (await lotPartisi(b, x.hm))!;
    assert.equal(await partiBakiyesi(bParti), '1.000');
    const geri = await terminal(x.e, { tur: 'saglam', adet: -3 }, false);
    assert.equal(geri.durum, 200, geri.mesaj ?? '');
    assert.equal(await partiBakiyesi(bParti), '4.000');
    assert.deepEqual([await lotSatirlari(x.eski.id), await lotSatirlari(x.ul.id)], [[], []], 'kapanan numaralarda stok kalmaz');
    assert.deepEqual(await defterFarki(x.hm), []);
  });

  test('4694 b: statülü adımda numara değiştikten sonra sayımın hepsi geri alınır; parça bugünkü lotta eski statüsüne döner', async (t) => {
    const statu = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'ORN OP10', $1, '#2F6FDE', 'HM') RETURNING id", [randomUUID()]))!.id;
    adimStatusuCozucusuKaydet(async (_db, x) => (x.opNo === 10 ? statu : null));
    t.after(() => { adimStatusuCozucusuKaydet(async () => null); });
    const x = await koldaHatali(2);
    const ozet = async () => (await lotSatirlari(x.ul.id)).map((r) => [r.statu, r.m]);
    assert.deepEqual(await ozet(), [[statu, '2.000'], [null, '3.000']]);
    const geri = await terminal(x.e, { tur: 'saglam', adet: -2 }, false);
    assert.equal(geri.durum, 200, geri.mesaj ?? '');
    assert.deepEqual(await ozet(), [[null, '5.000']]);
    assert.deepEqual([await lotSatirlari(x.eski.id), await defterFarki(x.hm)], [[], []]);
  });

  test('4694 b: hatalı kaydı iptalinde -H kapanır, sağlamların yeni numarası kalır ve adedi döner', async () => {
    const x = await koldaHatali();
    const stok = await lotSatirlari(x.ul.id);
    const c = await istek<Hata>('operator', 'POST', `/uretim-emirleri/${x.e}/hatali-kayitlari/${x.h.kayit}/iptal`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await kokunLotlari(x.eski.id), [':kapandi', 'H:iptal', 'A:acik']);
    assert.equal(await kartAdedi(x.ul.id), await dogumAdedi(x.eski.id));
    assert.deepEqual(await lotSatirlari(x.ul.id), stok.map((s) => (s.malzeme === x.hm ? { ...s, m: (Number(s.m) + 1).toFixed(3) } : s)), 'ayrılan pay bugünkü lota döner');
    assert.deepEqual([await lotSatirlari(x.h.kLot.id), await defterFarki(x.hm)], [[], []]);
  });

  test('4694 b: numara değişmeyen haller: lotun bütün parçası hatalı, lot yolda, eksiye düşmüş; hatalı lotu yine doğar, neden yazılır ve iz kalır', async () => {
    const hepsi = await istasyondaLot('6');
    await baslat(hepsi.e, hepsi.ul.id);
    await lotGuncelle(hepsi.ul.id, 'adet = 2');
    assert.doesNotMatch((await hataliYaz(hepsi.e, hepsi.ul.id, 2)).uyari ?? '', /numarası|lotu artık/);
    assert.deepEqual([await kokunLotlari(hepsi.ul.id), await kartAdedi(hepsi.ul.id), await numaraIzi(hepsi.ul.lotNo)], [[':acik', 'H:acik'], 0, []]);

    const yolda = await istasyondaLot('6');
    await baslat(yolda.e, yolda.ul.id);
    const b = await istasyon();
    const g = await istek<{ teslim: { no: string } } & Hata>('depo', 'POST', '/stok/teslimler/gonder', {
      malzemeId: yolda.hm, miktar: '6', statuId: null, kaynak: { istasyonId: yolda.a.id }, hedef: { istasyonId: b.id }, refakatPartisiId: yolda.ul.id, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const neden = `lot yolda (${g.govde.teslim.no})`;
    const yoldaUyari = (await hataliYaz(yolda.e, yolda.ul.id, 1)).uyari ?? '';
    assert.ok(yoldaUyari.includes(numaraDegismedi(yolda.ul.lotNo, neden)), yoldaUyari);
    assert.deepEqual([await kokunLotlari(yolda.ul.id), await numaraIzi(yolda.ul.lotNo)], [[':acik', 'H:acik'], [neden]]);

    const eksi = await istasyondaLot('6');
    await baslat(eksi.e, eksi.ul.id);
    const bos = await istasyon();
    await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, ad, tur, istasyon_id) SELECT depo_id, 'ULK-E', 'ORN eksi', tur, $2 FROM stok_konum WHERE istasyon_id = $1`, [eksi.a.id, bos.id]);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) SELECT $1, id, $2, 'serbest', -1, now() FROM stok_konum WHERE istasyon_id = $3", [eksi.hm, eksi.ulParti, bos.id]);
    assert.ok((await hataliYaz(eksi.e, eksi.ul.id, 1)).uyari?.includes(numaraDegismedi(eksi.ul.lotNo, 'lotun eksiye düşmüş stoğu var')));
    assert.deepEqual(await kokunLotlari(eksi.ul.id), [':acik', 'H:acik']);
  });

  // 4739: boşalan tek lot, onu taşıyan her cevabı 500 yapıyordu; kart listesi bütün emirler için açılmıyordu.
  test('4739: parçalarının hepsi hatalıya ayrılan lot 0 adetle okunur; kart listesi, kart, iz ve okutma açılır', async () => {
    const x = await istasyondaLot('6');
    await baslat(x.e, x.ul.id);
    await hataliYaz(x.e, x.ul.id, await dogumAdedi(x.ul.id));
    const lt = (await o().vt.tek<{ id: number }>('SELECT parti_id AS id FROM stok_refakat_partisi WHERE id = $1', [x.ul.id]))!.id;
    const h = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE lot_no = $1', [`${x.ul.lotNo}-H`]))!.id;
    type Lotlu = { id?: number; adet?: unknown };
    const lotunAdetleri = (g: unknown): unknown[] => (typeof g !== 'object' || g === null ? [] : [
      ...((g as Lotlu).id === x.ul.id && 'verilen' in g ? [(g as Lotlu).adet] : []), ...Object.values(g).flatMap(lotunAdetleri)]);
    for (const yol of [
      '/stok/refakat-kartlari?durum=acik', '/stok/refakat-kartlari?durum=tumu', `/stok/uretim-emirleri/${x.e}/refakat-partileri`, `/stok/refakat-partileri/${x.ul.id}`,
      `/stok/refakat-partileri/${x.ul.id}/kart`, `/stok/refakat-partileri/${x.ul.id}/iz`, `/stok/refakat-partileri/${h}/iz`, `/stok/partiler/${lt}/iz`, `/stok/teslim-kutusu/kod-coz?kod=RP:${x.ul.id}`,
    ]) {
      const c = await istek('depo', 'GET', yol);
      assert.equal(c.durum, 200, `${yol}: ${JSON.stringify(c.govde)}`);
      const adetler = lotunAdetleri(c.govde);
      assert.ok(adetler.length > 0 && adetler.every((n) => n === 0), `${yol}: ${JSON.stringify(adetler)}`);
    }
  });

  test('4694 b: lotun bir kısmı hâlâ hazırlık yerindeyse hatalı lotu doğar, numara değişmez; neden uyarıda ve izde (KURGU madde 7)', async () => {
    const x = await istasyondaLot('6');
    await baslat(x.e, x.ul.id);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', 1, now())", [x.hm, hazirlikKonumu, x.ulParti]);
    const once = await lotSatirlari(x.ul.id);
    const h = await hataliYaz(x.e, x.ul.id, 1);
    const [iz] = await numaraIzi(x.ul.lotNo);
    assert.match(iz ?? '', /hazırlık/);
    assert.ok((h.uyari ?? '').includes(numaraDegismedi(x.ul.lotNo, iz!)), h.uyari ?? '');
    assert.deepEqual([h.karantinaLotu?.lotNo, h.saglamLotu, await kokunLotlari(x.ul.id), await numaraIzi(x.ul.lotNo)], [`${x.ul.lotNo}-H`, null, [':acik', 'H:acik'], [iz]]);
    assert.deepEqual(await lotSatirlari(x.ul.id), once.map((s) => (s.yer === hazirlikKonumu ? s : { ...s, m: (Number(s.m) - 1).toFixed(3) })), 'hatalının payı dışında stok yerinde kalır');
  });

  test('4694 b: Üretim lotları listesinde sağlam lotun adedi hatalı düşülmüş adettir; hatalı kabul edilince ona döner (KURGU madde 4)', async () => {
    const x = await koldaHatali();
    await yoneticiGirisi();
    const liste = async () => {
      const c = await istek<{ lotlar: { id: number; adet: number | null }[] }>('yonetici', 'GET', '/stok/uretim-lotlari');
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.lotlar.find((l) => l.id === x.ul.id)?.adet;
    };
    const dogum = await dogumAdedi(x.eski.id);
    assert.ok(dogum !== null && dogum > 1);
    assert.equal(await liste(), dogum - 1);
    await karar(x.h.kayit, 'kabul');
    assert.equal(await liste(), dogum);
  });

  test('4694 b: eski kuralla doğmuş -K kaydı eski kuralla kapanır: hurdada ayrı -H<n> doğar', async () => {
    const x = await koldaHatali();
    await lotGuncelle(x.h.kLot.id, "lot_no = $2, ek = 'K1'", [`${x.eski.lotNo}-K1`]);
    await karar(x.h.kayit, 'hurda');
    assert.deepEqual(await kokunLotlari(x.eski.id), [':kapandi', 'K1:acik', 'A:acik', 'H2:acik']);
    assert.deepEqual(await kaliteLotu(x.h.kayit, x.e), { karantina: `${x.eski.lotNo}-K1`, dogan: `${x.eski.lotNo}-H2` });
    assert.equal(await partiBakiyesi(x.ulParti), '3.000', 'hurdanın hammaddesi bugünkü lottan');
  });

  test('4694 b: eski numaranın geçmişi -H ve -A soyunu gösterir; etiketi ve kartı basılacaklarda yalnız bugünkü numarayla durur (Risk D7 K4)', async () => {
    const x = await koldaHatali();
    const soy = (await istek<{ birlestigi: { lotNo: string } | null; satirlar: { yon: string; lotNo: string; tur: string }[] }>('depo', 'GET', `/stok/uretim-lotlari/${x.eski.id}/soy`)).govde;
    assert.equal(soy.birlestigi?.lotNo, x.ul.lotNo);
    assert.deepEqual(soy.satirlar.map((r) => [r.yon, r.lotNo, r.tur]).sort(), [['alt', x.ul.lotNo, 'birlesme'], ['alt', `${x.eski.lotNo}-H`, 'karantina']].sort());
    const ekParti = (await lotPartisi(x.eski.id, x.hm))!;
    const iz = (await istek<{ kartlar: { id: number }[] }>('depo', 'GET', `/stok/partiler/${ekParti}/iz`));
    assert.equal(iz.durum, 200, JSON.stringify(iz.govde));
    assert.ok([x.eski.id, x.ul.id, x.h.kLot.id].every((id) => iz.govde.kartlar.some((k) => k.id === id)), JSON.stringify(iz.govde.kartlar.map((k) => k.id)));
    assert.deepEqual([(await basilacaklar(x.eski.id, '2026-01-01T00:00:00Z')).length, (await basilacaklar(x.ul.id, '2026-01-01T00:00:00Z')).length], [0, 1]);
  });

  // 4742 D2: uçlar kilitlenmede yineler ve ters sırayı gizler; komutlar burada yinelemesiz koşar. Stok işlemi lotu beklerken sayım gelir:
  // emir lottan önce kilitli olmasa sayım emri tutup lotu, stok işlemi lotu tutup emri beklerdi.
  for (const ad of ['kısmi gönderme', 'teslim alma', 'elle bölme', 'kısmi verme'] as const) test(`4742 kilit sırası: lotun ${ad} işlemi lotu beklerken aynı lotun sayımı gelir; ikisi de yazılır`, async () => {
    const x = await istasyondaLot('6');
    await baslat(x.e, x.ul.id);
    const b = await istasyon();
    const [depo, alan] = await o().vt.tx(async (db) => [(await kullaniciYukle(db, kisiler.get('depo')!))!, (await kullaniciYukle(db, kisiler.get('operator')!))!] as const);
    const gonderim = {
      malzemeId: x.hm, miktar: '1', statuId: null, kaynak: { istasyonId: x.a.id }, hedef: { istasyonId: b.id }, refakatPartisiId: x.ul.id, kaynakKimligi: randomUUID(),
    };
    const yolda = ad !== 'teslim alma' ? null : (await o().vt.tx((db) => teslimGonder(db, depo, gonderim))).teslim;
    let stok: Promise<unknown> | undefined;
    let sayim: ReturnType<typeof terminal> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_refakat_partisi WHERE id = $1 FOR UPDATE', [x.ul.id]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      stok = o().vt.tx(async (t): Promise<unknown> => {
        if (yolda !== null) return teslimAl(t, alan, yolda.id, { surum: yolda.surum, alinan: '1' });
        if (ad === 'elle bölme') return elleBol(t, depo.id, x.ul.id, { miktar: '1', malzemeId: x.hm });
        if (ad === 'kısmi gönderme') return teslimGonder(t, depo, gonderim);
        const konumId = (await t.tek<{ id: number }>('SELECT konum_id AS id FROM stok_bakiye WHERE parti_id = $1 AND miktar > 0', [x.ulParti]))!.id;
        const veris = { uretimEmriId: x.e, malzemeId: x.hm, partiId: x.ulParti, statuId: null, kalite: 'serbest' as const, konumId, miktar: 1000n };
        return verisPartisi(t, depo.id, (await verisHazirla(t, depo.id, veris))!, veris);
      }).then(() => 'yazıldı', String);
      await kilitteBekleyenler(o().sahip, pid, 1);
      sayim = terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: x.ul.id }).catch((h: unknown) => ({ durum: 0, mesaj: String(h), uyari: null }));
      await kilitteBekleyenler(o().sahip, pid, 2);
    });
    assert.deepEqual([await stok, (await sayim!).durum, (await sayim!).mesaj], ['yazıldı', 200, null]);
    assert.equal(Number(await partiBakiyesi(x.ulParti)), 4, 'lot 6: biri ayrıldı, biri sayıldı');
    assert.deepEqual(await defterFarki(x.hm), []);
  });

  test('4694 b eşzamanlı: hatalı kaydı ile aynı lotun teslimi ve sayımı; hangisi önce girerse girsin parça kaybolmaz, kapanan numarada stok kalmaz', async () => {
    for (let i = 0; i < 4; i += 1) {
      const x = await istasyondaLot('6');
      await baslat(x.e, x.ul.id);
      const b = await istasyon();
      const [h, g, s] = await Promise.all([
        istek<{ karantinaLotu: { lotNo: string } | null } & Hata>('operator', 'POST', `/uretim-emirleri/${x.e}/hatali`, { hurdaNedeniKodu: 'ULK-HN', adet: 1, refakatPartisiId: x.ul.id }),
        istek<Hata>('depo', 'POST', '/stok/teslimler/gonder', {
          malzemeId: x.hm, miktar: '1', statuId: null, kaynak: { istasyonId: x.a.id }, hedef: { istasyonId: b.id }, refakatPartisiId: x.ul.id, kaynakKimligi: randomUUID(),
        }),
        o().vt.tx(async (db) => emirSayim(db, (await kullaniciYukle(db, kisiler.get('operator')!))!, x.e, sayimGovdesi.parse({ tur: 'saglam', adet: 1, refakatPartisiId: x.ul.id }), { ilkParca: 'gerekmez' })),
      ]);
      assert.equal(h.durum, 200, JSON.stringify(h.govde));
      assert.equal(s.uyari, null);
      assert.ok(g.durum === 200 || (g.durum === 400 && g.govde.mesaj === BIRLESMIS_LOT), JSON.stringify(g.govde));
      const lotlar = await kokunLotlari(x.ul.id);
      if (lotlar[0] === ':kapandi') assert.deepEqual(await lotSatirlari(x.ul.id), []);
      else assert.equal(g.durum, 200, 'numara yalnız yoldaki teslim yüzünden değişmez');
      const toplam = (await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [x.hm]))!.m;
      assert.equal(Number(toplam), 19, 'mal kabul 20, bir sayım');
      assert.deepEqual(await defterFarki(x.hm), []);
    }
  });

  // ---- 4750-4752: lot akışında hatalı ayrılan işin sepeti ve çalışılan lotu --------------------------------------------------------
  // OP10 A, OP20 B, OP30 C istasyonunda; statulu ise OP10 ve OP20 parçaya hâl verir. Lot A'da, iş başlamış.
  async function ucIstasyon(t: { after: (f: () => void) => void }, statulu = true) {
    const x = await istasyondaLot('10', undefined, 3);
    const statu = new Map<number, number>();
    if (statulu) {
      for (const op of [10, 20]) {
        statu.set(op, (await o().sahip.tek<{ id: number }>(
          "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`ORN OP${String(op)}`, randomUUID()]))!.id);
      }
    }
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === x.mm ? statu.get(Math.floor(g.opNo / 10) * 10) ?? null : null));
    t.after(() => { adimStatusuCozucusuKaydet(async () => null); });
    const [b, c] = [await istasyon(), await istasyon()];
    const y = await yonetici();
    const adimlar = await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [x.e]);
    for (const [i, m] of [[1, b.makine], [2, c.makine]] as const) await o().vt.tx((db) => isEmriKaynagiYaz(db, y, adimlar[i]!.id, { tur: 'makine', id: m }));
    await baslat(x.e, x.ul.id);
    const sepetler = async (istasyonId: number) =>
      (await istek<IstasyonSepetleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(istasyonId)}&uretimEmriId=${String(x.e)}`)).govde;
    const ozet = (l: readonly { partiId: number | null; statuId: number | null; miktar: string; koken?: string | null | undefined }[]) =>
      l.map((s) => `${s.statuId === null ? 'ham' : 'OP10'} ${String(Number(s.miktar))} ${String(s.koken)}`).sort();
    const cikan = async () => ozet((await sepetler(x.a.id)).cikan);
    const gelen = async () => ozet((await sepetler(b.id)).gelen.bekleyen);
    const cek = (partiId: number, statuId: number | null, miktar: string) => istek<Hata>('operator', 'POST', '/stok/teslim-kutusu/sepet/cek',
      { istasyonId: b.id, kaynakIstasyonId: x.a.id, malzemeId: x.hm, partiId, statuId, miktar, kaynakKimligi: randomUUID() });
    const say = async (adet: number, lot: number) => { const r = await terminal(x.e, { tur: 'saglam', adet, refakatPartisiId: lot }); assert.equal(r.durum, 200, String(r.mesaj)); };
    const bugunku = async () => (await o().vt.tek<{ id: number }>(
      `SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND durum = 'acik' AND birlestigi_refakat_partisi_id IS NULL AND lot_no !~ '-H[0-9]*$' ORDER BY id DESC LIMIT 1`, [x.e]))!.id;
    return { ...x, b, c, statu, op20: adimlar[1]!.id, cikan, gelen, cek, say, bugunku };
  }

  test('4750 işlenmemiş hammadde teslim edilecek görünmez: hatalı ayrılıp lot numarası değişince de "teslim" kökenlidir; sonraki istasyon onu görmez ve çekemez', async (t) => {
    const x = await ucIstasyon(t);
    assert.deepEqual([await x.cikan(), await x.gelen()], [['ham 10 teslim'], []]);
    await x.say(3, x.ul.id);
    assert.deepEqual([await x.cikan(), await x.gelen()], [['OP10 3 uretim', 'ham 7 teslim'], ['OP10 3 uretim']]);
    await hataliAyir(x.e, x.ul.id, 1);
    assert.deepEqual([await x.cikan(), await x.gelen()], [['OP10 3 uretim', 'ham 6 teslim'], ['OP10 3 uretim']], 'numara değişimi üretim değildir');
    await x.say(1, await x.bugunku());
    await hataliAyir(x.e, await x.bugunku(), 1);
    assert.deepEqual([await x.cikan(), await x.gelen()], [['OP10 4 uretim', 'ham 4 teslim'], ['OP10 4 uretim']], 'ikinci numara değişiminde de');
    const parti = (await lotPartisi(await x.bugunku(), x.hm))!;
    const ret = await x.cek(parti, null, '4');
    assert.equal(ret.durum, 400);
    assert.match(ret.govde.mesaj, /sepetinde yok/);
    const al = await x.cek(parti, x.statu.get(10)!, '4');
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    assert.deepEqual([await x.cikan(), await x.gelen()], [['ham 4 teslim'], []]);
  });

  test('4750 elle bölünen ve birleştirilen lotta köken, getiren ve geliş malın istasyona girişinden okunur; bölünen işlenmiş parça üretimdir', async (t) => {
    const x = await ucIstasyon(t);
    const giris = async () => (await o().vt.tx((db) => konumaSonGirisler(db, konumId))).filter((g) => g.malzemeId === x.hm);
    const konumId = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [x.a.id]))!.id;
    const once = (await giris())[0]!;
    assert.equal(once.kisiId, kisiler.get('operator'));
    const bol = await istek<{ yeni: { id: number } } & Hata>('depo', 'POST', `/stok/uretim-lotlari/${String(x.ul.id)}/bol`, { miktar: '4' });
    assert.equal(bol.durum, 200, JSON.stringify(bol.govde));
    const lotuyla = async (lotId: number) => { const p = await lotPartisi(lotId, x.hm); return (await giris()).filter((g) => g.partiId === p); };
    const altlar = await o().vt.sorgu<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE kok_refakat_partisi_id = $1 AND id <> $1', [x.ul.id]);
    assert.deepEqual(await lotuyla(altlar[0]!.id), [{ ...once, partiId: await lotPartisi(altlar[0]!.id, x.hm) }], 'bölen kişi getiren sayılmaz');
    const bir = await istek<Hata>('depo', 'POST', '/stok/uretim-lotlari/birlestir', { lotIdler: [x.ul.id, altlar[0]!.id] });
    assert.equal(bir.durum, 200, JSON.stringify(bir.govde));
    const c = await x.bugunku();
    assert.deepEqual(await lotuyla(c), [{ ...once, partiId: await lotPartisi(c, x.hm) }]);
    await x.say(10, c);
    const s = (await giris()).filter((g) => g.statuId === x.statu.get(10));
    assert.deepEqual(s.map((g) => g.koken), ['uretim']);
    assert.equal((await istek('depo', 'POST', `/stok/uretim-lotlari/${String(c)}/bol`, { miktar: '4' })).durum, 200);
    assert.deepEqual(await x.cikan(), ['OP10 4 uretim', 'OP10 6 uretim']);
  });

  // 4762: üretim lotu akışında şartlı parça bugünkü lotun ayrı satırıdır; lotun bir kısmı gibi bölünerek gider. Kabul edilen parça sıradaki
  // istasyona kendiliğinden yola çıkar (5349); karar anında istasyon belli değilse yerinde kalır.
  const sartliYerinde = async (x: { op20: number }, kayitId: number): Promise<void> => {
    const yer = (await o().sahip.tek<{ makine: number | null; istasyon: number | null }>('SELECT makine_id AS makine, istasyon_id AS istasyon FROM uretim_emirleri_is_emri WHERE id = $1', [x.op20]))!;
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = NULL, istasyon_id = NULL WHERE id = $1', [x.op20]);
    await karar(kayitId, 'sartli_kabul');
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE id = $1', [x.op20, yer.makine, yer.istasyon]);
  };
  test('4762 lotta serbest ve şartlı parça: sonraki istasyon ikisini ayrı görür, her birini kendi kalitesiyle çeker; karar bekleyen ve red görünmez', async (t) => {
    const x = await ucIstasyon(t);
    await x.say(9, x.ul.id);
    const h = await hataliAyir(x.e, x.ul.id, 1);
    const satirlar = async (istasyonId: number, yon: 'cikan' | 'gelen') => {
      const c = (await istek<IstasyonSepetleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(istasyonId)}&uretimEmriId=${String(x.e)}`)).govde;
      return (yon === 'cikan' ? c.cikan : c.gelen.bekleyen).filter((s) => s.statuId === x.statu.get(10) && Number(s.miktar) > 0).sort((p, q) => Number(q.miktar) - Number(p.miktar));
    };
    const gelen = async () => (await satirlar(x.b.id, 'gelen')).map((s) => [s.kaliteDurumu ?? 'serbest', Number(s.miktar)]);
    assert.deepEqual(await gelen(), [['serbest', 9]]);
    await sartliYerinde(x, h.kayit);
    assert.deepEqual(await gelen(), [['serbest', 9], ['sartli', 1]]);
    const cek = (s: { partiId: number | null }, miktar: string, kaliteDurumu?: string) => istek<Hata>('operator', 'POST', '/stok/teslim-kutusu/sepet/cek', {
      istasyonId: x.b.id, kaynakIstasyonId: x.a.id, malzemeId: x.hm, partiId: s.partiId, statuId: x.statu.get(10), miktar, kaynakKimligi: randomUUID(), ...(kaliteDurumu === undefined ? {} : { kaliteDurumu }),
    });
    const [serbest, sartli] = await satirlar(x.b.id, 'gelen');
    const bir = await cek(sartli!, '1', 'sartli');
    assert.equal(bir.durum, 200, JSON.stringify(bir.govde));
    assert.deepEqual([await gelen(), (await satirlar(x.b.id, 'cikan')).map((s) => [s.kaliteDurumu, Number(s.miktar)])], [[['serbest', 9]], [['sartli', 1]]]);
    const dokuz = await cek(serbest!, '9');
    assert.equal(dokuz.durum, 200, JSON.stringify(dokuz.govde));
    assert.deepEqual([await gelen(), await defterFarki(x.hm)], [[], []]);
  });

  test('4762 istasyonda karar bekleyen ya da red duran lot sonraki istasyonun listesinde yoktur ve çekilemez', async (t) => {
    const x = await ucIstasyon(t);
    await x.say(9, x.ul.id);
    assert.equal((await x.gelen()).length, 1);
    const parti = (await o().vt.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar > 0', [x.hm, x.statu.get(10)]))!.p;
    for (const kalite of ['karar_bekliyor', 'red']) {
      await o().sahip.sorgu('UPDATE stok_bakiye SET kalite_durumu = $1 WHERE malzeme_id = $2 AND statu_id = $3 AND miktar > 0', [kalite, x.hm, x.statu.get(10)]);
      assert.deepEqual([await x.gelen(), (await x.cek(parti, x.statu.get(10)!, '1')).durum], [[], 400], kalite);
    }
  });

  test('4762 serbest ve şartlı parçası olan lotun kartıyla kısmi gönderim nedenini söyleyerek reddedilir; kartsız gönderimde yalnız şartlı parça gider, aynı istek ikinci kez gelince tek teslim yazılır', async (t) => {
    const x = await ucIstasyon(t);
    await x.say(9, x.ul.id);
    const h = await hataliAyir(x.e, x.ul.id, 1);
    await sartliYerinde(x, h.kayit);
    const s = (await o().vt.sorgu<{ parti: number; lot: number }>(
      "SELECT b.parti_id::int AS parti, p.refakat_partisi_id::int AS lot FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.kalite_durumu = 'sartli' AND b.miktar > 0", [x.hm]))[0]!;
    const govde = { malzemeId: x.hm, miktar: '1', statuId: x.statu.get(10), partiId: s.parti, kaliteDurumu: 'sartli', uretimEmriId: x.e, kaynak: { istasyonId: x.a.id }, hedef: { istasyonId: x.b.id }, kaynakKimligi: randomUUID() };
    const kartla = await istek<Hata>('operator', 'POST', '/stok/teslimler/gonder', { ...govde, refakatPartisiId: s.lot, kaynakKimligi: randomUUID() });
    assert.equal(kartla.durum, 400);
    assert.match(kartla.govde.mesaj, /başka durumda \(statü ya da kalite\)/);
    const g = await istek<{ teslim: { id: number; surum: number } } & Hata>('operator', 'POST', '/stok/teslimler/gonder', govde);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const ikinci = await istek<{ teslim: { id: number } }>('operator', 'POST', '/stok/teslimler/gonder', govde);
    assert.equal(ikinci.govde.teslim.id, g.govde.teslim.id);
    const al = await istek('operator', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '1' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const yerler = await o().vt.sorgu("SELECT k.istasyon_id AS ist, b.kalite_durumu AS q, b.miktar::float AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.statu_id = $2 AND b.miktar <> 0 ORDER BY 3", [x.hm, x.statu.get(10)]);
    assert.deepEqual(yerler, [{ ist: x.b.id, q: 'sartli', m: 1 }, { ist: x.a.id, q: 'serbest', m: 9 }]);
    assert.deepEqual(await defterFarki(x.hm), []);
  });

  test('4762 lotu bir emre ayrılmış şartlı parça ilgisiz emirle gönderilemez, kendi emriyle gider', async (t) => {
    const x = await ucIstasyon(t);
    await x.say(9, x.ul.id);
    const h = await hataliAyir(x.e, x.ul.id, 1);
    await sartliYerinde(x, h.kayit);
    const baska = await emirAc(x.mm, x.hm, x.a.makine, 3);
    const parti = (await o().vt.tek<{ p: number }>("SELECT parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'sartli' AND miktar > 0", [x.hm]))!.p;
    const y = await yonetici();
    const gonder = (uretimEmriId: number) => o().vt.tx((db) => teslimGonder(db, y, {
      malzemeId: x.hm, miktar: '1', statuId: x.statu.get(10)!, partiId: parti, kaliteDurumu: 'sartli', kaynak: { istasyonId: x.a.id }, hedef: { istasyonId: x.b.id }, uretimEmriId, kaynakKimligi: randomUUID(), kartOnayi: true,
    })).then(() => null, (e: unknown) => (e instanceof UygulamaHatasi ? e.mesaj : String(e)));
    assert.match(await gonder(baska) ?? '', /ayrılmamış|başka emr/);
    assert.equal(await gonder(x.e), null);
  });

  test('4750 adımı parçaya hâl vermeyen rotada işlenen parça ayırt edilemez: sonraki istasyon görür ve çeker; sonraki adımın kendi hammaddesi de çekilir (Risk K1)', async (t) => {
    const x = await ucIstasyon(t, false);
    assert.deepEqual(await x.gelen(), ['ham 10 teslim']);
    assert.equal((await x.cek(x.ulParti, null, '4')).durum, 200);
    const y = await ucIstasyon(t);
    assert.deepEqual(await y.gelen(), []);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) VALUES ($1, $2, '1')", [y.op20, y.hm]);
    assert.deepEqual(await y.gelen(), ['ham 10 teslim']);
    assert.equal((await y.cek(y.ulParti, null, '4')).durum, 200);
  });

  test('4842 sonraki adım fasonken hammaddede daha sonraki istasyon yazmaz: istasyon sepeti ve depo sepetinin yer önerisi', async (t) => {
    const x = await ucIstasyon(t);
    const adimlar = await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [x.e]);
    const satir = async () => (await istek<IstasyonSepetleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(x.a.id)}&uretimEmriId=${String(x.e)}`))
      .govde.cikan.map((s) => [s.sonraki?.istasyonId ?? null, s.sonrakiYok, s.sonrakiAdim?.opNo ?? null]);
    // Rota: OP10 A, OP20 fason, OP30 A, OP40 C.
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = NULL, istasyon_id = NULL, fason_firmasiz = true, ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE id = $1', [adimlar[1]!.id]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE id = $1', [adimlar[2]!.id, x.a.makine, x.a.id]);
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id) VALUES ($1, 4, 40, $2, $3, $4)', [x.e, tip, 'ORN son', x.c.id]);
    x.statu.set(30, x.statu.get(20)!);
    assert.deepEqual(await satir(), [[null, 'fason', 20]], 'hammadde OP10da işlenir, sonra fason');
    // Emrin ürünü bitmiş parçadır: aynı istasyondan OP40'a önerilir; hammadde önce fasona gider, öneri boştur.
    const buradan = async () => {
      const s = await istek<{ satirlar: { id: number; partiId: number | null; hedef: { istasyonId: number | null } | null }[] } & Hata>('operator', 'POST', '/stok/sepet/satir-ekle',
        { malzemeId: x.hm, partiId: x.ulParti, kaynakKonumId: await o().vt.tx((db) => istasyonKonumuBul(db, x.a.id, 'istasyonId')), refakatPartisiId: x.ul.id, miktar: '2' });
      assert.equal(s.durum, 200, JSON.stringify(s.govde));
      const y = s.govde.satirlar.find((z) => z.partiId === x.ulParti)!;
      await istek('operator', 'POST', `/stok/sepet/satirlar/${String(y.id)}/sil`);
      return y.hedef?.istasyonId ?? null;
    };
    assert.equal(await buradan(), null);
    // Malzemeyi yalnız OP40 alıyorsa yeri OP40'ın istasyonudur, buradaki ilk işlemin ardı değil.
    const girdiyiTasi = (op: number) => o().sahip.sorgu(`UPDATE uretim_emirleri_is_emri_bileseni SET is_emri_id = (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $3)
      WHERE malzeme_no = $2 AND is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)`, [x.e, x.hm, op]);
    await girdiyiTasi(40);
    assert.equal(await buradan(), x.c.id);
    assert.deepEqual(await satir(), [[x.c.id, null, null]]);
    await girdiyiTasi(10);
    // Malzemeyi OP10 ve OP40 alıyorsa kart fason yazar; C'nin Teslim al listesi yazılandan değil stokun ardından okunur, satır orada kalır.
    const cdeBekleyen = async () => (await istek<{ satirlar: { malzemeId: number; uretimEmriId: number | null }[] }>('operator', 'GET', `/stok/teslim-kutusu/sepet/gelecek?istasyonId=${String(x.c.id)}`))
      .govde.satirlar.filter((s) => s.uretimEmriId === x.e).map((s) => s.malzemeId);
    assert.deepEqual(await cdeBekleyen(), []);
    await o().sahip.sorgu(`INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar)
      SELECT i.id, $2, 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1 AND i.op_no = 40`, [x.e, x.hm]);
    assert.deepEqual(await satir(), [[null, 'fason', 20]]);
    assert.deepEqual(await cdeBekleyen(), [x.hm]);
    await o().sahip.sorgu(`DELETE FROM uretim_emirleri_is_emri_bileseni b USING uretim_emirleri_is_emri i WHERE i.id = b.is_emri_id AND i.uretim_emri_id = $1 AND i.op_no = 40`, [x.e]);
    await o().sahip.sorgu('UPDATE uretim_emri SET malzeme_no = $2 WHERE id = $1', [x.e, x.hm]);
    assert.equal(await buradan(), x.c.id);
    await o().sahip.sorgu('UPDATE uretim_emri SET malzeme_no = $2 WHERE id = $1', [x.e, x.mm]);
    // Depodaki aynı hammadde, ilk adım fasonken sonraki istasyona önerilmez.
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = NULL, istasyon_id = NULL, fason_firmasiz = true, ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE id = $1', [adimlar[0]!.id]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $1 WHERE parti_id = $2 AND miktar > 0', [hazirlikKonumu, x.ulParti]);
    const s = await istek<{ satirlar: { partiId: number | null; hedef: { istasyonId: number | null } | null }[] } & Hata>('depo', 'POST', '/stok/sepet/satir-ekle',
      { malzemeId: x.hm, partiId: x.ulParti, kaynakKonumId: hazirlikKonumu, refakatPartisiId: x.ul.id, miktar: '2' });
    assert.equal(s.durum, 200, JSON.stringify(s.govde));
    assert.equal(s.govde.satirlar.find((y) => y.partiId === x.ulParti)!.hedef, null);
  });

  test('4752 hatalı ve hurda lotu çalışılacak lot değildir: kart listesinde istasyonda görünmez, onunla iş başlamaz ve sayım yazılmaz; sağlam lot geçer', async (t) => {
    const x = await ucIstasyon(t);
    // Mal kabul lotu da istasyonda: hatalı lotunun kartı kaynağı olarak onu gösterir.
    const yer = await o().vt.tx((db) => istasyonKonumuBul(db, x.b.id, 'istasyonId'));
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $1 WHERE parti_id = $2 AND miktar > 0', [yer, x.lt]);
    await x.say(5, x.ul.id);
    const h = await hataliAyir(x.e, x.ul.id, 2);
    const a = await x.bugunku();
    await o().vt.tx(async (db) => emirBitir(db, await yonetici(), x.e));
    assert.equal((await x.cek((await lotPartisi(a, x.hm))!, x.statu.get(10)!, '5')).durum, 200);
    const burada = async () => (await o().vt.tx((db) => emrinRefakatKartlari(db, x.e, x.b.id))).filter((k) => k.istasyondaSatirVar).map((k) => k.id);
    const basla = (lot: number) => baslat(x.e, lot).then(() => null, (e: unknown) => (e instanceof UygulamaHatasi ? e.mesaj : String(e)));
    assert.deepEqual(await burada(), [a]);
    assert.equal(await basla(h.kLot.id), HATALI_LOTLA_CALISILMAZ('karar bekliyor'));
    await karar(h.kayit, 'hurda');
    assert.deepEqual(await burada(), [a]);
    assert.equal(await basla(h.kLot.id), HATALI_LOTLA_CALISILMAZ('hurda'));
    // Eski kuralın hurda lotu ayrı numaradadır (-H1): kart listesi ve başlatma onu da eler.
    const eskiHurda = (lotNo: string, ek: string) => o().sahip.sorgu('UPDATE stok_refakat_partisi SET lot_no = $2, ek = $3 WHERE id = $1', [h.kLot.id, lotNo, ek]);
    await eskiHurda(`${x.ul.lotNo}-H1`, 'H1');
    assert.deepEqual(await burada(), [a]);
    assert.equal(await basla(h.kLot.id), HATALI_LOTLA_CALISILMAZ('hurda'));
    await eskiHurda(`${x.ul.lotNo}-H`, 'H');
    assert.equal(await basla(a), null);
    const sayimlar = () => o().vt.sorgu('SELECT adet FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id', [x.e]);
    const once = await sayimlar();
    const s = await terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: h.kLot.id });
    assert.deepEqual([s.durum, s.mesaj], [400, HATALI_LOTLA_CALISILMAZ('hurda')]);
    const hn = await neden();
    assert.equal((await terminal(x.e, { tur: 'hurda', adet: 1, hurdaNedeniId: hn, refakatPartisiId: h.kLot.id }, false)).durum, 400);
    assert.deepEqual(await sayimlar(), once, 'ret sayım yazmaz');
    await x.say(1, a);
    // Hatalı lotuna yazılmış eski sayımın düzeltmesi onun kartıyla geçer: yeni adet değildir. Lotta sayılandan fazlası düşmez.
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: -1, refakatPartisiId: h.kLot.id }, false)).durum, 409);
    await o().sahip.sorgu('ALTER TABLE uretim_sayimi DISABLE TRIGGER USER');
    await o().sahip.sorgu('UPDATE uretim_sayimi SET refakat_partisi_id = $1 WHERE id = (SELECT max(id) FROM uretim_sayimi WHERE emir_id = $2)', [h.kLot.id, x.e]);
    await o().sahip.sorgu('ALTER TABLE uretim_sayimi ENABLE TRIGGER USER');
    const geri = await terminal(x.e, { tur: 'saglam', adet: -1, refakatPartisiId: h.kLot.id }, false);
    assert.equal(geri.durum, 200, geri.mesaj ?? '');
  });

  test('5398 U13: hatalı ayrılınca numarası değişen lotun kırmızı parçasını malzemenin uygunsuzluğu bulur', async () => {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerezler.set('yonetici', String(g.headers['set-cookie']).split(';')[0] ?? '');
    const kaliteler = async (lotNo: string): Promise<string[]> => (await o().vt.sorgu<{ s: string }>(
      "SELECT b.kalite_durumu || ' ' || sum(b.miktar)::float AS s FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.lot_no = $1 AND b.miktar <> 0 GROUP BY b.kalite_durumu ORDER BY 1", [lotNo])).map((r) => r.s);
    const x = await istasyondaLot('6');
    await baslat(x.e, x.ul.id);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: x.ul.id })).durum, 200);
    const govde = { no: 'orn-u13', durum: 'Açık', lot: x.ul.lotNo, emir: '' };
    const n = await istek<{ surum: number }>('yonetici', 'POST', '/kalite-merkezi/kayitlar/ncr/orn-u13/yaz', { govde, surum: null });
    assert.equal(n.durum, 200, JSON.stringify(n.govde));
    assert.deepEqual(await kaliteler(x.ul.lotNo), ['red 5']);
    assert.equal((await istek('operator', 'POST', `/uretim-emirleri/${x.e}/hatali`, { hurdaNedeniKodu: 'ULK-HN', adet: 1, refakatPartisiId: x.ul.id })).durum, 200);
    const s = (await istek<{ partiler: { partiId: number; lotNo: string; redMiktar: string; onerilen?: string }[] }>('yonetici', 'GET', '/kalite-merkezi/ncr/orn-u13/karantina-partileri')).govde.partiler;
    assert.deepEqual(s.map((p) => [p.lotNo, p.redMiktar, p.onerilen]), [[`${x.ul.lotNo}-A`, '4', undefined]], 'yalnız adı değişti, adedi hazır gelir; hatalı ayrılanı kendi kaydı bekler');
    const c = await istek('yonetici', 'POST', '/kalite-merkezi/kayitlar/ncr/orn-u13/onayla', {
      govde: { ...govde, durum: 'Kapalı', mrb: 'Tamir (müşteri onaylı)', mrbGerekce: 'ORN-VIR-1' }, surum: n.govde.surum, serbestMiktarlar: s.map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await kaliteler(x.ul.lotNo), await kaliteler(`${x.ul.lotNo}-A`), await kaliteler(`${x.ul.lotNo}-H`)], [[], ['serbest 4'], ['karar_bekliyor 1']]);
  });
});
