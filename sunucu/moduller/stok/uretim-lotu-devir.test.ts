import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { mrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import { malzemeIstegiCevabi, sahipsizUretimLotlariCevabi, URETIM_LOTU_YENIDEN_BASIM_NEDENLERI, toplamaAyrintiCevabi, uretimLotuEmreBaglaCevabi, uretimLotlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { OnTalepleriCevabi, PlanOnTalep } from '#paylasilan/sozlesme/satin-alma.ts';
import type { ArtanParcalarCevabi, ToplamaAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { canliPlanIhtiyaclari } from '../plan/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirBitir, emirSayim, operatorTerminaliyle, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet, geriAl } from './servis.ts';
import { emrinStatuNeti } from './sorgular.ts';
import { artanIhtiyacParcalari, parcaRevizyonuCozucusu, sahipsizUretimLotlari } from './disari.ts';

// 4620 D7d3: sahipsiz üretim lotu (emri iptal ya da bitmiş) aynı ürün ve revizyondaki açık emre bağlanır (KURGU madde 9 a; Risk D7d3 plan
// koşul 1-4 ve rezerve koşul 1-4; Test plan bakışı T1-T14).
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = {
  depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama', 'etiket-merkezi.oku'],
  operator: ['stok.istek'],
};
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string }

describe('stok: sahipsiz lotu emre bağlama (gerçek PostgreSQL)', () => {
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
  async function kart(tur: 'hammadde' | 'yarimamul' | 'mamul', birim?: string): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['ULD-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ULD-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`uld-dnm-${sira}`, tur, sira, JSON.stringify({ id: `uld-dnm-${sira}`, com: { ad: `ORN devir ${sira}`, ...(birim ? { birim } : {}) } }), kisiler.get('yonetici')]))!.no;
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
  async function emirAc(mm: number, hm: number | number[] | null, makine: number, adimSayisi = 1, hmMiktari = '1', yeniRevizyon = false): Promise<number> {
    const bilesenler = (hm === null ? [] : Array.isArray(hm) ? hm : [hm]).map((no) => ({ malzemeNo: no, miktar: hmMiktari }));
    if (yeniRevizyon) revizyonlar.delete(mm);
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const revizyon = revizyonlar.get(mm) ?? (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', $3, 'iptal', $2, $2, now()) RETURNING id`, [mm, kisiler.get('yonetici'), yeniRevizyon ? 'ZY' : 'ZZ']))!.id;
    revizyonlar.set(mm, revizyon);
    const e = (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: mm, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri: Array.from({ length: adimSayisi }, (_, i) => ({
        sira: i + 1, opNo: (i + 1) * 10, ad: `Adım ${String(i + 1)}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: i === 0 ? bilesenler : [],
      })),
    }))).uretimEmriId;
    await mmRevizyonu(e, 'ORN-A');
    return e;
  }
  // Emrin parça (MM) revizyonu çizim revizyonuyla gelir (kısıt); lot doğarken donar.
  let cizimSira = 0;
  async function mmRevizyonu(e: number, kod: string): Promise<void> {
    const kisi = kisiler.get('yonetici');
    const belge = (await o().sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN resim', 'teknik-resim', $1) RETURNING id", [kisi]))!.id;
    const ozet = randomUUID().replaceAll('-', '').padEnd(64, '0');
    cizimSira += 1;
    await o().sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, 'pdf', $2)", [ozet, kisi]);
    const cizim = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, yukleyen_id) VALUES ($1, 1, $2, 'pdf', $3) RETURNING id", [belge, ozet, kisi]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emri SET parca_revizyon_kodu = $2, parca_cizim_belge_id = $3, parca_cizim_revizyon_id = $4 WHERE id = $1', [e, kod, belge, cizim]);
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
    ortam = await testVeritabaniKur('stok_ulot_devir');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.ULDEVIR', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    tip = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ULD-TIP', 'ORN tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ULD-KAL', 'ORN devir', 'KAL')");
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ULD-HN', 'ORN neden', 994)");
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
  after(async () => { adimStatusuCozucusuKaydet(async () => null); await ortam?.kaldir(); });


  const yonetici = async () => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('yonetici')!)))!;
  const bitir = async (e: number, adet: number) => o().vt.tx(async (db) => emirBitir(db, await yonetici(), e, adet));
  const partiBakiyesi = async (partiId: number): Promise<string> =>
    (await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::numeric(18,3)::text AS m FROM stok_bakiye WHERE parti_id = $1', [partiId]))!.m;
  const rezerve = async (emir: number) => (await o().vt.sorgu<{ m: number; s: number | null; r: string }>(
    'SELECT malzeme_id AS m, statu_id AS s, miktar::numeric(18,3)::text AS r FROM stok_rezerve WHERE uretim_emri_id = $1 ORDER BY malzeme_id, statu_id NULLS FIRST', [emir]));
  const toplamStok = async (hm: number) => (await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::numeric(18,3)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [hm]))!.m;
  const sayimlar = async (emir: number) => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_sayimi WHERE emir_id = $1', [emir]))!.n;
  const satirSayilari = async () => (await o().vt.tek<{ r: number; s: number; h: number; p: number }>(
    `SELECT (SELECT count(*) FROM stok_refakat_partisi)::int AS r, (SELECT count(*) FROM stok_uretim_lotu_soyu)::int AS s,
            (SELECT count(*) FROM stok_hareketi)::int AS h, (SELECT count(*) FROM stok_parti)::int AS p`))!;
  const emirDurumu = async (e: number, durum: 'iptal' | 'bitti') => {
    await o().sahip.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await o().sahip.sorgu(durum === 'iptal' ? "UPDATE uretim_emri SET durum = 'iptal', iptal = now(), bitis = NULL, saglam_adet = NULL WHERE id = $1"
      : "UPDATE uretim_emri SET durum = 'bitti', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 6 WHERE id = $1", [e]);
    await o().sahip.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
  };
  // Üç adımlı statülü rota (OP10 S10, OP20 S20): A emrinin lotu OP10 ve OP20'de 6 sağlam sayılır (HM S20'ye çevrilir), A iptal olur.
  // Hedef B aynı ürün ve rota revizyonunda açık; B'nin statüsüz HM ayrımı 10 adetliktir (açılışta "Stoktan rezerve et" ile aynı satır).
  async function kurulum(g: { hmMiktari?: string; birim?: string; adimlar?: number; sonOp?: 0 | 10 | 20; durum?: 'iptal' | 'bitti'; urun?: { mm: number; hm: number; a: { id: number; makine: number }; statu: Map<number, number> } } = {}) {
    const adimlar = g.adimlar ?? 3;
    const mm = g.urun?.mm ?? await kart('mamul');
    const hm = g.urun?.hm ?? await kart('hammadde', g.birim);
    const statu = g.urun?.statu ?? new Map<number, number>();
    for (const op of g.urun === undefined ? [10, 20] : []) {
      statu.set(op, (await o().sahip.tek<{ id: number }>(
        "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', $1, $2, '#2F6FDE', 'HM') RETURNING id",
        [`OP ${String(op)}`, `uld-${randomUUID().slice(0, 8)}`]))!.id);
    }
    adimStatusuCozucusuKaydet(async (_db, x) => (x.malzemeNo === mm ? statu.get(x.opNo) ?? null : null));
    const a = g.urun?.a ?? await istasyon();
    const hmMiktari = g.hmMiktari ?? '1';
    const e = await emirAc(mm, hm, a.makine, adimlar, hmMiktari);
    const lt = await malKabul(hm, '40');
    const miktar = String(6 * Number(hmMiktari));
    const x = await istasyondaLot(miktar, { mm, hm, a, e, lt });
    const son = g.sonOp ?? 20;
    if (son >= 10) {
      await baslat(e, x.ul.id);
      assert.equal((await terminal(e, { tur: 'saglam', adet: 6, refakatPartisiId: x.ul.id })).durum, 200);
    }
    if (son >= 20) {
      await bitir(e, 6);
      await baslat(e, x.ul.id);
      assert.equal((await terminal(e, { tur: 'saglam', adet: 6, refakatPartisiId: x.ul.id })).durum, 200);
    }
    await emirDurumu(e, g.durum ?? 'iptal');
    const b = await emirAc(mm, hm, a.makine, adimlar, hmMiktari);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, $3)', [hm, b, String(10 * Number(hmMiktari))]);
    return { ...x, mm, hm, a, e, b, statu, miktar };
  }
  type Kurulum = Awaited<ReturnType<typeof kurulum>>;
  const bagla = (lot: number, emir: number, kim = 'planlama_proje') =>
    istek<Hata & { yeni: { id: number; lotNo: string }; sonOpNo: number | null; uyari: string }>(kim, 'POST', `/stok/uretim-lotlari/${String(lot)}/emre-bagla`, { uretimEmriId: emir });
  // Bağlamada değişmemesi gerekenler ve değişenler (Test ortak ölçümleri, Risk rezerve koşul 4).
  async function bagliOlc(x: Kurulum, yeniId: number) {
    const yeniParti = (await o().vt.tek<{ id: number; emir: number }>('SELECT id::int, uretim_emri_id AS emir FROM stok_parti WHERE refakat_partisi_id = $1', [yeniId]))!;
    const eski = (await o().vt.tek<{ emir: number }>('SELECT uretim_emri_id AS emir FROM stok_parti WHERE id = $1', [x.ulParti]))!;
    const lot = (await o().vt.tek<{ b: number | null; emir: number; rev: number | null; mm: string | null }>(
      'SELECT birlestigi_refakat_partisi_id AS b, uretim_emri_id AS emir, rota_revizyonu_id AS rev, mamul_revizyonu AS mm FROM stok_refakat_partisi WHERE id = $1', [x.ul.id]))!;
    const soy = await o().vt.sorgu<{ tur: string; m: string }>('SELECT tur, miktar::numeric(18,3)::text AS m FROM stok_uretim_lotu_soyu WHERE ust_refakat_partisi_id = $1 AND alt_refakat_partisi_id = $2', [x.ul.id, yeniId]);
    const satir = await o().vt.tek<{ k: number; s: number | null; q: string }>('SELECT konum_id AS k, statu_id AS s, kalite_durumu AS q FROM stok_bakiye WHERE parti_id = $1 AND miktar > 0', [yeniParti.id]);
    const akista = (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_uretim_lotu_emri WHERE uretim_emri_id = $1', [x.b]))!.n;
    return { eskiBakiye: await partiBakiyesi(x.ulParti), yeniBakiye: await partiBakiyesi(yeniParti.id), yeniPartiEmri: yeniParti.emir, eskiPartiEmri: eski.emir, lot, soy, satir, akista };
  }

  test('T1 iptal emrin S20 lotu açık aynı ürün/rev emre bağlanır: harf eki, stok taşınır, soy devir, eski lot yönlenir, rezerve kayar', async () => {
    const x = await kurulum();
    const once = { sayimB: await sayimlar(x.b), toplam: await toplamStok(x.hm), eskiRezerve: await rezerve(x.e) };
    const s20 = x.statu.get(20)!;
    const c = await bagla(x.ul.id, x.b);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const r = uretimLotuEmreBaglaCevabi.parse(c.govde);
    assert.equal(r.yeni.lotNo, `${x.ul.lotNo}-A`, 'kökün harf sayacından (bölmeyle aynı)');
    assert.equal(r.sonOpNo, 20);
    assert.match(r.uyari, /hammadde ayrımı/);
    const olc = await bagliOlc(x, r.yeni.id);
    assert.deepEqual(olc, {
      eskiBakiye: '0.000', yeniBakiye: '6.000', yeniPartiEmri: x.b, eskiPartiEmri: x.e,
      lot: { b: r.yeni.id, emir: x.e, rev: olc.lot.rev, mm: olc.lot.mm }, soy: [{ tur: 'devir', m: '6.000' }],
      satir: { k: olc.satir!.k, s: s20, q: 'serbest' }, akista: 1,
    });
    const yeni = (await o().vt.tek<{ emir: number; rev: number | null; mm: string | null }>(
      'SELECT uretim_emri_id AS emir, rota_revizyonu_id AS rev, mamul_revizyonu AS mm FROM stok_refakat_partisi WHERE id = $1', [r.yeni.id]))!;
    assert.deepEqual(yeni, { emir: x.b, rev: olc.lot.rev, mm: olc.lot.mm }, 'yeni lot hedef emirde, revler üstten');
    assert.equal(await sayimlar(x.b), once.sayimB, 'hedef emrin adımlarına sayım yazılmaz');
    const net = async (uretimEmriId: number): Promise<number> => Number(await emrinStatuNeti(o().vt, { uretimEmriId, malzemeId: x.hm, statuId: s20 }));
    assert.deepEqual([await net(x.e), await net(x.b)], [0, 6], 'statü neti lotla yeni işe geçer (4985)');
    assert.equal(await toplamStok(x.hm), once.toplam, 'toplam stok değişmez');
    assert.deepEqual(await rezerve(x.e), once.eskiRezerve, 'eski (kapalı) emrin rezervesi değişmez');
    assert.deepEqual(await rezerve(x.b), [{ m: x.hm, s: null, r: '4.000' }, { m: x.hm, s: s20, r: '6.000' }], 'S20 +6, statüsüz -6 (OP10 payı)');
    const kayit = await o().vt.sorgu<{ s: number | null; t: string; m: string; n: string }>(
      'SELECT statu_id AS s, tur AS t, miktar::numeric(18,3)::text AS m, neden AS n FROM stok_rezerve_kaydi WHERE uretim_emri_id = $1 ORDER BY id', [x.b]);
    assert.deepEqual(kayit, [
      { s: s20, t: 'ayir', m: '6.000', n: `Devir: ${x.ul.lotNo} -> ${r.yeni.lotNo}` },
      { s: null, t: 'kaldir', m: '6.000', n: `Devir: ${x.ul.lotNo} -> ${r.yeni.lotNo}` },
    ]);
    // Son adım soydan (devir): yeni lot OP20'de; eski lotun soyu yeni lotu gösterir.
    const liste = uretimLotlariCevabi.parse((await istek('depo', 'GET', '/stok/uretim-lotlari')).govde).lotlar;
    assert.equal(liste.find((l) => l.id === r.yeni.id)?.sonAdim?.opNo, 20);
    assert.equal(liste.find((l) => l.id === x.ul.id)?.durum, 'birlesti');
    // 4771: listede devredilen eski lot devraldığı lotu gösterir ("Devredildi (<yeni lot>)"); yeni lot devredilmemiştir.
    assert.deepEqual([liste.find((l) => l.id === x.ul.id)?.devredildigi, liste.find((l) => l.id === r.yeni.id)?.devredildigi], [r.yeni.lotNo, null]);
    const soy = (await istek<{ birlestigi: { lotNo: string } | null; satirlar: { tur: string }[] }>('depo', 'GET', `/stok/uretim-lotlari/${String(x.ul.id)}/soy`)).govde;
    assert.deepEqual([soy.birlestigi?.lotNo, soy.satirlar.map((s) => s.tur)], [r.yeni.lotNo, ['devir']]);
  });

  // 4694: 2'si bölünmüş lotta 4 kalır; bağlanan lotun kartı ve hedefin ayrımından düşen pay kalan adettir, doğum adedi (6) değil.
  test('4694 bölünmüş lot bağlanınca kalan adediyle doğar, hedefin hammadde ayrımından kalan kadar düşer', async () => {
    const x = await kurulum();
    const b = await istek<Hata>('depo', 'POST', `/stok/uretim-lotlari/${String(x.ul.id)}/bol`, { miktar: '2', malzemeId: x.hm });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const c = await bagla(x.ul.id, x.b);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((await o().vt.tek<{ a: number }>('SELECT adet AS a FROM stok_refakat_partisi WHERE id = $1', [c.govde.yeni.id]))!.a, 4);
    assert.deepEqual(await rezerve(x.b), [{ m: x.hm, s: null, r: '6.000' }, { m: x.hm, s: x.statu.get(20)!, r: '4.000' }]);
  });

  const geriAc = async (e: number) => {
    await o().sahip.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'basladi', iptal = NULL WHERE id = $1", [e]);
    await o().sahip.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
  };
  test('4919 devirden sonra eksi sayım: yeni emirde sayılan kadar; eski emir geri açılsa da devredilen lottan düşülmez', async () => {
    const x = await kurulum({ sonOp: 10 });
    const yeni = (await bagla(x.ul.id, x.b)).govde.yeni.id;
    // Eski emir geri açılır: parçalar artık öteki emrindir, eski karttaki 6 sayım elde değildir.
    await geriAc(x.e);
    const YOK = 'Bu lotta bu adımda sayılmış parça yok; doğru lotu seçin.';
    const once = [await satirSayilari(), await sayimlar(x.e)];
    assert.deepEqual(await terminal(x.e, { tur: 'saglam', adet: -1, refakatPartisiId: x.ul.id }), { durum: 409, mesaj: YOK, uyari: null });
    assert.deepEqual([await satirSayilari(), await sayimlar(x.e)], once, 'ret bir şey yazmaz');
    await bitir(x.e, 6);
    await emirDurumu(x.e, 'iptal');
    // Hedef emirde başka lotun sayımı olsa da devredilen lot bu emirde sayılmamıştır.
    const ikinci = await istasyondaLot('4', { ...x, e: x.b }, 3);
    await baslat(x.b, ikinci.ul.id);
    assert.equal((await terminal(x.b, { tur: 'saglam', adet: 3, refakatPartisiId: ikinci.ul.id })).durum, 200);
    assert.deepEqual(await terminal(x.b, { tur: 'saglam', adet: -1, refakatPartisiId: yeni }), { durum: 409, mesaj: YOK, uyari: null });
    await bitir(x.b, 3);
    await baslat(x.b, yeni);
    assert.equal((await terminal(x.b, { tur: 'saglam', adet: 2, refakatPartisiId: yeni })).mesaj, null);
    assert.equal((await terminal(x.b, { tur: 'saglam', adet: 1, refakatPartisiId: ikinci.ul.id })).mesaj, null);
    assert.equal((await terminal(x.b, { tur: 'saglam', adet: -3, refakatPartisiId: yeni })).mesaj, 'Bu lotta sayılmış 2 parça var. Fazlası başka lotta sayılmış; doğru lotu seçin.');
    assert.equal((await terminal(x.b, { tur: 'saglam', adet: -2, refakatPartisiId: yeni })).mesaj, null);
  });

  test('4919 devir ile hedef emrin eksi sayımı aynı anda: kilitlenmez, ikisi de tamamlanır', async () => {
    const x = await kurulum({ sonOp: 10 });
    await geriAc(x.e);
    await bitir(x.e, 6);
    await emirDurumu(x.e, 'iptal');
    const ikinci = await istasyondaLot('4', { ...x, e: x.b }, 3);
    await baslat(x.b, ikinci.ul.id);
    assert.equal((await terminal(x.b, { tur: 'saglam', adet: 3, refakatPartisiId: ikinci.ul.id })).mesaj, null);
    const [d, c] = await Promise.all([terminal(x.b, { tur: 'saglam', adet: -1, refakatPartisiId: ikinci.ul.id }), bagla(x.ul.id, x.b)]);
    assert.deepEqual([d.mesaj, c.durum], [null, 200]);
    assert.equal((await terminal(x.b, { tur: 'saglam', adet: -1, refakatPartisiId: c.govde.yeni.id })).durum, 409);
  });

  test('T2 bitmiş emrin lotu ve OP10\'da kalan lot (iki adımlı): 200; sonOp 10, hedef taslak/planlı açık', async () => {
    const x = await kurulum({ durum: 'bitti', sonOp: 10 });
    const c = await bagla(x.ul.id, x.b);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.sonOpNo, 10);
    assert.deepEqual(await rezerve(x.b), [{ m: x.hm, s: null, r: '4.000' }, { m: x.hm, s: x.statu.get(10)!, r: '6.000' }]);
  });

  test('Risk rezerve koşul 1-2: kg hammadde (0,5/adet) payı adet × pay; statüsüz ayrım yetmezse eksik uyarıda', async () => {
    const x = await kurulum({ hmMiktari: '0.5', birim: 'kg' });
    assert.equal(x.miktar, '3');
    await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = 2 WHERE uretim_emri_id = $1 AND statu_id IS NULL', [x.b]);
    const c = await bagla(x.ul.id, x.b);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await rezerve(x.b), [{ m: x.hm, s: x.statu.get(20)!, r: '3.000' }], 'S20 +3 kg; statüsüz 2 kg (pay 6 × 0,5 = 3) sıfırlandı');
    assert.match(c.govde.uyari, /Statüsüz ayrım yetmedi: ORN devir \d+ 1 düşülemedi/);
  });

  test('T3-T5 ret: lotun emri açık, başka ürün, rev farkı (rota ve mamul), hedef bitti/iptal; hiçbir tabloya yazım yok', async () => {
    const acikLot = await kurulum();
    const x = await kurulum();
    await o().sahip.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'basladi', iptal = NULL, baslama = COALESCE(baslama, now()) WHERE id = $1", [acikLot.e]);
    await o().sahip.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    const once = await satirSayilari();
    const r1 = await bagla(acikLot.ul.id, acikLot.b);
    assert.deepEqual([r1.durum, r1.govde.mesaj], [409, `${acikLot.ul.lotNo}: Lotun emri açık; fazla üretim bu yoldan başka emre bağlanmaz.`]);
    const baskaUrun = await emirAc(await kart('mamul'), x.hm, x.a.makine, 3);
    const r2 = await bagla(x.ul.id, baskaUrun);
    assert.equal(r2.durum, 400, JSON.stringify(r2.govde));
    assert.match(r2.govde.mesaj, /başka ürünün/);
    const baskaRev = await emirAc(x.mm, x.hm, x.a.makine, 1, '1', true);
    const r3 = await bagla(x.ul.id, baskaRev);
    assert.deepEqual([r3.durum, /bu operasyondan çıkan parçayı beklemiyor/.test(r3.govde.mesaj)], [409, true], JSON.stringify(r3.govde));
    await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE stok_refakat_partisi SET mamul_revizyonu = 'ORN-Z' WHERE id = $1", [x.ul.id]);
    const r4 = await bagla(x.ul.id, x.b);
    assert.deepEqual([r4.durum, /mamul revizyonu \(ORN-Z\) emrinkinden \(ORN-A\)/.test(r4.govde.mesaj)], [409, true], JSON.stringify(r4.govde));
    await o().sahip.sorgu('UPDATE stok_refakat_partisi SET mamul_revizyonu = NULL WHERE id = $1', [x.ul.id]);
    const r4b = await bagla(x.ul.id, x.b);
    assert.deepEqual([r4b.durum, /mamul revizyonu bilinmiyor/.test(r4b.govde.mesaj)], [409, true], 'null rev eşit sayılmaz (Risk koşul 2)');
    await o().sahip.sorgu('UPDATE stok_refakat_partisi SET mamul_revizyonu = (SELECT mamul_revizyonu FROM stok_refakat_partisi WHERE id = $2) WHERE id = $1', [x.ul.id, acikLot.ul.id]);
    await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi ENABLE TRIGGER USER');
    for (const d of ['bitti', 'iptal'] as const) {
      const h = await emirAc(x.mm, x.hm, x.a.makine, 3);
      await emirDurumu(h, d);
      const r = await bagla(x.ul.id, h);
      assert.deepEqual([r.durum, r.govde.mesaj], [409, 'Hedef emir açık değil (bitti ya da iptal); lot bağlanmaz.']);
    }
    const r5 = await bagla(x.ul.id, 999999);
    assert.equal(r5.durum, 404);
    const sonra = await satirSayilari();
    assert.deepEqual(sonra, once, 'ret yollarında yazım yok');
    assert.equal(await partiBakiyesi(x.ulParti), '6.000');
  });

  test('5546: stoğu operasyon hâli taşımayan lot başka rota revizyonundaki işe bağlanmaz, aynı revizyondakine bağlanır', async () => {
    const x = await kurulum({ sonOp: 0 });
    const r = await bagla(x.ul.id, await emirAc(x.mm, x.hm, x.a.makine, 3, '1', true));
    assert.deepEqual([r.durum, /rota revizyonu emrinkinden farklı/.test(r.govde.mesaj)], [409, true], JSON.stringify(r.govde));
    assert.equal((await bagla(x.ul.id, x.b)).durum, 200);
  });

  test('5459: müşterinin gönderdiği malzemeden yapılan lot yalnız o müşterinin işine bağlanır', async () => {
    const x = await kurulum();
    const musteri = async (emirler: number[]): Promise<number> => {
      const kisi = kisiler.get('yonetici');
      const f = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`ORN Müşteri ${randomUUID()}`, kisi]))!.id;
      const p = (await o().sahip.tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $1, $2, $3) RETURNING id', [`ORN.DEVIR${String(f)}`, f, kisi]))!.id;
      await o().sahip.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
      await o().sahip.sorgu('UPDATE uretim_emri SET proje_id = $2 WHERE id = ANY($1::int[])', [emirler, p]);
      await o().sahip.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
      return f;
    };
    const a = await musteri([x.e]);
    await musteri([x.b]);
    await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', '{"tedarik": ["Müşteri malzemesi"]}') WHERE no = $1`, [x.hm, a]);
    const once = await satirSayilari();
    const ret = await bagla(x.ul.id, x.b);
    assert.deepEqual([ret.durum, /başka müşterinin işi/.test(ret.govde.mesaj)], [409, true], JSON.stringify(ret.govde));
    assert.deepEqual(await satirSayilari(), once);
    await o().sahip.sorgu('UPDATE malzeme_katalog_karti SET sahip_firma_id = $2 WHERE no = $1', [x.hm, await musteri([x.e, x.b])]);
    assert.equal((await bagla(x.ul.id, x.b)).durum, 200);
  });

  test('T7 uçtan ret: kalite şartlı ve yolda (teslim ayrılmış) 409, yazım yok; son adım son OP 409', async () => {
    const x = await kurulum();
    const once = await satirSayilari();
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'sartli' WHERE parti_id = $1 AND miktar > 0", [x.ulParti]);
    const r1 = await bagla(x.ul.id, x.b);
    assert.deepEqual([r1.durum, /serbest değil \(şartlı\)/.test(r1.govde.mesaj)], [409, true], JSON.stringify(r1.govde));
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'serbest' WHERE parti_id = $1 AND miktar > 0", [x.ulParti]);
    assert.deepEqual(await satirSayilari(), once);
    const iki = await kurulum({ adimlar: 2 });
    const r2 = await bagla(iki.ul.id, iki.b);
    assert.deepEqual([r2.durum, /son adımı \(OP20\) bitirmiş/.test(r2.govde.mesaj)], [409, true], JSON.stringify(r2.govde));
  });

  test('bağlanan lotun parçası yoldayken devir hareketi geri alınmaz: ölçü yeni lotun satırıdır', async () => {
    const x = await kurulum();
    const yeni = uretimLotuEmreBaglaCevabi.parse((await bagla(x.ul.id, x.b)).govde).yeni.id;
    const b = (await o().vt.tek<{ p: number; k: number; s: number; h: number }>(
      `SELECT p.id::int AS p, b.konum_id AS k, b.statu_id AS s, (SELECT max(h.id)::int FROM stok_hareketi h WHERE h.hedef_parti_id = p.id) AS h
         FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id WHERE p.refakat_partisi_id = $1 AND b.miktar > 0`, [yeni]))!;
    const t = await istek<Hata>('depo', 'POST', '/stok/teslimler/gonder', { malzemeId: x.hm, partiId: b.p, statuId: b.s, miktar: '4', not: null, kartOnayi: true, kaynakKimligi: randomUUID(), kaynak: { konumId: b.k }, hedef: { istasyonId: (await istasyon()).id } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    await assert.rejects(o().vt.tx((db) => geriAl(db, kisiler.get('yonetici')!, b.h, {})), /yerinde 2 serbest var \(4 yolda\)/);
  });

  test('T8 lot adedi emrin lotsuz kalanını aşarsa 200 ve uyarı (sayılarla)', async () => {
    const x = await kurulum();
    const ikinci = await kurulum({ urun: { ...x, a: await istasyon() } });
    // Hedef emrin kendi lotları 6 adet karşılıyor (aynı ürünün ikinci lotu ona devredilir), kalan 4; bu lot 6 adet.
    assert.equal((await bagla(ikinci.ul.id, x.b)).durum, 200);
    await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = miktar + 6 WHERE uretim_emri_id = $1 AND statu_id IS NULL', [x.b]);
    const c = await bagla(x.ul.id, x.b);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.match(c.govde.uyari, /^Lot 6 adet, emrin lotsuz kalanı 4; fazla 2 adet emirde artar\./);
  });

  test('T9 aynı istek-kimliği: ilk cevap döner, tek yeni lot, stok bir kez taşınır', async () => {
    const x = await kurulum();
    const baslik = { cookie: cerezler.get('planlama_proje') ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() };
    const gonder = () => app.inject({ method: 'POST', url: `/api/stok/uretim-lotlari/${String(x.ul.id)}/emre-bagla`, headers: baslik, payload: { uretimEmriId: x.b } });
    const a = await gonder();
    const b = await gonder();
    assert.deepEqual([a.statusCode, b.statusCode, b.json()], [200, 200, a.json()]);
    assert.equal((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE lot_no LIKE $1 || '-%'", [x.ul.lotNo]))!.n, 1);
    assert.equal(await toplamStok(x.hm), '40.000');
  });

  test('T10 yetki: stok.transfer yok 403, oturumsuz 401; yazım yok', async () => {
    const x = await kurulum();
    const once = await satirSayilari();
    assert.equal((await bagla(x.ul.id, x.b, 'operator')).durum, 403);
    const d = await bagla(x.ul.id, x.b, 'depo');
    assert.deepEqual([d.durum, d.govde.mesaj], [403, `${x.ul.lotNo}: lot bitmiş işten arttı; Planlama onayı gerekir.`], 'bitmiş işin lotu depodan verilemez (4985)');
    const c = await app.inject({ method: 'POST', url: `/api/stok/uretim-lotlari/${String(x.ul.id)}/emre-bagla`, headers: { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: { uretimEmriId: x.b } });
    assert.equal(c.statusCode, 401);
    assert.deepEqual(await satirSayilari(), once);
  });

  test('4985: numaralı lottaki artan "Başka işe ver" ile yalnız bütün verilir; yeni işin lotu olur', async () => {
    const x = await kurulum();
    const satirlar = async () => (await istek<ArtanParcalarCevabi>('depo', 'GET', '/stok/artan-parcalar')).govde.satirlar.filter((s) => s.malzemeId === x.hm);
    const s = (await satirlar())[0]!;
    assert.deepEqual([(await satirlar()).length, s.eskiEmirId, String(Number(s.miktar)), s.butun, s.engel, s.partiId], [1, x.e, '6', true, null, x.ulParti]);
    const ver = (miktar: string, kim = 'planlama_proje') => istek<Hata>(kim, 'POST', '/stok/artan-parcalar/ver', {
      malzemeId: s.malzemeId, konumId: s.konumId, partiId: s.partiId, statuId: s.statuId, kaliteDurumu: s.kaliteDurumu, eskiEmirId: x.e, uretimEmriId: x.b, miktar });
    // Lottaki artan ihtiyaca sahipsiz lot olarak girer; ikinci kez sayılmaz.
    assert.deepEqual((await artanIhtiyacParcalari(o().vt)).filter((y) => y.uretimEmriId === x.e), []);
    const once = await satirSayilari();
    assert.equal((await ver('6', 'depo')).durum, 403);
    const az = await ver('5');
    assert.deepEqual([az.durum, az.govde.mesaj], [400, 'Üretim lotu bütün verilir; önce lotu bölün.']);
    assert.deepEqual(await satirSayilari(), once, 'ret bir şey yazmaz');
    // Aynı parçayı bekleyen işin açık onay isteği, lot bağlanınca kapanır.
    await o().sahip.sorgu('INSERT INTO stok_artan_istegi (uretim_emri_id, malzeme_id, statu_id, kisi_id) SELECT $1, $2, $3, min(id) FROM kisi', [x.b, x.hm, s.statuId]);
    const c = await ver('6');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await o().vt.sorgu('SELECT id FROM stok_artan_istegi WHERE uretim_emri_id = $1 AND kapandi IS NULL', [x.b]), []);
    assert.deepEqual(await o().vt.sorgu("SELECT p.uretim_emri_id AS e, sum(b.miktar)::int AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.statu_id = $2 AND b.miktar > 0 GROUP BY 1", [x.hm, s.statuId]), [{ e: x.b, m: 6 }]);
    assert.deepEqual([await satirlar(), await toplamStok(x.hm)], [[], '40.000']);
  });

  test('T11 eşzamanlı iki bağlama, aynı lot, farklı emirler: biri 200, öbürü 409; tek yeni lot, stok korunur', async () => {
    const x = await kurulum();
    const ikinciHedef = await emirAc(x.mm, x.hm, x.a.makine, 3);
    const [a, b] = await Promise.all([bagla(x.ul.id, x.b), bagla(x.ul.id, ikinciHedef)]);
    assert.deepEqual([a.durum, b.durum].sort(), [200, 409], JSON.stringify([a.govde, b.govde]));
    assert.match((a.durum === 409 ? a : b).govde.mesaj, /birleşti ya da devredildi/);
    assert.equal((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE lot_no LIKE $1 || '-%'", [x.ul.lotNo]))!.n, 1);
    assert.equal(await toplamStok(x.hm), '40.000');
  });

  test('T12 eşzamanlı bağlama ve hedef emrin rezerve yazımı sıralı: kilitlenme yok, rezerve eksiye düşmez', async () => {
    const x = await kurulum();
    const ayir = () => o().vt.tx(async (db) => { await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [x.b]); await db.sorgu('UPDATE stok_rezerve SET miktar = miktar + 1 WHERE uretim_emri_id = $1 AND statu_id IS NULL', [x.b]); });
    const [c] = await Promise.all([bagla(x.ul.id, x.b), ayir()]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const r = await rezerve(x.b);
    assert.ok(r.every((y) => Number(y.r) > 0), JSON.stringify(r));
    assert.equal(r.find((y) => y.s === null)?.r, '5.000');
  });

  test('statüdeki stok başka açık emre ayrılmışsa 409 (çift sayım; plan Risk rezerve): soy, stok, rezerve ve lot yazılmaz', async () => {
    const x = await kurulum();
    const s20 = x.statu.get(20)!;
    const baska = await emirAc(x.mm, x.hm, x.a.makine, 3);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 1)', [x.hm, s20, baska]);
    const once = { satir: await satirSayilari(), b: await rezerve(x.b), baska: await rezerve(baska), kayit: (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_rezerve_kaydi'))!.n };
    const c = await bagla(x.ul.id, x.b);
    assert.deepEqual([c.durum, c.govde.mesaj], [409, `${x.ul.lotNo}: lotun statüdeki stoğu başka emre ayrılmış; önce o ayrım kaldırılsın.`]);
    assert.deepEqual({ satir: await satirSayilari(), b: await rezerve(x.b), baska: await rezerve(baska), kayit: (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_rezerve_kaydi'))!.n }, once);
    assert.equal(await partiBakiyesi(x.ulParti), '6.000');
    assert.equal((await o().vt.tek<{ b: number | null }>('SELECT birlestigi_refakat_partisi_id AS b FROM stok_refakat_partisi WHERE id = $1', [x.ul.id]))!.b, null);
    // Ayrım kalkınca aynı lot bağlanır.
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [baska]);
    assert.equal((await bagla(x.ul.id, x.b)).durum, 200);
  });

  test('T13 eski kartla Okut bağlanan lota yönlenir', async () => {
    const x = await kurulum();
    const c = await bagla(x.ul.id, x.b);
    assert.equal(c.durum, 200);
    const okut = await istek<{ birlestigi?: { lotNo: string | null } | null } & Record<string, unknown>>('depo', 'GET', `/stok/uretim-lotlari/${String(x.ul.id)}/soy`);
    assert.equal(okut.govde.birlestigi?.lotNo, c.govde.yeni.lotNo);
    const bas = await istek<Hata>('depo', 'POST', `/stok/uretim-lotlari/${String(x.ul.id)}/yeniden-bas`, { neden: URETIM_LOTU_YENIDEN_BASIM_NEDENLERI[0] });
    assert.deepEqual([bas.durum, bas.govde.mesaj], [409, `${x.ul.lotNo} lotu ${c.govde.yeni.lotNo} birleşti; onun kartını basın.`]);
  });

  test('T14 sahipsiz listesi: bağlanabilir lot engelsiz; açık emrin lotu ve bağlanmış lot listede yok; son OP engelli; yetkisiz 403', async () => {
    const x = await kurulum();
    const son = await kurulum({ adimlar: 2 });
    const bagli = await kurulum();
    assert.equal((await bagla(bagli.ul.id, bagli.b)).durum, 200);
    const l = sahipsizUretimLotlariCevabi.parse((await istek('depo', 'GET', `/stok/uretim-lotlari/sahipsiz?malzemeId=${String(x.mm)}`)).govde).lotlar;
    assert.deepEqual(l.map((y) => [y.lotNo, y.sonOpNo, y.statulu, y.kalite, y.engel, y.miktar, y.adet]), [[x.ul.lotNo, 20, true, 'serbest', null, '6', 6]]);
    const hepsi = sahipsizUretimLotlariCevabi.parse((await istek('depo', 'GET', '/stok/uretim-lotlari/sahipsiz')).govde).lotlar;
    assert.match(hepsi.find((y) => y.id === son.ul.id)?.engel ?? '', /son adımı \(OP20\) bitirmiş/);
    assert.equal(hepsi.some((y) => y.id === bagli.ul.id || y.uretimEmriId === bagli.b), false, 'bağlanan lot (emri açık) ve devredilen eski lot listede yok');
    const disari = await o().vt.tx((db) => sahipsizUretimLotlari(db, x.mm));
    assert.deepEqual(disari.lotlar.map((y) => y.id), [x.ul.id], 'disari ile uç aynı');
    if (!cerezler.has('guvenlik_gorevlisi')) await kisiEkle('guvenlik_gorevlisi');
    assert.equal((await istek('guvenlik_gorevlisi', 'GET', '/stok/uretim-lotlari/sahipsiz')).durum, 403);
    assert.equal((await app.inject({ method: 'GET', url: '/api/stok/uretim-lotlari/sahipsiz' })).statusCode, 401);
  });

  // 4620 D7d2a (9 a; Test A1, A6, A7): sahipsiz lot aynı ürün/rev açık emrin MRP brütünden düşer; bağlandıktan sonra emrin zincirinde
  // (S20 rezerve) bir kez sayılır, ikinci düşüm yok. Stok okuması olmayanda düşüm ve lot yok.
  test('D7d2a MRP: sahipsiz lot düşer (10 - 6), bağlanınca zincirde bir kez (yine 4); stok görmeyende düşüm yok', async () => {
    const x = await kurulum();
    if (!cerezler.has('yonetici')) {
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
      cerezler.set('yonetici', String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
    const satir = async (kim: string) => {
      const c = await istek(kim, 'GET', '/plan/mrp-ihtiyaci');
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return mrpIhtiyaciCevabi.parse(c.govde).satirlar.find((s) => s.malzeme.id === x.hm);
    };
    const once = await satir('yonetici');
    assert.deepEqual([once?.brut, once?.hazirLotlar.map((h) => [h.lotNo, h.opNo, h.adet, h.dusulen, h.neden])], [4, [[x.ul.lotNo, 20, 6, 6, null]]], 'A1: 10 - 6');
    if (!cerezler.has('mrp_stoksuz')) {
      const r = (await o().vt.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('mrp_stoksuz', 'mrp_stoksuz') RETURNING id"))!.id;
      await o().vt.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'plan.planlama-oku')", [r]);
      await kisiEkle('mrp_stoksuz');
    }
    const stoksuz = await satir('mrp_stoksuz');
    assert.deepEqual([stoksuz?.brut, stoksuz?.hazirLotlar.length], [10, 0], 'A7: stok görmeyende lot yok, brüt bugünkü gibi');
    assert.equal((await bagla(x.ul.id, x.b)).durum, 200);
    const sonra = await satir('yonetici');
    assert.deepEqual([sonra?.brut, sonra?.hazirLotlar.length], [4, 0], 'A6: bağlı lot zincirde (S20 +6), ikinci düşüm yok');
  });

  // 5151: satın almanın ön talebi (canlı plandaki işler) sahipsiz lotu MRP gibi düşer. İş 10 adet, 1 HM/adet; lot 6 adet OP20'de; rafta HM yok.
  const canliyaKoy = async (emir: number): Promise<void> => {
    await o().sahip.sorgu(`INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id)
      SELECT i.id, i.makine_id, now(), now() + interval '1 hour', $2 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1 AND i.makine_id IS NOT NULL`, [emir, (await yonetici()).id]);
  };
  const girisYap = async (kim: string): Promise<void> => {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: kim, parola: PAROLA } });
    cerezler.set(kim, String(g.headers['set-cookie']).split(';')[0] ?? '');
  };
  const onTalep = async (hm: number, kim = 'yonetici'): Promise<[number, number | undefined]> => {
    const c = await istek<OnTalepleriCevabi>(kim, 'GET', '/satin-alma-on-talepleri');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const x = c.govde.onTalepler.find((y): y is PlanOnTalep => y.kaynak === 'plan' && y.malzeme.no === hm);
    return [x?.miktar ?? 0, x?.hazirParca];
  };
  const mrpNeti = async (hm: number) => mrpIhtiyaciCevabi.parse((await istek('yonetici', 'GET', '/plan/mrp-ihtiyaci')).govde).satirlar.find((s) => s.malzeme.id === hm)?.net;
  const raftakiniSil = (hm: number) => o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL', [hm]);

  test('5151 A1, A2, A10: ön talep MRP ile aynı; lot işe bağlanınca ikinci kez düşmez; red olan lot ihtiyacı geri getirir; stok görmeyen de aynı sayıyı görür', async () => {
    const x = await kurulum();
    await girisYap('yonetici');
    await raftakiniSil(x.hm);
    await canliyaKoy(x.b);
    assert.deepEqual([await mrpNeti(x.hm), await onTalep(x.hm)], [4, [4, 6]]);
    const r = (await o().vt.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('alim_stoksuz', 'alim_stoksuz') RETURNING id"))!.id;
    for (const i of ['satin-alma.oku', 'satin-alma.on-talep']) await o().vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [r, i]);
    await kisiEkle('alim_stoksuz');
    assert.deepEqual(await onTalep(x.hm, 'alim_stoksuz'), [4, 6]);
    const kalite = (q: string) => o().sahip.sorgu('UPDATE stok_bakiye SET kalite_durumu = $2 WHERE parti_id = $1', [x.ulParti, q]);
    for (const q of ['red', 'sartli']) {
      await kalite(q);
      assert.deepEqual(await onTalep(x.hm), [10, undefined], q);
    }
    await kalite('serbest');
    assert.equal((await bagla(x.ul.id, x.b)).durum, 200);
    assert.deepEqual([await mrpNeti(x.hm), await onTalep(x.hm)], [4, [4, undefined]]);
  });

  test('5151 A3: lot canlı planda olmayan erken teslimli işe sayılır, canlıdaki işten düşmez; o iş kapanınca düşer', async () => {
    const x = await kurulum();
    await girisYap('yonetici');
    const erken = await emirAc(x.mm, x.hm, x.a.makine, 3, '1');
    await o().sahip.sorgu("UPDATE uretim_emri SET teslim = CASE WHEN id = $1 THEN DATE '2027-01-10' ELSE DATE '2027-02-10' END WHERE id IN ($1, $2)", [erken, x.b]);
    await raftakiniSil(x.hm);
    await canliyaKoy(x.b);
    assert.deepEqual(await onTalep(x.hm), [10, undefined]);
    await emirDurumu(erken, 'iptal');
    assert.deepEqual(await onTalep(x.hm), [4, 6]);
  });

  test('5151 A14: hazır lot varken satın alma ihtiyacının sorgu sayısı açık işle büyümez', async () => {
    const x = await kurulum();
    const say = () => o().vt.tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, {
        get: (h, ad, al) => {
          const d = Reflect.get(h, ad, al) as unknown;
          if (typeof d !== 'function') return d;
          return (...y: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...z: unknown[]) => unknown).apply(h, y); };
        },
      });
      assert.ok((await canliPlanIhtiyaclari(sayan)).some((i) => i.malzemeNo === x.hm));
      return n;
    });
    await raftakiniSil(x.hm);
    await canliyaKoy(x.b);
    const once = await say();
    for (let i = 0; i < 3; i += 1) await canliyaKoy(await emirAc(x.mm, x.hm, x.a.makine, 3, '1'));
    assert.equal(await say(), once);
  });

  test('5151: dallı rotada dalın içinde duran lot ne MRP\'de ne ön talepte düşer, MRP satırında nedeni görünür', async () => {
    const x = await kurulum();
    await girisYap('yonetici');
    await raftakiniSil(x.hm);
    await canliyaKoy(x.b);
    // OP10 ve OP20 ayrı dallar, OP30 birleştirir: lot OP20'dedir, OP10'un işi yapılmamıştır.
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_dali (is_emri_id) SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [x.e]);
    await o().sahip.sorgu(`INSERT INTO uretim_emirleri_is_emri_onculu (is_emri_id, oncul_is_emri_id, tur)
      SELECT s.id, i.id, 'bekleyen' FROM uretim_emirleri_is_emri s JOIN uretim_emirleri_is_emri i USING (uretim_emri_id) WHERE uretim_emri_id = $1 AND s.op_no = 30 AND i.op_no < 30`, [x.e]);
    assert.deepEqual([await mrpNeti(x.hm), await onTalep(x.hm)], [10, [10, undefined]]);
    const satir = mrpIhtiyaciCevabi.parse((await istek('yonetici', 'GET', '/plan/mrp-ihtiyaci')).govde).satirlar.find((s) => s.malzeme.id === x.hm);
    assert.deepEqual(satir?.hazirLotlar.map((h) => [h.lotNo, h.dusulen, h.neden]), [[x.ul.lotNo, 0, 'dalda']]);
  });

  test('5151: dal yalnız rota revizyonunda yazılıysa da dalın içindeki lot düşmez; aynı rota tek hatlıyken düşer', async () => {
    const x = await kurulum();
    await girisYap('yonetici');
    await raftakiniSil(x.hm);
    await canliyaKoy(x.b);
    const revizyon = revizyonlar.get(x.mm);
    // Emrin açıldığı revizyon kapalıdır; adımları yazılırken taslağa çevrilir.
    const kapat = async (kapali: boolean) => {
      await o().sahip.sorgu('ALTER TABLE rota_revizyonu DISABLE TRIGGER USER');
      await o().sahip.sorgu(`UPDATE rota_revizyonu SET durum = CASE WHEN $2 THEN 'iptal' ELSE 'taslak' END, iptal_eden_kisi_id = CASE WHEN $2 THEN acan_kisi_id END,
        iptal_etme = CASE WHEN $2 THEN now() END WHERE id = $1`, [revizyon, kapali]);
      await o().sahip.sorgu('ALTER TABLE rota_revizyonu ENABLE TRIGGER USER');
    };
    await kapat(false);
    for (const [i, op] of [10, 20, 30].entries()) {
      await o().sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, $2, $3)', [x.mm, op, revizyon]);
      await o().sahip.sorgu('INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad) VALUES ($1, $2, $3, $4, $5, $6)', [revizyon, x.mm, op, i + 1, tip, `Adım ${String(op)}`]);
    }
    await kapat(true);
    assert.deepEqual([await mrpNeti(x.hm), await onTalep(x.hm)], [4, [4, 6]]);
    await kapat(false);
    await o().sahip.sorgu(`INSERT INTO rota_adim_dali (adim_id, dal, birlesen)
      SELECT id, CASE op_no WHEN 10 THEN 'A' WHEN 20 THEN 'B' END, CASE op_no WHEN 30 THEN ARRAY['A', 'B'] ELSE '{}' END FROM rota_adimi WHERE revizyon_id = $1`, [revizyon]);
    await kapat(true);
    assert.deepEqual([await mrpNeti(x.hm), await onTalep(x.hm)], [10, [10, undefined]]);
  });

  test('D7d2a MRP Risk 1: son OP\'yi bitirmiş ya da statüsüz lot düşmez (D7d1 serbestinde sayılır)', async () => {
    const x = await kurulum({ adimlar: 2 });
    const c = await istek('yonetici', 'GET', '/plan/mrp-ihtiyaci');
    const s = mrpIhtiyaciCevabi.parse(c.govde).satirlar.find((y) => y.malzeme.id === x.hm);
    assert.deepEqual([s?.brut, s?.hazirLotlar.length], [10, 0]);
    // Hiç adım görmemiş lot statüsüzdür (HM serbest stokta sayılır): D7d3 bağlayabilir, MRP'de ne düşer ne görünür.
    const y = await kurulum({ sonOp: 0 });
    const t = mrpIhtiyaciCevabi.parse((await istek('yonetici', 'GET', '/plan/mrp-ihtiyaci')).govde).satirlar.find((z) => z.malzeme.id === y.hm);
    assert.deepEqual([t?.brut, t?.hazirLotlar.length], [10, 0], 'statüsüz lot');
  });

  // 4620 D7d2b (Test T2b-9, T2b-12): emri olmayan, MRP'nin ağaçla açtığı ürünün sahipsiz lotu ağaçta düşer. P'nin açık emri mm'den 10
  // ister; mm'nin açık emri yok, stoğu yok: mm yürürlükteki rotasıyla açılır (OP10 HA 1/adet, OP20 boş, OP30 HC 1/adet). Lot 6 adet OP20'de.
  test('D7d2b MRP ağaç: emri olmayan ürünün lotu OP<=20 hammaddesini 6 adetlik azaltır; OP30 tam; stok görmeyende bugünkü açılım', async () => {
    const x = await kurulum();
    await emirDurumu(x.b, 'iptal');
    if (!cerezler.has('yonetici')) {
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
      cerezler.set('yonetici', String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
    const adim = (opNo: number, bilesenler: { malzemeId: number; miktar: number; fireYuzde: number }[]) => ({
      opNo: null, operasyonTipiId: tip, ad: `Adım ${String(opNo)}`, kaynak: { tur: 'makine', id: x.a.makine }, ayarSuresiDk: 10, birimSureDk: 1,
      bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
      adaylar: [], bilesenler, yanUrunler: [],
    });
    const rota = async (urun: number, adimlar: unknown[]): Promise<number> => {
      const ac = await istek<{ id: number; surum: number }>('yonetici', 'POST', `/rota/urunler/${String(urun)}/taslak-ac`, { kaynak: { tur: 'bos' } });
      assert.equal(ac.durum, 200, JSON.stringify(ac.govde));
      const k = await istek<{ surum: number }>('yonetici', 'POST', `/rota/revizyonlar/${String(ac.govde.id)}/kaydet`, { surum: 1, aciklama: null, adimlar });
      assert.equal(k.durum, 200, JSON.stringify(k.govde));
      const g = await istek<{ surum: number }>('yonetici', 'POST', `/rota/revizyonlar/${String(ac.govde.id)}/onaya-gonder`, { surum: k.govde.surum });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      const o = await istek('yonetici', 'POST', `/rota/revizyonlar/${String(ac.govde.id)}/onayla`, { surum: g.govde.surum, yururlugeAl: true });
      assert.equal(o.durum, 200, JSON.stringify(o.govde));
      return ac.govde.id;
    };
    // Fikstürün elle açtığı revizyon son harfte (ZZ); yeni taslak harf bulabilsin.
    await o().sahip.sorgu('ALTER TABLE rota_revizyonu DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE rota_revizyonu SET harf = 'A' WHERE id = $1", [revizyonlar.get(x.mm)]);
    await o().sahip.sorgu('ALTER TABLE rota_revizyonu ENABLE TRIGGER USER');
    const ha = await kart('hammadde');
    const hc = await kart('hammadde');
    const mmRota = await rota(x.mm, [adim(10, [{ malzemeId: ha, miktar: 1, fireYuzde: 0 }]), adim(20, []), adim(30, [{ malzemeId: hc, miktar: 1, fireYuzde: 0 }])]);
    const p = await kart('mamul');
    const pRota = await rota(p, [adim(10, [{ malzemeId: x.mm, miktar: 1, fireYuzde: 0 }])]);
    const e = await istek<Hata>('yonetici', 'POST', `/rota/revizyonlar/${String(pRota)}/emre-kopyala`, { projeId, adet: 10, teslim: null });
    assert.equal(e.durum, 200, JSON.stringify(e.govde));
    // Lotun işi mm'nin yürürlükteki rotasıyla açılmış gibi (fikstürdeki emir rotası elle açılmış iptal revizyondu).
    const isinRotasi = async (r: number): Promise<void> => {
      await o().sahip.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
      await o().sahip.sorgu('UPDATE uretim_emri SET kaynak_rota_revizyonu_id = $2 WHERE id = $1', [x.e, r]);
      await o().sahip.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    };
    await isinRotasi(mmRota);
    parcaRevizyonuCozucusu(async (_db, idler) => new Map(idler.filter((id) => id === x.mm).map((id) => [id, 'orn-a'] as const)));
    try {
      const oku = async (kim: string) => {
        const c = await istek(kim, 'GET', '/plan/mrp-ihtiyaci');
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        return mrpIhtiyaciCevabi.parse(c.govde).satirlar;
      };
      const l = await oku('yonetici');
      const brut = (no: number) => l.find((s) => s.malzeme.id === no)?.brut;
      assert.deepEqual([brut(ha), brut(hc)], [4, 10], 'OP10 hammaddesi 10 - 6; OP30 tam');
      const mmSatiri = l.find((s) => s.malzeme.id === x.mm);
      assert.deepEqual([mmSatiri?.brut, mmSatiri?.serbest, mmSatiri?.acildi], [10, null, true], 'Risk 3: ürünün kendi brütü değişmez (stok kaydı yok: serbest ve net null)');
      assert.deepEqual(l.find((s) => s.malzeme.id === x.mm)?.hazirLotlar.map((h) => [h.lotNo, h.emirNo, h.opNo, h.dusulen, h.dugum?.id]), [[x.ul.lotNo, null, 20, 6, x.mm]]);
      assert.deepEqual(l.find((s) => s.malzeme.id === ha)?.hazirLotlar.map((h) => h.lotNo), [x.ul.lotNo], 'yaprak satırı lotu gösterir');
      assert.deepEqual(l.find((s) => s.malzeme.id === hc)?.hazirLotlar, []);
      await canliyaKoy((await o().vt.tek<{ id: number }>('SELECT max(id) AS id FROM uretim_emri WHERE malzeme_no = $1', [p]))!.id);
      assert.deepEqual([await onTalep(ha), await onTalep(hc)], [[4, 6], [10, undefined]], '5151 A8: ağaçta da ön talep MRP ile aynı');
      if (!cerezler.has('mrp_stoksuz')) {
        const r = (await o().vt.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('mrp_stoksuz', 'mrp_stoksuz') RETURNING id"))!.id;
        await o().vt.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'plan.planlama-oku')", [r]);
        await kisiEkle('mrp_stoksuz');
      }
      const s = await oku('mrp_stoksuz');
      assert.deepEqual([s.find((y) => y.malzeme.id === ha)?.brut, s.find((y) => y.malzeme.id === x.mm)?.hazirLotlar.length], [10, 0], 'T2b-9');
      // Lot yokken eski değer: parça başka revizyonun operasyonundan çıkmış.
      await isinRotasi(revizyonlar.get(x.mm)!);
      assert.equal((await oku('yonetici')).find((y) => y.malzeme.id === ha)?.brut, 10, 'başka revizyonun parçası düşmez');
    } finally { parcaRevizyonuCozucusu(async () => new Map()); }
  });

  // 5033: operasyonun kendi yarı mamul kartı olan rotada (OP10 A istasyonunda, OP20 B'de) çıktı partisi de üretim lotuna bağlıdır, ama lotun
  // hammaddesi değildir. Sonraki istasyona teslim lotun kartını aramaz.
  async function yariMamulluIs() {
    const [mm, hm, ym] = [await kart('mamul'), await kart('hammadde'), await kart('yarimamul')];
    adimStatusuCozucusuKaydet(async () => null);
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.malzemeNo === mm && g.opNo === 10 ? ym : null));
    const [a, b] = [await istasyon(), await istasyon()];
    const e = await emirAc(mm, hm, a.makine, 2);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND op_no = 20', [e, b.makine, b.id]);
    const x = await istasyondaLot('6', { mm, hm, a, e, lt: await malKabul(hm, '20') });
    await baslat(e, x.ul.id);
    const s = await terminal(e, { tur: 'saglam', adet: 5, refakatPartisiId: x.ul.id });
    assert.equal(s.durum, 200, s.mesaj ?? '');
    const parti = (await o().vt.tek<{ id: number; lot: number }>('SELECT id::int, refakat_partisi_id::int AS lot FROM stok_parti WHERE malzeme_id = $1', [ym]))!;
    assert.equal(parti.lot, x.ul.id, 'ön koşul: çıktı partisi üretim lotuna bağlı');
    const yerler = async (): Promise<(string | number)[][]> => (await o().vt.sorgu<{ yer: string; m: string }>(
      `SELECT CASE k.istasyon_id WHEN $2 THEN 'A' WHEN $3 THEN 'B' ELSE k.tur END AS yer, sum(b.miktar)::text AS m
         FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1 ORDER BY 1`, [ym, a.id, b.id])).map((r) => [r.yer, Number(r.m)]);
    return { ...x, ym, b, parti: parti.id, yerler };
  }

  test('5033 operasyonun yarı mamulü sonraki istasyona gönderilir (kısmi de), hammadde lotu bölünmez, sonraki adım onu kullanır', async () => {
    try {
      const x = await yariMamulluIs();
      const once = await satirSayilari();
      for (const miktar of ['2', '3']) {
        const g = await istek<{ teslim: { id: number; surum: number } } & Hata>('operator', 'POST', '/stok/teslimler/gonder', {
          malzemeId: x.ym, miktar, statuId: null, partiId: x.parti, kaynak: { istasyonId: x.a.id }, hedef: { istasyonId: x.b.id }, uretimEmriId: x.e, kaynakKimligi: randomUUID(),
        });
        assert.equal(g.durum, 200, JSON.stringify(g.govde));
        const al = await istek<Hata>('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: miktar });
        assert.equal(al.durum, 200, JSON.stringify(al.govde));
      }
      assert.deepEqual(await x.yerler(), [['B', 5]]);
      const sonra = await satirSayilari();
      assert.deepEqual([sonra.r, sonra.s, sonra.p], [once.r, once.s, once.p], 'yeni kart, soy ya da parti doğmaz');
      assert.equal(await partiBakiyesi(x.ulParti), '1.000', 'lotun kalan hammaddesi yerinde');
      await bitir(x.e, 5);
      await o().vt.tx(async (db) => emirBaslat(db, await yonetici(), x.e));
      assert.deepEqual(await terminal(x.e, { tur: 'saglam', adet: 5 }, false), { durum: 200, mesaj: null, uyari: null });
      assert.deepEqual(await x.yerler(), []);
    } finally { adimCiktisiCozucusuKaydet(async () => null); }
  });

  test('5033 mal kabulde duran yarı mamulü (fason dönüşü) sonraki istasyon kendisi alır', async () => {
    try {
      const x = await yariMamulluIs();
      const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
      await bitir(x.e, 5);
      await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1', [x.ym, kabul]);
      const al = await istek<Hata>('operator', 'POST', '/stok/teslim-kutusu/is-malzemeleri/iste', {
        istasyonId: x.b.id, uretimEmriId: x.e, opNo: 20, malzemeId: x.ym, kaynakKonumId: kabul, buEmrin: null, beklenenMiktar: '5', kaynakKimligi: randomUUID(),
      });
      assert.equal(al.durum, 200, JSON.stringify(al.govde));
      assert.deepEqual(await x.yerler(), [['B', 5]]);
    } finally { adimCiktisiCozucusuKaydet(async () => null); }
  });
});
