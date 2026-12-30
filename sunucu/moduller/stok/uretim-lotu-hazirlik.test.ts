import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { malzemeIstegiCevabi, toplamaAyrintiCevabi, uretimLotlariCevabi, uretimLotuBirlesmeCevabi, uretimLotuSoyuCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { ToplamaAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { HataliLotSecimi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { DEFTER_FARKI_SECIMI } from './sorgular/ortak/sorgular.ts';
import { BIRLESMIS_LOT, HURDA_LOTU, KARANTINA_BEKLER, LOT_AKISI_ESKI_YOL, LOT_HEDEFI_ISTASYON, LOT_KARISIK_LISTE, kararliKarantina, numaraDegisti } from './uretim-lotu-kurallar.ts';
import { binde } from './kurallar.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { hareketYaz } from './sorgular.ts';
import { ISTEK_HAZIRLANDI, istasyonKonumuBul } from './servis/teslim.ts';
import { teslimAl as teslimAlServisi, teslimGonder } from './servis/uretim.ts';
import { KARANTINA_BAGSIZ, karantinaAyir, karantinaKarari, type KarantinaIstegi, type KarantinaKarariIstegi } from './servis/uretim-lotu.ts';

// 4620 D2: üretim lotu hazırlıkta doğar (madde 11a). Lotlu emrin HM isteği depo konumunda hazırlanır; liste bitince her toplanan adım
// emre bir UL doğurur, HM aynı konumda kaynak lottan UL'nin kendi partisine tek transferle (hedef_parti_id) geçer, istek "hazırlandı" olur.
// Ayar kapalıyken ve eski kartı olan emirde akış değişmez; lotlu emirde eski yollar numarasız kart açmaz.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = {
  depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama', 'stok.geri-al', 'etiket-merkezi.oku'],
  operator: ['stok.istek'],
};
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string }

describe('stok: üretim lotu hazırlıkta doğar (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let hazirlikKonumu = 0;
  let ikinciHazirlik = 0;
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
  async function kart(tur: 'hammadde' | 'sarf' | 'mamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['ULH-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ULH-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`ulh-dnm-${sira}`, tur, sira, JSON.stringify({ id: `ulh-dnm-${sira}`, com: { ad: `ORN hazirlik ${sira}` } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(): Promise<number> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`UIM${sira}`, 'ORN merkez']);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`UIS${sira}`, `ORN istasyon ${sira}`, im!.id]))!.id;
  }
  const emir = async (istasyonId: number): Promise<number> =>
    (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ORN-P1', 'ORN parca', 10, $1, $2) RETURNING id", [istasyonId, kisiler.get('yonetici')]))!.id;
  const malKabul = async (malzemeId: number, miktar: string): Promise<{ partiId: number; lotNo: string }> => {
    const c = await istek<Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const p = (await o().vt.tek<{ id: number; lot_no: string }>('SELECT id::int, lot_no FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [malzemeId]))!;
    return { partiId: p.id, lotNo: p.lot_no };
  };
  const akis = (acik: boolean) => o().sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', $1::jsonb, min(id) FROM kisi
     ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(acik)]);
  const istekAc = async (malzemeId: number, istasyonId: number, uretimEmriId: number | null, miktar: string) => {
    const c = await istek<Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId, miktar, istasyonId, uretimEmriId, not: null, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return malzemeIstegiCevabi.parse(c.govde).istek;
  };
  const istekOku = async (id: number) => malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${id}`)).govde).istek;
  const listeAc = (istekIdler: number[], hedef: Record<string, number>) =>
    istek<ToplamaAyrintiCevabi & Hata>('depo', 'POST', '/stok/toplamalar', { ad: 'ORN hazirlik', kalemler: [], istekIdler, hedef });
  async function toplaVeBitir(t: ToplamaAyrintiCevabi): Promise<Cevap<ToplamaAyrintiCevabi & Hata>> {
    let surum = t.toplama.surum;
    for (const a of t.adimlar) {
      const c = await istek<ToplamaAyrintiCevabi & Hata>('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/adimlar/${a.id}/topla`, { surum });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      surum = c.govde.toplama.surum;
    }
    return istek<ToplamaAyrintiCevabi & Hata>('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/kapat`, { surum, durum: 'bitti' });
  }
  const bakiye = async (malzemeId: number, konumId: number, partiId: number): Promise<number> =>
    Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3',
      [malzemeId, konumId, partiId]))!.m);
  const defterFarki = async (malzemeId: number): Promise<unknown[]> =>
    o().vt.sorgu(`SELECT * FROM (${DEFTER_FARKI_SECIMI}) f WHERE f.malzeme_id = $1`, [malzemeId]);
  const lotlar = async () => uretimLotlariCevabi.parse((await istek('depo', 'GET', '/stok/uretim-lotlari')).govde).lotlar;
  const emirLotlu = async (id: number): Promise<boolean> =>
    (await o().vt.tek<{ v: boolean }>('SELECT EXISTS (SELECT 1 FROM stok_uretim_lotu_emri WHERE uretim_emri_id = $1) AS v', [id]))!.v;

  // Lotlu emrin hazırlığı: HM kabulde, istek emre bağlı, liste depo hazırlık konumuna.
  async function hazirlik(miktar = '4') {
    const h = await kart('hammadde');
    const lt = await malKabul(h, '10');
    const a = await istasyon();
    const e = await emir(a);
    const i = await istekAc(h, a, e, miktar);
    return { h, lt, a, e, i };
  }

  // Eşzamanlı testler: kilidi tutan bağlantıyı (doğrudan ya da onu bekleyen istek üzerinden) bekleyen oturumlar sayılır. Test şemaları aynı
  // veritabanında olduğundan CI'da öteki dosyaların kilit beklemesi sayılmasın (Windows D6 h kırığı). Tur sınırı yalnız takılmayı keser;
  // koşul gelmezse test düşer (sessizce sırasız koşmaz).
  async function kilitBekleyenler(tutan: Db, en: number): Promise<void> {
    const pid = (await tutan.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
    for (let tur = 0; tur < 6000; tur += 1) {
      const n = Number((await o().vt.tek<{ n: string }>(
        `WITH RECURSIVE b(pid) AS (SELECT $1::int UNION SELECT a.pid FROM pg_stat_activity a JOIN b ON b.pid = ANY(pg_blocking_pids(a.pid)))
         SELECT (count(*) - 1)::text AS n FROM b`, [pid]))!.n);
      if (n >= en) return;
      await new Promise((r) => { setTimeout(r, 10); });
    }
    assert.fail(`${String(en)} işlem kilitte beklemedi.`);
  }

  before(async () => {
    ortam = await testVeritabaniKur('stok_ulot_hazirlik');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator']) await kisiEkle(rol);
    await malKabulAlaniCiz(ortam.vt);
    hazirlikKonumu = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT depo_id, 'ORN-HZR', 'ORN hazirlik', 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL' RETURNING id"))!.id;
    ikinciHazirlik = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT depo_id, 'ORN-HZR2', 'ORN hazirlik 2', 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL' RETURNING id"))!.id;
    await akis(true);
  });
  after(async () => { await ortam?.kaldir(); });

  test('lotlu istek depoda hazırlanır; liste bitince UL doğar, HM aynı konumda UL partisine geçer, istek hazırlandı, defter tutar', async () => {
    const { h, lt, a, e, i } = await hazirlik('4');
    const istasyona = await listeAc([i.id], { istasyonId: a });
    assert.equal(istasyona.durum, 400, JSON.stringify(istasyona.govde));
    assert.equal(istasyona.govde.mesaj, LOT_HEDEFI_ISTASYON);
    assert.equal(await emirLotlu(e), false, 'reddedilen hazırlık emri akışa sokmaz (işlem geri döndü)');
    const t = await listeAc([i.id], { konumId: hazirlikKonumu });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.equal(await emirLotlu(e), true, 'emir ilk hazırlıkta akışa girer (T7)');
    const bitti = await toplaVeBitir(toplamaAyrintiCevabi.parse(t.govde));
    assert.equal(bitti.durum, 200, JSON.stringify(bitti.govde));
    const sonra = await istekOku(i.id);
    assert.deepEqual([sonra.durum, sonra.karsilanan], ['hazirlandi', '4.000']);
    const l = (await lotlar()).filter((x) => x.uretimEmriId === e);
    assert.equal(l.length, 1);
    const ul = l[0]!;
    assert.match(ul.lotNo, /^UL-\d{7}$/);
    assert.equal(ul.kaynakLotNo, lt.lotNo, 'kaynak lot LT');
    assert.equal(ul.malzemeId, h);
    const ulParti = (await o().vt.tek<{ id: number; lot_no: string }>('SELECT id::int, lot_no FROM stok_parti WHERE refakat_partisi_id = $1', [ul.id]))!;
    assert.equal(ulParti.lot_no, ul.lotNo, 'UL partisinin numarası UL numarası');
    assert.equal(await bakiye(h, hazirlikKonumu, lt.partiId), 0, 'LT hazırlık konumunda kalmadı');
    assert.equal(await bakiye(h, hazirlikKonumu, ulParti.id), 4, 'HM UL partisinde');
    const devir = (await o().vt.sorgu<{ id: number; tur: string; parti_id: number; hedef_parti_id: number; kaynak_konum_id: number; hedef_konum_id: number; uretim_emri_id: number }>(
      'SELECT id::int, tur, parti_id::int, hedef_parti_id::int, kaynak_konum_id, hedef_konum_id, uretim_emri_id FROM stok_hareketi WHERE hedef_parti_id IS NOT NULL AND malzeme_id = $1', [h]));
    assert.equal(devir.length, 1, 'tek devir hareketi');
    assert.deepEqual([devir[0]!.tur, devir[0]!.parti_id, devir[0]!.hedef_parti_id, devir[0]!.kaynak_konum_id, devir[0]!.hedef_konum_id, devir[0]!.uretim_emri_id],
      ['transfer', lt.partiId, ulParti.id, hazirlikKonumu, hazirlikKonumu, e]);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_malzeme_fisi_hareketi WHERE hareket_id = $1', [devir[0]!.id]))!.n, 0,
      'aynı konumda devir Logo fişi açmaz (ambar adayı elenir)');
    assert.deepEqual(await defterFarki(h), [], 'defter farkı yok (COALESCE)');
    // Hareket izi UL partisiyle de bulunur.
    const iz = await istek<{ satirlar: { id: number }[] }>('depo', 'GET', `/stok/hareketler?partiId=${ulParti.id}`);
    assert.equal(iz.durum, 200, JSON.stringify(iz.govde));
    assert.ok(iz.govde.satirlar.some((x) => x.id === devir[0]!.id), 'devir UL partisinin izinde');
    // Hazırlanan istek ikinci kez listeye alınmaz, elle teslim ya da iptal edilmez.
    const ikinci = await listeAc([i.id], { konumId: hazirlikKonumu });
    assert.equal(ikinci.durum, 409, JSON.stringify(ikinci.govde));
    for (const gecis of ['teslim-et', 'iptal-et']) {
      const c = await istek<Hata>('depo', 'POST', `/stok/malzeme-istekleri/${i.id}/${gecis}`, { surum: sonra.surum, ...(gecis === 'teslim-et' ? { karsilanan: '4' } : {}) });
      assert.equal(c.durum, 409, `${gecis}: ${JSON.stringify(c.govde)}`);
      assert.equal(c.govde.mesaj, ISTEK_HAZIRLANDI);
    }
    // Sonraki hazırlık (başka konumda) UL partisini kaynak olarak önermez (Risk madde 11 notu 2).
    const i2 = await istekAc(h, a, e, '9');
    const t2 = toplamaAyrintiCevabi.parse((await listeAc([i2.id], { konumId: ikinciHazirlik })).govde);
    assert.ok(t2.adimlar.every((x) => x.partiId !== ulParti.id), 'UL partisi toplanmaz');
    assert.equal(t2.kalemler[0]!.eksik, '3', 'LT kalan 6; UL partisindeki 4 sayılmaz');
  });

  test('rota ve MM revizyonu lot doğarken donar; emrin revizyonu sonra değişse de lot değişmez', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '5');
    const a = await istasyon();
    const e = await emir(a);
    const kisi = kisiler.get('yonetici');
    const mamul = await kart('mamul');
    // Her revizyon ayrı karta: tek açık revizyon kuralına takılmadan iki taslak (emir yalnız kimliği taşır).
    const rev = async (harf: string, malzeme: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', $2, $3) RETURNING id", [malzeme, harf, kisi]))!.id;
    const belge = (await o().sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN resim', 'teknik-resim', $1) RETURNING id", [kisi]))!.id;
    const cizim = async (sira: number) => {
      const ozet = randomUUID().replaceAll('-', '').padEnd(64, '0');
      await o().sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, 'pdf', $2)", [ozet, kisi]);
      return (await o().sahip.tek<{ id: number }>(
        "INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, yukleyen_id) VALUES ($1, $2, $3, 'pdf', $4) RETURNING id", [belge, sira, ozet, kisi]))!.id;
    };
    const emriRevizeEt = async (rota: number, kod: string, sira: number) => o().sahip.sorgu(
      'UPDATE uretim_emri SET malzeme_no = $6, kaynak_rota_revizyonu_id = $2, parca_revizyon_kodu = $3, parca_cizim_belge_id = $4, parca_cizim_revizyon_id = $5 WHERE id = $1',
      [e, rota, kod, belge, await cizim(sira), mamul]);
    const ilk = await rev('A', mamul);
    await emriRevizeEt(ilk, 'C', 1);
    const i = await istekAc(h, a, e, '2');
    const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
    assert.equal((await toplaVeBitir(t)).durum, 200);
    const okuUl = async () => (await o().vt.tek<{ rota: number | null; mm: string | null }>(
      'SELECT rota_revizyonu_id AS rota, mamul_revizyonu AS mm FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NOT NULL', [e]))!;
    assert.deepEqual(await okuUl(), { rota: ilk, mm: 'C' }, 'doğarken emrin kaynak rota revizyonu ve parça (MM) revizyonu');
    const ikinci = await rev('B', await kart('mamul'));
    await emriRevizeEt(ikinci, 'D', 2);
    assert.deepEqual(await okuUl(), { rota: ilk, mm: 'C' }, 'emir revize edilse de lot başladığı revizyonla kalır');
    const satir = (await lotlar()).find((x) => x.uretimEmriId === e);
    assert.deepEqual([satir?.mamulRevizyonu, satir?.rotaRevizyonu], ['C', 'A'], 'liste donmuş MM ve rota revizyonunu (harf) gösterir');
  });

  test('lotsuz hammadde (partisiz bakiye): UL doğar, kaynak lot boş, devir yazılmaz (varsayım 2)', async () => {
    const h = await kart('hammadde');
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    await o().vt.tx(async (db) => {
      await db.sorgu(
        `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $3) RETURNING id),
           g AS (INSERT INTO stok_hareketi (tur, malzeme_id, hedef_konum_id, miktar, kisi_id, giris_kaynagi) VALUES ('giris', $1, $2, '5', $3, 'mal_kabul') RETURNING id)
         INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT g.id, f.id FROM g, f`, [h, kabul, kisiler.get('yonetici')]);
      await bakiyeDegistir(db, { malzemeId: h, konumId: kabul, partiId: null, kaliteDurumu: 'serbest', fark: binde('5'), ilkGiris: '2026-12-01T08:00:00.000Z' });
    });
    const a = await istasyon();
    const e = await emir(a);
    const i = await istekAc(h, a, e, '3');
    const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
    assert.ok(t.adimlar.length > 0 && t.adimlar.every((x) => x.partiId === null), 'toplanan bakiye partisiz');
    assert.equal((await toplaVeBitir(t)).durum, 200);
    assert.equal((await istekOku(i.id)).durum, 'hazirlandi');
    const l = (await lotlar()).filter((x) => x.uretimEmriId === e);
    assert.equal(l.length, 1, 'UL doğar');
    assert.equal(l[0]!.kaynakLotNo, null, 'kaynak lot uydurulmaz');
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_parti WHERE refakat_partisi_id = $1', [l[0]!.id]))!.n, 0, 'UL partisi açılmaz');
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE hedef_parti_id IS NOT NULL AND malzeme_id = $1', [h]))!.n, 0, 'devir yok');
    assert.equal(Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id IS NULL',
      [h, hazirlikKonumu]))!.m), 3, 'HM partisiz bakiyede hazırlık konumunda bekler');
    const b = await istek<{ bekleyenler: { tur: string; id: number }[] }>('depo', 'GET', '/etiket-merkezi/bekleyenler');
    assert.ok(!b.govde.bekleyenler.some((x) => x.tur === 'malzeme-karti' && x.id === l[0]!.id), '5346 D2: malzemesi partisiz lotun adedi bilinmez, boş adetli kart beklemez');
  });

  test('D2b, 4706: doğan lotun malzeme kartı refakat kâğıdı ayarı kapalıyken de Basılacaklar\'da; istenirse refakat kartı UL numarasını ve kaynak lotu basar', async () => {
    const { lt, i, e } = await hazirlik('2');
    const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
    assert.equal((await toplaVeBitir(t)).durum, 200);
    const ul = (await lotlar()).find((x) => x.uretimEmriId === e)!;
    const b = await istek<{ bekleyenler: { tur: string; id: number; baslik: string; ayrinti: string }[] }>('depo', 'GET', '/etiket-merkezi/bekleyenler');
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const satir = b.govde.bekleyenler.find((x) => x.tur === 'malzeme-karti' && x.id === ul.id);
    assert.ok(satir, 'refakat kâğıdı ayarı kapalı (varsayılan) iken UL kartı bekler (E2)');
    assert.ok(!b.govde.bekleyenler.some((x) => x.tur === 'refakat-partisi' && x.id === ul.id), 'refakat kartı ayrıca istenmez');
    assert.equal(satir.baslik, ul.lotNo);
    // Refakat kartı yalnız malzemeli (ürünü belli) emre basılır.
    await o().sahip.sorgu('UPDATE uretim_emri SET malzeme_no = $2 WHERE id = $1', [e, await kart('mamul')]);
    const c = await istek<{ kayitlar: { id: number; baslik: string }[]; eksikler: number[]; onizleme: { tur: string; satirlar?: string[]; veri?: string }[] }>(
      'depo', 'GET', `/etiket-merkezi/sablonlar/refakat-100x150/kayit-cikti?tur=refakat-partisi&id=${ul.id}&dil=zpl&dpi=203`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([c.govde.kayitlar.map((x) => x.baslik), c.govde.eksikler], [[ul.lotNo], []]);
    const yazilar = c.govde.onizleme.flatMap((o) => o.satirlar ?? []);
    assert.ok(yazilar.includes(ul.lotNo), 'büyük satır UL numarası');
    assert.ok(yazilar.includes(lt.lotNo), 'lot bandı kaynak LT');
    // Eski akış kartı ayar kapalıyken bugünkü gibi beklemez (4595 a değişmedi).
    const eski = await hazirlik('1');
    const eskiKart = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id) VALUES ($1, 1, $2, $3, $4) RETURNING id',
      [eski.e, eski.h, eski.lt.partiId, kisiler.get('yonetici')]))!.id;
    const b2 = await istek<{ bekleyenler: { tur: string; id: number }[] }>('depo', 'GET', '/etiket-merkezi/bekleyenler');
    assert.ok(!b2.govde.bekleyenler.some((x) => x.tur === 'refakat-partisi' && x.id === eskiKart), 'numarasız kart ayarla kalır');
  });

  test('D3: Okut lot kartını lotun kendi partisinden okur, kaynak LT\'ye düşmez; elle UL no aynı karta çözülür', async () => {
    const { h, lt, i, e } = await hazirlik('4');
    const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
    assert.equal((await toplaVeBitir(t)).durum, 200);
    const ul = (await lotlar()).find((x) => x.uretimEmriId === e)!;
    const ulParti = (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE refakat_partisi_id = $1', [ul.id]))!.id;
    type Okut = { tur: string; parti?: { id: number; etiket: string } | null; yerler?: { partiId: number | null; konumId: number; miktar: string }[]; refakat?: { id: number; etiket: string };
      kartSatirlari?: { partiId: number | null }[] };
    const okut = async (kod: string) => {
      const c = await istek<Okut>('depo', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde;
    };
    // Risk D3 koşul 2: lota bağlı başka malzemenin partisi kimlikçe önce gelse de kartın partisi sayılmaz (parti tablosu yalnız eklemeli:
    // küçük kimlik elle verilir).
    const baska = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_parti (id, malzeme_id, uretim_emri_id, refakat_partisi_id, lot_no, acan_kisi_id) OVERRIDING SYSTEM VALUE
       VALUES (-$1::int, $2, $3, $1, $4, $5) RETURNING id::int`, [ul.id, await kart('hammadde'), e, `${ul.lotNo}-ORN`, kisiler.get('depo')]))!.id;
    assert.ok(baska < ulParti);
    const lotKarti = await okut(`RP:${ul.id}`);
    assert.equal(lotKarti.tur, 'malzeme');
    assert.deepEqual([lotKarti.parti?.id, lotKarti.parti?.etiket, lotKarti.refakat?.etiket], [ulParti, ul.lotNo, ul.lotNo]);
    assert.deepEqual(lotKarti.yerler?.map((y) => [y.partiId, y.konumId, Number(y.miktar)]), [[ulParti, hazirlikKonumu, 4]], 'yalnız UL partisi; LT\'nin kabuldeki kalanı (6) görünmez');
    assert.ok((lotKarti.kartSatirlari ?? []).every((x) => x.partiId === ulParti), 'kart satırlarında LT yok');
    const elle = await okut(ul.lotNo.toLowerCase());
    assert.deepEqual([elle.tur, elle.refakat?.id, elle.parti?.id], ['malzeme', ul.id, ulParti], 'elle UL no (harf farkı gözetilmez)');
    assert.equal((await okut('UL-9999999')).tur, 'bilinmiyor');
    // Lotun stoğu kaynak lota dönünce (devir geri alındı) yerler boş: LT'de stok olsa da kart onu göstermez (Risk D3 koşul 1).
    const d = (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_hareketi WHERE hedef_parti_id IS NOT NULL AND malzeme_id = $1', [h]))!;
    assert.equal((await istek('depo', 'POST', `/stok/hareketler/${d.id}/geri-al`, {})).durum, 200);
    const bos = await okut(`RP:${ul.id}`);
    assert.deepEqual(bos.yerler, [], 'UL partisi boş; LT\'ye düşülmez');
    assert.ok(Number((await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE parti_id = $1', [lt.partiId]))!.m) > 0, 'LT\'de stok var');
    // Eski kartın kuralı LT'yi üretim tarafındaki yerlerde (ara alan, istasyon) karta sayar; lot kartında sayılmaz. LT'yi ara alana koy (doğrudan,
    // defter bu malzemede sonra okunmaz).
    const ara = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT depo_id, 'ORN-ARA-D3', 'ORN ara', 'ara_alan' FROM stok_konum WHERE kod = 'KABUL' RETURNING id"))!.id;
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE parti_id = $1 AND konum_id = $3', [lt.partiId, ara, hazirlikKonumu]);
    assert.deepEqual((await okut(`RP:${ul.id}`)).kartSatirlari, [], 'ara alandaki LT lot kartının satırı değil');
  });

  test('devir geri alınır: parti de ters döner, defter tutar; devir yer ya da miktarla düzeltilmez', async () => {
    const { h, lt, i } = await hazirlik('3');
    const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
    assert.equal((await toplaVeBitir(t)).durum, 200);
    const d = (await o().vt.tek<{ id: number; hedef: number }>('SELECT id::int, hedef_parti_id::int AS hedef FROM stok_hareketi WHERE hedef_parti_id IS NOT NULL AND malzeme_id = $1', [h]))!;
    const duzelt = await istek<Hata>('depo', 'POST', `/stok/hareketler/${d.id}/akis-duzelt`, { eylem: 'miktar', miktar: '1', neden: 'ORN' });
    assert.equal(duzelt.durum, 409, JSON.stringify(duzelt.govde));
    assert.equal(duzelt.govde.mesaj, 'Lot devri düzeltilmez; geri alın.');
    const geri = await istek<Hata>('depo', 'POST', `/stok/hareketler/${d.id}/geri-al`, {});
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    const g = (await o().vt.tek<{ parti_id: number; hedef_parti_id: number }>('SELECT parti_id::int, hedef_parti_id::int FROM stok_hareketi WHERE geri_alinan_id = $1', [d.id]))!;
    assert.deepEqual([g.parti_id, g.hedef_parti_id], [d.hedef, lt.partiId], 'geri alma UL partisinden LT partisine');
    assert.equal(await bakiye(h, hazirlikKonumu, d.hedef), 0);
    assert.equal(await bakiye(h, hazirlikKonumu, lt.partiId), 3);
    assert.deepEqual(await defterFarki(h), []);
  });

  test('veri temizliğinin stok etkisi devrin hedefini UL partisinde sayar (Risk koşul 4)', async () => {
    const { h, lt, i } = await hazirlik('2');
    const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
    assert.equal((await toplaVeBitir(t)).durum, 200);
    const d = (await o().vt.tek<{ id: number; hedef: number }>('SELECT id::int, hedef_parti_id::int AS hedef FROM stok_hareketi WHERE hedef_parti_id IS NOT NULL AND malzeme_id = $1', [h]))!;
    const etki = await o().sahip.sorgu<{ parti_id: string; ayar: string }>(
      `SELECT parti_id::text, ayar::text FROM ayarlar_temizlik_stok_etkisi(ARRAY(SELECT ctid FROM stok_hareketi WHERE id = $1), ARRAY[]::tid[]) ORDER BY parti_id`, [d.id]);
    const ayar = new Map(etki.map((x) => [Number(x.parti_id), Number(x.ayar)]));
    assert.equal(ayar.get(lt.partiId), 2, 'kaynak lot: silinen devir geri eklenir');
    assert.equal(ayar.get(d.hedef), -2, 'hedef UL partisi: silinen devir düşülür');
  });

  test('akış ayarı kapalıyken ve eski kartı olan emirde akış değişmez; karışık liste ve lotsuz kaynaklı devir reddedilir', async () => {
    await akis(false);
    try {
      const { a, e, i } = await hazirlik('1');
      const t = await listeAc([i.id], { istasyonId: a });
      assert.equal(t.durum, 200, JSON.stringify(t.govde));
      assert.equal(await emirLotlu(e), false, 'ayar kapalı: eski akış');
    } finally {
      await akis(true);
    }
    // Eski akışta açık kartı olan emir akışa girmez (T7).
    const { h, lt, a, e, i } = await hazirlik('1');
    await o().sahip.sorgu('INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id) VALUES ($1, 1, $2, $3, $4)', [e, h, lt.partiId, kisiler.get('yonetici')]);
    assert.equal((await listeAc([i.id], { istasyonId: a })).durum, 200);
    assert.equal(await emirLotlu(e), false, 'eski kartlı emir eski akışta kalır');
    // Lotlu istek ile emirsiz (eski akış) istek aynı listeye girmez.
    const l = await hazirlik('1');
    const emirsiz = await istekAc(l.h, l.a, null, '1');
    const karisik = await listeAc([l.i.id, emirsiz.id], { konumId: hazirlikKonumu });
    assert.equal(karisik.durum, 400, JSON.stringify(karisik.govde));
    assert.equal(karisik.govde.mesaj, LOT_KARISIK_LISTE);
    // Sarf malzemesi emre bağlı da olsa lot doğurmaz (madde 10: HM, YM).
    const sarf = await kart('sarf');
    await malKabul(sarf, '5');
    const s = await istekAc(sarf, l.a, l.e, '1');
    assert.equal((await listeAc([s.id], { istasyonId: l.a })).durum, 200, 'sarf isteği eski akışta istasyona');
    // Kısıt: lotsuz kaynak devredilmez, aynı parti hedef olamaz.
    const kisi = kisiler.get('yonetici')!;
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, kaynak_konum_id, hedef_konum_id, miktar, kisi_id, hedef_parti_id)
       VALUES ('transfer', $1, NULL, NULL, $2, $2, 1, $3, $4)`, [h, hazirlikKonumu, kisi, lt.partiId]), /stok_hareketi_hedef_parti_kurali/);
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, kaynak_konum_id, hedef_konum_id, miktar, kisi_id, hedef_parti_id)
       VALUES ('transfer', $1, $2, 'kisi', $3, $3, 1, $4, $2)`, [h, lt.partiId, hazirlikKonumu, kisi]), /stok_hareketi_hedef_parti_kurali/);
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, kaynak_konum_id, miktar, kisi_id, cikis_nedeni, hedef_parti_id)
       VALUES ('cikis', $1, $2, 'kisi', $3, 1, $4, 'diger', $2)`, [h, lt.partiId, hazirlikKonumu, kisi]), /stok_hareketi_hedef_parti_kurali/);
  });

  test('lotlu emirde eski yol numarasız kart açmaz: Okut emre ayır reddedilir', async () => {
    const { lt, i, e } = await hazirlik('1');
    assert.equal((await listeAc([i.id], { konumId: hazirlikKonumu })).durum, 200);
    const c = await istek<Hata>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, lotKodu: `LOT:${lt.lotNo}` });
    assert.equal(c.durum, 400, JSON.stringify(c.govde));
    assert.equal(c.govde.mesaj, LOT_AKISI_ESKI_YOL);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NULL', [e]))!.n, 0);
  });

  test('eşzamanlı iki kapanış: biri kapatır, lot bir kez doğar', async () => {
    const { h, i, e } = await hazirlik('2');
    const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
    const adim = t.adimlar[0]!;
    const toplandi = await istek<ToplamaAyrintiCevabi>('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/adimlar/${adim.id}/topla`, { surum: t.toplama.surum });
    assert.equal(toplandi.durum, 200);
    const kapat = () => istek<Hata>('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/kapat`, { surum: toplandi.govde.toplama.surum, durum: 'bitti' });
    const sonuc = (await Promise.all([kapat(), kapat()])).map((c) => c.durum).sort();
    assert.deepEqual(sonuc, [200, 409]);
    assert.equal((await lotlar()).filter((x) => x.uretimEmriId === e).length, 1);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE hedef_parti_id IS NOT NULL AND malzeme_id = $1', [h]))!.n, 1);
  });

  // ---- D4: lot bazlı teslim et / teslim al (KURGU 4620 madde 9-12, T1, T4; Risk D4 koşul A-C) ----------------------------------
  type Teslim = { teslim: { id: number; no: string; surum: number; durum: string } } & Hata;
  const lotGonder = (kim: string, g: { h: number; miktar: string; kaynak: Record<string, number>; hedef: Record<string, number>; ul: number; kimlik?: string }) =>
    istek<Teslim>(kim, 'POST', '/stok/teslimler/gonder', {
      malzemeId: g.h, miktar: g.miktar, statuId: null, kaynak: g.kaynak, hedef: g.hedef, refakatPartisiId: g.ul, kaynakKimligi: g.kimlik ?? randomUUID(),
    });
  const teslimAl = (kim: string, t: Teslim['teslim'], alinan: string) => istek<Teslim>(kim, 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan });
  const lotParti = async (ul: number): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE refakat_partisi_id = $1', [ul]))!.id;
  const istasyonKonumu = async (istasyonId: number): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_konum WHERE istasyon_id = $1', [istasyonId]))!.id;
  const partiToplami = async (partiId: number): Promise<number> =>
    Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE parti_id = $1', [partiId]))!.m);

  test('D4: hazırlanan lot kartla bütün olarak istasyona gider; parti lotun kendisi, LT\'ye dokunulmaz; yoldayken 409 (kısmi gönderim D5 bölme testlerinde)', async () => {
    const { h, lt, a, e, i } = await hazirlik('4');
    const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
    assert.equal((await toplaVeBitir(t)).durum, 200);
    const ul = (await lotlar()).find((x) => x.uretimEmriId === e)!;
    const ulParti = await lotParti(ul.id);
    const ltOnce = await partiToplami(lt.partiId);
    const yol = { h, kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a }, ul: ul.id };
    const g = await lotGonder('depo', { ...yol, miktar: '4' });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await o().vt.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_teslim WHERE id = $1', [g.govde.teslim.id]))!.p, ulParti, 'teslim lotun partisinden');
    const ikinci = await lotGonder('depo', { ...yol, miktar: '4' });
    assert.equal(ikinci.durum, 409, JSON.stringify(ikinci.govde));
    assert.equal(ikinci.govde.mesaj, `Lot yolda (${g.govde.teslim.no}); önce alınsın ya da geri çekilsin.`);
    assert.equal((await istekOku(i.id)).durum, 'hazirlandi', 'yoldayken istek kapanmaz');
    // 4620 D7e: liste lotun şimdiki hâlini kendi partisinden okur: yoldayken teslim ve hedef, alınınca istasyon.
    const istKonum = await istasyonKonumu(a);
    const istKod = (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [istKonum]))!.kod;
    const yolda = (await lotlar()).find((x) => x.id === ul.id)!;
    assert.deepEqual(yolda.yoldaki, { teslimNo: g.govde.teslim.no, hedefKod: istKod });
    const al = await teslimAl('operator', g.govde.teslim, '4');
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const alindi = (await lotlar()).find((x) => x.id === ul.id)!;
    assert.deepEqual([alindi.yoldaki, alindi.stok.map((b) => [b.konumId, b.konumKod, b.statuId, b.kaliteDurumu, Number(b.miktar), b.malzemeId]), alindi.sonAdim, alindi.atlananAdimlar],
      [null, [[istKonum, istKod, null, 'serbest', 4, h]], null, []], 'alınan lot istasyonda, statüsüz, serbest; LT ve hazırlık yeri sayılmaz');
    assert.equal(await bakiye(h, istKonum, ulParti), 4);
    assert.equal(await bakiye(h, hazirlikKonumu, ulParti), 0);
    assert.equal(await partiToplami(lt.partiId), ltOnce, 'LT\'nin stoğu değişmez');
    const ist = await istekOku(i.id);
    assert.deepEqual([ist.durum, Number(ist.karsilanan)], ['teslim', 4], 'tek lotlu istek lot hazırlıktan çıkınca kapanır');
    assert.deepEqual(await defterFarki(h), []);
  });

  test('D4/D5: lotun bir kısmı başka durumdaysa kısmi gönderim bölünmez, neden yazılır (Risk koşul C)', async () => {
    const { h, a, e, i } = await hazirlik('4');
    const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
    assert.equal((await toplaVeBitir(t)).durum, 200);
    const ul = (await lotlar()).find((x) => x.uretimEmriId === e)!;
    const ulParti = await lotParti(ul.id);
    // Lotun 1'i aynı yerde karar bekliyor (doğrudan; defter bu malzemede sonra okunmaz).
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 3 WHERE parti_id = $1 AND konum_id = $2', [ulParti, hazirlikKonumu]);
    await o().sahip.sorgu(
      `INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, kalite_durumu, ilk_giris) VALUES ($1, $2, $3, 1, 'karar_bekliyor', now())`, [h, hazirlikKonumu, ulParti]);
    const c = await lotGonder('depo', { h, miktar: '3', kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a }, ul: ul.id });
    assert.equal(c.durum, 400, JSON.stringify(c.govde));
    assert.equal(c.govde.mesaj, 'Lotun tamamı gönderilir (4). Lotun bir kısmı bu yerde başka durumda (statü ya da kalite). Kısmi teslim yalnız lot tek yerde ve tek durumdayken bölünerek yapılır.');
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_uretim_lotu_soyu WHERE ust_refakat_partisi_id = $1', [ul.id]))!.n, 0, 'bölme yok');
  });

  test('D4: iki lotlu istek son lot hazırlıktan çıkınca kapanır; red açık bırakır, elle taşıma da sayılır (Risk koşul A)', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '3');
    await malKabul(h, '3');
    const a = await istasyon();
    const e = await emir(a);
    const i = await istekAc(h, a, e, '6');
    const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
    assert.equal(t.adimlar.length, 2);
    assert.equal((await toplaVeBitir(t)).durum, 200);
    const [ul1, ul2] = (await lotlar()).filter((x) => x.uretimEmriId === e).sort((x, y) => x.id - y.id);
    assert.ok(ul1 && ul2);
    const yol = { h, kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a } };
    const g1 = await lotGonder('depo', { ...yol, miktar: '3', ul: ul1.id });
    assert.equal(g1.durum, 200, JSON.stringify(g1.govde));
    const red = await istek<Teslim>('operator', 'POST', `/stok/teslimler/${g1.govde.teslim.id}/reddet`, { surum: g1.govde.teslim.surum, neden: 'ORN red' });
    assert.equal(red.durum, 200, JSON.stringify(red.govde));
    assert.equal(await bakiye(h, hazirlikKonumu, await lotParti(ul1.id)), 3, 'reddedilen lot yerinde');
    assert.equal((await istekOku(i.id)).durum, 'hazirlandi');
    const tasi = await istek<Hata>('depo', 'POST', '/stok/tasima', { malzemeId: h, kaynakKonumId: hazirlikKonumu, partiId: await lotParti(ul1.id), hedefKonumId: ikinciHazirlik, miktar: '3', aciklama: null });
    assert.equal(tasi.durum, 200, JSON.stringify(tasi.govde));
    assert.equal((await istekOku(i.id)).durum, 'hazirlandi', 'ikinci lot hazırlıkta');
    const g2 = await lotGonder('depo', { ...yol, miktar: '3', ul: ul2.id });
    assert.equal(g2.durum, 200, JSON.stringify(g2.govde));
    assert.equal((await teslimAl('operator', g2.govde.teslim, '3')).durum, 200);
    assert.equal((await istekOku(i.id)).durum, 'teslim', 'son lot çıkınca kapanır');
    assert.deepEqual(await defterFarki(h), []);
  });

  test('4685: hazırlıktan son lot "Rafa yerleştir" ile çıkınca istek kapanır; lotun kalanı hazırlıktayken açık kalır', async () => {
    const { h, e, i } = await hazirlik('2');
    const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
    assert.equal((await toplaVeBitir(t)).durum, 200);
    const ul = (await lotlar()).find((x) => x.uretimEmriId === e)!;
    const bakiyeId = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3 AND miktar > 0', [h, hazirlikKonumu, await lotParti(ul.id)]))!.id;
    const rafa = () => istek<Hata>('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId, hedefKonumId: ikinciHazirlik, miktar: '1' });
    const ilk = await rafa();
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.equal((await istekOku(i.id)).durum, 'hazirlandi', 'lotun yarısı hazırlıkta');
    const son = await rafa();
    assert.equal(son.durum, 200, JSON.stringify(son.govde));
    assert.equal((await istekOku(i.id)).durum, 'teslim');
  });

  test('D4: hazırlıktan son lot elle taşınınca da istek kapanır', async () => {
    const { h, e, i } = await hazirlik('2');
    const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
    assert.equal((await toplaVeBitir(t)).durum, 200);
    const ul = (await lotlar()).find((x) => x.uretimEmriId === e)!;
    const tasi = await istek<Hata>('depo', 'POST', '/stok/tasima', { malzemeId: h, kaynakKonumId: hazirlikKonumu, partiId: await lotParti(ul.id), hedefKonumId: ikinciHazirlik, miktar: '2', aciklama: null });
    assert.equal(tasi.durum, 200, JSON.stringify(tasi.govde));
    assert.equal((await istekOku(i.id)).durum, 'teslim');
  });

  test('D4 eşzamanlı: aynı lotu iki kişi aynı anda gönderir ya da aynı teslimi iki kez alır; biri yazar, öteki 409', async () => {
    const { h, a, e, i } = await hazirlik('4');
    const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
    assert.equal((await toplaVeBitir(t)).durum, 200);
    const ul = (await lotlar()).find((x) => x.uretimEmriId === e)!;
    const yol = { h, miktar: '4', kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a }, ul: ul.id };
    // İstasyonun stok konumu yarıştan önce açılır: gönderim konumu lot kilidinden önce açar; test lotu elle önce kilitlediği için konum
    // burada açılmasa iki gönderim konum satırında ve lot satırında çapraz bekler (40P01; kurban sırası işletim sistemine göre değişir).
    await o().vt.tx((d) => istasyonKonumuBul(d, a, 'hedef'));
    // Lot satırı kilitliyken (öteki gönderen) gelen gönderim bekler; kilit bırakılınca yoldaki lotu görür ve 409 döner (T4).
    let bekleyen: Promise<Cevap<Teslim>> | undefined;
    const ts = await o().vt.tx(async (d) => {
      await d.sorgu('SELECT 1 FROM stok_refakat_partisi WHERE id = $1 FOR UPDATE', [ul.id]);
      bekleyen = lotGonder('depo', yol);
      await kilitBekleyenler(d, 1);
      const depocu: Kullanici = { id: kisiler.get('depo')!, ad: 'Deneme depo', islemler: ROL_ISLEMLERI.depo as Kullanici['islemler'] };
      return (await teslimGonder(d, depocu, { malzemeId: h, miktar: '4', statuId: null, kaynak: yol.kaynak, hedef: yol.hedef, refakatPartisiId: ul.id, kaynakKimligi: randomUUID() })).teslim;
    });
    const kaybeden = await (bekleyen as Promise<Cevap<Teslim>>);
    assert.equal(kaybeden.durum, 409, JSON.stringify(kaybeden.govde));
    assert.equal(kaybeden.govde.mesaj, `Lot yolda (${ts.no}); önce alınsın ya da geri çekilsin.`);
    assert.equal((await o().vt.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM stok_teslim t JOIN stok_parti p ON p.id = t.parti_id WHERE p.refakat_partisi_id = $1", [ul.id]))!.n, 1, 'tek teslim');
    const al = await Promise.all([teslimAl('operator', ts, '4'), teslimAl('operator', ts, '4')]);
    assert.deepEqual(al.map((c) => c.durum).sort(), [200, 409], JSON.stringify(al.map((c) => c.govde)));
    assert.equal(await bakiye(h, await istasyonKonumu(a), await lotParti(ul.id)), 4, 'bir kez taşındı');
    assert.deepEqual(await defterFarki(h), []);
  });

  test('D4 eşzamanlı: aynı isteğin iki lotu aynı anda teslim alınır, istek kapanır (Test D4a, Risk)', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '3');
    await malKabul(h, '3');
    const a = await istasyon();
    const e = await emir(a);
    const i = await istekAc(h, a, e, '6');
    const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
    assert.equal((await toplaVeBitir(t)).durum, 200);
    const [ul1, ul2] = (await lotlar()).filter((x) => x.uretimEmriId === e).sort((x, y) => x.id - y.id);
    const yol = { h, miktar: '3', kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a } };
    const g1 = await lotGonder('depo', { ...yol, ul: ul1!.id });
    const g2 = await lotGonder('depo', { ...yol, ul: ul2!.id });
    assert.deepEqual([g1.durum, g2.durum], [200, 200]);
    // Birinci alma istek satırını tutarken ikinci alma bekler; bırakılınca birincinin taşımasını görür ve isteği kapatır.
    let bekleyen: Promise<Cevap<Teslim>> | undefined;
    await o().vt.tx(async (d) => {
      const operator: Kullanici = { id: kisiler.get('operator')!, ad: 'Deneme operator', islemler: ROL_ISLEMLERI.operator as Kullanici['islemler'] };
      await teslimAlServisi(d, operator, g1.govde.teslim.id, { surum: g1.govde.teslim.surum, alinan: '3' });
      bekleyen = teslimAl('operator', g2.govde.teslim, '3');
      await kilitBekleyenler(d, 1);
    });
    const ikinci = await (bekleyen as Promise<Cevap<Teslim>>);
    assert.equal(ikinci.durum, 200, JSON.stringify(ikinci.govde));
    assert.equal((await istekOku(i.id)).durum, 'teslim', 'son lot çıkınca istek kapanır; ikisi de ötekini hazırlıkta saymaz');
    assert.deepEqual(await defterFarki(h), []);
  });

  test('D4b: Okut lot kartında üç seçenek; depoda Teslim et (sıradaki istasyon), yoldayken alan için Teslim al; eski kartta yok', async () => {
    const { h, a, e, i } = await hazirlik('4');
    const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
    assert.equal((await toplaVeBitir(t)).durum, 200);
    const ul = (await lotlar()).find((x) => x.uretimEmriId === e)!;
    const istasyonAdi = (await o().vt.tek<{ ad: string }>('SELECT ad FROM istasyon WHERE id = $1', [a]))!.ad;
    type Secenek = { acik: boolean; metin: string };
    type Okut = { tur: string; lotSecenekleri?: { isEmri: Secenek; teslimEt: Secenek; teslimAl: Secenek; onerilen: string } };
    const okut = async (kim: string, kod: string) => {
      const c = await istek<Okut>(kim, 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde;
    };
    const depoda = (await okut('depo', `RP:${ul.id}`)).lotSecenekleri!;
    assert.deepEqual(depoda, {
      isEmri: { acik: false, metin: 'Lot bir istasyonunda değil; önce istasyona teslim edilir.' }, teslimEt: { acik: true, metin: `Sıradaki: ${istasyonAdi}` },
      teslimAl: { acik: false, metin: 'Bu yere yolda değil.' }, onerilen: 'teslim-et',
    });
    assert.equal((await lotGonder('depo', { h, miktar: '4', kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a }, ul: ul.id })).durum, 200);
    const gonderen = (await okut('depo', `RP:${ul.id}`)).lotSecenekleri!;
    assert.deepEqual([gonderen.teslimEt, gonderen.teslimAl, gonderen.isEmri.acik], [
      { acik: false, metin: 'Lot yolda; önce teslim alınsın.' }, { acik: false, metin: `Lot ${istasyonAdi} için yolda.` }, false]);
    const alan = (await okut('operator', `RP:${ul.id}`)).lotSecenekleri!;
    assert.deepEqual([alan.teslimAl, alan.onerilen], [{ acik: true, metin: `${istasyonAdi} için yolda · 4` }, 'teslim-al']);
    // Eski (numarasız) kartta alan yok.
    const eski = await o().vt.tek<{ id: number }>("SELECT id FROM stok_refakat_partisi WHERE lot_no IS NULL AND parti_id IS NOT NULL AND durum = 'acik' ORDER BY id LIMIT 1");
    if (eski) assert.equal((await okut('depo', `RP:${eski.id}`)).lotSecenekleri, undefined);
  });

  test('D4b: depo lot kartını sepete atar (parti lotun kendi partisi), sepetten istasyona gönderir, operatör alır; yoldaki lot sepete girmez', async () => {
    const { h, a, e, i } = await hazirlik('4');
    const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
    assert.equal((await toplaVeBitir(t)).durum, 200);
    const ul = (await lotlar()).find((x) => x.uretimEmriId === e)!;
    const lp = await lotParti(ul.id);
    type Sepet = { satirlar: { id: number; partiId: number | null; refakat?: { id: number } | null }[] } & Hata;
    const ekle = await istek<Sepet>('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: h, miktar: '4', kaynakKonumId: hazirlikKonumu, refakatPartisiId: ul.id });
    assert.equal(ekle.durum, 200, JSON.stringify(ekle.govde));
    const satir = ekle.govde.satirlar.find((x) => x.refakat?.id === ul.id)!;
    assert.equal(satir.partiId, lp, 'sepet satırı lotun kendi partisini taşır');
    const g = await istek<{ teslimler: unknown[]; kalanlar: unknown[] } & Hata>('depo', 'POST', '/stok/sepet/gonder',
      { satirlar: [{ satirId: satir.id, hedef: { istasyonId: a } }], kaynakKimligi: randomUUID() });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual([g.govde.teslimler.length, g.govde.kalanlar], [1, []]);
    // Yoldaki lot sepete girmez.
    const ikinci = await istek<Hata>('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: h, miktar: '4', kaynakKonumId: hazirlikKonumu, refakatPartisiId: ul.id });
    assert.notEqual(ikinci.durum, 200, JSON.stringify(ikinci.govde));
    const ty = (await o().vt.tek<{ id: number; surum: number; no: string; durum: string }>(
      "SELECT id::int, surum, no, durum FROM stok_teslim WHERE parti_id = $1 AND durum = 'yolda'", [lp]))!;
    assert.equal((await teslimAl('operator', ty, '4')).durum, 200);
    assert.equal(await partiToplami(lp), 4);
    assert.equal(await bakiye(h, await istasyonKonumu(a), lp), 4);
  });

  // ---- D5: bölme (KURGU 4620 madde 5; Risk D5 koşul 1-5; Test D5 Testler tablosu) ----------------------------------------------
  type Bol = { yeni: { id: number; lotNo: string; partiId: number; miktar: string }; ustKalan: string } & Hata;
  const bol = (kim: string, ul: number, g: { miktar: string; malzemeId?: number }) => istek<Bol>(kim, 'POST', `/stok/uretim-lotlari/${ul}/bol`, g);
  const cocuklar = (ust: number) => o().vt.sorgu<{ id: number; lotNo: string; ek: string; kok: number; partiId: number | null; toplama: number | null; miktar: string }>(
    `SELECT r.id, r.lot_no AS "lotNo", r.ek, r.kok_refakat_partisi_id AS kok, r.parti_id::int AS "partiId", r.toplama_adimi_id::int AS toplama, s.miktar::text AS miktar
       FROM stok_uretim_lotu_soyu s JOIN stok_refakat_partisi r ON r.id = s.alt_refakat_partisi_id WHERE s.ust_refakat_partisi_id = $1 AND s.tur = 'bolme' ORDER BY r.id`, [ust]);
  const malzemeToplami = async (h: number): Promise<number> =>
    Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [h]))!.m);
  async function hazirLot(miktar = '10') {
    const x = await hazirlik(miktar);
    const t = toplamaAyrintiCevabi.parse((await listeAc([x.i.id], { konumId: hazirlikKonumu })).govde);
    assert.equal((await toplaVeBitir(t)).durum, 200);
    const ul = (await lotlar()).find((l) => l.uretimEmriId === x.e)!;
    return { ...x, ul, lp: await lotParti(ul.id) };
  }

  test('D5: kısmi teslim böler; giden kısım yeni harf, yeni parti, tek transfer, soy satırı; kalan üstte; istek son parça çıkınca kapanır', async () => {
    const { h, lt, a, i, ul, lp } = await hazirLot('10');
    const once = await malzemeToplami(h);
    const ust = (await o().vt.tek<{ lotNo: string; rota: number | null; mm: string | null; parti: number }>(
      'SELECT lot_no AS "lotNo", rota_revizyonu_id AS rota, mamul_revizyonu AS mm, parti_id::int AS parti FROM stok_refakat_partisi WHERE id = $1', [ul.id]))!;
    const g = await lotGonder('depo', { h, miktar: '4', kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a }, ul: ul.id });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const [c, ...fazla] = await cocuklar(ul.id);
    assert.equal(fazla.length, 0);
    assert.deepEqual([c!.lotNo, c!.ek, c!.kok, c!.partiId, c!.toplama, Number(c!.miktar)], [`${ust.lotNo}-A`, 'A', ul.id, lt.partiId, null, 4], 'çocuk üstün kaynak LT\'sini taşır, hazırlık adımı yok');
    const cocuk = (await o().vt.tek<{ rota: number | null; mm: string | null; emir: number; malzeme: number }>(
      'SELECT rota_revizyonu_id AS rota, mamul_revizyonu AS mm, uretim_emri_id AS emir, malzeme_id AS malzeme FROM stok_refakat_partisi WHERE id = $1', [c!.id]))!;
    assert.deepEqual([cocuk.rota, cocuk.mm, cocuk.malzeme], [ust.rota, ust.mm, h]);
    const cp = await lotParti(c!.id);
    assert.notEqual(cp, lp);
    assert.equal((await o().vt.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_teslim WHERE id = $1', [g.govde.teslim.id]))!.p, cp, 'teslim çocuğun partisinden');
    assert.equal(await bakiye(h, hazirlikKonumu, lp), 6);
    assert.equal(await bakiye(h, hazirlikKonumu, cp), 4);
    assert.equal((await o().vt.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM stok_hareketi WHERE tur = 'transfer' AND parti_id = $1 AND hedef_parti_id = $2 AND miktar = 4", [lp, cp]))!.n, 1, 'tek transfer');
    assert.equal(await malzemeToplami(h), once, 'toplam değişmez');
    assert.deepEqual(await defterFarki(h), []);
    // Çocuk alınır: üst hazırlıkta kaldığı için istek açık; üst de gidip alınınca kapanır (Risk koşul 1, çocuk önce).
    assert.equal((await teslimAl('operator', g.govde.teslim, '4')).durum, 200);
    assert.equal((await istekOku(i.id)).durum, 'hazirlandi');
    const g2 = await lotGonder('depo', { h, miktar: '6', kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a }, ul: ul.id });
    assert.equal(g2.durum, 200, JSON.stringify(g2.govde));
    assert.equal((await cocuklar(ul.id)).length, 1, 'tamamı bölmez');
    assert.equal((await teslimAl('operator', g2.govde.teslim, '6')).durum, 200);
    assert.equal((await istekOku(i.id)).durum, 'teslim');
    assert.equal(await malzemeToplami(h), once);
    assert.deepEqual(await defterFarki(h), []);
  });

  test('D5: elle bol; harf kökün sayacından (çocuktan bölme de); üst önce çıkar, istek çocuk çıkınca kapanır; yolda 409; yetki', async () => {
    const { h, a, i, ul, lp } = await hazirLot('10');
    const once = await malzemeToplami(h);
    const b1 = await bol('depo', ul.id, { miktar: '3' });
    assert.equal(b1.durum, 200, JSON.stringify(b1.govde));
    assert.equal(b1.govde.yeni.lotNo, `${ul.lotNo}-A`);
    assert.deepEqual([Number(b1.govde.yeni.miktar), Number(b1.govde.ustKalan)], [3, 7]);
    const b2 = await bol('depo', b1.govde.yeni.id, { miktar: '1' });
    assert.equal(b2.durum, 200, JSON.stringify(b2.govde));
    assert.equal(b2.govde.yeni.lotNo, `${ul.lotNo}-B`, 'çocuktan bölme kökün sayacından');
    assert.equal((await o().vt.tek<{ k: number }>('SELECT kok_refakat_partisi_id AS k FROM stok_refakat_partisi WHERE id = $1', [b2.govde.yeni.id]))!.k, ul.id);
    const b3 = await bol('depo', ul.id, { miktar: '1' });
    assert.equal(b3.govde.yeni.lotNo, `${ul.lotNo}-C`);
    assert.deepEqual([await bakiye(h, hazirlikKonumu, lp), await bakiye(h, hazirlikKonumu, b1.govde.yeni.partiId), await bakiye(h, hazirlikKonumu, b2.govde.yeni.partiId)], [6, 2, 1]);
    assert.equal(await malzemeToplami(h), once);
    assert.deepEqual(await defterFarki(h), []);
    // Tamamı ya da sıfır bölünmez; yetkisiz 403, oturumsuz 401.
    assert.equal((await bol('depo', ul.id, { miktar: '6' })).durum, 400);
    assert.equal((await bol('operator', ul.id, { miktar: '1' })).durum, 403);
    assert.equal((await app.inject({ method: 'POST', url: `/api/stok/uretim-lotlari/${ul.id}/bol`, headers: { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: { miktar: '1' } })).statusCode, 401);
    // Üst (6) gider ve alınır: çocuklar hazırlıkta, istek açık (Risk koşul 1, üst önce).
    const g = await lotGonder('depo', { h, miktar: '6', kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a }, ul: ul.id });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await bol('depo', ul.id, { miktar: '1' })).durum, 409, 'yoldaki lot bölünmez');
    assert.equal((await teslimAl('operator', g.govde.teslim, '6')).durum, 200);
    assert.equal((await istekOku(i.id)).durum, 'hazirlandi');
    for (const c of [b1.govde.yeni, b2.govde.yeni, b3.govde.yeni]) {
      const gc = await lotGonder('depo', { h, miktar: String(await bakiye(h, hazirlikKonumu, c.partiId)), kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a }, ul: c.id });
      assert.equal(gc.durum, 200, JSON.stringify(gc.govde));
      assert.equal((await teslimAl('operator', gc.govde.teslim, String(await bakiye(h, hazirlikKonumu, c.partiId)))).durum, 200);
    }
    assert.equal((await istekOku(i.id)).durum, 'teslim', 'son çocuk çıkınca kapanır');
    assert.equal(await malzemeToplami(h), once);
  });

  test('D5: aynı kaynak kimliğiyle iki kısmi gönderim tek çocuk ve tek teslim; teslim yazılamazsa bölme de geri döner', async () => {
    const { h, a, ul } = await hazirLot('10');
    const kimlik = randomUUID();
    const yol = { h, miktar: '4', kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a }, ul: ul.id, kimlik };
    const [x, y] = await Promise.all([lotGonder('depo', yol), lotGonder('depo', yol)]);
    assert.deepEqual([x.durum, y.durum], [200, 200], JSON.stringify([x.govde, y.govde]));
    assert.equal(x.govde.teslim.id, y.govde.teslim.id, 'aynı teslim');
    assert.equal((await cocuklar(ul.id)).length, 1, 'tek çocuk');
    // Teslim satırı yazılamazsa (tetikle zorlanan hata) bölme, çocuk ve soy satırı kalmaz (Risk koşul 4).
    await o().sahip.sorgu(`CREATE FUNCTION d5_teslim_hatasi() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.aciklama = 'ORN-hata' THEN RAISE EXCEPTION 'ORN deneme hatası'; END IF; RETURN NEW; END $$`);
    await o().sahip.sorgu('CREATE TRIGGER d5_teslim_hatasi BEFORE INSERT ON stok_teslim FOR EACH ROW EXECUTE FUNCTION d5_teslim_hatasi()');
    try {
      const c = await istek<Hata>('depo', 'POST', '/stok/teslimler/gonder', {
        malzemeId: h, miktar: '2', statuId: null, kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a }, refakatPartisiId: ul.id, kaynakKimligi: randomUUID(), not: 'ORN-hata',
      });
      assert.notEqual(c.durum, 200);
    } finally {
      await o().sahip.sorgu('DROP TRIGGER d5_teslim_hatasi ON stok_teslim');
      await o().sahip.sorgu('DROP FUNCTION d5_teslim_hatasi()');
    }
    assert.equal((await cocuklar(ul.id)).length, 1, 'yetim çocuk yok');
    assert.equal(await bakiye(h, hazirlikKonumu, await lotParti(ul.id)), 6);
    assert.deepEqual(await defterFarki(h), []);
  });

  test('D5 eşzamanlı: aynı kökün iki lotu aynı anda bölünür; kök kilidiyle sıralanır, harfler farklı (Risk koşul 3)', async () => {
    const { h, ul } = await hazirLot('10');
    const b1 = await bol('depo', ul.id, { miktar: '4' });
    assert.equal(b1.durum, 200, JSON.stringify(b1.govde));
    let bekleyenler: Promise<Cevap<Bol>>[] = [];
    await o().vt.tx(async (d) => {
      await d.sorgu('SELECT 1 FROM stok_refakat_partisi WHERE id = $1 FOR UPDATE', [ul.id]);
      bekleyenler = [bol('depo', ul.id, { miktar: '1' }), bol('depo', b1.govde.yeni.id, { miktar: '1' })];
      await kilitBekleyenler(d, 2);
    });
    const sonuc = await Promise.all(bekleyenler);
    assert.deepEqual(sonuc.map((c) => c.durum), [200, 200], JSON.stringify(sonuc.map((c) => c.govde)));
    assert.deepEqual(sonuc.map((c) => c.govde.yeni.lotNo).sort(), [`${ul.lotNo}-B`, `${ul.lotNo}-C`]);
    assert.deepEqual(await defterFarki(h), []);
  });

  test('D5: iki malzemeli lot malzemesiz bölünmez; seçilen malzeme bölünür; karışık lot bölünmez', async () => {
    const { h, ul, lp } = await hazirLot('10');
    const cikti = await kart('mamul');
    const p = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO stok_parti (malzeme_id, uretim_emri_id, refakat_partisi_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3, $4, $5) RETURNING id::int',
      [cikti, ul.uretimEmriId, ul.id, `ORN-${ul.lotNo}-M`, kisiler.get('depo')]))!.id;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, kalite_durumu, ilk_giris) VALUES ($1, $2, $3, 5, 'serbest', now())", [cikti, hazirlikKonumu, p]);
    const c = await bol('depo', ul.id, { miktar: '1' });
    assert.equal(c.durum, 400, JSON.stringify(c.govde));
    assert.equal(c.govde.mesaj, 'Lotta birden çok malzeme var; bölünecek malzemeyi seçin.');
    const s1 = await bol('depo', ul.id, { miktar: '2', malzemeId: h });
    assert.equal(s1.durum, 200, JSON.stringify(s1.govde));
    assert.equal(await bakiye(h, hazirlikKonumu, lp), 8);
    // HM'nin bir kısmı başka kalitede: karışık lot bölünmez.
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - 1 WHERE parti_id = $1 AND konum_id = $2', [lp, hazirlikKonumu]);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, kalite_durumu, ilk_giris) VALUES ($1, $2, $3, 1, 'karar_bekliyor', now())", [h, hazirlikKonumu, lp]);
    const k = await bol('depo', ul.id, { miktar: '1', malzemeId: h });
    assert.equal(k.durum, 400, JSON.stringify(k.govde));
    assert.equal(k.govde.mesaj, 'Lotun bir kısmı bu yerde başka durumda (statü ya da kalite). Lot yalnız tek yerde ve tek durumdayken bölünür.');
  });

  test('D5: bölmede kalite durumu korunur (karar bekleyen lot karar bekleyen çocuk doğurur)', async () => {
    const { h, ul, lp } = await hazirLot('10');
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'karar_bekliyor' WHERE parti_id = $1 AND konum_id = $2", [lp, hazirlikKonumu]);
    const b = await bol('depo', ul.id, { miktar: '3' });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const satirlar = await o().vt.sorgu<{ parti: number; kalite: string; m: string }>(
      'SELECT parti_id::int AS parti, kalite_durumu AS kalite, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar <> 0 ORDER BY parti_id', [h, hazirlikKonumu]);
    assert.deepEqual(satirlar.map((x) => [x.parti, x.kalite, Number(x.m)]), [[lp, 'karar_bekliyor', 7], [b.govde.yeni.partiId, 'karar_bekliyor', 3]]);
  });

  test('D5b: bölme penceresi sıradaki numarayı ve bölünebilir miktarı okur; yoldayken nedeni; depo işlemi ister', async () => {
    const { h, a, ul } = await hazirLot('10');
    type Onizleme = { lotNo: string; sonrakiNo: string | null; engel: string | null; malzemeler: { malzemeId: number; miktar: string; konumKod: string | null; engel: string | null }[] };
    const oku = (kim: string, id: number) => istek<Onizleme>(kim, 'GET', `/stok/uretim-lotlari/${id}/bolme`);
    const ilk = await oku('depo', ul.id);
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.deepEqual([ilk.govde.lotNo, ilk.govde.sonrakiNo, ilk.govde.engel], [ul.lotNo, `${ul.lotNo}-A`, null]);
    assert.deepEqual(ilk.govde.malzemeler.map((m) => [m.malzemeId, Number(m.miktar), m.konumKod, m.engel]), [[h, 10, 'ORN-HZR', null]]);
    assert.equal((await oku('operator', ul.id)).durum, 403);
    const b = await bol('depo', ul.id, { miktar: '3' });
    assert.equal((await oku('depo', b.govde.yeni.id)).govde.sonrakiNo, `${ul.lotNo}-B`, 'çocukta da kökün sayacı');
    assert.equal((await lotGonder('depo', { h, miktar: '7', kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a }, ul: ul.id })).durum, 200);
    assert.match((await oku('depo', ul.id)).govde.engel ?? '', /^Lot yolda \(/);
  });

  // ---- D5c, 4694 b: hatalı parça -H lotu, kalanlar yeni numara (karar madde 3 a; Risk D5c koşul 1-4; Test D5c Testler tablosu) -------------------------------------
  // Çözücü hatalı kaydıyla aynı işlemde koşar (uretim-emirleri hatali-parca.ts); burada çözücünün kendisi aynı işlem sınırıyla sınanır.
  const ayir = (g: Partial<KarantinaIstegi> & { uretimEmriId: number; istasyonId: number }) => o().vt.tx((db) => karantinaAyir(db, {
    ustEmirId: null, isEmriId: 0, kisiId: kisiler.get('operator')!, adet: 3, refakatPartisiId: null, adimKartlari: [], ...g,
  }));
  const kLotlari = (ust: number) => o().vt.sorgu<{ id: number; lotNo: string; ek: string; kok: number; emir: number; malzeme: number; adet: number; miktar: string }>(
    `SELECT r.id, r.lot_no AS "lotNo", r.ek, r.kok_refakat_partisi_id AS kok, r.uretim_emri_id AS emir, r.malzeme_id AS malzeme, r.adet, s.miktar::text AS miktar
       FROM stok_uretim_lotu_soyu s JOIN stok_refakat_partisi r ON r.id = s.alt_refakat_partisi_id WHERE s.ust_refakat_partisi_id = $1 AND s.tur = 'karantina' ORDER BY r.id`, [ust]);
  const red400 = async (is: Promise<unknown>, ileti: RegExp | string): Promise<void> => {
    await assert.rejects(is, (h: unknown) => {
      const m = (h as { message?: string; durum?: number }).message ?? '';
      return typeof ileti === 'string' ? m === ileti : ileti.test(m);
    });
  };
  async function istasyondaLot(miktar = '10') {
    const x = await hazirLot(miktar);
    const g = await lotGonder('depo', { h: x.h, miktar, kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: x.a }, ul: x.ul.id });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await teslimAl('operator', g.govde.teslim, miktar)).durum, 200);
    return x;
  }

  test('D5c: hatalı parça lot kartıyla -H, sonra -H02 doğurur, sağlamların numarası her seferinde değişir; -H stok taşımaz; listede kalite kararı bekliyor; teslim ve bölme reddedilir', async () => {
    const { h, a, e, ul } = await istasyondaLot('10');
    const once = await malzemeToplami(h);
    const k1 = await ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: ul.id, adet: 3 });
    assert.deepEqual([k1.lot?.lotNo, k1.saglam?.lotNo, k1.uyari], [`${ul.lotNo}-H`, `${ul.lotNo}-A`, numaraDegisti(ul.lotNo, `${ul.lotNo}-A`)]);
    const k2 = await ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: ul.id, adet: 2 });
    assert.deepEqual([k2.lot?.lotNo, k2.saglam?.lotNo], [`${ul.lotNo}-H02`, `${ul.lotNo}-B`], 'eski numaranın kartı bugünkü lota yürür');
    const ks = [...await kLotlari(ul.id), ...await kLotlari(k1.saglam!.id)];
    assert.deepEqual(ks.map((k) => [k.lotNo, k.ek, k.kok, k.emir, k.malzeme, k.adet, Number(k.miktar)]),
      [[`${ul.lotNo}-H`, 'H', ul.id, e, h, 3, 3], [`${ul.lotNo}-H02`, 'H02', ul.id, e, h, 2, 2]]);
    const sayac = (await o().vt.tek<{ h: number; harf: number }>('SELECT h_sira AS h, son_harf_sira AS harf FROM stok_refakat_partisi WHERE id = $1', [ul.id]))!;
    assert.deepEqual([sayac.h, sayac.harf], [2, 2], 'hatalı ve harf sayaçları ayrı ilerler');
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_parti WHERE refakat_partisi_id = ANY($1::int[])', [ks.map((k) => k.id)]))!.n, 0, '-H partisi yok');
    assert.equal(await malzemeToplami(h), once, 'toplam değişmez (T1)');
    assert.deepEqual(await defterFarki(h), []);
    const liste = await lotlar();
    assert.deepEqual(liste.filter((l) => l.kokLotNo === ul.lotNo).map((l) => [l.lotNo, l.kaliteKarariBekliyor]).sort(),
      [[`${ul.lotNo}-A`, false], [`${ul.lotNo}-B`, false], [`${ul.lotNo}-H`, true], [`${ul.lotNo}-H02`, true]]);
    assert.deepEqual([ul.id, k1.saglam!.id, k2.saglam!.id].map((id) => liste.find((l) => l.id === id)).map((l) => [l?.durum, l?.stok.map((b) => Number(b.miktar))]),
      [['birlesti', []], ['birlesti', []], ['acik', [10]]], 'stoğun tamamı bugünkü numarada');
    assert.equal(liste.find((l) => l.id === ul.id)?.kaliteKarariBekliyor, false);
    const t = await lotGonder('depo', { h, miktar: '1', kaynak: { istasyonId: a }, hedef: { konumId: hazirlikKonumu }, ul: k1.lot!.id });
    assert.deepEqual([t.durum, t.govde.mesaj], [400, KARANTINA_BEKLER]);
    const b = await bol('depo', k1.lot!.id, { miktar: '1' });
    assert.deepEqual([b.durum, b.govde.mesaj], [400, KARANTINA_BEKLER]);
  });

  test('D5c: verilen kart denetlenir (başka emir, iptal, -H kartı 400); eski kart -H doğurmaz; reddedilen işlemde -H ve yeni numara kalmaz (Risk koşul 1)', async () => {
    const { a, e, ul } = await istasyondaLot('10');
    const baska = await istasyondaLot('4');
    await red400(ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: baska.ul.id }), /başka bir emrin/);
    const ust = await ayir({ uretimEmriId: baska.e, ustEmirId: e, istasyonId: a, refakatPartisiId: ul.id });
    assert.equal(ust.lot?.lotNo, `${ul.lotNo}-H`, 'kolda üst emrin lot kartı geçer');
    await red400(ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: ust.lot!.id }), /zaten kalite kararı bekliyor/);
    const eski = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id) SELECT uretim_emri_id, 99, malzeme_id, acan_kisi_id FROM stok_refakat_partisi WHERE id = $1 RETURNING id`, [ul.id]))!.id;
    assert.deepEqual(await ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: eski }), { lot: null, saglam: null, uyari: null }, 'eski kart: -H yok');
    await red400(ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: 2147483000 }), 'Malzeme kartı bulunamadı.');
    // Hatalı kaydı aynı işlemde reddedilirse (çağıranın hatası) -K ve soy satırı geri döner.
    const kokLotlari = () => o().vt.sorgu('SELECT id, lot_no, birlestigi_refakat_partisi_id FROM stok_refakat_partisi WHERE kok_refakat_partisi_id = $1 ORDER BY id', [ul.id]);
    const sonra = await kokLotlari();
    await assert.rejects(o().vt.tx(async (db) => {
      await karantinaAyir(db, { uretimEmriId: e, ustEmirId: null, isEmriId: 0, istasyonId: a, kisiId: kisiler.get('operator')!, adet: 1, refakatPartisiId: ul.id, adimKartlari: [] });
      throw new Error('hatalı kaydı reddedildi');
    }), /hatalı kaydı reddedildi/);
    assert.deepEqual(await kokLotlari(), sonra);
    await o().sahip.sorgu("UPDATE stok_refakat_partisi SET durum = 'iptal', iptal_eden_kisi_id = acan_kisi_id, iptal_zamani = now() WHERE id = $1", [ust.saglam!.id]);
    await red400(ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: ul.id }), /iptal edilmiş/);
  });

  test('D5c: kartsız hatalıda adımın tek lotu alınır; iki lot varsa -H doğmaz ve neden döner; lot yoksa -H yok (Risk koşul 2)', async () => {
    const { a, e, ul } = await istasyondaLot('10');
    const tek = await ayir({ uretimEmriId: e, istasyonId: a });
    assert.equal(tek.lot?.lotNo, `${ul.lotNo}-H`, 'istasyonda stoğu olan tek lot');
    // İkinci lot: aynı emre ikinci kart aynı istasyonda (sayım kartı olarak verilir).
    const ikinci = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no) SELECT uretim_emri_id, 98, malzeme_id, acan_kisi_id, lot_no || 'X'
         FROM stok_refakat_partisi WHERE id = $1 RETURNING id`, [ul.id]))!.id;
    const iki = await ayir({ uretimEmriId: e, istasyonId: a, adimKartlari: [ikinci] });
    assert.deepEqual([iki.lot, /birden çok üretim lotu/.test(iki.uyari ?? '')], [null, true]);
    assert.equal((await kLotlari(ul.id)).length, 1, 'yanlış üst lota -H yazılmaz');
    // 4694: lotu sorabilen gönderene (terminal) adaylar döner, seçilen lotla ayrılır.
    const ret = await ayir({ uretimEmriId: e, istasyonId: a, adimKartlari: [ikinci], lotSorulur: true }).then(() => null, (h: unknown) => h as UygulamaHatasi);
    assert.equal(ret?.durum, 409);
    const secim = ret?.ayrinti as HataliLotSecimi;
    assert.equal(secim.neden, 'lot-secilmeli');
    assert.deepEqual(secim.lotlar, [{ id: tek.saglam!.id, lotNo: `${ul.lotNo}-A`, kalan: 7 }, { id: ikinci, lotNo: `${ul.lotNo}X`, kalan: null }]);
    assert.equal((await kLotlari(ul.id)).length, 1, 'sorulurken hiçbir şey yazılmaz');
    const konumSayisi = async () => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_konum'))!.n;
    const once = await konumSayisi();
    const bos = await istasyon();
    assert.deepEqual(await ayir({ uretimEmriId: e, istasyonId: bos }), { lot: null, saglam: null, uyari: null }, 'lot yoksa -H yok');
    await o().sahip.sorgu('UPDATE istasyon SET aktif = false WHERE id = $1', [bos]);
    assert.deepEqual(await ayir({ uretimEmriId: e, istasyonId: bos }), { lot: null, saglam: null, uyari: null }, 'pasif istasyonda hatalı reddedilmez');
    assert.equal(await konumSayisi(), once, 'hatalı kaydı stok konumu açmaz (Risk D5c kod bakışı)');
  });

  test('D5c eşzamanlı: aynı kökün iki lotundan aynı anda hatalı; kök kilidiyle sıralanır, numaralar farklı (Risk koşul 3)', async () => {
    const { a, e, ul } = await istasyondaLot('10');
    const b1 = await bol('depo', ul.id, { miktar: '4' });
    assert.equal(b1.durum, 200, JSON.stringify(b1.govde));
    let bekleyenler: Promise<Awaited<ReturnType<typeof ayir>>>[] = [];
    await o().vt.tx(async (d) => {
      await d.sorgu('SELECT 1 FROM stok_refakat_partisi WHERE id = $1 FOR UPDATE', [ul.id]);
      bekleyenler = [ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: ul.id }), ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: b1.govde.yeni.id })];
      await kilitBekleyenler(d, 2);
    });
    const sonuc = await Promise.all(bekleyenler);
    assert.deepEqual(sonuc.map((c) => c.lot?.lotNo).sort(), [`${ul.lotNo}-H`, `${ul.lotNo}-H02`]);
    assert.deepEqual(sonuc.map((c) => c.saglam?.lotNo).sort(), [`${ul.lotNo}-B`, `${ul.lotNo}-C`], 'iki lotun sağlamları ayrı numara alır');
  });
  // ---- D5d: -K lotunda kalite kararı (karar madde 3 a, madde 5; Risk D5d koşul 4-5; Test D5d Testler tablosu) -----------------------
  // Çözücü Kalite Merkezi kararıyla aynı işlemde koşar (uretim-emirleri hatali-parca.ts, uçtan uca orada); burada çözücü ve engeller.
  let kayitTipi = 0;
  let kayitNedeni = 0;
  let kayitSira = 0;
  async function hataliKaydi(e: number, adet: number): Promise<{ id: number; zaman: string }> {
    if (kayitTipi === 0) {
      kayitTipi = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ULH-KAR', 'ORN tipi', 'TAL') RETURNING id"))!.id;
      kayitNedeni = (await o().sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ULH-KAR', 'ORN neden', 991) RETURNING id"))!.id;
    }
    const adim = async () => {
      kayitSira += 1;
      return (await o().sahip.tek<{ id: number }>(
        "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, kisi_id) VALUES ($1, $2, $3, $4, 'ORN-OP', $5) RETURNING id",
        [e, kayitSira, kayitSira * 10, kayitTipi, kisiler.get('yonetici')]))!.id;
    };
    const [a1, a2, a3] = [await adim(), await adim(), await adim()];
    return (await o().sahip.tek<{ id: number; zaman: string }>(
      `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, rework_is_emri_id, hurda_nedeni_id, adet, kisi_id)
       VALUES ($1, $2, $1, $3, $4, $5, $6, $7) RETURNING id, to_json(zaman) #>> '{}' AS zaman`, [e, a1, a2, a3, kayitNedeni, adet, kisiler.get('yonetici')]))!;
  }
  const kararVer = (g: Omit<KarantinaKarariIstegi, 'kisiId' | 'ustEmirId'> & { ustEmirId?: number | null }) =>
    o().vt.tx((db) => karantinaKarari(db, { ustEmirId: null, kisiId: kisiler.get('yonetici')!, ...g }));
  const lotSatiri = (id: number) => o().vt.tek<{ karar: string | null; kayit: number | null; h: number; w: number }>(
    'SELECT r.kalite_karari AS karar, r.hatali_kaydi_id AS kayit, k.h_sira AS h, k.w_sira AS w FROM stok_refakat_partisi r JOIN stok_refakat_partisi k ON k.id = r.kok_refakat_partisi_id WHERE r.id = $1', [id]);

  test('D5d: karar -H\'yi kapatır; hurdada ikinci lot doğmaz, rework -W doğurur (stoksuz); ikinci karar 409, adet farkı uyarı; hurda ve kapalı -H teslim/bölme 400, -W\'de kalite engeli yok', async () => {
    const { h, a, e, ul } = await istasyondaLot('10');
    const once = await malzemeToplami(h);
    const k1Kayit = await hataliKaydi(e, 2);
    const k1 = (await ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: ul.id, adet: 2, hataliKaydiId: k1Kayit.id })).lot!;
    assert.equal((await lotSatiri(k1.id))?.kayit, k1Kayit.id, '-K hatalı kaydına bağlı doğar');
    // D7c (Risk D7c soru 3): adet farkı Uyarıyla geç; -K'ye karar yazılmaz, uyarı döner (iz uretim-lotu-kalite.test.ts'te).
    assert.match((await kararVer({ hataliKaydiId: k1Kayit.id, uretimEmriId: e, adet: 3, zaman: k1Kayit.zaman, karar: 'hurda' })).uyari ?? '', /adedi \(2\) hatalı kaydının adediyle \(3\)/);
    assert.equal((await lotSatiri(k1.id))?.karar, null, 'adet farkında karar yazılmaz');
    const hurda = await kararVer({ hataliKaydiId: k1Kayit.id, uretimEmriId: e, adet: 2, zaman: k1Kayit.zaman, karar: 'hurda' });
    assert.deepEqual([hurda.karantina?.lotNo, hurda.lot?.lotNo, hurda.uyari], [k1.lotNo, undefined, null]);
    await assert.rejects(kararVer({ hataliKaydiId: k1Kayit.id, uretimEmriId: e, adet: 2, zaman: k1Kayit.zaman, karar: 'rework' }), /kalite kararı verilmiş \(hurda\)/);
    const k2Kayit = await hataliKaydi(e, 1);
    const k2 = (await ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: ul.id, adet: 1, hataliKaydiId: k2Kayit.id })).lot!;
    const rework = await kararVer({ hataliKaydiId: k2Kayit.id, uretimEmriId: e, adet: 1, zaman: k2Kayit.zaman, karar: 'rework' });
    assert.equal(rework.lot?.lotNo, `${ul.lotNo}-W1`, 'W sayacı H\'den ayrı');
    assert.deepEqual([(await lotSatiri(k2.id))?.karar, (await lotSatiri(k2.id))?.h, (await lotSatiri(k2.id))?.w], ['rework', 2, 1]);
    const soy = await o().vt.sorgu<{ ust: number; tur: string; miktar: string }>(
      "SELECT ust_refakat_partisi_id AS ust, tur, miktar::text AS miktar FROM stok_uretim_lotu_soyu WHERE alt_refakat_partisi_id = ANY($1::int[]) ORDER BY id", [[rework.lot!.id]]);
    assert.deepEqual(soy.map((x) => [x.ust, x.tur, Number(x.miktar)]), [[k2.id, 'rework', 1]]);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_parti WHERE refakat_partisi_id = ANY($1::int[])', [[k1.id, k2.id, rework.lot!.id]]))!.n, 0, 'stoksuz');
    assert.equal(await malzemeToplami(h), once, 'toplam değişmez');
    assert.deepEqual(await defterFarki(h), []);
    // Kabul alt lot doğurmaz.
    const k3Kayit = await hataliKaydi(e, 1);
    await (ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: ul.id, adet: 1, hataliKaydiId: k3Kayit.id }));
    assert.deepEqual((await kararVer({ hataliKaydiId: k3Kayit.id, uretimEmriId: e, adet: 1, zaman: k3Kayit.zaman, karar: 'kabul' })).lot, null);
    // Engeller ve liste.
    const t = await lotGonder('depo', { h, miktar: '1', kaynak: { istasyonId: a }, hedef: { konumId: hazirlikKonumu }, ul: k1.id });
    assert.deepEqual([t.durum, t.govde.mesaj], [400, HURDA_LOTU]);
    assert.deepEqual([(await bol('depo', k1.id, { miktar: '1' })).govde.mesaj, (await bol('depo', k2.id, { miktar: '1' })).govde.mesaj], [HURDA_LOTU, kararliKarantina('rework')]);
    assert.doesNotMatch((await bol('depo', rework.lot!.id, { miktar: '1' })).govde.mesaj ?? '', /kalite|Hurda/, '-W bölmede kalite engeli yok');
    const liste = await lotlar();
    assert.deepEqual(liste.filter((l) => l.kokLotNo === ul.lotNo).map((l) => [l.lotNo, l.kaliteLotu, l.kaliteKarariBekliyor]).sort(), [
      [`${ul.lotNo}-A`, null, false], [`${ul.lotNo}-B`, null, false], [`${ul.lotNo}-C`, null, false],
      [`${ul.lotNo}-H`, 'hurda', false], [`${ul.lotNo}-H02`, 'kapandi', false], [`${ul.lotNo}-H03`, 'kapandi', false], [`${ul.lotNo}-W1`, 'rework', false],
    ]);
    assert.equal(liste.find((l) => l.id === ul.id)?.kaliteLotu, null);
  });

  test('D5d: bağsız -K aynı işlem penceresinde tek adayla eşlenir; pencere dışı aday uyarı döner ve -K açık kalır; -K yoksa karar lotsuz (Risk koşul 5)', async () => {
    const { a, e, ul } = await istasyondaLot('10');
    const k1 = (await ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: ul.id, adet: 1 })).lot!;
    const kayit = await hataliKaydi(e, 1);
    const esles = await kararVer({ hataliKaydiId: kayit.id, uretimEmriId: e, adet: 1, zaman: kayit.zaman, karar: 'red' });
    assert.equal(esles.karantina?.id, k1.id);
    assert.deepEqual([(await lotSatiri(k1.id))?.karar, (await lotSatiri(k1.id))?.kayit], ['red', kayit.id]);
    const k2 = (await ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: ul.id, adet: 1 })).lot!;
    await o().vt.sorgu("UPDATE stok_refakat_partisi SET kayit_zamani = kayit_zamani - interval '5 minutes' WHERE id = $1", [k2.id]);
    const kayit2 = await hataliKaydi(e, 1);
    assert.deepEqual(await kararVer({ hataliKaydiId: kayit2.id, uretimEmriId: e, adet: 1, zaman: kayit2.zaman, karar: 'hurda' }), { karantina: null, lot: null, kaynak: null, uyari: KARANTINA_BAGSIZ, parca: null });
    assert.equal((await lotSatiri(k2.id))?.karar, null);
    const baska = await istasyondaLot('4');
    const kayit3 = await hataliKaydi(baska.e, 1);
    assert.deepEqual(await kararVer({ hataliKaydiId: kayit3.id, uretimEmriId: baska.e, adet: 1, zaman: kayit3.zaman, karar: 'hurda' }), { karantina: null, lot: null, kaynak: null, uyari: null, parca: null });
  });

  test('D5d eşzamanlı: aynı kökün iki hatalı lotuna aynı anda rework kararı; kök kilidiyle sıralanır, W numaraları farklı (Risk koşul 4)', async () => {
    const { a, e, ul } = await istasyondaLot('10');
    const [x, y] = [await hataliKaydi(e, 1), await hataliKaydi(e, 1)];
    for (const k of [x, y]) await ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: ul.id, adet: 1, hataliKaydiId: k.id });
    let bekleyenler: Promise<Awaited<ReturnType<typeof kararVer>>>[] = [];
    await o().vt.tx(async (d) => {
      await d.sorgu('SELECT 1 FROM stok_refakat_partisi WHERE id = $1 FOR UPDATE', [ul.id]);
      bekleyenler = [x, y].map((k) => kararVer({ hataliKaydiId: k.id, uretimEmriId: e, adet: 1, zaman: k.zaman, karar: 'rework' }));
      await kilitBekleyenler(d, 2);
    });
    const sonuc = await Promise.all(bekleyenler);
    assert.deepEqual(sonuc.map((c) => c.lot?.lotNo).sort(), [`${ul.lotNo}-W1`, `${ul.lotNo}-W2`]);
  });
  test('D5d göç: -K kalite sütunları; karar dışı değer, zamansız karar ve aynı hatalı kaydına ikinci -K reddedilir; eski satırlar boş', async () => {
    const { a, e, ul } = await istasyondaLot('4');
    const kayit = await hataliKaydi(e, 1);
    const k1 = (await ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: ul.id, adet: 1, hataliKaydiId: kayit.id })).lot!;
    const k2 = (await ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: ul.id, adet: 1 })).lot!;
    assert.deepEqual(await o().sahip.tek('SELECT hatali_kaydi_id AS k, kalite_karari AS c, kalite_karari_zamani AS z FROM stok_refakat_partisi WHERE id = $1', [ul.id]), { k: null, c: null, z: null });
    await assert.rejects(o().sahip.sorgu('UPDATE stok_refakat_partisi SET hatali_kaydi_id = $2 WHERE id = $1', [k2.id, kayit.id]), /stok_refakat_partisi_hatali_kaydi_tek/);
    await assert.rejects(o().sahip.sorgu("UPDATE stok_refakat_partisi SET kalite_karari = 'uydurma', kalite_karari_zamani = now() WHERE id = $1", [k1.id]), /stok_refakat_partisi_kalite_karari_degeri/);
    await assert.rejects(o().sahip.sorgu("UPDATE stok_refakat_partisi SET kalite_karari = 'hurda' WHERE id = $1", [k1.id]), /stok_refakat_partisi_kalite_karari_tutarli/);
    for (const k of ['hurda', 'red', 'rework', 'kabul', 'sartli_kabul']) await o().sahip.sorgu('UPDATE stok_refakat_partisi SET kalite_karari = $2, kalite_karari_zamani = now() WHERE id = $1', [k1.id, k]);
  });

  // ---- D6: elle birleştirme (madde 2 a, 6; T4, T9; Risk D6 plan koşul 1-4) ----
  type Birlestir = { yeni: { id: number; lotNo: string; adet: number | null }; birlesenler: string[] } & Hata;
  const birlestir = (kim: string, lotIdler: number[]) => istek<Birlestir>(kim, 'POST', '/stok/uretim-lotlari/birlestir', { lotIdler });
  const birlesmeOku = async (idler: number[]) => {
    const c = await istek('depo', 'GET', `/stok/uretim-lotlari/birlestirme?idler=${idler.join(',')}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return uretimLotuBirlesmeCevabi.parse(c.govde);
  };
  const birlesmeSoyu = (alt: number) => o().vt.sorgu<{ ust: number; miktar: string; kisi: number }>(
    "SELECT ust_refakat_partisi_id AS ust, miktar::text, kisi_id AS kisi FROM stok_uretim_lotu_soyu WHERE alt_refakat_partisi_id = $1 AND tur = 'birlesme' ORDER BY ust_refakat_partisi_id", [alt]);
  const lotBakiyesi = async (lotId: number): Promise<{ konum: number; kalite: string; m: number }[]> =>
    (await o().vt.sorgu<{ konum: number; kalite: string; m: string }>(
      `SELECT b.konum_id AS konum, b.kalite_durumu AS kalite, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE p.refakat_partisi_id = $1 GROUP BY 1, 2 HAVING sum(b.miktar) <> 0 ORDER BY 1, 2`, [lotId])).map((x) => ({ ...x, m: Number(x.m) }));

  test('5459: lot bölününce müşterinin sahipliği yeni lota geçer; sahibi farklı ham lotlar birleşmez, aynı olanlar birleşir', async () => {
    const { ul } = await istasyondaLot('10');
    const firma = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Müşteri', 'musteri', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    const sahipler = async (lotId: number) => (await o().sahip.sorgu<{ f: number }>('SELECT s.sahip_firma_id AS f FROM stok_parti_sahibi s JOIN stok_parti p ON p.id = s.parti_id WHERE p.refakat_partisi_id = $1', [lotId])).map((x) => x.f);
    await o().sahip.sorgu('INSERT INTO stok_parti_sahibi (parti_id, sahip_firma_id, kisi_id) SELECT id, $2, $3 FROM stok_parti WHERE refakat_partisi_id = $1', [ul.id, firma, kisiler.get('yonetici')]);
    const ba = (await bol('depo', ul.id, { miktar: '3' })).govde.yeni, bb = (await bol('depo', ul.id, { miktar: '2' })).govde.yeni;
    assert.deepEqual([await sahipler(ba.id), await sahipler(bb.id)], [[firma], [firma]]);
    await o().sahip.sorgu('ALTER TABLE stok_parti_sahibi DISABLE TRIGGER USER');
    await o().sahip.sorgu('DELETE FROM stok_parti_sahibi WHERE parti_id IN (SELECT id FROM stok_parti WHERE refakat_partisi_id = $1)', [bb.id]);
    await o().sahip.sorgu('ALTER TABLE stok_parti_sahibi ENABLE TRIGGER USER');
    assert.match((await birlesmeOku([ul.id, bb.id])).engel ?? '', /birleştirilemez: Lotlardan biri müşterinin/);
    const ret = await birlestir('depo', [ul.id, bb.id]);
    assert.deepEqual([ret.durum, /birleştirilemez/.test(ret.govde.mesaj ?? '')], [409, true]);
    assert.equal((await birlesmeOku([ul.id, ba.id])).engel, null);
    const c = await birlestir('depo', [ul.id, ba.id]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await sahipler(c.govde.yeni.id), [firma]);
  });

  test('D6: aynı emir, döküm ve yerdeki lotlar birleşir; yeni harf, yeni parti, tek transfer, lot başına soy; eskiler birleşti ve boş; toplam ve defter tutar', async () => {
    const { h, a, e, ul } = await istasyondaLot('10');
    const once = await malzemeToplami(h);
    const ba = await bol('depo', ul.id, { miktar: '3' });
    const bb = await bol('depo', ul.id, { miktar: '2' });
    assert.deepEqual([ba.durum, bb.durum], [200, 200]);
    const on = await birlesmeOku([ba.govde.yeni.id, ul.id, bb.govde.yeni.id]);
    assert.deepEqual([on.sonrakiNo, Number(on.miktar), on.engel, on.lotlar.map((l) => l.lotNo)],
      [`${ul.lotNo}-C`, 10, null, [ul.lotNo, ba.govde.yeni.lotNo, bb.govde.yeni.lotNo]], 'pencerede lotlar kimlik sırasında');
    const hareketOnce = (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [h]))!.n;
    const c = await birlestir('depo', [ba.govde.yeni.id, ul.id, bb.govde.yeni.id]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.yeni.lotNo, `${ul.lotNo}-C`, 'harf kökün sayacından (bölmeyle ortak)');
    const yeni = (await o().vt.tek<{ kok: number; emir: number; parti: number; adet: number | null }>(
      'SELECT kok_refakat_partisi_id AS kok, uretim_emri_id AS emir, parti_id::int AS parti, adet FROM stok_refakat_partisi WHERE id = $1', [c.govde.yeni.id]))!;
    const kaynak = (await o().vt.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_refakat_partisi WHERE id = $1', [ul.id]))!.p;
    assert.deepEqual([yeni.kok, yeni.emir, yeni.parti, yeni.adet], [ul.id, e, kaynak, c.govde.yeni.adet]);
    const konum = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [a]))!.id;
    assert.deepEqual(await lotBakiyesi(c.govde.yeni.id), [{ konum, kalite: 'serbest', m: 10 }]);
    for (const id of [ul.id, ba.govde.yeni.id, bb.govde.yeni.id]) assert.deepEqual(await lotBakiyesi(id), [], 'eski lot boş');
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [h]))!.n - hareketOnce, 3, 'eski lot başına tek transfer');
    assert.deepEqual((await birlesmeSoyu(c.govde.yeni.id)).map((x) => [x.ust, Number(x.miktar), x.kisi]).sort((x, y) => x[0]! - y[0]!),
      [[ul.id, 5, kisiler.get('depo')], [ba.govde.yeni.id, 3, kisiler.get('depo')], [bb.govde.yeni.id, 2, kisiler.get('depo')]].sort((x, y) => x[0]! - y[0]!));
    assert.equal(await malzemeToplami(h), once, 'toplam korunur');
    assert.deepEqual(await defterFarki(h), []);
    const liste = await lotlar();
    assert.deepEqual([ul.id, ba.govde.yeni.id, bb.govde.yeni.id, c.govde.yeni.id].map((id) => liste.find((l) => l.id === id)?.durum), ['birlesti', 'birlesti', 'birlesti', 'acik']);
    // 4620 D7e: listede birleşen eski lotların şimdiki hâli boş (sıfır satır uydurulmaz), yeni lot bütün stoğu tek yerde taşır.
    assert.deepEqual([ul.id, ba.govde.yeni.id, bb.govde.yeni.id, c.govde.yeni.id].map((id) => liste.find((l) => l.id === id)?.stok.map((b) => [b.konumId, b.kaliteDurumu, Number(b.miktar)])),
      [[], [], [], [[konum, 'serbest', 10]]]);
    assert.deepEqual([ul.id, ba.govde.yeni.id].map((id) => liste.find((l) => l.id === id)?.devredildigi), [null, null], '4771: birleşen lot devredilmiş sayılmaz');
    assert.equal(on.birim, null, 'birimsiz kartta birim uydurulmaz');
    await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit::jsonb, '{com,birim}', '"kg"') WHERE no = $1`, [h]);
    assert.equal((await birlesmeOku([c.govde.yeni.id, ul.id])).birim, 'kg', 'pencere özetinde kart malzemesinin birimi');
    const soy = uretimLotuSoyuCevabi.parse((await istek('depo', 'GET', `/stok/uretim-lotlari/${ul.id}/soy`)).govde);
    assert.deepEqual(soy.birlestigi, { id: c.govde.yeni.id, lotNo: c.govde.yeni.lotNo });
    assert.deepEqual(soy.satirlar.map((x) => [x.yon, x.lotNo, x.tur]), [['alt', ba.govde.yeni.lotNo, 'bolme'], ['alt', bb.govde.yeni.lotNo, 'bolme'], ['alt', c.govde.yeni.lotNo, 'birlesme']]);
    const ys = uretimLotuSoyuCevabi.parse((await istek('depo', 'GET', `/stok/uretim-lotlari/${c.govde.yeni.id}/soy`)).govde);
    assert.equal(ys.satirlar.filter((x) => x.yon === 'ust' && x.tur === 'birlesme').length, 3);
    // Eski kart (Risk K1): bölme reddedilir; yeni lot bölünür. Hatalıda eski kart bugünkü lota yürür (4694 b).
    assert.deepEqual([(await bol('depo', ul.id, { miktar: '1' })).govde.mesaj], [BIRLESMIS_LOT]);
    assert.equal((await bol('depo', c.govde.yeni.id, { miktar: '1' })).durum, 200);
    const eskiKartla = await ayir({ uretimEmriId: e, istasyonId: a, refakatPartisiId: ba.govde.yeni.id, adet: 1 });
    assert.deepEqual([(await kLotlari(c.govde.yeni.id)).map((k) => k.lotNo), eskiKartla.saglam?.lotNo], [[`${ul.lotNo}-H`], `${ul.lotNo}-E`]);
    // İkinci kez aynı lotlar: 409 (birleşti).
    assert.equal((await birlestir('depo', [ul.id, ba.govde.yeni.id])).durum, 409);
  });

  test('D6: koşullar durdurur ve hiçbir şey yazılmaz: başka emir, farklı yer, yolda (409), -K, tek lot, yinelenen, 20 üstü, yetkisiz 403', async () => {
    const x = await istasyondaLot('10');
    const y = await istasyondaLot('10');
    const ba = await bol('depo', x.ul.id, { miktar: '3' });
    const red = async (idler: number[], durum: number, ileti: RegExp) => {
      const c = await birlestir('depo', idler);
      assert.equal(c.durum, durum, JSON.stringify(c.govde));
      assert.match(c.govde.mesaj ?? '', ileti);
    };
    await red([x.ul.id, y.ul.id], 400, /başka emrin lotu/);
    await red([x.ul.id], 400, /en az iki/);
    await red([x.ul.id, x.ul.id], 400, /iki kez/);
    await red(Array.from({ length: 21 }, (_, i) => i + 1), 400, /en çok 20/);
    assert.equal((await birlestir('operator', [x.ul.id, ba.govde.yeni.id])).durum, 403);
    // Hatalı kaynağı: kalite lotu birleşmez; ayrılınca sağlamların bugünkü lotu -B'dir (4694 b).
    const k = await ayir({ uretimEmriId: x.e, istasyonId: x.a, refakatPartisiId: x.ul.id, adet: 1 });
    const ulId = k.saglam!.id;
    await red([ulId, k.lot!.id], 400, new RegExp(`${k.lot!.lotNo}: `));
    // Farklı yer: -A başka istasyona gider.
    const a2 = await istasyon();
    const g = await lotGonder('depo', { h: x.h, miktar: '3', kaynak: { istasyonId: x.a }, hedef: { istasyonId: a2 }, ul: ba.govde.yeni.id });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await red([ulId, ba.govde.yeni.id], 409, /yolda/);
    const al = await teslimAl('operator', g.govde.teslim, '3');
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    await red([ulId, ba.govde.yeni.id], 400, /yer, son operasyon/);
    assert.match((await birlesmeOku([ulId, ba.govde.yeni.id])).engel ?? '', /yer, son operasyon/);
    // Aynı yerde farklı kalite.
    const bb = await bol('depo', ulId, { miktar: '2' });
    const xp = await lotParti(ulId);
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'karar_bekliyor' WHERE parti_id = $1 AND miktar > 0", [xp]);
    await red([ulId, bb.govde.yeni.id], 400, /kalite durumu farklı/);
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'serbest' WHERE parti_id = $1 AND miktar > 0", [xp]);
    // Farklı rev.
    await o().sahip.sorgu("UPDATE stok_refakat_partisi SET mamul_revizyonu = 'ORN-Z' WHERE id = $1", [bb.govde.yeni.id]);
    await red([ulId, bb.govde.yeni.id], 400, /revizyonu farklı/);
    await o().sahip.sorgu('UPDATE stok_refakat_partisi SET mamul_revizyonu = (SELECT mamul_revizyonu FROM stok_refakat_partisi WHERE id = $2) WHERE id = $1', [bb.govde.yeni.id, ulId]);
    // Farklı döküm (kaynak malzeme lotu).
    const lt2 = await malKabul(x.h, '1');
    await o().sahip.sorgu('UPDATE stok_refakat_partisi SET parti_id = $2 WHERE id = $1', [bb.govde.yeni.id, lt2.partiId]);
    await red([ulId, bb.govde.yeni.id], 400, /malzeme lotu \(döküm\) farklı/);
    await o().sahip.sorgu('UPDATE stok_refakat_partisi SET parti_id = (SELECT parti_id FROM stok_refakat_partisi WHERE id = $2) WHERE id = $1', [bb.govde.yeni.id, ulId]);
    // Reddedilen birleştirmeler hiç yazmadı: birleşme soyu ve birleşti işareti yok.
    assert.equal((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_uretim_lotu_soyu WHERE tur = 'birlesme' AND ust_refakat_partisi_id = ANY($1::int[])",
      [[ulId, y.ul.id, ba.govde.yeni.id, bb.govde.yeni.id]]))!.n, 0);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE birlestigi_refakat_partisi_id IS NOT NULL AND id = ANY($1::int[])',
      [[ulId, y.ul.id, ba.govde.yeni.id, bb.govde.yeni.id]]))!.n, 0);
    assert.equal((await birlestir('depo', [ulId, bb.govde.yeni.id])).durum, 200, 'koşullar düzelince birleşir');
  });

  test('D6: farklı hazırlık listelerinden doğan kökler birleşmez (Risk soru 1); yalnız ikinci malzemesi stoklu lot da birleşir, soy o miktarı yazar (Risk soru 2)', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '20');
    const a = await istasyon();
    const e = await emir(a);
    const lotDogur = async () => {
      const i = await istekAc(h, a, e, '4');
      const t = toplamaAyrintiCevabi.parse((await listeAc([i.id], { konumId: hazirlikKonumu })).govde);
      assert.equal((await toplaVeBitir(t)).durum, 200);
      return (await lotlar()).filter((l) => l.uretimEmriId === e).sort((x, y) => y.id - x.id)[0]!;
    };
    const l1 = await lotDogur();
    const l2 = await lotDogur();
    assert.notEqual(l1.id, l2.id);
    const c = await birlestir('depo', [l1.id, l2.id]);
    assert.deepEqual([c.durum, c.govde.mesaj], [400, 'Lotlar farklı hazırlık listelerinden doğdu; birleşmez.']);
    // Aynı kökten iki lot: kart malzemesinde stok yok, yalnız ikinci malzeme stoklu.
    const b = await bol('depo', l1.id, { miktar: '1' });
    assert.equal(b.durum, 200);
    const cikti = await kart('mamul');
    for (const id of [l1.id, b.govde.yeni.id]) {
      const lp = await lotParti(id);
      await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE parti_id = $1', [lp]);
      const p = (await o().sahip.tek<{ id: number }>(
        'INSERT INTO stok_parti (malzeme_id, uretim_emri_id, refakat_partisi_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3, $4, $5) RETURNING id::int',
        [cikti, e, id, `ORN-M-${String(id)}`, kisiler.get('depo')]))!.id;
      await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, kalite_durumu, ilk_giris) VALUES ($1, $2, $3, 2, 'serbest', now())", [cikti, hazirlikKonumu, p]);
    }
    const m = await birlestir('depo', [l1.id, b.govde.yeni.id]);
    assert.equal(m.durum, 200, JSON.stringify(m.govde));
    assert.deepEqual((await birlesmeSoyu(m.govde.yeni.id)).map((x) => Number(x.miktar)), [2, 2]);
    assert.deepEqual(await lotBakiyesi(m.govde.yeni.id), [{ konum: hazirlikKonumu, kalite: 'serbest', m: 4 }]);
  });

  test('D6 eşzamanlı: A+B ile B+C aynı anda; biri birleşir, öteki 409; birleştir ile bölme aynı anda tek kazanan (Risk K2)', async () => {
    const { h, ul } = await istasyondaLot('10');
    const a = (await bol('depo', ul.id, { miktar: '2' })).govde.yeni;
    const b = (await bol('depo', ul.id, { miktar: '2' })).govde.yeni;
    const c = (await bol('depo', ul.id, { miktar: '2' })).govde.yeni;
    let bekleyenler: Promise<Cevap<Birlestir>>[] = [];
    await o().vt.tx(async (d) => {
      await d.sorgu('SELECT 1 FROM stok_refakat_partisi WHERE id = $1 FOR UPDATE', [ul.id]);
      bekleyenler = [birlestir('depo', [a.id, b.id]), birlestir('depo', [b.id, c.id])];
      await kilitBekleyenler(d, 2);
      // GET önizleme kilitli satırda beklemez (salt okunur, kilit almaz).
      assert.equal((await birlesmeOku([a.id, b.id])).engel, null);
    });
    const sonuc = await Promise.all(bekleyenler);
    assert.deepEqual(sonuc.map((x) => x.durum).sort(), [200, 409], JSON.stringify(sonuc.map((x) => x.govde)));
    assert.equal((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_uretim_lotu_soyu WHERE tur = 'birlesme' AND ust_refakat_partisi_id = $1", [b.id]))!.n, 1);
    assert.deepEqual(await defterFarki(h), []);
    // Birleştir + böl aynı anda.
    const kalan = [a, b, c].find((x) => !sonuc.some((s) => s.durum === 200 && s.govde.birlesenler.includes(x.lotNo)))!;
    let iki: [Promise<Cevap<Birlestir>>, Promise<Cevap<Bol>>] | undefined;
    await o().vt.tx(async (d) => {
      await d.sorgu('SELECT 1 FROM stok_refakat_partisi WHERE id = $1 FOR UPDATE', [ul.id]);
      iki = [birlestir('depo', [ul.id, kalan.id]), bol('depo', kalan.id, { miktar: '2' })];
      await kilitBekleyenler(d, 2);
    });
    const [bi, bo] = await Promise.all(iki!);
    assert.equal([bi.durum, bo.durum].filter((x) => x === 200).length, 1, JSON.stringify([bi.govde, bo.govde]));
    assert.deepEqual(await defterFarki(h), []);
  });

  test('D6 koşul h: kilit beklerken lotun bakiyesi azalırsa serbest miktar yetmez; 400, hiçbir şey yazılmaz (Test D6)', async () => {
    const { h, a, ul } = await istasyondaLot('10');
    const b = (await bol('depo', ul.id, { miktar: '3' })).govde.yeni;
    const konumId = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [a]))!.id;
    const lp = await lotParti(ul.id);
    let bekleyen: Promise<Cevap<Birlestir>> | undefined;
    await o().vt.tx(async (d) => {
      await d.sorgu('SELECT 1 FROM stok_bakiye WHERE parti_id = $1 AND konum_id = $2 FOR UPDATE', [lp, konumId]);
      bekleyen = birlestir('depo', [ul.id, b.id]);
      await kilitBekleyenler(d, 1);
      await hareketYaz(d, hareket({
        tur: 'cikis', malzemeId: h, miktar: '1', kisiId: kisiler.get('depo')!, partiId: lp, partiSecimi: 'kisi', kaynakKonumId: konumId, onayliEksi: false,
        kaynakKaliteDurumu: 'serbest', cikisNedeni: 'fire', uretimEmriId: null, aciklama: 'ORN deneme düşüm',
      }));
      await bakiyeDegistir(d, { malzemeId: h, konumId, partiId: lp, statuId: null, kaliteDurumu: 'serbest', fark: -binde('1') });
    });
    const c = await bekleyen!;
    assert.equal(c.durum, 400, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', /fazlası birleştirilemez/);
    assert.equal((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_uretim_lotu_soyu WHERE tur = 'birlesme' AND ust_refakat_partisi_id = ANY($1::int[])", [[ul.id, b.id]]))!.n, 0);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE birlestigi_refakat_partisi_id IS NOT NULL AND id = ANY($1::int[])', [[ul.id, b.id]]))!.n, 0);
    assert.deepEqual([await bakiye(h, konumId, lp), await bakiye(h, konumId, await lotParti(b.id))], [6, 3]);
    assert.deepEqual(await defterFarki(h), []);
  });

  test('D7e: liste lotun statülü (OP) bakiyesini statüsüyle verir; statüsüz kalanı ayrı satırda (Test D7e)', async () => {
    const { h, a, ul } = await istasyondaLot('10');
    const konumId = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [a]))!.id;
    const lp = await lotParti(ul.id);
    const statu = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) SELECT stok_kodu, 'OP 20', $2, '#2F6FDE', 'HM' FROM malzeme_katalog_karti WHERE no = $1 RETURNING id",
      [h, `orn-d7e-${randomUUID().slice(0, 8)}`]))!.id;
    // Lotun 4'ü OP 20 statüsüne geçer (aynı yer ve parti; statü değiştirme ucu, defterli).
    const sd = await istek('depo', 'POST', '/stok/statu-degistir', { malzemeId: h, konumId, partiId: lp, kaynakStatuId: null, hedefStatuId: statu, miktar: '4', aciklama: null });
    assert.equal(sd.durum, 200, JSON.stringify(sd.govde));
    const satir = (await lotlar()).find((l) => l.id === ul.id)!;
    assert.deepEqual(satir.stok.map((b) => [b.statuId, Number(b.miktar), b.konumId]).sort((x, y) => (x[0] ?? 0) - (y[0] ?? 0)),
      [[null, 6, konumId], [statu, 4, konumId]], 'statülü bakiye statüsüyle, statüsüz kalan ayrı satır');
    assert.deepEqual(await defterFarki(h), []);
  });
});
