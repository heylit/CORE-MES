import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { adetGovdesi, type AdetOnizlemeCevabi, type AdimliEmirAyrintisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { adetCozuculeriKaydet, emirAdediDegistiDinle, isEmirleriDegistiDinle, uretimEmriAc } from './disari.ts';
import { adetDegistir } from './adet-degisimi.ts';
import type { AdetCozuculeri, IsEmriGirdisi } from './disari.ts';
import { ADET_BASLAMIS, ADET_KAPALI, ADET_MALZEME, ADET_PARTI, ADET_TAKVIM, adetDegisimIhlali, adetTerminalde } from './kurallar.ts';
import type { AdetDegisimDurumu } from './kurallar.ts';

// 4474: başlamamış emrin adedi nedenle değişir. Veriler uydurmadır; saate bağlı ölçü yok (zaman yalnız dolu diye bakılır).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string; alan?: string }

const bos: AdetDegisimDurumu = { durum: 'planli', arsiv: false, ustEmirId: null, ustKayit: false, acikAltVar: false, takvimli: false, baslamis: false, terminaldekiOp: null, malzemeCikti: false };

describe('4474 adet değişimi kuralı (saf)', () => {
  test('koşulların her biri tek başına kartın iletisini verir; hiçbiri yokken null', () => {
    assert.equal(adetDegisimIhlali(bos), null);
    assert.equal(adetDegisimIhlali({ ...bos, durum: 'taslak' }), null);
    for (const d of ['bitti', 'iptal'] as const) assert.equal(adetDegisimIhlali({ ...bos, durum: d }), ADET_KAPALI, d);
    assert.equal(adetDegisimIhlali({ ...bos, arsiv: true }), ADET_KAPALI);
    assert.equal(adetDegisimIhlali({ ...bos, ustEmirId: 5 }), ADET_PARTI);
    assert.equal(adetDegisimIhlali({ ...bos, ustKayit: true }), ADET_PARTI);
    assert.equal(adetDegisimIhlali({ ...bos, acikAltVar: true }), ADET_PARTI);
    assert.equal(adetDegisimIhlali({ ...bos, takvimli: true }), ADET_TAKVIM);
    assert.equal(adetDegisimIhlali({ ...bos, baslamis: true }), ADET_BASLAMIS);
    assert.equal(adetDegisimIhlali({ ...bos, durum: 'basladi' }), ADET_BASLAMIS);
    assert.equal(adetDegisimIhlali({ ...bos, terminaldekiOp: 20 }), 'Op 20 terminalde; önce Üretim Hazırlık\'tan geri çekin.');
    assert.equal(adetDegisimIhlali({ ...bos, malzemeCikti: true }), ADET_MALZEME);
  });

  test('sıra kartın tablosudur: komşu iki koşulda öndeki kazanır', () => {
    assert.equal(adetDegisimIhlali({ ...bos, durum: 'bitti', baslamis: true }), ADET_KAPALI);
    assert.equal(adetDegisimIhlali({ ...bos, ustEmirId: 1, takvimli: true }), ADET_PARTI);
    assert.equal(adetDegisimIhlali({ ...bos, takvimli: true, baslamis: true }), ADET_TAKVIM);
    assert.equal(adetDegisimIhlali({ ...bos, baslamis: true, terminaldekiOp: 10 }), ADET_BASLAMIS);
    assert.equal(adetDegisimIhlali({ ...bos, terminaldekiOp: 10, malzemeCikti: true }), adetTerminalde(10));
  });

  test('gövde: adet tam sayı 1..1.000.000; neden kırpılır, boş ve 501 karakter reddedilir', () => {
    const g = (adet: unknown, neden = 'Yanlış adet') => adetGovdesi.safeParse({ adet, neden, surum: 1 }).success;
    assert.equal(g(1), true);
    assert.equal(g(1_000_000), true);
    for (const x of [0, -1, 2.5, 1_000_001, '5']) assert.equal(g(x), false, String(x));
    assert.equal(g(5, '   '), false);
    assert.equal(g(5, 'x'.repeat(500)), true);
    assert.equal(g(5, 'x'.repeat(501)), false);
    assert.equal(adetGovdesi.parse({ adet: 5, neden: '  Müşteri arttırdı  ', surum: 1 }).neden, 'Müşteri arttırdı');
  });
});

describe('4474 adet değişimi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();
  let tipId = 0;
  let urunNo = 0;
  let hmA = 0;
  let hmB = 0;
  let rev = 0;
  let statu = 0;
  let gercek: AdetCozuculeri | null = null;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, istekKimligi?: string): Promise<Cevap<T>> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`,
      headers: { cookie: cerezler.get(ad) ?? '', ...(istekKimligi === undefined ? {} : { 'istek-kimligi': istekKimligi }) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    kullanicilar.set(kullaniciAdi, k);
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
  }
  const kart = async (sira: number, tur: string, ad: string): Promise<number> => (await o().sahip.tek<{ no: number }>(
    `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
     VALUES ($1, $2, 'ADT-', $3, 'aktif', $4, $5, $5) RETURNING no`,
    [`adt-${sira}`, tur, sira, JSON.stringify({ id: `adt-${sira}`, com: { ad, birim: 'adet' } }), yoneticiId]))!.no;
  const ac = async (adet = 3): Promise<number> => {
    const k = kullanicilar.get('planlama_proje')!;
    const adim: IsEmriGirdisi = {
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak: null, ayarSuresiDk: '10.00', birimSureDk: '1.5000',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      bilesenler: [{ malzemeNo: hmA, miktar: '2' }, { malzemeNo: hmB, miktar: '0.5' }],
    };
    return (await o().vt.tx((db) => uretimEmriAc(db, k, {
      projeId, malzemeNo: urunNo, adet, teslim: null, oncelik: 3, kaynakRotaRevizyonId: rev, isEmirleri: [adim],
    }))).uretimEmriId;
  };
  const ayrinti = async (id: number): Promise<AdimliEmirAyrintisi> => {
    const c = await istek<{ emir: AdimliEmirAyrintisi }>('planlama_proje', 'GET', `/adimli-emirler/${id}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.emir;
  };
  const onizle = (id: number, adet: number | string, kisi = 'planlama_proje') =>
    istek<AdetOnizlemeCevabi & Hata>(kisi, 'GET', `/adimli-emirler/${id}/adet-onizleme?adet=${String(adet)}`);
  const degistir = (id: number, govde: Record<string, unknown>, kisi = 'planlama_proje', istekKimligi?: string) =>
    istek<{ emir: AdimliEmirAyrintisi } & Hata>(kisi, 'POST', `/adimli-emirler/${id}/adet`, govde, istekKimligi ?? randomUUID());
  const izler = async (id: number) => o().sahip.sorgu<{ eski: number; yeni: number; kisi: number; neden: string; zaman: Date | null }>(
    'SELECT eski_adet AS eski, yeni_adet AS yeni, kisi_id AS kisi, neden, zaman FROM uretim_emirleri_adet_degisimi WHERE uretim_emri_id = $1 ORDER BY id', [id]);
  const adetOku = async (id: number) => (await o().sahip.tek<{ adet: number; surum: number }>('SELECT adet, surum FROM uretim_emri WHERE id = $1', [id]))!;
  const ayrilan = async (id: number) => (await o().sahip.sorgu<{ malzeme: number; statu: number | null; miktar: string }>(
    'SELECT malzeme_id AS malzeme, statu_id AS statu, miktar::text FROM stok_rezerve WHERE uretim_emri_id = $1 ORDER BY malzeme_id, statu_id NULLS FIRST', [id]))
    .map((r) => [r.malzeme, r.statu, Number(r.miktar)]);
  // Arkon yayını ve stok teslimi kurulumu bu testin konusu değildir: gerçek çözücü sarılır, yalnız o koşul değiştirilir.
  const sar = (ek: Partial<AdetCozuculeri>) => { adetCozuculeriKaydet({ ...gercek!, ...ek }); };

  before(async () => {
    ortam = await testVeritabaniKur('uretim_adet_degisimi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.ADET', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator']] as const) await kisiEkle(ad, rol);
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ADTM', 'Deneme Merkezi') RETURNING id");
    const ist = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ADTI', 'Deneme İstasyonu', $1) RETURNING id", [im?.id]))!.id;
    tipId = (await ortam.sahip.tek<{ id: number }>(
      `INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup, varsayilan_ayar_dk, varsayilan_birim_dk, varsayilan_istasyon_id)
       VALUES ('ADT-T', 'Deneme tipi', 'TAL', 7, 2, $1) RETURNING id`, [ist]))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ADT-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = await kart(1, 'mamul', 'Deneme mamul');
    hmA = await kart(2, 'hammadde', 'Deneme çubuk');
    hmB = await kart(3, 'hammadde', 'Deneme vida');
    rev = (await ortam.sahip.tek<{ id: number }>("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id", [urunNo, yoneticiId]))!.id;
    statu = (await ortam.sahip.tek<{ id: number }>("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ADT-2', 'Kesim', 'g1', '#112233', 'HM') RETURNING id"))!.id;
    gercek = adetCozuculeriKaydet(null);
    adetCozuculeriKaydet(gercek);
    assert.ok(gercek !== null, 'kablolama adet çözücüsünü bağlamalı');
  });
  after(async () => { adetCozuculeriKaydet(gercek); await ortam?.kaldir(); });

  test('ön izleme 3 -> 5: ihtiyaç iki adetle, plan bayat işareti planlı emirde; kayıt yazılmaz', async () => {
    const id = await ac(3);
    const once = await adetOku(id);
    const c = await onizle(id, 5);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.engel, null);
    assert.equal(c.govde.adet, 3);
    assert.equal(c.govde.planBayat, true);
    const satir = (m: number) => c.govde.ihtiyac.find((x) => x.malzemeNo === m);
    assert.equal(Number(satir(hmA)?.eski), 6);
    assert.equal(Number(satir(hmA)?.yeni), 10);
    assert.equal(Number(satir(hmB)?.eski), 1.5);
    assert.equal(Number(satir(hmB)?.yeni), 2.5);
    assert.equal(satir(hmA)?.birim, 'adet');
    assert.deepEqual(await adetOku(id), once);
    assert.deepEqual(await izler(id), []);
  });

  test('ön izleme 5 -> 2: ayrılan 10 çubuktan yeni ihtiyacı (4) aşan 6 serbest kalacak', async () => {
    const id = await ac(5);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 10)', [hmA, id]);
    const c = await onizle(id, 2);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(c.govde.serbestKalan.map((x) => [x.malzemeNo, Number(x.miktar)]), [[hmA, 6]]);
  });

  test('ön izleme 400 (sıfır, kesirli) ve 403 (düzenleme yetkisi yok)', async () => {
    const id = await ac(3);
    assert.equal((await onizle(id, 0)).durum, 400);
    assert.equal((await onizle(id, '2.5')).durum, 400);
    assert.equal((await onizle(id, 5, 'operator')).durum, 403);
  });

  test('komut 3 -> 5: adet, sürüm, iz (eski, yeni, kişi, kırpılmış neden, an) ve genel defterde adet alanı', async () => {
    const id = await ac(3);
    const e = await ayrinti(id);
    const c = await degistir(id, { adet: 5, neden: '  Müşteri arttırdı ', surum: e.surum });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.emir.adet, 5);
    assert.equal(c.govde.emir.surum, e.surum + 1);
    const iz = await izler(id);
    assert.equal(iz.length, 1);
    assert.deepEqual([iz[0]!.eski, iz[0]!.yeni, iz[0]!.kisi, iz[0]!.neden], [3, 5, kullanicilar.get('planlama_proje')!.id, 'Müşteri arttırdı']);
    assert.ok(iz[0]!.zaman instanceof Date);
    const defter = await o().sahip.sorgu<{ alanlar: Record<string, { eski: unknown; yeni: unknown }> }>(
      "SELECT alanlar FROM denetim_degisiklik WHERE tablo = 'uretim_emri' AND islem = 'guncelle' AND anahtar->>'id' = $1 AND alanlar ? 'adet'", [String(id)]);
    assert.equal(defter.length, 1);
    assert.deepEqual([defter[0]!.alanlar['adet']!.eski, defter[0]!.alanlar['adet']!.yeni], [3, 5]);
  });

  test('emir ayrıntısı adet değişimlerini sırayla kişi ve nedenle verir; denetim yetkisi olmayan da görür', async () => {
    const id = await ac(3);
    const e = await ayrinti(id);
    assert.equal((await degistir(id, { adet: 5, neden: 'Bir', surum: e.surum })).durum, 200);
    assert.equal((await degistir(id, { adet: 4, neden: 'İki', surum: e.surum + 1 })).durum, 200);
    assert.equal(kullanicilar.get('operator')!.islemler.includes('denetim.oku' as never), false);
    const c = await istek<{ adetDegisimleri?: { eski: number; yeni: number; neden: string; kisi: { id: number; ad: string } }[] }>('operator', 'GET', `/uretim-emirleri/${id}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(c.govde.adetDegisimleri?.map((a) => [a.eski, a.yeni, a.neden, a.kisi.id]),
      [[3, 5, 'Bir', kullanicilar.get('planlama_proje')!.id], [5, 4, 'İki', kullanicilar.get('planlama_proje')!.id]]);
  });

  test('aynı adet: 200, sürüm ve iz değişmez, olay yayılmaz', async () => {
    const id = await ac(3);
    const e = await ayrinti(id);
    let olay = 0;
    const birak = emirAdediDegistiDinle(async () => { olay += 1; });
    try {
      const c = await degistir(id, { adet: 3, neden: 'Deneme', surum: e.surum });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal(c.govde.emir.surum, e.surum);
    } finally { birak(); }
    assert.equal(olay, 0);
    assert.deepEqual(await izler(id), []);
  });

  test('400 adet ve neden; 403 yetkisiz; 409 eski sürüm; hiçbiri adet ya da iz değiştirmez', async () => {
    const id = await ac(3);
    const e = await ayrinti(id);
    const sifir = await degistir(id, { adet: 0, neden: 'x', surum: e.surum });
    assert.equal(sifir.durum, 400);
    const nedensiz = await degistir(id, { adet: 5, neden: '  ', surum: e.surum });
    assert.equal(nedensiz.durum, 400);
    assert.equal((await degistir(id, { adet: 5, neden: 'x', surum: e.surum }, 'operator')).durum, 403);
    assert.equal((await degistir(id, { adet: 5, neden: 'x', surum: e.surum + 3 })).durum, 409);
    assert.equal((await adetOku(id)).adet, 3);
    assert.deepEqual(await izler(id), []);
  });

  test('409 koşulları komutta ve ön izlemede aynı iletiyle; adet ve iz değişmez', async () => {
    const dene = async (id: number, ileti: string) => {
      const e = await adetOku(id);
      const on = await onizle(id, 7);
      assert.equal(on.durum, 200, JSON.stringify(on.govde));
      assert.equal(on.govde.engel, ileti);
      const c = await degistir(id, { adet: 7, neden: 'Deneme', surum: e.surum });
      assert.equal(c.durum, 409, JSON.stringify(c.govde));
      assert.equal(c.govde.mesaj, ileti);
      assert.equal((await adetOku(id)).adet, e.adet);
      assert.deepEqual(await izler(id), []);
    };
    const baslamis = await ac(3);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE uretim_emri_id = $1", [baslamis]);
    await dene(baslamis, ADET_BASLAMIS);
    const fasonlu = await ac(3);
    const fasonAdimi = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [fasonlu]))!.id;
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, kisi_id, zaman) VALUES ($1, 'gidis', 2, $2, now())", [fasonAdimi, yoneticiId]);
    await dene(fasonlu, ADET_MALZEME);
    const kapali = await ac(3);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [kapali]);
    await dene(kapali, ADET_KAPALI);
    const ana = await ac(3);
    const parti = await ac(3);
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = 1 WHERE id = $1', [parti, ana]);
    await dene(parti, ADET_PARTI);
    await dene(ana, ADET_PARTI);
    const terminalde = await ac(3);
    const termAdimi = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [terminalde]))!.id;
    sar({ terminaldekiAdimlar: async () => new Set([termAdimi]) });
    try { await dene(terminalde, adetTerminalde(10)); } finally { adetCozuculeriKaydet(gercek); }
    const teslimli = await ac(3);
    sar({ malzemeCiktiMi: async (_db, emirId) => emirId === teslimli });
    try { await dene(teslimli, ADET_MALZEME); } finally { adetCozuculeriKaydet(gercek); }
  });

  test('ön izleme engelsiz okunduktan sonra paket terminale giderse komut 409 (koşul kilitten sonra okunur)', async () => {
    const id = await ac(3);
    const e = await adetOku(id);
    assert.equal((await onizle(id, 5)).govde.engel, null);
    const adim = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [id]))!.id;
    sar({ terminaldekiAdimlar: async () => new Set([adim]) });
    try {
      const c = await degistir(id, { adet: 5, neden: 'Deneme', surum: e.surum });
      assert.equal(c.durum, 409, JSON.stringify(c.govde));
    } finally { adetCozuculeriKaydet(gercek); }
    assert.equal((await adetOku(id)).adet, 3);
  });

  test('aynı istek kimliği iki kez: tek değişiklik, tek iz, sürüm bir kez artar', async () => {
    const id = await ac(3);
    const e = await adetOku(id);
    const kimlik = '7c1d6f2e-0000-4000-8000-000000004474';
    const a = await degistir(id, { adet: 4, neden: 'Deneme', surum: e.surum }, 'planlama_proje', kimlik);
    const b = await degistir(id, { adet: 4, neden: 'Deneme', surum: e.surum }, 'planlama_proje', kimlik);
    assert.equal(a.durum, 200, JSON.stringify(a.govde));
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    assert.equal((await izler(id)).length, 1);
    assert.equal((await adetOku(id)).surum, e.surum + 1);
  });

  test('taslak emir değişir; bölünüp geri katılmış (kolsuz) emir değişir', async () => {
    const taslak = await ac(3);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE id = $1", [taslak]);
    assert.equal((await degistir(taslak, { adet: 4, neden: 'Deneme', surum: (await adetOku(taslak)).surum })).durum, 200);
    const ana = await ac(3);
    const kol = await ac(1);
    await o().sahip.sorgu("UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = 1, durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [kol, ana]);
    assert.equal((await degistir(ana, { adet: 6, neden: 'Deneme', surum: (await adetOku(ana)).surum })).durum, 200);
  });

  test('stok: 5 -> 2, ayrılan önce serbestten sonra statülüden azalır; ihtiyaç kadar kalır, kayıt nedenle yazılır', async () => {
    const id = await ac(5);
    // Çubuk ihtiyacı 10 -> 4: serbest 3 + statülü 7 ayrılı; fark 6 önce serbest 3, sonra statülü 3. Vida ihtiyacı 2.5 -> 1, ayrılan 1 (dokunulmaz).
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $3, 3), ($1, $2, $3, 7), ($4, NULL, $3, 1)', [hmA, statu, id, hmB]);
    const c = await degistir(id, { adet: 2, neden: 'Fazla açıldı', surum: (await adetOku(id)).surum });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await ayrilan(id), [[hmA, statu, 4], [hmB, null, 1]]);
    const kayit = await o().sahip.sorgu<{ tur: string; miktar: string; neden: string; statu: number | null }>(
      'SELECT tur, miktar::text, neden, statu_id AS statu FROM stok_rezerve_kaydi WHERE uretim_emri_id = $1 ORDER BY id', [id]);
    assert.deepEqual(kayit.map((k) => [k.tur, Number(k.miktar), k.statu]), [['kaldir', 3, null], ['kaldir', 3, statu]]);
    assert.match(kayit[0]!.neden, /^Emir adedi azaldı: .+ 5 -> 2$/);
  });

  test('stok: 3 -> 5 artışta ayırma eklenmez', async () => {
    const id = await ac(3);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 6)', [hmA, id]);
    assert.equal((await degistir(id, { adet: 5, neden: 'Deneme', surum: (await adetOku(id)).surum })).durum, 200);
    assert.deepEqual(await ayrilan(id), [[hmA, null, 6]]);
  });

  test('stok dinleyicisi hata atarsa bütün işlem geri döner', async () => {
    const id = await ac(3);
    const e = await adetOku(id);
    const birak = emirAdediDegistiDinle(async () => { throw new Error('deneme reddi'); });
    try {
      const c = await degistir(id, { adet: 4, neden: 'Deneme', surum: e.surum });
      assert.ok(c.durum >= 500, JSON.stringify(c.govde));
    } finally { birak(); }
    assert.deepEqual(await adetOku(id), e);
    assert.deepEqual(await izler(id), []);
  });

  test('1.000.000 adette ihtiyaç taşmaz', async () => {
    const id = await ac(3);
    const c = await onizle(id, 1_000_000);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(Number(c.govde.ihtiyac.find((x) => x.malzemeNo === hmA)?.yeni), 2_000_000);
  });

  test('defter yalnız eklenir', async () => {
    await assert.rejects(o().sahip.sorgu('UPDATE uretim_emirleri_adet_degisimi SET yeni_adet = 9'));
    await assert.rejects(o().sahip.sorgu('DELETE FROM uretim_emirleri_adet_degisimi'));
  });

  // Test teslim bakışı (D1) eksikleri.
  test('sayımı yazılmış ama adımı "bekliyor" emir başlamış sayılır', async () => {
    const id = await ac(3);
    const adim = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [id]))!.id;
    const ist = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyon WHERE kod = 'ADTI'"))!.id;
    await o().sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, is_emri_id) VALUES ($1, $2, $3, 'saglam', 1, $4)", [id, yoneticiId, ist, adim]);
    assert.equal((await o().sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [adim]))!.durum, 'bekliyor');
    assert.equal((await onizle(id, 5)).govde.engel, ADET_BASLAMIS);
    const c = await degistir(id, { adet: 5, neden: 'Deneme', surum: (await adetOku(id)).surum });
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.equal(c.govde.mesaj, ADET_BASLAMIS);
  });

  test('komut plan "güncel değil" olayını emrin kimliğiyle yayar', async () => {
    const id = await ac(3);
    const gelen: number[] = [];
    const birak = isEmirleriDegistiDinle(async (_db, olay) => { gelen.push(olay.uretimEmriId); });
    try {
      assert.equal((await degistir(id, { adet: 4, neden: 'Deneme', surum: (await adetOku(id)).surum })).durum, 200);
    } finally { birak(); }
    assert.deepEqual(gelen, [id]);
  });

  test('servis yetkiyi kendisi denetler: düzenleme yetkisi olmayan YETKI_YOK (403), adet aynı', async () => {
    const id = await ac(3);
    const e = await adetOku(id);
    await assert.rejects(o().vt.tx((db) => adetDegistir(db, kullanicilar.get('operator')!, id, { adet: 5, neden: 'Deneme', surum: e.surum })),
      (h: { kod?: string }) => h.kod === 'YETKI_YOK');
    assert.equal((await adetOku(id)).adet, 3);
  });

  test('plan bayat işareti ve plan payı uyarısı yalnız planlı emirde; taslakta yok', async () => {
    const planli = await ac(3);
    const p = await onizle(planli, 5);
    assert.equal(p.govde.planBayat, true);
    assert.ok(p.govde.uyarilar.includes('Plan yeniden yapılana kadar makine payları eski adette kalır.'));
    const taslak = await ac(3);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE id = $1", [taslak]);
    const t = await onizle(taslak, 5);
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.equal(t.govde.planBayat, false);
    assert.deepEqual(t.govde.uyarilar, []);
  });

  test('uyarılar: refakat kartı yeni adetten büyükse, bağlı talep ve sipariş, açık sevk kalemi', async () => {
    const id = await ac(3);
    sar({
      refakatKartlari: async () => [{ no: 'ORN-RK-1', adet: 4 }, { no: 'ORN-RK-2', adet: 5 }, { no: 'ORN-RK-3', adet: null }],
      tedarikler: async () => [{ asama: 'talep', talepNo: 'ORN-TLP-1', siparisNo: null }, { asama: 'siparis', talepNo: 'ORN-TLP-2', siparisNo: 'ORN-SAS-2' }],
      acikSevkVar: async (_db, emirId) => emirId === id,
    });
    try {
      const c = await onizle(id, 4);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(c.govde.uyarilar, [
        'Talep ORN-TLP-1 değişmez; miktarı satın alma düzeltir.',
        'Sipariş ORN-SAS-2 (talep ORN-TLP-2) değişmez; miktarı satın alma düzeltir.',
        'Kart ORN-RK-2 5 adet; iptal edip yeniden basın.',
        'Plan yeniden yapılana kadar makine payları eski adette kalır.',
        'Emrin açık sevk kalemi var; sevk adedini denetleyin.',
      ]);
    } finally { adetCozuculeriKaydet(gercek); }
  });

  test('uyarı: sipariş kalemini aşan adet; aşmayan adette yok', async () => {
    const id = await ac(3);
    const firma = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
    const siparis = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ('SP-ORN-4474', 'onayli', $1, current_date, current_date + 30, 20, $2, $2, now()) RETURNING id`, [firma, yoneticiId]))!.id;
    const satir = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 4, 5) RETURNING id', [siparis, urunNo]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [id, satir]);
    assert.ok((await onizle(id, 5)).govde.uyarilar.includes('Kalem 4, açık emirler 0; 1 adet fazla açılıyor.'));
    assert.ok(!(await onizle(id, 4)).govde.uyarilar.some((u) => u.startsWith('Kalem ')));
  });

  test('engelli emirde uyarı listesi boş', async () => {
    const id = await ac(3);
    const adim = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [id]))!.id;
    sar({ terminaldekiAdimlar: async () => new Set([adim]), acikSevkVar: async () => true, refakatKartlari: async () => [{ no: 'ORN-RK-9', adet: 9 }] });
    try {
      const c = await onizle(id, 2);
      assert.equal(c.govde.engel, adetTerminalde(10));
      assert.deepEqual(c.govde.uyarilar, []);
    } finally { adetCozuculeriKaydet(gercek); }
  });

  test('serbest kalan yalnız fazla varsa satır olur; ayrılan yeni ihtiyaca eşitken boş', async () => {
    const id = await ac(5);
    // 2 adette ihtiyaç: çubuk 4, vida 1.
    sar({ ayrilanlar: async () => new Map([[hmA, '4.0000'], [hmB, '1.0000']]) });
    try { assert.deepEqual((await onizle(id, 2)).govde.serbestKalan, []); } finally { adetCozuculeriKaydet(gercek); }
    sar({ ayrilanlar: async () => new Map([[hmA, '5.0000'], [hmB, '1.0000']]) });
    try {
      assert.deepEqual((await onizle(id, 2)).govde.serbestKalan.map((x) => [x.malzemeNo, Number(x.miktar)]), [[hmA, 1]]);
    } finally { adetCozuculeriKaydet(gercek); }
  });
});
