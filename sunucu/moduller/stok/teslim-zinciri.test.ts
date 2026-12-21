import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { TESLIM_ZINCIRI_SINIRI, teslimZinciriCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { RefakatPartisiCevabi, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4404 D6: kartın malzeme akışı (teslim zinciri) emrin teslimleridir, gönderim ve kimlik sırasıyla; başka kartın lotu çıkar, kartın lotu ve lotu
// ayrılamayan teslim (üretim partisi) kalır, ikincisi "ortak" işaretlidir. Red, iptal, yolda ve eksik alım durumuyla görünür. Veriler Deneme.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = { depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama'], operator: ['stok.istek'] };

describe('4404 malzeme akışı teslim zinciri (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let projeId = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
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
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['TSZ-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'TSZ-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`tsz-dnm-${sira}`, tur, sira, JSON.stringify({ id: `tsz-dnm-${sira}`, com: { ad: `Akış deneme ${sira}` } }), kisiler.get('yonetici')],
    ))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number; im: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`TZM${sira}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`TZI${sira}`, `Deneme istasyon ${sira}`, im!.id]);
    const makine = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TZK${sira}`, 'Tezgah', ist!.id]);
    return { id: ist!.id, makine: makine!.id, im: im!.id };
  }
  const malKabul = async (malzemeId: number): Promise<{ id: number; lot_no: string }> => {
    const c = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar: '10' }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (await o().vt.tek<{ id: number; lot_no: string }>('SELECT id, lot_no FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [malzemeId]))!;
  };
  const kartAc = async (emir: number, lot: string): Promise<number> => {
    const c = await istek<RefakatPartisiCevabi>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: emir, lotKodu: `LOT:${lot}` });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.refakat.id;
  };
  // Depo kartla gönderir; alinan verilirse alan istasyon teslim alır.
  const gonder = async (k: Kurulum, refakatPartisiId: number, hedef: number, al: string | null): Promise<{ id: number; no: string; surum: number }> => {
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const g = await istek<TeslimCevabi>('depo', 'POST', '/stok/teslimler/gonder', {
      statuId: null, not: null, kaynakKimligi: randomUUID(), malzemeId: k.hm, miktar: '2', kaynak: { konumId: kabul }, hedef: { istasyonId: hedef }, refakatPartisiId,
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    if (al !== null) {
      const c = await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: al });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
    return { id: g.govde.teslim.id, no: g.govde.teslim.no, surum: g.govde.teslim.surum };
  };
  interface Kurulum { hm: number; a: { id: number; makine: number; im: number }; b: { id: number; makine: number; im: number }; emirAc: (ust?: number) => Promise<{ e: number; ie: Record<number, number> }> }
  async function kur(): Promise<Kurulum> {
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TZT${String(++sira)}`]))!.id;
    const rev = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [mm, kisiler.get('yonetici')]))!.id;
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const adim = (s: number, makine: number) => ({
      sira: s, opNo: s * 10, ad: `Adım ${s}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: s === 1 ? [{ malzemeNo: hm, miktar: '1' }] : [],
    });
    // Yakın emir (k5): alt emrin üstü başlatılan emirdir; bağ SQL ile kurulur (bölme ve montaj akışı bu testin konusu değil).
    const emirAc = async (ust?: number) => {
      const { uretimEmriId: e } = await o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
        projeId, malzemeNo: mm, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: [adim(1, a.makine), adim(2, b.makine)],
      }));
      if (ust !== undefined) await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $1, bolunme_sira = (SELECT count(*) + 1 FROM uretim_emri WHERE ust_emir_id = $1) WHERE id = $2', [ust, e]);
      const ie = Object.fromEntries((await o().vt.sorgu<{ id: number; op_no: number }>('SELECT id, op_no FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [e])).map((x) => [x.op_no, x.id]));
      return { e, ie };
    };
    return { hm, a, b, emirAc };
  }

  before(async () => {
    ortam = await testVeritabaniKur('stok_teslim_zinciri');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.TSZ', 'Deneme proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    await ortam.vt.sorgu("DELETE FROM rol_islemi WHERE rol_id = (SELECT id FROM rol WHERE kod = 'guvenlik_gorevlisi') AND (islem LIKE 'stok.%' OR islem = 'sayfa.stok')");
    for (const [ad, rol] of [['depo', 'depo'], ['operator', 'operator'], ['planlama_proje', 'planlama_proje'], ['yetkisiz', 'guvenlik_gorevlisi']] as const) await kisiEkle(ad, rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  const akis = async (kart: number, kim = 'depo') => istek(kim, 'GET', `/stok/refakat-partileri/${String(kart)}/akis`);
  const zincir = async (kart: number) => {
    const c = await akis(kart);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return teslimZinciriCevabi.parse(c.govde);
  };

  test('zincir sırası, durumlar, eksik alım; iki lot kartı ayrılır, üretim partisi ortak; başka emir gelmez; yetki', async () => {
    const k = await kur();
    const { e } = await k.emirAc();
    const [l1, l2, l3] = [await malKabul(k.hm), await malKabul(k.hm), await malKabul(k.hm)];
    const r1 = await kartAc(e, l1.lot_no);
    const alinan = await gonder(k, r1, k.a.id, '2');
    const eksik = await gonder(k, r1, k.a.id, '1');
    const red = await gonder(k, r1, k.a.id, null);
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${String(red.id)}/reddet`, { surum: red.surum, neden: 'Deneme red' })).durum, 200);
    const iptal = await gonder(k, r1, k.a.id, null);
    assert.equal((await istek('depo', 'POST', `/stok/teslimler/${String(iptal.id)}/iptal-et`, { surum: iptal.surum })).durum, 200);
    const yolda = await gonder(k, r1, k.b.id, null);
    // Sıra tarihe bağlı değil: hepsi aynı gönderim anında, kimlik sırası.
    await o().sahip.sorgu("UPDATE stok_teslim SET gonderim = '2026-01-05T08:00:00Z' WHERE uretim_emri_id = $1", [e]);
    let z = await zincir(r1);
    assert.deepEqual(z.teslimler.map((t) => t.id), [alinan.id, eksik.id, red.id, iptal.id, yolda.id]);
    assert.deepEqual(z.teslimler.map((t) => t.durum), ['teslim', 'teslim', 'red', 'iptal', 'yolda']);
    assert.equal(Number(z.teslimler[1]!.alinan), 1, 'eksik alım: alınan dolu');
    assert.equal(Number(z.teslimler[1]!.miktar), 2);
    assert.equal(z.teslimler[2]!.redNedeni, 'Deneme red');
    assert.deepEqual(z.ortakIdler, [], 'tek lot kartında ortak yok');
    assert.equal(z.sinirda, false);
    // İkinci lot kartı: onun lotu r1'de çıkar, r1'in lotu r2'de çıkar.
    const r2 = await kartAc(e, l2.lot_no);
    const ikinci = await gonder(k, r2, k.a.id, '2');
    // Lotu ayrılamayan teslim (emrin üretim partisi gibi kart lotu olmayan parti): iki kartta da görünür, ortak işaretli.
    const uretim = await gonder(k, r1, k.b.id, null);
    await o().sahip.sorgu('UPDATE stok_teslim SET parti_id = $1 WHERE id = $2', [l3.id, uretim.id]);
    z = await zincir(r1);
    assert.ok(!z.teslimler.some((t) => t.id === ikinci.id), 'başka kartın lotu çıkar');
    assert.ok(z.teslimler.some((t) => t.id === alinan.id), 'kartın kendi lotu kalır');
    assert.deepEqual(z.ortakIdler, [uretim.id]);
    const z2 = await zincir(r2);
    assert.deepEqual(z2.teslimler.map((t) => t.id), [ikinci.id, uretim.id]);
    assert.deepEqual(z2.ortakIdler, [uretim.id]);
    // Başka emrin teslimi hiç gelmez.
    const baska = await k.emirAc();
    const baskaTeslim = await gonder(k, await kartAc(baska.e, l1.lot_no), k.a.id, null);
    assert.ok(!(await zincir(r1)).teslimler.some((t) => t.id === baskaTeslim.id));
    // Yetki: stok okuması yoksa 403, oturumsuz 401, bilinmeyen kart 404.
    assert.equal((await akis(r1, 'yetkisiz')).durum, 403);
    // 4652 D1: yalnız stok.istek taşıyan operatör kartın zincirini okur (aynı cevap); /iz stok okumasında kalır. Cevapta fiyat ya da tutar yok.
    const op = await akis(r1, 'operator');
    assert.equal(op.durum, 200, JSON.stringify(op.govde));
    assert.deepEqual(teslimZinciriCevabi.parse(op.govde), z);
    assert.ok(!/fiyat|tutar|maliyet|deger/i.test(JSON.stringify(Object.keys(op.govde as object)) + JSON.stringify((op.govde as { teslimler: object[] }).teslimler.flatMap((t) => Object.keys(t)))));
    assert.equal((await istek('operator', 'GET', `/stok/refakat-partileri/${String(r1)}/iz`)).durum, 403);
    assert.equal((await istek('operator', 'GET', `/stok/refakat-partileri/${String(r1)}/kart`)).durum, 403);
    assert.equal((await akis(r1, 'oturumsuz')).durum, 401);
    assert.equal((await akis(999999)).durum, 404);
  });

  test('kasa kasa: aynı lotun iki gönderimi iki teslim, iki malzeme etiketi; ikisi de Basılacaklar\'da', async () => {
    const k = await kur();
    const { e } = await k.emirAc();
    const r = await kartAc(e, (await malKabul(k.hm)).lot_no);
    const [birinci, ikinci] = [await gonder(k, r, k.a.id, null), await gonder(k, r, k.a.id, null)];
    assert.notEqual(birinci.no, ikinci.no);
    assert.deepEqual((await zincir(r)).teslimler.map((t) => [t.id, Number(t.miktar)]), [[birinci.id, 2], [ikinci.id, 2]]);
    const b = await istek<{ bekleyenler: { tur: string; id: number }[] }>('depo', 'GET', '/etiket-merkezi/bekleyenler');
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    assert.deepEqual(b.govde.bekleyenler.filter((x) => x.tur === 'teslim' && [birinci.id, ikinci.id].includes(x.id)).map((x) => x.id).sort((x, y) => x - y), [birinci.id, ikinci.id]);
  });

  test('sınır: ilk TESLIM_ZINCIRI_SINIRI satır ve sınırda işareti', async () => {
    const k = await kur();
    const { e } = await k.emirAc();
    const r = await kartAc(e, (await malKabul(k.hm)).lot_no);
    const ilk = await gonder(k, r, k.a.id, null);
    await o().sahip.sorgu(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, parti_id, statu_id, kaynak_konum_id, hedef_konum_id, uretim_emri_id, gonderen_kisi_id, kalite_durumu)
       SELECT 'TS-Z' || lpad(g::text, 6, '0'), 'zincir-' || g, malzeme_id, miktar, parti_id, statu_id, kaynak_konum_id, hedef_konum_id, uretim_emri_id, gonderen_kisi_id, kalite_durumu
         FROM stok_teslim, generate_series(1, $2) g WHERE id = $1`, [ilk.id, TESLIM_ZINCIRI_SINIRI]);
    const z = await zincir(r);
    assert.equal(z.teslimler.length, TESLIM_ZINCIRI_SINIRI);
    assert.equal(z.teslimler[0]!.id, ilk.id);
    assert.equal(z.sinirda, true);
  });
});
