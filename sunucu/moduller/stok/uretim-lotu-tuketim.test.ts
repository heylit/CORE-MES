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
import { emirBaslat, emirSayim, operatorTerminaliyle, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { lotSonAdimlari } from './servis.ts';

// 4620 D7b: montajda alt parça lotu montaj lotuna tüketimle bağlanır (KURGU 19; Risk D7b koşul 1-5): sarfla aynı işlemde, sarf hareketi
// başına bir satır, geri alma aynı miktarı eksiyle kapatır; soy görünümü bağ başına net toplamdır.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = {
  depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama', 'etiket-merkezi.oku'],
  operator: ['stok.istek'],
};
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string }

describe('stok: üretim lotunda tüketim soyu (gerçek PostgreSQL)', () => {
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
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['ULT-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ULT-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`ult-dnm-${sira}`, tur, sira, JSON.stringify({ id: `ult-dnm-${sira}`, com: { ad: `ORN tuketim ${sira}` } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`TIM${sira}`, 'ORN merkez']);
    const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`TIS${sira}`, `ORN istasyon ${sira}`, im!.id]))!.id;
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist]);
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TMK${sira}`, 'Tezgah', ist]))!.id;
    return { id: ist, makine };
  }
  const revizyonlar = new Map<number, number>();
  async function emirAc(mm: number, hm: number | number[] | null, makine: number): Promise<number> {
    const bilesenler = (hm === null ? [] : Array.isArray(hm) ? hm : [hm]).map((no) => ({ malzemeNo: no, miktar: '1' }));
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const revizyon = revizyonlar.get(mm) ?? (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [mm, kisiler.get('yonetici')]))!.id;
    revizyonlar.set(mm, revizyon);
    return (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: mm, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
      }],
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
  async function istasyondaLot(miktar = '6', onceki?: { mm: number; hm: number; a: { id: number; makine: number }; e: number; lt: number }) {
    const mm = onceki?.mm ?? await kart('mamul');
    const hm = onceki?.hm ?? await kart('hammadde');
    const a = onceki?.a ?? await istasyon();
    const e = onceki?.e ?? await emirAc(mm, hm, a.makine);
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
    ortam = await testVeritabaniKur('stok_ulot_tuketim');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.ULTUKETIM', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    tip = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ULT-TIP', 'ORN tipi', 'TAL') RETURNING id"))!.id;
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


  const kisitAdi = async (is: () => Promise<unknown>): Promise<string | undefined> => {
    try { await is(); } catch (h) { return (h as { constraint?: string; message?: string }).constraint ?? (h as Error).message; }
    return undefined;
  };
  interface SoySatiri { ust: number; alt: number; tur: string; m: string; hareket: number | null }
  const soy = (lotId: number) => o().vt.sorgu<SoySatiri>(
    `SELECT ust_refakat_partisi_id AS ust, alt_refakat_partisi_id AS alt, tur, miktar::text AS m, hareket_id::int AS hareket
       FROM stok_uretim_lotu_soyu WHERE alt_refakat_partisi_id = $1 OR ust_refakat_partisi_id = $1 ORDER BY id`, [lotId]);
  // Risk D7b koşul 5: net tüketim soyu = o partiden emre sarf - geri alma (hareket bağıyla).
  const netSarf = async (partiId: number, e: number): Promise<string> => (await o().vt.tek<{ m: string }>(
    `SELECT COALESCE(sum(CASE WHEN h.tur = 'cikis' THEN h.miktar ELSE -h.miktar END), 0)::text AS m FROM stok_hareketi h
      LEFT JOIN stok_hareketi g ON g.id = h.geri_alinan_id
      WHERE h.uretim_emri_id = $2 AND ((h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.parti_id = $1)
         OR (h.tur = 'geri_alma' AND g.cikis_nedeni = 'uretime_sarf' AND g.parti_id = $1))`, [partiId, e]))!.m;
  const netSoy = async (ust: number, alt: number): Promise<string> => (await o().vt.tek<{ m: string }>(
    `SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_uretim_lotu_soyu WHERE ust_refakat_partisi_id = $1 AND alt_refakat_partisi_id = $2 AND tur = 'tuketim'`,
    [ust, alt]))!.m;
  test('göç: tüketim satırı sarf hareketine bağlı, eksi yalnız tüketimde, bağ başına tek satır; öteki türler değişmez', async () => {
    const x = await istasyondaLot('4');
    const y = await istasyondaLot('4');
    const kisi = kisiler.get('yonetici')!;
    // Bağ yalnız var olan harekete gider (yabancı anahtar); fikstürün hareketleri kullanılır.
    const hareketler = (await o().vt.sorgu<{ id: number }>('SELECT id::int FROM stok_hareketi ORDER BY id LIMIT 4')).map((h) => h.id);
    let hs = 0;
    const hareket = async (): Promise<number> => hareketler[hs++]!;
    const ekle = async (tur: string, m: string, h: number | null, ust = x.ul.id, alt = y.ul.id) => o().sahip.sorgu(
      'INSERT INTO stok_uretim_lotu_soyu (ust_refakat_partisi_id, alt_refakat_partisi_id, tur, miktar, kisi_id, hareket_id) VALUES ($1, $2, $3, $4, $5, $6)',
      [ust, alt, tur, m, kisi, h]);
    assert.equal(await kisitAdi(() => ekle('tuketim', '1', null)), 'stok_uretim_lotu_soyu_tuketim_hareketli');
    assert.equal(await kisitAdi(() => ekle('bolme', '-1', null)), 'stok_uretim_lotu_soyu_miktar_pozitif');
    const h0 = await hareket();
    assert.equal(await kisitAdi(() => ekle('tuketim', '0', h0)), 'stok_uretim_lotu_soyu_miktar_pozitif');
    const h1 = await hareket();
    assert.equal(await kisitAdi(() => ekle('tuketim', '2', h1)), undefined);
    const h2 = await hareket();
    assert.equal(await kisitAdi(() => ekle('tuketim', '-2', h2)), undefined, 'aynı bağa ikinci ve eksi tüketim satırı');
    assert.equal(await kisitAdi(() => ekle('tuketim', '1', h1)), 'stok_uretim_lotu_soyu_hareket_tek');
    assert.equal(await kisitAdi(() => ekle('bolme', '1', null)), undefined);
    assert.equal(await kisitAdi(() => ekle('bolme', '1', null)), 'stok_uretim_lotu_soyu_tek', 'bölmede aynı bağ hâlâ tek');
    assert.match(await kisitAdi(() => o().sahip.sorgu('DELETE FROM stok_uretim_lotu_soyu WHERE hareket_id = $1', [h1])) ?? '', /yalnız|ekleme|degistirilemez|değiştirilemez/i);
  });

  // Bileşen lotu (Risk 22 notu 1): emrin iki girdisi ayrı hazırlıkla iki lot doğurur; ana lotun kartıyla sayımda bileşen lotunun
  // partisinden düşülen sarf, bileşen lotunu ana lota tüketimle bağlar.
  async function bilesenli() {
    const mm = await kart('mamul');
    const hm = await kart('hammadde');
    const hm2 = await kart('hammadde');
    const a = await istasyon();
    const e = await emirAc(mm, [hm, hm2], a.makine);
    const ana = await istasyondaLot('6', { mm, hm, a, e, lt: await malKabul(hm, '20') });
    const bil = await istasyondaLot('6', { mm, hm: hm2, a, e, lt: await malKabul(hm2, '20') });
    assert.notEqual(ana.ul.id, bil.ul.id);
    return { ana, bil, e, hm2 };
  }
  const sarfHareketleri = (partiId: number, e: number) => o().vt.sorgu<{ id: number }>(
    "SELECT id::int FROM stok_hareketi WHERE tur = 'cikis' AND cikis_nedeni = 'uretime_sarf' AND parti_id = $1 AND uretim_emri_id = $2 ORDER BY id", [partiId, e]);

  test('bileşen lotundan sarf: tüketim satırı sarf hareketiyle; ikinci sayım, eksi düzeltme, red ve eşzamanlı sayım; net = sarf', async () => {
    const { ana, bil, e } = await bilesenli();
    const x = ana.ul;
    await baslat(e, x.id);
    const r = await terminal(e, { tur: 'saglam', adet: 2, refakatPartisiId: x.id });
    assert.equal(r.durum, 200, r.mesaj ?? '');
    const sarf = await sarfHareketleri(bil.ulParti, e);
    assert.deepEqual(await soy(x.id), [{ ust: bil.ul.id, alt: x.id, tur: 'tuketim', m: '2.000', hareket: sarf[0]!.id }], 'ana lotun kendi partisinden düşen: bağ yok');
    assert.equal((await terminal(e, { tur: 'saglam', adet: 1, refakatPartisiId: x.id })).durum, 200);
    assert.deepEqual((await soy(x.id)).map((s) => s.m), ['2.000', '1.000'], 'sarf başına bir satır');
    assert.equal(await netSoy(bil.ul.id, x.id), await netSarf(bil.ulParti, e));
    // Eksi düzeltme en yeni sarfı bütün geri alır: olumlu satır aynı miktarla eksiye yazılır (geri alma hareketiyle).
    assert.equal((await terminal(e, { tur: 'saglam', adet: -1, refakatPartisiId: x.id })).durum, 200);
    const eksi = (await soy(x.id)).at(-1)!;
    const geri = (await o().vt.tek<{ id: number }>("SELECT id::int FROM stok_hareketi WHERE tur = 'geri_alma' AND geri_alinan_id = $1", [(await soy(x.id))[1]!.hareket]))!;
    assert.deepEqual([eksi.m, eksi.hareket], ['-1.000', geri.id]);
    assert.equal(await netSoy(bil.ul.id, x.id), '2.000');
    assert.equal(await netSoy(bil.ul.id, x.id), await netSarf(bil.ulParti, e));
    // Kalanı yeniden yazılan kısmi geri alma: -2 iki sarfı (1 ve 2) geri alır; yeniden yazılan kalan aynı bağı sürdürür.
    assert.equal((await terminal(e, { tur: 'saglam', adet: 2, refakatPartisiId: x.id })).durum, 200);
    assert.equal((await terminal(e, { tur: 'saglam', adet: -1, refakatPartisiId: x.id })).durum, 200);
    assert.equal(await netSoy(bil.ul.id, x.id), '3.000');
    assert.equal(await netSoy(bil.ul.id, x.id), await netSarf(bil.ulParti, e));
    // Sayımın işlemi geri dönerse soy da yazılmamış olur (aynı işlem; Risk D7b koşul 3).
    const once = await soy(x.id);
    const k = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
    await assert.rejects(o().vt.tx(async (db) => {
      await emirSayim(db, k, e, sayimGovdesi.parse({ tur: 'saglam', adet: 1, refakatPartisiId: x.id }), { ilkParca: 'gerekmez' });
      assert.equal((await db.sorgu('SELECT 1 FROM stok_uretim_lotu_soyu WHERE alt_refakat_partisi_id = $1', [x.id])).length, once.length + 1);
      throw new Error('ORN geri');
    }), /ORN geri/);
    assert.deepEqual(await soy(x.id), once);
    // Eşzamanlı iki sayım: iki satır, hareketleri ayrı; net yine sarf.
    const ikisi = await Promise.all([terminal(e, { tur: 'saglam', adet: 1, refakatPartisiId: x.id }), terminal(e, { tur: 'saglam', adet: 1, refakatPartisiId: x.id })]);
    assert.deepEqual(ikisi.map((s) => s.durum), [200, 200]);
    const son = await soy(x.id);
    assert.equal(new Set(son.map((s) => s.hareket)).size, son.length);
    assert.equal(await netSoy(bil.ul.id, x.id), '5.000');
    assert.equal(await netSoy(bil.ul.id, x.id), await netSarf(bil.ulParti, e));
    // Soy görünümü: bağ başına net tek satır, iki yönden; bileşenin tüketimi ana lotun son adımını değiştirmez.
    type Gorunum = { satirlar: { yon: string; lotId: number; tur: string; miktar: string }[] };
    const gorunum = await istek<Gorunum>('depo', 'GET', `/stok/uretim-lotlari/${x.id}/soy`);
    assert.deepEqual(gorunum.govde.satirlar.filter((s) => s.tur === 'tuketim').map((s) => [s.yon, s.lotId, s.miktar]), [['ust', bil.ul.id, '5.000']]);
    const ust = await istek<Gorunum>('depo', 'GET', `/stok/uretim-lotlari/${bil.ul.id}/soy`);
    assert.deepEqual(ust.govde.satirlar.map((s) => [s.yon, s.lotId, s.tur, s.miktar]), [['alt', x.id, 'tuketim', '5.000']]);
    const adimlar = await o().vt.tx((db) => lotSonAdimlari(db, [x.id]));
    assert.deepEqual([adimlar.get(x.id)?.sonAdim?.opNo, adimlar.get(x.id)?.belirsiz], [10, false]);
    // Bütün adım geri alınınca bağ sıfır nete iner ve görünümden düşer.
    assert.equal((await terminal(e, { tur: 'saglam', adet: -5, refakatPartisiId: x.id })).durum, 200);
    assert.deepEqual([await netSoy(bil.ul.id, x.id), await netSarf(bil.ulParti, e)], ['0.000', '0.000']);
    const bos = await istek<Gorunum>('depo', 'GET', `/stok/uretim-lotlari/${x.id}/soy`);
    assert.deepEqual(bos.govde.satirlar.filter((s) => s.tur === 'tuketim'), []);
  });

  test('kartsız sayım, operatör dışı: taşınan malzemenin tek lotu tüketimin alt lotudur, bileşenin lotu belirsizlik sayılmaz (Risk D7b koşul 4, 4706)', async () => {
    const { ana, bil, e } = await bilesenli();
    await baslat(e, ana.ul.id);
    const r = await terminal(e, { tur: 'saglam', adet: 2 }, false);
    assert.equal(r.durum, 200, r.mesaj ?? '');
    assert.equal((r.uyari ?? '').includes('en eski lot'), false, r.uyari ?? '');
    const sarf = await sarfHareketleri(bil.ulParti, e);
    assert.deepEqual(await soy(ana.ul.id), sarf.map((h) => ({ ust: bil.ul.id, alt: ana.ul.id, tur: 'tuketim', m: '2.000', hareket: h.id })));
  });

  test('numarasız (eski) kartla sayım: bileşen lotundan sarf olsa da bağ yazılmaz', async () => {
    const { ana, bil, e } = await bilesenli();
    const eski = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id) SELECT uretim_emri_id, 99, malzeme_id, acan_kisi_id
         FROM stok_refakat_partisi WHERE id = $1 RETURNING id`, [ana.ul.id]))!.id;
    await baslat(e, ana.ul.id);
    const r = await terminal(e, { tur: 'saglam', adet: 2, refakatPartisiId: eski }, false);
    assert.equal(r.durum, 200, r.mesaj ?? '');
    assert.ok((await sarfHareketleri(bil.ulParti, e)).length > 0, 'bileşen lotunun partisinden sarf oldu');
    assert.deepEqual(await soy(eski), []);
    assert.deepEqual(await soy(bil.ul.id), []);
  });
});
