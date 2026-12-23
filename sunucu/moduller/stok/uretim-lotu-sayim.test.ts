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
import { emirBaslat, emirSayim, operatorTerminaliyle, smartesSayimi, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { lotSonAdimlari, sayimLotuKendiliginden, sayimLotuSec } from './servis.ts';

// 4620 D7a: lotlu emrin üretim sayımı lota bağlanır (KURGU T2): sarf lotun kendi HM partisinden, çıktı lotun çıktı partisine.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = {
  depo: ['stok.giris', 'stok.transfer', 'stok.cikis', 'stok.istek', 'stok.toplama', 'etiket-merkezi.oku'],
  operator: ['stok.istek'],
};
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string }

describe('stok: üretim lotunda sayım (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let hazirlikKonumu = 0;
  let projeId = 0;
  let tip = 0;
  let neden = 0;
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
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['ULS-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ULS-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`uls-dnm-${sira}`, tur, sira, JSON.stringify({ id: `uls-dnm-${sira}`, com: { ad: `ORN sayim ${sira}` } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`SIM${sira}`, 'ORN merkez']);
    const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`SIS${sira}`, `ORN istasyon ${sira}`, im!.id]))!.id;
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist]);
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SMK${sira}`, 'Tezgah', ist]))!.id;
    return { id: ist, makine };
  }
  const revizyonlar = new Map<number, number>();
  async function emirAc(mm: number, hm: number | null, makine: number, ek: number[] = [], ekMiktar = '1'): Promise<number> {
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const revizyon = revizyonlar.get(mm) ?? (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [mm, kisiler.get('yonetici')]))!.id;
    revizyonlar.set(mm, revizyon);
    return (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: mm, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [...(hm === null ? [] : [{ malzemeNo: hm, miktar: '1' }]), ...ek.map((malzemeNo) => ({ malzemeNo, miktar: ekMiktar }))],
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
    const ul = uretimLotlariCevabi.parse((await istek('depo', 'GET', '/stok/uretim-lotlari')).govde).lotlar.find((x) => x.uretimEmriId === e)!;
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
  const sayimlar = (e: number) => o().vt.sorgu<{ tur: string; adet: number; refakat: number | null }>(
    'SELECT tur, adet, refakat_partisi_id AS refakat FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id', [e]);
  const ciktilar = (mm: number) => o().vt.sorgu<{ refakat: number | null; m: string }>(
    `SELECT p.refakat_partisi_id AS refakat, COALESCE(sum(b.miktar), 0)::text AS m FROM stok_parti p LEFT JOIN stok_bakiye b ON b.parti_id = p.id
      WHERE p.malzeme_id = $1 GROUP BY p.id ORDER BY p.id`, [mm]);
  const sarflar = (hm: number) => o().vt.sorgu<{ parti: number; m: string }>(
    "SELECT parti_id::int AS parti, miktar::text AS m FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'cikis' ORDER BY id", [hm]);

  before(async () => {
    ortam = await testVeritabaniKur('stok_ulot_sayim');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.ULSAYIM', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    tip = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ULS-TIP', 'ORN tipi', 'TAL') RETURNING id"))!.id;
    neden = (await ortam.sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ULS-HN', 'ORN neden', 992) RETURNING id"))!.id;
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

  test('kartla sayım: sayım satırı, sarf ve çıktı aynı lot (Risk D7a koşul 3)', async () => {
    const x = await istasyondaLot('6');
    await baslat(x.e, x.ul.id);
    const r = await terminal(x.e, { tur: 'saglam', adet: 3, refakatPartisiId: x.ul.id });
    assert.equal(r.durum, 200, r.mesaj ?? '');
    assert.deepEqual(await sayimlar(x.e), [{ tur: 'saglam', adet: 3, refakat: x.ul.id }]);
    assert.deepEqual(await sarflar(x.hm), [{ parti: x.ulParti, m: '3.000' }], 'sarf lotun HM partisinden');
    assert.deepEqual(await ciktilar(x.mm), [{ refakat: x.ul.id, m: '3.000' }], 'çıktı lotun partisine');
  });

  test('kartsız sayım, istasyonda tek lot: lot kendiliğinden seçilir, uyarı yok', async () => {
    const x = await istasyondaLot('6');
    await baslat(x.e, x.ul.id);
    const r = await terminal(x.e, { tur: 'saglam', adet: 2 });
    assert.deepEqual([r.durum, r.uyari], [200, null], r.mesaj ?? '');
    assert.deepEqual(await sayimlar(x.e), [{ tur: 'saglam', adet: 2, refakat: x.ul.id }]);
    assert.deepEqual(await ciktilar(x.mm), [{ refakat: x.ul.id, m: '2.000' }]);
    const eksi = await terminal(x.e, { tur: 'saglam', adet: -1 });
    assert.equal(eksi.durum, 200, eksi.mesaj ?? '');
    assert.deepEqual((await sayimlar(x.e)).map((s) => [s.adet, s.refakat]), [[2, x.ul.id], [-1, x.ul.id]], 'düzeltme de lotu taşır');
    // Eşzamanlı iki kartsız sayım: emir kilidiyle sıralanır, ikisi de aynı lota.
    const ikisi = await Promise.all([terminal(x.e, { tur: 'saglam', adet: 1 }), terminal(x.e, { tur: 'saglam', adet: 1 })]);
    assert.deepEqual(ikisi.map((r) => r.durum), [200, 200]);
    assert.ok((await sayimlar(x.e)).every((s) => s.refakat === x.ul.id));
    assert.deepEqual(await ciktilar(x.mm), [{ refakat: x.ul.id, m: '3.000' }]);
    // Hurda da lota yazılır; lotta hurda kuralı (D5c2) ayrıca uyarır.
    const hurda = await terminal(x.e, { tur: 'hurda', adet: 1, hurdaNedeniId: neden });
    assert.equal(hurda.durum, 200, hurda.mesaj ?? '');
    assert.deepEqual((await sayimlar(x.e)).at(-1), { tur: 'hurda', adet: 1, refakat: x.ul.id });
  });

  test('kartsız sayım, istasyonda iki lot, operatör: 400 ve lot numaraları; sağlam, eksi ve hurda yazılmaz, stok değişmez', async () => {
    const x = await istasyondaLot('6');
    const y = await istasyondaLot('5', x);
    await baslat(x.e, x.ul.id);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 1, refakatPartisiId: y.ul.id })).durum, 200, 'kartla ikinci lot');
    const once = { s: await sayimlar(x.e), c: await ciktilar(x.mm), h: await sarflar(x.hm) };
    for (const govde of [{ tur: 'saglam', adet: 2 }, { tur: 'saglam', adet: -1 }, { tur: 'hurda', adet: 1, hurdaNedeniId: neden }] as Sayim[]) {
      const r = await terminal(x.e, govde);
      assert.deepEqual([r.durum, r.mesaj], [400, sayimLotuSec([x.ul.lotNo, y.ul.lotNo])], JSON.stringify(govde));
    }
    assert.deepEqual({ s: await sayimlar(x.e), c: await ciktilar(x.mm), h: await sarflar(x.hm) }, once, 'red hiçbir şey yazmaz');
    // Kanal gövdeyle değiştirilemez (Risk D7a koşul 1): sayım gövdesi bilinmeyen alanı reddeder.
    assert.equal(sayimGovdesi.safeParse({ tur: 'saglam', adet: 1, operator: false }).success, false);
  });

  test('kartsız sayım, iki lot, operatör dışı kanal: en eski lot, iz ve uyarı; sayım ve çıktı aynı lot (Risk D7a koşul 2-3)', async () => {
    const x = await istasyondaLot('6');
    const y = await istasyondaLot('5', x);
    await baslat(x.e, x.ul.id);
    const r = await terminal(x.e, { tur: 'saglam', adet: 2 }, false);
    assert.deepEqual([r.durum, r.uyari], [200, sayimLotuKendiliginden(x.ul.lotNo)], r.mesaj ?? '');
    assert.deepEqual(await sayimlar(x.e), [{ tur: 'saglam', adet: 2, refakat: x.ul.id }]);
    assert.deepEqual(await ciktilar(x.mm), [{ refakat: x.ul.id, m: '2.000' }]);
    const iz = await o().vt.sorgu<{ govde: { secilen: string; adaylar: string[] } }>(
      "SELECT govde FROM denetim_kaydi WHERE yol = '/stok/uretim-lotlari/sayim-lotu' ORDER BY id DESC LIMIT 1");
    assert.deepEqual([iz[0]?.govde.secilen, iz[0]?.govde.adaylar], [x.ul.lotNo, [x.ul.lotNo, y.ul.lotNo]]);
    const sm = await o().vt.tx((db) => smartesSayimi(db, kisiler.get('yonetici')!, x.e, { tur: 'saglam', adet: 1 }, { onayKimligi: 942601, isEmriId: x.adim }));
    assert.equal(sm.uyari?.includes(sayimLotuKendiliginden(x.ul.lotNo)), true, 'SmartES sayımı reddedilmez, en eski lota yazılır');
    assert.deepEqual((await sayimlar(x.e)).map((s) => s.refakat), [x.ul.id, x.ul.id]);
  });

  test('4706: iki malzemenin birer lotu varken kartsız sayım sorulmaz; parça taşınan malzemenin lotuyla, sarf her malzemenin kendi lotundan', async () => {
    const [mm, hm, hm2] = [await kart('mamul'), await kart('hammadde'), await kart('hammadde')];
    const a = await istasyon();
    // Yan malzemenin sarfı daha çoktur: çıktı yine taşınan malzemenin lotuna girer.
    const e = await emirAc(mm, hm, a.makine, [hm2], '2');
    const x = await istasyondaLot('6', { mm, hm, a, e, lt: await malKabul(hm, '20') });
    const y = await istasyondaLot('6', { mm, hm: hm2, a, e, lt: await malKabul(hm2, '20') });
    await baslat(e, y.ul.id);
    // Yan malzemenin kartı okutulsa da kayıt aynıdır.
    for (const govde of [{ tur: 'saglam', adet: 1 }, { tur: 'saglam', adet: 1, refakatPartisiId: y.ul.id }] as Sayim[]) {
      const r = await terminal(e, govde);
      assert.deepEqual([r.durum, r.mesaj, r.uyari], [200, null, null]);
    }
    assert.deepEqual((await sayimlar(e)).map((s) => s.refakat), [x.ul.id, x.ul.id]);
    assert.deepEqual([await sarflar(hm), await sarflar(hm2)], [[x, x].map((l) => ({ parti: l.ulParti, m: '1.000' })), [y, y].map((l) => ({ parti: l.ulParti, m: '2.000' }))]);
    assert.deepEqual(await ciktilar(mm), [{ refakat: x.ul.id, m: '2.000' }]);
  });

  test('4706: yan malzemenin iki lotu varken sayım sorulmaz, başlatmada seçilen lot düşer; taşınan malzemenin iki lotu sorulur', async () => {
    const [mm, hm, hm2] = [await kart('mamul'), await kart('hammadde'), await kart('hammadde')];
    const a = await istasyon();
    const e = await emirAc(mm, hm, a.makine, [hm2]);
    const x = await istasyondaLot('6', { mm, hm, a, e, lt: await malKabul(hm, '20') });
    const y = await istasyondaLot('3', { mm, hm: hm2, a, e, lt: await malKabul(hm2, '20') });
    const z = await istasyondaLot('3', { mm, hm: hm2, a, e, lt: y.lt });
    await baslat(e, z.ul.id);
    const r = await terminal(e, { tur: 'saglam', adet: 2 });
    assert.deepEqual([r.durum, r.mesaj], [200, null]);
    assert.deepEqual([await sayimlar(e), await sarflar(hm2)], [[{ tur: 'saglam', adet: 2, refakat: x.ul.id }], [{ parti: z.ulParti, m: '2.000' }]]);
    const x2 = await istasyondaLot('2', { mm, hm, a, e, lt: x.lt });
    for (const govde of [{ tur: 'saglam', adet: 1 }, { tur: 'saglam', adet: 1, refakatPartisiId: z.ul.id }] as Sayim[]) {
      const iki = await terminal(e, govde);
      assert.deepEqual([iki.durum, iki.mesaj], [400, sayimLotuSec([x.ul.lotNo, x2.ul.lotNo])]);
    }
    assert.equal((await terminal(e, { tur: 'saglam', adet: 1, refakatPartisiId: x2.ul.id })).durum, 200);
  });

  // 4806: listenin "Bitti" rozeti bu alanlardan okunur (istemci lotBitti): elde ve yolda parçası kalmamış, kaynağı ya da sayımı olan açık lot.
  test('4806: parçası tükenen lot listede açık durumda, stoksuz ve yolda değildir; bölünmüş lotun parçası duran yarısı stokludur', async () => {
    const x = await istasyondaLot('6');
    const satir = async (id: number) => {
      const l = uretimLotlariCevabi.parse((await istek('depo', 'GET', '/stok/uretim-lotlari')).govde).lotlar.find((y) => y.id === id)!;
      return { durum: l.durum, stok: l.stok.length, yoldaki: l.yoldaki, kaliteLotu: l.kaliteLotu, kaynakVar: l.kaynakLotNo !== null, sonOp: l.sonAdim?.opNo ?? null };
    };
    const yeni = await istek<{ yeni: { id: number } } & Hata>('depo', 'POST', `/stok/uretim-lotlari/${x.ul.id}/bol`, { miktar: '2' });
    assert.equal(yeni.durum, 200, JSON.stringify(yeni.govde));
    await baslat(x.e, x.ul.id);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 4, refakatPartisiId: x.ul.id })).durum, 200);
    const acik = { durum: 'acik', stok: 1, yoldaki: null, kaliteLotu: null, kaynakVar: true };
    assert.deepEqual(await satir(x.ul.id), { ...acik, sonOp: 10 }, 'üretilen parça duruyorken stoklu');
    const p = (await o().vt.tek<{ parti: number; konum: number }>(
      'SELECT b.parti_id::int AS parti, b.konum_id AS konum FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.refakat_partisi_id = $1 AND b.malzeme_id = $2 AND b.miktar > 0', [x.ul.id, x.mm]))!;
    const c = await istek<Hata>('depo', 'POST', '/stok/cikis', { malzemeId: x.mm, konumId: p.konum, partiId: p.parti, miktar: '4', cikisNedeni: 'diger', aciklama: 'ORN çıkış' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await satir(x.ul.id), { ...acik, stok: 0, sonOp: 10 }, 'tükenen lot');
    assert.equal((await satir(yeni.govde.yeni.id)).stok, 1, 'bölünen yarısı duruyor');
  });

  test('birleşmiş lot ve başka emrin lotu aday değildir: kalan tek lot seçilir', async () => {
    const x = await istasyondaLot('6');
    const y = await istasyondaLot('5', x);
    await baslat(x.e, x.ul.id);
    await o().sahip.sorgu('UPDATE stok_refakat_partisi SET birlestigi_refakat_partisi_id = $2, birlesme_zamani = now() WHERE id = $1', [x.ul.id, y.ul.id]);
    const r = await terminal(x.e, { tur: 'saglam', adet: 1 });
    assert.equal(r.durum, 200, r.mesaj ?? '');
    assert.deepEqual((await sayimlar(x.e)).map((s) => s.refakat), [y.ul.id]);
    // Aynı istasyonda başka emrin lotu aday değildir.
    await istasyondaLot('3', { ...x, e: await emirAc(x.mm, x.hm, x.a.makine) });
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 1 })).durum, 200);
    assert.deepEqual((await sayimlar(x.e)).map((s) => s.refakat), [y.ul.id, y.ul.id]);
  });

  test('kol emirde kartsız sayım: üst emrin lotu aday değildir (üst kartı kol sayımında geçmez), sayım bugünkü gibi kartsız', async () => {
    const x = await istasyondaLot('6');
    const kol = await emirAc(x.mm, x.hm, x.a.makine);
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $1, bolunme_sira = 1 WHERE id = $2', [x.e, kol]);
    await baslat(kol, x.ul.id);
    const kartla = await terminal(kol, { tur: 'saglam', adet: 1, refakatPartisiId: x.ul.id });
    assert.deepEqual([kartla.durum, kartla.mesaj], [400, 'Bu kart üst partinin; bu alt parti için üst karttan alt parti kartı açın.'], 'üst kartı kolda reddedilir');
    const r = await terminal(kol, { tur: 'saglam', adet: 1 });
    assert.notEqual(r.mesaj, 'Bu kart üst partinin; bu alt parti için üst karttan alt parti kartı açın.', 'kartsız sayıma üst lot yazılmaz');
    assert.ok((await sayimlar(kol)).every((s) => s.refakat === null));
  });

  test('lotsuz emirde sayım değişmez: kart verilmez, lot seçilmez', async () => {
    const mm = await kart('mamul');
    const a = await istasyon();
    const e = await emirAc(mm, null, a.makine);
    const k = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
    await o().vt.tx((db) => emirBaslat(db, k, e));
    const r = await terminal(e, { tur: 'saglam', adet: 1 });
    assert.equal(r.durum, 200, r.mesaj ?? '');
    assert.deepEqual(await sayimlar(e), [{ tur: 'saglam', adet: 1, refakat: null }]);
  });

  test('son biten adım: kendi sayımı, eksiyle sıfırlanan adım, üst lottan gelen, birleşmede farklı üstler belirsiz, sayımsız null', async () => {
    const x = await istasyondaLot('6');
    await baslat(x.e, x.ul.id);
    const son = async (id: number) => (await o().vt.tx((db) => lotSonAdimlari(db, [id]))).get(id);
    assert.deepEqual(await son(x.ul.id), { sonAdim: null, belirsiz: false }, 'sayımsız');
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 2, refakatPartisiId: x.ul.id })).durum, 200);
    assert.deepEqual(await son(x.ul.id), { sonAdim: { opNo: 10, ad: 'Adım 1' }, belirsiz: false });
    // İkinci adım (OP20) sonradan eklenir; sayımı rota sırasında ileridedir.
    const op20 = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, kisi_id) VALUES ($1, 2, 20, $2, 'Adım 2', $3) RETURNING id`,
      [x.e, tip, kisiler.get('yonetici')]))!.id;
    const sayimYaz = (adet: number) => o().sahip.sorgu(
      `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, refakat_partisi_id, is_emri_id) VALUES ($1, $2, $3, 'saglam', $4, $5, $6, $7)`,
      [x.e, kisiler.get('operator'), x.a.id, adet, adet < 0, x.ul.id, op20]);
    await sayimYaz(1);
    assert.deepEqual((await son(x.ul.id))?.sonAdim?.opNo, 20);
    await sayimYaz(-1);
    assert.deepEqual((await son(x.ul.id))?.sonAdim?.opNo, 10, 'eksiyle sıfırlanan adım sayılmaz');
    // Bölme çocuğu ve birleşme: soy satırlarıyla (alt lotların kendi sayımı yok).
    let cocukSira = 90;
    const cocuk = async (ust: number[], tur: string, ek: string) => {
      cocukSira += 1;
      const id = (await o().sahip.tek<{ id: number }>(
        `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no) SELECT uretim_emri_id, $2, malzeme_id, acan_kisi_id, lot_no || $3
           FROM stok_refakat_partisi WHERE id = $1 RETURNING id`, [ust[0], cocukSira, `-${ek}`]))!.id;
      for (const u of ust) {
        await o().sahip.sorgu('INSERT INTO stok_uretim_lotu_soyu (ust_refakat_partisi_id, alt_refakat_partisi_id, tur, miktar, kisi_id) VALUES ($1, $2, $3, 1, $4)',
          [u, id, tur, kisiler.get('yonetici')]);
      }
      return id;
    };
    const a = await cocuk([x.ul.id], 'bolme', 'A');
    assert.deepEqual((await son(a))?.sonAdim?.opNo, 10, 'çocuk üstün adımını taşır');
    const b = await cocuk([x.ul.id], 'bolme', 'B');
    assert.deepEqual((await son(await cocuk([a, b], 'birlesme', 'C')))?.sonAdim?.opNo, 10, 'aynı adımdaki üstlerin birleşmesi');
    await o().sahip.sorgu(
      `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, refakat_partisi_id, is_emri_id) VALUES ($1, $2, $3, 'saglam', 1, $4, $5)`,
      [x.e, kisiler.get('operator'), x.a.id, b, op20]);
    const d = await cocuk([a, b], 'birlesme', 'D');
    assert.deepEqual(await son(d), { sonAdim: null, belirsiz: true }, 'farklı adımdaki üstler belirsiz');
    // D7e2: Üretim lotları listesi aynı son adımı ve belirsizliği taşır (Operasyon sütunu).
    const liste = uretimLotlariCevabi.parse((await istek('depo', 'GET', '/stok/uretim-lotlari')).govde).lotlar;
    const satir = (id: number) => { const l = liste.find((y) => y.id === id)!; return [l.sonAdim?.opNo ?? null, l.sonAdimBelirsiz]; };
    assert.deepEqual([satir(x.ul.id), satir(a), satir(d)], [[10, false], [10, false], [null, true]]);
  });
});
