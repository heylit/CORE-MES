import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Db } from '#cekirdek/db.ts';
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
import { emirBaslat, emirBitir, emirSayim, hataliKarariVer, kararliSayimiSonuclandir, operatorTerminaliyle, smartesSayimi, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { adimStatusuCozucusuKaydet, lotKilitle, lotuBol, sayimLotuSoyu, sayimLotuYeten } from './servis.ts';
import * as sorgular from './sorgular.ts';

// Eksi sayım seçilen lotta sayılmış olandan fazlasını düşemez; bölünmüş, birleşmiş ve numarası değişmiş lotta sayım soydan izlenir.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = {
  depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama', 'etiket-merkezi.oku'],
  operator: ['stok.istek'],
};
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string }

describe('stok: eksi sayımda lot sınırı (gerçek PostgreSQL)', () => {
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
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['ESL-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ESL-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`esl-dnm-${sira}`, tur, sira, JSON.stringify({ id: `esl-dnm-${sira}`, com: { ad: `ORN lot siniri ${sira}` } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`EIM${sira}`, 'ORN merkez']);
    const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`EIS${sira}`, `ORN istasyon ${sira}`, im!.id]))!.id;
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist]);
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`EMK${sira}`, 'Tezgah', ist]))!.id;
    return { id: ist, makine };
  }
  const revizyonlar = new Map<number, number>();
  const statuler = new Map<number, number>();
  async function emirAc(mm: number, hm: number | number[] | null, makine: number, adimSayisi = 1): Promise<number> {
    const bilesenler = (hm === null ? [] : Array.isArray(hm) ? hm : [hm]).map((no) => ({ malzemeNo: no, miktar: '1' }));
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const revizyon = revizyonlar.get(mm) ?? (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [mm, kisiler.get('yonetici')]))!.id;
    revizyonlar.set(mm, revizyon);
    return (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: mm, adet: 20, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri: Array.from({ length: adimSayisi }, (_, i) => ({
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
  async function terminal(e: number, govde: Sayim, operator = true, kararBekliyor = false): Promise<{ durum: number; mesaj: string | null; uyari: string | null }> {
    const k = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
    try {
      const r = await o().vt.tx((db) => {
        const is = () => emirSayim(db, k, e, sayimGovdesi.parse(govde), { ilkParca: 'gerekmez', kararBekliyor });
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
    ortam = await testVeritabaniKur('stok_eksi_sayim_lotu');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.EKSILOT', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    tip = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ESL-TIP', 'ORN tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ESL-KAL', 'ORN lot siniri', 'KAL')");
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ESL-HN', 'ORN neden', 994)");
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator', 'planlama_proje']) await kisiEkle(rol);
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerezler.set('yonetici', String(giris.headers['set-cookie']).split(';')[0] ?? '');
    await malKabulAlaniCiz(ortam.vt);
    for (const op of [10, 20]) {
      statuler.set(op, (await ortam.sahip.tek<{ id: number }>(
        "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`ORN OP${String(op)}`, `orn-esl-${String(op)}`]))!.id);
    }
    adimStatusuCozucusuKaydet(async (_db, g) => statuler.get(Math.floor(g.opNo / 10) * 10) ?? null);
    hazirlikKonumu = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT depo_id, 'ORN-HZR', 'ORN hazirlik', 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL' RETURNING id"))!.id;
    await o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', 'true'::jsonb, min(id) FROM kisi
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`);
  });
  after(async () => { adimStatusuCozucusuKaydet(async () => null); await ortam?.kaldir(); });

  const FAZLA = (n: number) => `Bu lotta sayılmış ${String(n)} parça var. Fazlası başka lotta sayılmış; doğru lotu seçin.`;
  const YOK = 'Bu lotta bu adımda sayılmış parça yok; doğru lotu seçin.';
  const neden = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'ESL-HN'"))!.id;
  const say = async (e: number, adet: number, lot: number, kararBekliyor = false): Promise<string | null> => {
    const r = await terminal(e, { tur: 'saglam', adet, refakatPartisiId: lot }, true, kararBekliyor);
    assert.ok(r.durum === 200 || r.durum === 409, `${String(r.durum)} ${r.mesaj ?? ''}`);
    return r.mesaj;
  };
  // Adımın kart başına net sayımı: "kart tur" -> adet; sıfırlar gelmez.
  const net = async (adim: number, adlar: object): Promise<Record<string, number>> => {
    const ad = new Map<unknown, string>(Object.entries(adlar).map(([k, v]: [string, unknown]) => [v, k]));
    return Object.fromEntries((await o().vt.sorgu<{ lot: number | null; tur: string; n: number }>(
      `SELECT refakat_partisi_id AS lot, tur, sum(adet)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 GROUP BY 1, 2 HAVING sum(adet) <> 0 ORDER BY 1, 2`, [adim]))
      .map((x) => [`${x.lot === null ? '-' : ad.get(x.lot) ?? String(x.lot)} ${x.tur}`, x.n]));
  };
  // Ret hiçbir yere yazmaz: sayım, stok hareketi ve bakiye aynı kalır.
  const iz = async (e: number) => o().vt.tek<{ s: number; h: number; b: string }>(
    `SELECT (SELECT count(*)::int FROM uretim_sayimi WHERE emir_id = $1) AS s, (SELECT count(*)::int FROM stok_hareketi WHERE uretim_emri_id = $1) AS h,
            (SELECT COALESCE(string_agg(b.id::text || ':' || b.miktar::text, ',' ORDER BY b.id), '') FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1) AS b`, [e]);
  async function redYazmaz(e: number, is: () => Promise<string | null>, ileti: string): Promise<void> {
    const once = await iz(e);
    assert.equal(await is(), ileti);
    assert.deepEqual(await iz(e), once, 'ret bir şey yazmaz');
  }
  const bol = async (lot: number, miktar: string, malzemeId: number): Promise<{ id: number; lotNo: string }> => {
    const c = await istek<{ yeni: { id: number; lotNo: string } } & Hata>('depo', 'POST', `/stok/uretim-lotlari/${String(lot)}/bol`, { miktar, malzemeId });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.yeni;
  };
  const birlestir = async (...lotIdler: number[]): Promise<number> => {
    const c = await istek<{ yeni: { id: number } } & Hata>('depo', 'POST', '/stok/uretim-lotlari/birlestir', { lotIdler });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.yeni.id;
  };
  const urunStogu = async (lot: number, mm: number): Promise<string> => (await o().vt.tek<{ m: string }>(
    'SELECT COALESCE(sum(b.miktar), 0)::float::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.refakat_partisi_id = $1 AND b.malzeme_id = $2', [lot, mm]))!.m;
  // Tek adımlı iş, A lotu 6 parçalık malzemeyle; say verilirse o kadarı sayılmış.
  async function tekLot(sayilan: number, kararBekliyor = false, adimSayisi = 1) {
    const x = await istasyondaLot('6', undefined, adimSayisi);
    await baslat(x.e, x.ul.id);
    if (sayilan > 0) assert.equal(await say(x.e, sayilan, x.ul.id, kararBekliyor), null);
    return { ...x, A: x.ul.id };
  }
  async function ikiLot(a: number, b: number) {
    const x = await tekLot(a);
    const B = (await istasyondaLot('5', x)).ul.id;
    assert.notEqual(B, x.A);
    if (b > 0) assert.equal(await say(x.e, b, B), null);
    return { ...x, B };
  }

  test('K1-K3, K10: seçilen lotta sayılmış olandan fazlası düşmez; ret bir şey yazmaz', async () => {
    const x = await ikiLot(4, 3);
    await redYazmaz(x.e, () => say(x.e, -5, x.A), FAZLA(4));
    assert.equal(await say(x.e, -2, x.A), null);
    await redYazmaz(x.e, () => say(x.e, -3, x.A), FAZLA(2));
    assert.equal(await say(x.e, -2, x.A), null);
    await redYazmaz(x.e, () => say(x.e, -1, x.A), YOK);
    assert.deepEqual(await net(x.adim, x), { 'B saglam': 3 });
    assert.deepEqual([await urunStogu(x.A, x.mm), await urunStogu(x.B, x.mm)], ['0', '3']);
    // K10: A'nın karar bekleyeni B'den düşmez, B'nin düşmesi A'nınkini azaltmaz.
    assert.equal(await say(x.e, 2, x.A, true), null);
    assert.equal(await say(x.e, -1, x.B), null);
    await redYazmaz(x.e, () => say(x.e, -1, x.B, true), YOK);
    assert.deepEqual(await net(x.adim, x), { 'A karar_bekliyor': 2, 'B saglam': 2 });
  });

  test('K14: tek lotta ve adımın toplamını aşan düşmede bugünkü ileti', async () => {
    const x = await tekLot(4);
    await redYazmaz(x.e, () => say(x.e, -5, x.A), 'Sağlam adet sıfırın altına inemez.');
    assert.equal(await say(x.e, -4, x.A), null);
    assert.deepEqual(await net(x.adim, x), {});
  });

  test('K4, K5, E1, E6: bölünen lot üst kartta sayılmış olandan yalnız kendi payını düşer', async () => {
    const x = await tekLot(6);
    const A2 = (await bol(x.A, '2', x.mm)).id;
    await redYazmaz(x.e, () => say(x.e, -5, x.A), FAZLA(4));
    await redYazmaz(x.e, () => say(x.e, -3, A2), FAZLA(2));
    assert.equal(await say(x.e, -2, A2), null);
    assert.deepEqual([await urunStogu(x.A, x.mm), await urunStogu(A2, x.mm)], ['4', '0']);
    await redYazmaz(x.e, () => say(x.e, -1, A2), YOK);
    assert.equal(await say(x.e, 2, A2), null);
    assert.equal(await say(x.e, -2, A2), null);
    await redYazmaz(x.e, () => say(x.e, -1, A2), YOK);
    // K6
    assert.equal(await say(x.e, -4, x.A), null);
    await redYazmaz(x.e, () => say(x.e, -1, x.A), 'Sağlam adet sıfırın altına inemez.');
  });

  test('E2: sayılmamış malzemeyle bölünen lot sayılmış parça almaz, üst lotunki azalmaz', async () => {
    const x = await tekLot(4);
    const A2 = await o().vt.tx(async (db) => {
      const ust = (await lotKilitle(db, x.A))!;
      const satir = (await db.tek<{ k: number }>('SELECT konum_id AS k FROM stok_bakiye WHERE parti_id = $1 AND miktar > 0', [x.ulParti]))!;
      return (await lotuBol(db, kisiler.get('depo')!, ust, { malzemeId: x.hm, partiId: x.ulParti, konumId: satir.k, statuId: null, kalite: 'serbest', miktar: 2000n })).id;
    });
    await redYazmaz(x.e, () => say(x.e, -1, A2), YOK);
    assert.equal(await say(x.e, -4, x.A), null);
  });

  test('E3: üç kuşak bölmede her lot kendi payı kadar', async () => {
    const x = await tekLot(6);
    const A2 = (await bol(x.A, '3', x.mm)).id;
    const A3 = (await bol(A2, '1', x.mm)).id;
    for (const [lot, n] of [[A3, 1], [A2, 2], [x.A, 3]] as const) {
      await redYazmaz(x.e, () => say(x.e, -(n + 1), lot), n === 3 ? 'Sağlam adet sıfırın altına inemez.' : FAZLA(n));
      assert.equal(await say(x.e, -n, lot), null);
    }
    assert.deepEqual([await urunStogu(x.A, x.mm), await urunStogu(A2, x.mm), await urunStogu(A3, x.mm)], ['0', '0', '0']);
  });

  test('E5, K8: bölünüp birleşen lotun ortak kartı bir kez sayılır', async () => {
    const x = await tekLot(6);
    const A2 = (await bol(x.A, '2', x.mm)).id;
    const B = await birlestir(x.A, A2);
    // Üst lotun girişi hem bölmeden hem birleşmeden gelir: birleşen lotun kendi girişidir.
    const p = (await o().vt.tek<{ id: number; konum: number }>(
      'SELECT p.id::int AS id, b.konum_id AS konum FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id AND b.miktar > 0 WHERE p.refakat_partisi_id = $1 AND p.malzeme_id = $2', [B, x.mm]))!;
    assert.deepEqual((await sorgular.geriAlinmamisUretimGirisleri(o().vt, p.konum, p.id, null)).map((g) => [Number(g.miktar), g.ust]), [[6, false]]);
    const C = (await istasyondaLot('3', x)).ul.id;
    assert.equal(await say(x.e, 3, C), null);
    await redYazmaz(x.e, () => say(x.e, -7, B), FAZLA(6));
    assert.equal(await say(x.e, -6, B), null);
    assert.equal(await urunStogu(B, x.mm), '0');
    await redYazmaz(x.e, () => say(x.e, -1, B), YOK);
  });

  interface HataliCevap { kayitId: number; karantinaLotu: { id: number } | null }
  const hatali = (e: number, ek: object) => istek<HataliCevap & Hata>('operator', 'POST', `/uretim-emirleri/${String(e)}/hatali`, { hurdaNedeniKodu: 'ESL-HN', ...ek });
  const yeniNo = async (lot: number): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT birlestigi_refakat_partisi_id AS id FROM stok_refakat_partisi WHERE id = $1', [lot]))!.id;

  test('K7, E4, K11: hatalı ayrılınca numarası değişen lot; sayılmış parçayı ayırma lotla sınırlı', async () => {
    const x = await ikiLot(6, 3);
    const A2 = (await bol(x.A, '2', x.mm)).id;
    await redYazmaz(x.e, async () => (await hatali(x.e, { adet: 5, refakatPartisiId: x.A, saglamdan: true })).govde.mesaj, FAZLA(4));
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [x.e]))!.n, 0);
    const c = await hatali(x.e, { adet: 1, refakatPartisiId: x.A, saglamdan: true });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const AA = await yeniNo(x.A);
    assert.ok(AA > x.A);
    await redYazmaz(x.e, () => say(x.e, -4, AA), FAZLA(3));
    await redYazmaz(x.e, () => say(x.e, -4, x.A), FAZLA(3));
    await redYazmaz(x.e, () => say(x.e, -3, A2), FAZLA(2));
    assert.equal(await say(x.e, -3, AA), null);
    assert.equal(await say(x.e, -2, A2), null);
    await redYazmaz(x.e, () => say(x.e, -1, AA), YOK);
    assert.equal(await say(x.e, -3, x.B), null);
  });

  test('K12: bitirirken adet düşürme seçilen lotun elindekini aşamaz', async () => {
    const x = await ikiLot(4, 3);
    const k = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
    const bitir = (saglam: number) => o().vt.tx((db) => emirBitir(db, k, x.e, saglam)).then(() => null, (h: unknown) => (h instanceof UygulamaHatasi ? h.mesaj : String(h)));
    await redYazmaz(x.e, () => bitir(2), FAZLA(4));
    assert.equal(await bitir(3), null);
    assert.deepEqual(await net(x.adim, x), { 'B saglam': 3 }, 'en eski yeten lottan');
  });

  const kartiDegistir = async (e: number, lot: number, yeni: number | null): Promise<void> => {
    await o().sahip.sorgu('ALTER TABLE uretim_sayimi DISABLE TRIGGER USER');
    await o().sahip.sorgu('UPDATE uretim_sayimi SET refakat_partisi_id = $3 WHERE emir_id = $1 AND refakat_partisi_id = $2', [e, lot, yeni]);
    await o().sahip.sorgu('ALTER TABLE uretim_sayimi ENABLE TRIGGER USER');
  };
  test('K13, E7: lotu yazılmamış sayım bütün lotların ortağıdır ve bir kez kullanılır', async () => {
    const x = await ikiLot(5, 2);
    await kartiDegistir(x.e, x.A, null);
    assert.equal(await say(x.e, -2, x.A), null);
    assert.equal(await say(x.e, -3, x.A), null);
    await redYazmaz(x.e, () => say(x.e, -1, x.A), YOK);
    await redYazmaz(x.e, () => say(x.e, -3, x.B), 'Sağlam adet sıfırın altına inemez.');
    assert.equal(await say(x.e, -2, x.B), null);
  });

  test('K15: eskiden eksiye düşmüş lot ötekinden düşülebileni azaltır, artı sayım serbesttir', async () => {
    const x = await ikiLot(4, 3);
    // Eski yanlış dağılım: A'nın 4'ü B'nin, B'nin 3'ünden 1'i A'nın eksisi gibi.
    await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id, refakat_partisi_id)
      SELECT emir_id, kisi_id, istasyon_id, tur, -5, true, is_emri_id, refakat_partisi_id FROM uretim_sayimi WHERE emir_id = $1 AND refakat_partisi_id = $2`, [x.e, x.A]);
    await redYazmaz(x.e, () => say(x.e, -1, x.A), YOK);
    await redYazmaz(x.e, () => say(x.e, -3, x.B), 'Sağlam adet sıfırın altına inemez.');
    assert.equal(await say(x.e, 1, x.A), null);
    assert.equal(await say(x.e, -3, x.B), null);
  });

  test('E17, K17: SmartES lot veremez, en eski yeten lottan düşer; hiçbiri yetmezse senkron durmaz', async () => {
    const x = await ikiLot(0, 3);
    const C = (await istasyondaLot('4', x)).ul.id;
    assert.equal(await say(x.e, 2, C), null);
    const smartes = (adet: number, onayKimligi: number) => o().vt.tx((db) => smartesSayimi(db, kisiler.get('yonetici')!, x.e, { tur: 'saglam', adet }, { onayKimligi, isEmriId: x.adim }));
    const no = (await o().vt.tek<{ no: string }>('SELECT lot_no AS no FROM stok_refakat_partisi WHERE id = $1', [x.B]))!.no;
    assert.ok((await smartes(-1, 949001)).uyari?.includes(sayimLotuYeten(no)));
    assert.deepEqual(await net(x.adim, { ...x, C }), { 'B saglam': 2, 'C saglam': 2 });
    const izler = async () => (await o().vt.sorgu<{ govde: { secilen: string; neden: string } }>("SELECT govde FROM denetim_kaydi WHERE yol = '/stok/uretim-lotlari/sayim-lotu' ORDER BY id DESC LIMIT 1"))[0]!.govde;
    assert.deepEqual([(await izler()).secilen, (await izler()).neden], [no, 'kartsız eksi sayım, en eski yeten lot']);
    await smartes(-3, 949002);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT sum(adet)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1', [x.adim]))!.n, 1);
  });

  test('lot seçilmeden elle düşülen sayım, hiçbir lota tek başına yetmese de geçer', async () => {
    const x = await ikiLot(2, 2);
    const r = await terminal(x.e, { tur: 'saglam', adet: -3 }, false);
    assert.deepEqual([r.durum, r.mesaj], [200, null]);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT sum(adet)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1', [x.adim]))!.n, 1);
  });

  test('E18: hurda düzeltmesi de lotla sınırlı', async () => {
    const x = await ikiLot(0, 0);
    const hn = await neden();
    const hurda = async (adet: number, lot: number) => (await terminal(x.e, { tur: 'hurda', adet, hurdaNedeniId: hn, refakatPartisiId: lot }, false)).mesaj;
    assert.equal(await hurda(1, x.A), null);
    assert.equal(await hurda(2, x.B), null);
    await redYazmaz(x.e, () => hurda(-2, x.A), FAZLA(1));
    assert.equal(await hurda(-1, x.A), null);
    assert.equal(await hurda(-2, x.B), null);
    assert.deepEqual(await net(x.adim, x), {});
  });

  const kaliteStogu = async (lot: number, mm: number) => Object.fromEntries((await o().vt.sorgu<{ k: string; m: number }>(
    `SELECT b.kalite_durumu AS k, sum(b.miktar)::int AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
      WHERE p.refakat_partisi_id = $1 AND b.malzeme_id = $2 GROUP BY 1 HAVING sum(b.miktar) <> 0`, [lot, mm])).map((s) => [s.k, s.m]));
  for (const [karar, tur, kalite] of [['onay', 'saglam', 'serbest'], ['ret', 'red', 'red']] as const) {
    test(`E8, E9 (${karar}): bölünmüş karar bekleyenin kararı parçanın bugünkü lotuna yazılır, eksi satır olmaz`, async () => {
      for (const dusulen of [2, 0]) {
        const x = await tekLot(6, true);
        const A2 = (await bol(x.A, '2', x.mm)).id;
        const uretimAni = (await o().vt.tek<{ z: Date }>('SELECT max(zaman) AS z FROM uretim_sayimi WHERE is_emri_id = $1', [x.adim]))!.z;
        if (dusulen > 0) assert.equal(await say(x.e, -dusulen, A2, true), null);
        await redYazmaz(x.e, () => say(x.e, -5, x.A, true), dusulen > 0 ? 'Sağlam adet sıfırın altına inemez.' : FAZLA(4));
        await o().vt.tx((db) => kararliSayimiSonuclandir(db, kisiler.get('yonetici')!, x.e, karar));
        assert.deepEqual(await net(x.adim, { ...x, A2 }), { [`A ${tur}`]: 4, ...(dusulen > 0 ? {} : { [`A2 ${tur}`]: 2 }) });
        assert.deepEqual([await kaliteStogu(x.A, x.mm), await kaliteStogu(A2, x.mm)], [{ [kalite]: 4 }, dusulen > 0 ? {} : { [kalite]: 2 }]);
        // Karar sayımı üretildiği anda bırakır, karar anına taşımaz.
        if (dusulen === 0) assert.deepEqual(await o().vt.sorgu('SELECT DISTINCT zaman AS z FROM uretim_sayimi WHERE is_emri_id = $1', [x.adim]), [{ z: uretimAni }]);
        if (karar !== 'onay') continue;
        // Karardan sonra pay ikinci kez verilmez.
        await redYazmaz(x.e, () => say(x.e, -3, A2), dusulen > 0 ? YOK : FAZLA(2));
        assert.equal(await say(x.e, -4, x.A), null);
        if (dusulen === 0) assert.equal(await say(x.e, -2, A2), null);
      }
    });
  }

  test('K16, A1, A2: aynı anda düşen iki kişi aynı parçayı iki kez kullanamaz', async () => {
    const x = await ikiLot(4, 3);
    const ikisi = await Promise.all([say(x.e, -3, x.A), say(x.e, -2, x.A)]);
    assert.equal(ikisi.filter((m) => m === null).length, 1, JSON.stringify(ikisi));
    assert.ok(ikisi.includes(FAZLA(1)) || ikisi.includes(FAZLA(2)), JSON.stringify(ikisi));
    const y = await tekLot(6);
    const A2 = (await bol(y.A, '2', y.mm)).id;
    const karma = await Promise.all([say(y.e, -2, A2), say(y.e, -5, y.A)]);
    assert.equal(karma[0], null);
    assert.ok(karma[1] === FAZLA(4) || karma[1] === 'Sağlam adet sıfırın altına inemez.', String(karma[1]));
  });

  test('A3: eksi sayım ile bölme ve birleştirme aynı anda; kapanmış karta yazılmaz, elde eksiye inmez', async () => {
    const x = await tekLot(6);
    const [dusen, bolunen] = await Promise.all([say(x.e, -4, x.A), istek<{ yeni: { id: number } } & Hata>('depo', 'POST', `/stok/uretim-lotlari/${String(x.A)}/bol`, { miktar: '3', malzemeId: x.mm })]);
    // Önce düşme: elde 2, bölme yetmez; önce bölme: A'da 3, düşme reddedilir.
    assert.ok((dusen === null) !== (bolunen.durum === 200), JSON.stringify([dusen, bolunen]));
    const y = await tekLot(6);
    const A2 = (await bol(y.A, '2', y.mm)).id;
    const [d, b] = await Promise.all([say(y.e, -2, y.A), istek<{ yeni: { id: number } } & Hata>('depo', 'POST', '/stok/uretim-lotlari/birlestir', { lotIdler: [y.A, A2] })]);
    assert.equal(d, null);
    // Önce düşme: A'ya hammadde döner, lotlar birleşmez; önce birleştirme: eski kartla gelen düşme bugünkü lota yazılır.
    if (b.durum === 200) assert.equal(await say(y.e, -4, b.govde.yeni.id), null);
    else for (const [lot, n] of [[y.A, 2], [A2, 2]] as const) assert.equal(await say(y.e, -n, lot), null);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT sum(adet)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1', [y.adim]))!.n, 0);
  });

  test('A6: eksi sayım ile kalite onayı aynı anda', async () => {
    const x = await tekLot(1, true);
    const [d] = await Promise.all([say(x.e, -1, x.A, true), o().vt.tx((db) => kararliSayimiSonuclandir(db, kisiler.get('yonetici')!, x.e, 'onay'))]);
    assert.deepEqual(await net(x.adim, x), d === null ? {} : { 'A saglam': 1 });
  });

  test('Üretim Hareketleri düzeltmesi: bölünüp giden parçanın sayımı üst kartın satırından düşülemez', async () => {
    const x = await tekLot(6);
    const A2 = (await bol(x.A, '2', x.mm)).id;
    const sayimId = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_sayimi WHERE emir_id = $1', [x.e]))!.id;
    const duzelt = async (adet: number): Promise<string | null> => {
      const c = await istek<Hata>('yonetici', 'POST', `/adimli-emirler/${String(x.e)}/elle-duzeltme`, { sayimId, adet, hurdaNedeniId: null, neden: 'ORN duzeltme' });
      return c.durum === 200 ? null : c.govde.mesaj;
    };
    await redYazmaz(x.e, () => duzelt(1), FAZLA(4));
    assert.equal(await duzelt(2), null);
    assert.deepEqual([await urunStogu(x.A, x.mm), await urunStogu(A2, x.mm)], ['0', '2']);
  });

  const operatorBitir = async (e: number, adet: number): Promise<void> => {
    const k = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
    await o().vt.tx((db) => emirBitir(db, k, e, adet));
  };
  // Lottaki hammaddenin adım statüsüne göre dağılımı: OP numarası ('-' statüsüz) -> miktar.
  const statuDagilimi = async (lot: number, hm: number): Promise<Record<string, number>> => {
    const op = new Map([...statuler].map(([k, v]) => [v, String(k)]));
    return Object.fromEntries((await o().vt.sorgu<{ s: number | null; m: number }>(
      `SELECT b.statu_id AS s, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE p.refakat_partisi_id = $1 AND b.malzeme_id = $2 GROUP BY 1 HAVING sum(b.miktar) <> 0`, [lot, hm])).map((x) => [x.s === null ? '-' : op.get(x.s)!, x.m]));
  };

  test('E1, E2 ara adımda: statüyle bölünen lot payını alır, statüsüz bölünen almaz; son adımda yeniden sayım', async () => {
    const x = await tekLot(6, false, 2);
    const A2 = (await bol(x.A, '2', x.hm)).id;
    assert.deepEqual([await statuDagilimi(x.A, x.hm), await statuDagilimi(A2, x.hm)], [{ 10: 4 }, { 10: 2 }]);
    await redYazmaz(x.e, () => say(x.e, -5, x.A), FAZLA(4));
    await redYazmaz(x.e, () => say(x.e, -3, A2), FAZLA(2));
    assert.equal(await say(x.e, -1, A2), null);
    assert.equal(await say(x.e, 1, A2), null);
    await operatorBitir(x.e, 6);
    await baslat(x.e, x.A);
    await redYazmaz(x.e, () => say(x.e, -1, A2), 'Sağlam adet sıfırın altına inemez.');
    assert.equal(await say(x.e, 4, x.A), null);
    await redYazmaz(x.e, () => say(x.e, -1, A2), YOK);
    assert.equal(await say(x.e, 2, A2), null);
    await redYazmaz(x.e, () => say(x.e, -3, A2), FAZLA(2));
    assert.equal(await say(x.e, -2, A2), null);

    // Sayılmadan bölünen lot, üst lotta sonra sayılanı almaz.
    const y = await tekLot(0, false, 2);
    const Y2 = (await bol(y.A, '2', y.hm)).id;
    assert.equal(await say(y.e, 4, y.A), null);
    await redYazmaz(y.e, () => say(y.e, -1, Y2), YOK);
    assert.equal(await say(y.e, 2, Y2), null);
    await redYazmaz(y.e, () => say(y.e, -5, y.A), FAZLA(4));
    await redYazmaz(y.e, () => say(y.e, -3, Y2), FAZLA(2));
    assert.equal(await say(y.e, -4, y.A), null);
  });

  test('E19: sonraki adımda sayılmışken lotun önceki adımdaki sayımı bugünkü kurala kalır', async () => {
    const x = await tekLot(6, false, 2);
    await operatorBitir(x.e, 6);
    await baslat(x.e, x.A);
    assert.equal(await say(x.e, 3, x.A), null);
    const sayimId = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_sayimi WHERE is_emri_id = $1', [x.adim]))!.id;
    const c = await istek<Hata>('yonetici', 'POST', `/adimli-emirler/${String(x.e)}/elle-duzeltme`, { sayimId, adet: 0, hurdaNedeniId: null, neden: 'ORN duzeltme' });
    assert.notEqual(c.govde.mesaj, FAZLA(6));
    assert.notEqual(c.govde.mesaj, YOK);
  });

  // OP20 fason: gidenin altına inmeyi adımın toplamı tutar, hangi lottan inildiğini lot sınırı.
  test('E10, E11, E12: fasona bölünerek giden lot', async () => {
    const x = await istasyondaLot('10', undefined, 3);
    const fason = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [x.e]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = NULL, istasyon_id = NULL, fason_firmasiz = true, ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE id = $1', [fason]);
    await baslat(x.e, x.ul.id);
    const A = x.ul.id;
    assert.equal(await say(x.e, 10, A), null);
    const A2 = (await bol(A, '6', x.hm)).id;
    const hareket = (yon: 'gidis' | 'donus', adet: number, hurda: number | null) => o().sahip.sorgu(
      'INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id) VALUES ($1, $2, $3, $4, $5)', [fason, yon, adet, hurda, kisiler.get('yonetici')]);
    await hareket('gidis', 6, null);
    await redYazmaz(x.e, () => say(x.e, -5, A), FAZLA(4));
    assert.equal(await say(x.e, -4, A), null);
    const giden = await say(x.e, -1, A2);
    assert.match(giden ?? '', /fason/i);
    await hareket('donus', 3, 0);
    await hareket('donus', 2, 1);
    assert.equal(await say(x.e, -1, A2), giden, 'dönen ve hurda olan gidenden sayılır');
    assert.deepEqual(await net(x.adim, { A, A2 }), { 'A saglam': 6 });
  });

  test('E15: hatalı ayrılan parçanın iptali ve kolda kabulü bu adımın sayımına parça eklemez', async () => {
    for (const son of ['iptal', 'kabul'] as const) {
      const x = await tekLot(4);
      const c = await hatali(x.e, { adet: 1, refakatPartisiId: x.A, saglamdan: true });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const AA = await yeniNo(x.A);
      if (son === 'iptal') {
        const i = await istek<Hata>('operator', 'POST', `/uretim-emirleri/${String(x.e)}/hatali-kayitlari/${String(c.govde.kayitId)}/iptal`);
        assert.equal(i.durum, 200, JSON.stringify(i.govde));
      } else {
        const y = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('yonetici')!)))!;
        await o().vt.tx((db) => hataliKarariVer(db, y, c.govde.kayitId, { karar: 'kabul', not: null, ncrKimlik: null }));
      }
      assert.deepEqual(await net(x.adim, { ...x, AA }), { 'A saglam': 3 }, son);
      await redYazmaz(x.e, () => say(x.e, -4, AA), 'Sağlam adet sıfırın altına inemez.');
      assert.equal(await say(x.e, -3, AA), null);
    }
  });

  const elleDuzelt = async (e: number, isEmriId: number, adet: number): Promise<string | null> => {
    const sayimId = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_sayimi WHERE is_emri_id = $1 ORDER BY id LIMIT 1', [isEmriId]))!.id;
    const c = await istek<Hata>('yonetici', 'POST', `/adimli-emirler/${String(e)}/elle-duzeltme`, { sayimId, adet, hurdaNedeniId: null, neden: 'ORN duzeltme' });
    return c.durum === 200 ? null : c.govde.mesaj;
  };
  test('Üretim Hareketleri düzeltmesi: numarası değişip bölünen lotun eski kartında bölünen pay elde değildir', async () => {
    const x = await tekLot(6);
    assert.equal((await hatali(x.e, { adet: 1, refakatPartisiId: x.A, saglamdan: true })).durum, 200);
    await bol(await yeniNo(x.A), '2', x.mm);
    await redYazmaz(x.e, () => elleDuzelt(x.e, x.adim, 2), FAZLA(3));
    assert.equal(await elleDuzelt(x.e, x.adim, 3), null);
  });

  test('Üretim Hareketleri düzeltmesi: sonraki adımdan sonra bölünen parça önceki adımın sayımından da payını alır', async () => {
    const x = await tekLot(6, false, 3);
    await operatorBitir(x.e, 6);
    await baslat(x.e, x.A);
    assert.equal(await say(x.e, 6, x.A), null);
    await bol(x.A, '2', x.hm);
    assert.equal(await elleDuzelt(x.e, x.adim, 1), FAZLA(4));
  });

  test('K10, K11: ayırma lottaki bekleyen ile sağlamı birlikte sayar, başka lotun sağlamını almaz', async () => {
    const x = await ikiLot(1, 3);
    assert.equal(await say(x.e, 2, x.A, true), null);
    await redYazmaz(x.e, async () => (await hatali(x.e, { adet: 4, refakatPartisiId: x.A, saglamdan: true })).govde.mesaj, FAZLA(3));
  });

  test('bölünen lot önce kendi girişinden düşer, üst lotun girişine dokunmaz', async () => {
    const x = await tekLot(0);
    const A2 = (await bol(x.A, '2', x.hm)).id;
    assert.equal(await say(x.e, 2, A2), null);
    assert.equal(await say(x.e, 4, x.A), null);
    assert.equal(await say(x.e, -1, A2), null);
    const geri = await o().vt.sorgu<{ lot: number }>(
      "SELECT DISTINCT p.refakat_partisi_id AS lot FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id WHERE h.tur = 'geri_alma' AND h.malzeme_id = $1", [x.mm]);
    assert.deepEqual(geri.map((g) => g.lot), [A2]);
  });

  test('K14: numarasız kartta sınır yoktur', async () => {
    const x = await ikiLot(4, 3);
    const soy = () => o().vt.tx((db) => sayimLotuSoyu(db, { uretimEmriId: x.e, isEmriId: x.adim, lotId: x.B, kartlar: [x.A, x.B] }));
    assert.deepEqual(await soy(), []);
    await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi DISABLE TRIGGER USER');
    await o().sahip.sorgu('UPDATE stok_refakat_partisi SET lot_no = NULL WHERE id = $1', [x.B]);
    await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi ENABLE TRIGGER USER');
    assert.equal(await soy(), null);
  });

  const sorguSay = <T>(f: (db: Db) => Promise<T>): Promise<number> => o().vt.tx(async (db) => {
    let n = 0;
    await f(new Proxy(db, {
      get: (h, ad) => {
        const d = Reflect.get(h, ad) as unknown;
        if (typeof d !== 'function') return d;
        return (...p: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, p); };
      },
    }));
    return n;
  });
  test('K18: sınırın sorgu sayısı lot sayısıyla artmaz', async () => {
    const olc = async (bolmeler: number): Promise<number> => {
      const x = await tekLot(6);
      for (let i = 0; i < bolmeler; i += 1) await bol(x.A, '1', x.mm);
      const k = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
      return sorguSay((db) => operatorTerminaliyle(db, () => emirSayim(db, k, x.e, sayimGovdesi.parse({ tur: 'saglam', adet: -1, refakatPartisiId: x.A }), { ilkParca: 'gerekmez' })));
    };
    const [bir, uc] = [await olc(1), await olc(3)];
    assert.equal(uc, bir);
  });
});
