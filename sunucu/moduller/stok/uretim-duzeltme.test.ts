import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KaliteDurumu, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { elleEngelleriyle, operatorTerminaliyle, sayimKanaliyla, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { kapanisStokDurumu } from './disari.ts';
import { adimStatusuCozucusuKaydet, hurdaSayimiYansit, istasyonKonumuBul, konumAyrintisi, sayimFarkiOnayla, sayimYap, uretimSayimiYansit } from './servis.ts';
import * as sorgular from './sorgular.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// Uçtan uca deneme düzeltmeleri (1214 D3): kapanışta istasyonda kalan eksi (O-5), sayım düzeltmesinde kalitenin geri dönmesi (O-1),
// eksiden çevirme uyarısının girdiye ve rezerveye göre metni (D-1, D-7).
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = { depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama'], operator: ['stok.istek'] };

describe('stok: uçtan uca deneme düzeltmeleri (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let projeId = 0;
  let sira = 0;
  // Emrin kaynak rotası gerçek bir revizyon olmalı; iptal durumunda açılır ki rotanın tekil dizinlerine çarpmasın.
  const revizyonlar = new Map<number, number>();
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
  const kisi = async (ad: string) => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get(ad)!)))!;
  async function kart(tur: 'hammadde' | 'yarimamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['UUD-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'UUD-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`uud-dnm-${sira}`, tur, sira, JSON.stringify({ id: `uud-dnm-${sira}`, com: { ad: `Düzeltme deneme ${sira}`, birim: 'kg' } }), kisiler.get('yonetici')],
    ))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`UIM${sira}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`UIS${sira}`, `Deneme istasyon ${sira}`, im!.id]);
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist!.id]);
    const makine = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`UM-${ist!.id}`, 'Tezgah', ist!.id]);
    return { id: ist!.id, makine: makine!.id };
  }
  const konumu = async (istasyonId: number): Promise<number> => (await o().vt.tx((db) => sorgular.istasyonKonumu(db, istasyonId)))!;
  const kabulKonumu = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
  const malKabul = async (malzemeId: number, miktar: string): Promise<void> => {
    const c = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  async function teslimEt(g: Record<string, unknown>): Promise<void> {
    const t = await istek<TeslimCevabi>('depo', 'POST', '/stok/teslimler/gonder', { statuId: null, not: null, kaynakKimligi: randomUUID(), ...g });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const al = await istek('operator', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: g.miktar });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
  }
  // İki adımlı emir: OP 10 hammaddeyi kendi statüsüne çevirir, OP 20 son adımdır. Döner: emir, iş emirleri, OP 10 statüsü.
  // uc verilirse (4275 D2c) OP 20 ara adımdır, OP 30 son adım o makinededir.
  async function emir(ym: number, hm: number, a: number, b: number, stoktanRezerve = false, uc?: number): Promise<{ e: number; op10: number; op20: number; s10: number }> {
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`UUD${String(++sira)}`]))!.id;
    const adim = (s: number, makine: number, bilesenler: { malzemeNo: number; miktar: string }[]): IsEmriGirdisi => ({
      sira: s, opNo: s * 10, ad: `Adım ${s}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    const rev = revizyonlar.get(ym) ?? (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       SELECT $1, 'yarimamul', 'ZZ', 'iptal', p.id, p.id, now() FROM (SELECT min(id) AS id FROM kisi) p RETURNING id`, [ym]))!.id;
    revizyonlar.set(ym, rev);
    const planlamaci = await kisi('planlama_proje');
    const { uretimEmriId: e } = await o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, stoktanRezerve,
      isEmirleri: [adim(1, a, [{ malzemeNo: hm, miktar: '0.6' }]), adim(2, b, []), ...(uc === undefined ? [] : [adim(3, uc, [])])],
    }));
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`uretim-${randomBytes(4).toString('hex')}`]))!.id;
    return { e, op10: op10!, op20: op20!, s10 };
  }
  const sayim = (e: number, isEmriId: number, istasyonId: number, fark: string, kaliteDurumu?: KaliteDurumu) =>
    o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId, kisiId: kisiler.get('operator')!, fark, ...(kaliteDurumu ? { kaliteDurumu } : {}) }));
  const bakiye = async (malzemeId: number, konumId: number, statuId: number | null, kalite: KaliteDurumu): Promise<number> =>
    Number((await o().vt.tek<{ m: string }>(
      'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT DISTINCT FROM $3 AND kalite_durumu = $4',
      [malzemeId, konumId, statuId, kalite]))!.m);

  before(async () => {
    ortam = await testVeritabaniKur('stok_uud');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.UUD', 'Deneme proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator', 'planlama_proje']) await kisiEkle(rol, rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { adimStatusuCozucusuKaydet(async () => null); await ortam?.kaldir(); });

  test('O-5 ve 3340: OP 20 parçası teslim edilmeden sayılmaz, stok eksiye inmez; teslimden sonra sayılır, madde istasyonda kalanı söyler', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const { e, op10, op20, s10 } = await emir(ym, hm, a.makine, b.makine);
    // 4338: giriş yeri seçilmemiş OP 20 parçayı önceki istasyondan da alır; teslim kuralını sınamak için giriş B'nin kendisi seçilir.
    await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL)',
      [op20, await o().vt.tx((db) => istasyonKonumuBul(db, b.id, 'istasyonId'))]);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, '6');
    await teslimEt({ malzemeId: hm, miktar: '6', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    await sayim(e, op10, a.id, '10');
    await assert.rejects(sayim(e, op20, b.id, '10'), /^UygulamaHatasi: Önceki adımın parçası \(UUD-DNM-\d+\) bu istasyonda yetmiyor; 6 eksik\. Parçayı bu istasyona teslim ettirin\.$/);
    const ka = await konumu(a.id);
    assert.deepEqual([await bakiye(hm, ka, s10, 'serbest'), await bakiye(hm, await konumu(b.id), s10, 'serbest')], [6, 0], 'OP 20 sayımı yazılmadı: istasyonda eksi yok');
    const kodB = async () => (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE istasyon_id = $1', [b.id]))!.kod;

    // Parça OP 20 istasyonuna teslim edilince sayım yazılır. Emrin ürünü OP 20 istasyonunda durduğu sürece madde istasyonda kalan artıyı
    // söyler (K-2 a, 1386); depoya taşınınca kapanır.
    await teslimEt({ malzemeId: hm, miktar: '6', statuId: s10, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    await sayim(e, op20, b.id, '10');
    const sonra = await o().vt.tx((db) => kapanisStokDurumu(db, e));
    assert.doesNotMatch(sonra?.ayrinti ?? '', /istasyonda eksi/);
    assert.match(sonra?.ayrinti ?? '', new RegExp(`istasyonda kalan: ${await kodB()} UUD-DNM-\\d+ 10 `));
  });

  test('O-1 sayım düzeltmesi: karar bekleyen sayımla çevrilen parça geri çevrilince eski kalitesine döner; lotsuz satır kalmaz', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const { e, op10, s10 } = await emir(ym, hm, a.makine, b.makine);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, '6');
    await teslimEt({ malzemeId: hm, miktar: '6', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    const ka = await konumu(a.id);
    // 10 adet x 0,6: 6 kg karar bekleyen statüye çevrilir.
    await sayim(e, op10, a.id, '10', 'karar_bekliyor');
    assert.deepEqual([await bakiye(hm, ka, null, 'serbest'), await bakiye(hm, ka, s10, 'karar_bekliyor')], [0, 6]);
    // Düzeltme bütün sayımı geri alır: parça serbest hammaddeye döner, karar bekleyen statüsüz parça kalmaz.
    await sayim(e, op10, a.id, '-10', 'karar_bekliyor');
    assert.deepEqual(
      [await bakiye(hm, ka, null, 'serbest'), await bakiye(hm, ka, null, 'karar_bekliyor'), await bakiye(hm, ka, s10, 'karar_bekliyor')],
      [6, 0, 0], 'geri çevrilen parça ileri hareketin kaynak kalitesine (serbest) döner');
    const lotsuz = await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id IS NULL', [hm, ka]);
    assert.equal(lotsuz?.n, 0, 'lotsuz statülü satır kalmaz');
  });

  test('D-5 (1229 a): parti seçilmeden gönderilen miktar statüdeki lotlara en eskiden bölünür; aynı istek aynı kayıtları döner; yetmezse mevcut söylenir', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const { e, op10, s10 } = await emir(ym, hm, a.makine, b.makine);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, '3');
    await malKabul(hm, '3');
    for (let i = 0; i < 2; i += 1) await teslimEt({ malzemeId: hm, miktar: '3', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    await sayim(e, op10, a.id, '10');
    const govde = { malzemeId: hm, miktar: '6', statuId: s10, uretimEmriId: e, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id }, not: null, kartOnayi: true };
    const fazla = await istek<{ mesaj: string }>('operator', 'POST', '/stok/teslimler/gonder', { ...govde, miktar: '7', kaynakKimligi: randomUUID() });
    assert.equal(fazla.durum, 400);
    assert.match(fazla.govde.mesaj, /Burada 6 var/);
    const kimlik = randomUUID();
    const t = await istek<TeslimCevabi>('operator', 'POST', '/stok/teslimler/gonder', { ...govde, kaynakKimligi: kimlik });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const hepsi = [t.govde.teslim, ...(t.govde.ekTeslimler ?? [])];
    assert.deepEqual(hepsi.map((x) => [x.partiId !== null, Number(x.miktar)]), [[true, 3], [true, 3]], 'iki lota bölünür (en eski önce)');
    assert.notEqual(hepsi[0]!.partiId, hepsi[1]!.partiId);
    const yine = await istek<TeslimCevabi>('operator', 'POST', '/stok/teslimler/gonder', { ...govde, kaynakKimligi: kimlik });
    assert.deepEqual([yine.govde.teslim, ...(yine.govde.ekTeslimler ?? [])].map((x) => x.id), hepsi.map((x) => x.id));
    for (const x of hepsi) {
      const al = await istek('depo', 'POST', `/stok/teslimler/${x.id}/teslim-al`, { surum: x.surum, alinan: x.miktar });
      assert.equal(al.durum, 200, JSON.stringify(al.govde));
    }
    const kb = await konumu(b.id);
    assert.equal(await bakiye(hm, kb, s10, 'serbest'), 6);
  });

  test('D-5 (1229 a) istekli teslim: iki lota bölünür; istek parçaların sonuncusu alınınca alınanların toplamıyla kapanır', async () => {
    const hm = await kart('hammadde');
    const a = await istasyon();
    await malKabul(hm, '5');
    await malKabul(hm, '5');
    const ac = await istek<{ istek: { id: number } }>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: hm, miktar: '8', istasyonId: a.id, not: null, kaynakKimligi: randomUUID() });
    assert.equal(ac.durum, 200, JSON.stringify(ac.govde));
    const istekId = ac.govde.istek.id;
    const t = await istek<TeslimCevabi>('depo', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar: '8', statuId: null, istekId, kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id }, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const parcalar = [t.govde.teslim, ...(t.govde.ekTeslimler ?? [])];
    assert.deepEqual(parcalar.map((x) => [Number(x.miktar), x.istekId]), [[5, istekId], [3, istekId]]);
    const durum = async () => o().vt.tek<{ durum: string; karsilanan: string | null }>('SELECT durum, karsilanan::text AS karsilanan FROM stok_malzeme_istegi WHERE id = $1', [istekId]);
    const al = async (x: (typeof parcalar)[number]) => {
      const c = await istek('operator', 'POST', `/stok/teslimler/${x.id}/teslim-al`, { surum: x.surum, alinan: x.miktar });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    await al(parcalar[0]!);
    assert.notEqual((await durum())?.durum, 'teslim', 'yolda parça varken istek açık kalır');
    await al(parcalar[1]!);
    const son = await durum();
    assert.deepEqual([son?.durum, Number(son?.karsilanan)], ['teslim', 8]);
  });

  test('D-1, D-7 ve 3340: ilk adımda eksik olan hammaddedir; başka emre ayrılı hammadde söylenir; sayım yazılmaz, stok eksiye inmez', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    await malKabul(hm, '6');
    // İlk emir açılışta stoktan ayırır (6 kg); ikinci emir ayrılmamış hammadde bulamaz.
    const ilk = await emir(ym, hm, a.makine, b.makine, true);
    const ikinci = await emir(ym, hm, a.makine, b.makine);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? (g.uretimEmriId === ilk.e ? ilk.s10 : ikinci.s10) : null));
    await teslimEt({ malzemeId: hm, miktar: '6', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    await assert.rejects(sayim(ikinci.e, ikinci.op10, a.id, '10'),
      /^UygulamaHatasi: Hammadde \(UUD-DNM-\d+\) bu istasyonda başka emre ayrılı \(6\); 6 eksik\. Ayırmayı yetkili kaldırır ya da bu emre hammadde teslim edilmeli\.$/);
    const ka = await konumu(a.id);
    assert.deepEqual([await bakiye(hm, ka, null, 'serbest'), await bakiye(hm, ka, ikinci.s10, 'serbest')], [6, 0], 'reddedilen sayım stoğa dokunmaz');
    // İstasyonda hiç hammadde yoksa metin teslimi ister.
    const [ym2, hm2] = [await kart('yarimamul'), await kart('hammadde')];
    const ucuncu = await emir(ym2, hm2, a.makine, b.makine);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym2 && g.opNo === 10 ? ucuncu.s10 : null));
    await assert.rejects(sayim(ucuncu.e, ucuncu.op10, a.id, '5'), /^UygulamaHatasi: Hammadde \(UUD-DNM-\d+\) bu istasyonda yetmiyor; 3 eksik\. Hammaddeyi bu istasyona teslim ettirin\.$/);
    assert.equal(await bakiye(hm2, ka, null, 'serbest'), 0, 'eksiye inmedi');
  });
  // 4275 D2c (kart "a", Risk D2c R1, m1-m3; kullanıcı 08.12 07:35): elle girişte Uyarıyla geç'te istasyonda yetmeyen hammadde ya da
  // önceki adımın parçası kendi statüsünde partisiz eksiye düşer (onaylı eksi, kişi sayan); engel listeye girer. Durdur'da ve bağlam
  // dışında (terminal) 3340 reddi sürer. Sayım geri alınınca eksi kapanır; otomatik kapama yoktur.
  const elleKipi = (deger: 'durdur' | 'uyar') => o().sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.elle-engel-malzeme-yok', $1, $2)
     ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(deger), kisiler.get('yonetici')]);
  const elleSayim = (e: number, isEmriId: number, istasyonId: number, fark: string) => o().vt.tx((db) => elleEngelleriyle(db, () => uretimSayimiYansit(db, {
    uretimEmriId: e, isEmriId, istasyonId, kisiId: kisiler.get('operator')!, fark,
  })));
  test('4275 D2c: elle girişte Uyarıyla geç eksik hammaddeyi ve önceki adımın parçasını istasyonda partisiz eksiden çevirir; Durdur ve terminal reddeder; geri alma eksiyi kapatır', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const e = await emir(ym, hm, a.makine, b.makine);
    // 4338: giriş yeri seçilmemiş OP 20 parçayı önceki istasyondan da alır; teslim kuralını sınamak için giriş B'nin kendisi seçilir.
    await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL)',
      [e.op20, await o().vt.tx((db) => istasyonKonumuBul(db, b.id, 'istasyonId'))]);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? e.s10 : null));
    // İstasyonda 1 kg var; 5 adet 3 kg ister.
    await malKabul(hm, '1');
    await teslimEt({ malzemeId: hm, miktar: '1', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    const ka = await konumu(a.id);
    // Kurulum varsayılanı Uyarıyla geç; Durdur'da elle giriş de terminal gibi reddedilir, stok değişmez.
    await elleKipi('durdur');
    await assert.rejects(elleSayim(e.e, e.op10, a.id, '5'), /^UygulamaHatasi: Hammadde \(UUD-DNM-\d+\) bu istasyonda yetmiyor; 2 eksik\. Hammaddeyi bu istasyona teslim ettirin\.$/);
    await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.elle-engel-malzeme-yok'");
    await assert.rejects(sayim(e.e, e.op10, a.id, '5'), /2 eksik/, 'terminal (bağlam dışı) bugünkü gibi reddeder');
    assert.deepEqual([await bakiye(hm, ka, null, 'serbest'), await bakiye(hm, ka, e.s10, 'serbest')], [1, 0]);
    const { engeller } = await elleSayim(e.e, e.op10, a.id, '5');
    assert.deepEqual(engeller.map((x) => [x.kod, x.kural]), [['malzeme-yok', 'malzeme-yok']]);
    assert.match(engeller[0]!.metin, /^Hammadde \(UUD-DNM-\d+\) istasyonda 2 eksik; istasyonda eksiye düşer\.$/);
    assert.deepEqual([await bakiye(hm, ka, null, 'serbest'), await bakiye(hm, ka, e.s10, 'serbest')], [-2, 3], '1 kg lottan, 2 kg partisiz eksiden');
    const eksi = await o().vt.sorgu<{ parti: number | null; miktar: string; eksi: boolean; kaynak: string | null; kisi: number }>(
      `SELECT parti_id AS parti, miktar::text, onayli_eksi AS eksi, eksi_onay_kaynagi AS kaynak, kisi_id AS kisi FROM stok_hareketi
       WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND tur = 'transfer' AND parti_id IS NULL`, [hm, e.e]);
    assert.deepEqual(eksi.map((x) => [x.parti, Number(x.miktar), x.eksi, x.kaynak, x.kisi]), [[null, 2, true, 'kisi', kisiler.get('operator')]]);
    // Risk m3: eksi bakiye stok iş kutusunun sayacına girer (satır yapısıyla, açıklama metniyle değil).
    const eksiSatir = await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [hm]);
    assert.equal(eksiSatir!.n, 1);
    // Önceki adımın parçası (son adım OP 20'de statülü sarf): Durdur'da reddedilir; Uyarıyla geç'te istasyonda kendi statüsünde eksiye düşer.
    const eksiSatirlari = (malzemeId: number) => o().vt.sorgu<{ statu: number | null; m: string }>(
      'SELECT statu_id AS statu, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL AND miktar < 0', [malzemeId]);
    await elleKipi('durdur');
    await assert.rejects(elleSayim(e.e, e.op20, b.id, '1'), /^UygulamaHatasi: Önceki adımın parçası \(UUD-DNM-\d+\) bu istasyonda yetmiyor/);
    await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.elle-engel-malzeme-yok'");
    // Risk D2c-3 s1: statülü elle eksinin geri alınması; bakiye, ayrılan ve geri alınmamış hareketler girişten önceki gibidir.
    const durum = async (m: number, emirId: number) => ({
      bakiye: (await o().vt.sorgu<{ k: number; s: number | null; p: number | null; q: string; m: string }>(
        `SELECT konum_id AS k, statu_id AS s, parti_id AS p, kalite_durumu AS q, miktar::text AS m FROM stok_bakiye
          WHERE malzeme_id = $1 AND miktar <> 0 ORDER BY 1, 2 NULLS FIRST, 3 NULLS FIRST, 4`, [m])).map((x) => [x.k, x.s, x.p, x.q, Number(x.m)]),
      ayrilan: (await o().vt.sorgu<{ s: number | null; m: string }>(
        'SELECT statu_id AS s, miktar::text AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2 ORDER BY 1 NULLS FIRST', [m, emirId]))
        .map((x) => [x.s, Number(x.m)]),
      // Hareketlerden hesaplanan net (geri alma ve geri çevirme düşülmüş), konum ve statü başına.
      hareket: (await o().vt.sorgu<{ k: number; s: number | null; m: string }>(
        `SELECT k, s, sum(m)::text AS m FROM (
           SELECT hedef_konum_id AS k, hedef_statu_id AS s, miktar AS m FROM stok_hareketi WHERE malzeme_id = $1 AND hedef_konum_id IS NOT NULL
           UNION ALL SELECT kaynak_konum_id, kaynak_statu_id, -miktar FROM stok_hareketi WHERE malzeme_id = $1 AND kaynak_konum_id IS NOT NULL) x
          GROUP BY 1, 2 HAVING sum(m) <> 0 ORDER BY 1, 2 NULLS FIRST`, [m])).map((x) => [x.k, x.s, Number(x.m)]),
    });
    const once20 = await durum(hm, e.e);
    const son = await elleSayim(e.e, e.op20, b.id, '1');
    assert.match(son.engeller.map((x) => x.metin).join(' '), /^Önceki adımın parçası \(UUD-DNM-\d+\) istasyonda 0.6 eksik; istasyonda eksiye düşer\.$/);
    assert.deepEqual((await eksiSatirlari(hm)).map((x) => [x.statu, Number(x.m)]).sort(), [[e.s10, -0.6], [null, -2]].sort(), 'parça kendi statüsünde eksi (OP 10 statüsündeki hammadde)');
    // Test D2c-3 1: ayrılan da parçanın statüsünden düşer (statüsüz ayrılan değişmez).
    const ayrilanFarki = (await durum(hm, e.e)).ayrilan.map(([st, m]) => [st, Math.round(((m as number) - Number(once20.ayrilan.find((x) => x[0] === st)?.[1] ?? 0)) * 1000) / 1000]);
    assert.deepEqual(ayrilanFarki.filter(([, f]) => f !== 0), [[e.s10, -0.6]], 'OP 10 statüsünün ayrılanı eksi kadar azaldı');
    // Ara adımda önceki adımın parçası statüden statüye çevrilir (çevirme yolu): eksiden çevrilir, hedef statüye girer.
    const [ym3, hm3] = [await kart('yarimamul'), await kart('hammadde')];
    const c = await istasyon();
    const u = await emir(ym3, hm3, a.makine, b.makine, false, c.makine);
    const s20 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 20', $1, '#2F6FDE', 'HM') RETURNING id", [`uretim-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym3 ? (g.opNo === 10 ? u.s10 : g.opNo === 20 ? s20 : null) : g.malzemeNo === ym && g.opNo === 10 ? e.s10 : null));
    const onceAra = await durum(hm3, u.e);
    const ara = await elleSayim(u.e, u.op20, b.id, '1');
    assert.deepEqual(ara.engeller.map((x) => x.kod), ['malzeme-yok']);
    const kb = await konumu(b.id);
    assert.deepEqual((await eksiSatirlari(hm3)).map((x) => [x.statu, Number(x.m)]), [[u.s10, -0.6]], 'OP 10 statüsünde eksi');
    assert.equal(await bakiye(hm3, kb, s20, 'serbest'), 0.6, 'OP 20 statüsüne girdi');
    // Sayım geri alınınca (düzeltme) eksi kapanır: istasyon eski hâline döner (statülü eksi ve çevirme yolu dahil).
    await sayim(e.e, e.op20, b.id, '-1');
    assert.deepEqual(await durum(hm, e.e), once20, 'OP 20 statülü elle eksisi geri alındı: bakiye, ayrılan ve hareket girişten önceki gibi');
    // Test D2c-3 2: önceki adımın parçasından hurda; parça yetmezse elle Uyarıyla geç'te kendi statüsünde fire eksisi; geri alınınca kapanır.
    const hurda = (fark: string) => o().vt.tx((db) => elleEngelleriyle(db, () => hurdaSayimiYansit(db, {
      uretimEmriId: e.e, isEmriId: e.op20, istasyonId: b.id, kisiId: kisiler.get('operator')!, hurdaNedeniId: 1, fark,
    })));
    assert.deepEqual((await hurda('1')).engeller.map((x) => x.kod), ['malzeme-yok']);
    const fire = await o().vt.sorgu<{ s: number | null; m: string; n: string; eksi: boolean }>(
      `SELECT kaynak_statu_id AS s, miktar::text AS m, cikis_nedeni AS n, onayli_eksi AS eksi FROM stok_hareketi
        WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND is_emri_id = $3 AND tur = 'cikis' AND parti_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = stok_hareketi.id)`, [hm, e.e, e.op20]);
    assert.deepEqual(fire.map((x) => [x.s, Number(x.m), x.n, x.eksi]), [[e.s10, 0.6, 'fire', true]], 'hurda payı OP 10 statüsünde fire eksisi');
    assert.deepEqual((await eksiSatirlari(hm)).map((x) => [x.statu, Number(x.m)]).sort(), [[e.s10, -0.6], [null, -2]].sort());
    await o().vt.tx((db) => hurdaSayimiYansit(db, { uretimEmriId: e.e, isEmriId: e.op20, istasyonId: b.id, kisiId: kisiler.get('operator')!, hurdaNedeniId: 1, fark: '-1' }));
    assert.deepEqual(await durum(hm, e.e), once20, 'hurdanın elle eksisi geri alındı');
    await sayim(u.e, u.op20, b.id, '-1');
    assert.deepEqual(await durum(hm3, u.e), onceAra, 'çevirme yolunun elle eksisi geri alındı: bakiye, ayrılan ve hareket girişten önceki gibi');
    await sayim(e.e, e.op10, a.id, '-5');
    assert.deepEqual([await bakiye(hm, ka, null, 'serbest'), await bakiye(hm, ka, e.s10, 'serbest')], [1, 0]);
  });

  // 4390 (kullanıcı 11.12; Risk k1, k2; Test plan 1-4): Üretim Terminali'nin "Malzeme istasyonda yok" satırı (kurulum Uyarır). Durdurur ve
  // okunamayan değerde 3340 reddi sürer, stok değişmez. Uyarır'da elle yolu yürür: statüsüz girdi partisiz onaylı eksi, önceki adımın parçası
  // kendi statüsünde eksiden çevrilir, hurda fire eksisi; ayrılan eksik kadar düşer, iz 'malzeme-yok'/'gec' aynı işlemde, uyarı cevapta.
  // Elle satırı terminali, terminal satırı elle girişi geçirmez; operatör kaynağı olmayan terminal kanalı (tezgâh) her etkide durur.
  const ayarYaz = (anahtar: string, deger: unknown) => o().sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2, $3) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`,
    [anahtar, JSON.stringify(deger), kisiler.get('yonetici')]);
  const TERMINAL_SATIRI = 'uretim-emirleri.terminal-malzeme-yok';
  const terminalKipi = (deger: unknown) => ayarYaz(TERMINAL_SATIRI, deger);
  const terminalSayim = (e: number, isEmriId: number, istasyonId: number, fark: string, operator = true) => o().vt.tx((db) => {
    const is = () => sayimKanaliyla(db, 'terminal', () => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId, kisiId: kisiler.get('operator')!, fark }));
    return operator ? operatorTerminaliyle(db, is) : is();
  });
  const terminalHurda = (e: number, isEmriId: number, istasyonId: number, fark: string) => o().vt.tx((db) => operatorTerminaliyle(db, () => sayimKanaliyla(db, 'terminal',
    () => hurdaSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId, kisiId: kisiler.get('operator')!, hurdaNedeniId: 1, fark }))));
  const gecisler = (e: number) => o().sahip.sorgu<{ kural: string; kip: string; eylem: string; kisi: number; ayrinti: string; is: number | null }>(
    'SELECT kural, kip, eylem, kisi_id AS kisi, ayrinti, is_emri_id AS is FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 ORDER BY id', [e]);
  // Bakiye, ayrılan ve hareket neti (geri alma ve geri çevirme düşülmüş), konum ve statü başına: bakiye ile hareket neti aynı olmalı (çift düşüm yok).
  const stokDurumu = async (m: number, emirId: number) => ({
    bakiye: (await o().vt.sorgu<{ k: number; s: number | null; p: number | null; q: string; m: string }>(
      `SELECT konum_id AS k, statu_id AS s, parti_id AS p, kalite_durumu AS q, miktar::text AS m FROM stok_bakiye
        WHERE malzeme_id = $1 AND miktar <> 0 ORDER BY 1, 2 NULLS FIRST, 3 NULLS FIRST, 4`, [m])).map((x) => [x.k, x.s, x.p, x.q, Number(x.m)]),
    ayrilan: (await o().vt.sorgu<{ s: number | null; m: string }>(
      'SELECT statu_id AS s, miktar::text AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2 ORDER BY 1 NULLS FIRST', [m, emirId])).map((x) => [x.s, Number(x.m)]),
    hareket: (await o().vt.sorgu<{ k: number; s: number | null; m: string }>(
      `SELECT k, s, sum(m)::text AS m FROM (
         SELECT hedef_konum_id AS k, hedef_statu_id AS s, miktar AS m FROM stok_hareketi WHERE malzeme_id = $1 AND hedef_konum_id IS NOT NULL
         UNION ALL SELECT kaynak_konum_id, kaynak_statu_id, -miktar FROM stok_hareketi WHERE malzeme_id = $1 AND kaynak_konum_id IS NOT NULL) x
        GROUP BY 1, 2 HAVING sum(m) <> 0 ORDER BY 1, 2 NULLS FIRST`, [m])).map((x) => [x.k, x.s, Number(x.m)]),
    hareketSayisi: (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [m]))!.n,
  });
  const konumNeti = (d: Awaited<ReturnType<typeof stokDurumu>>) => {
    const t = new Map<string, number>();
    for (const [k, st, , , m] of d.bakiye) t.set(`${String(k)}:${String(st)}`, Math.round(((t.get(`${String(k)}:${String(st)}`) ?? 0) + (m as number)) * 1000) / 1000);
    return [...t].filter(([, m]) => m !== 0).sort();
  };
  const hareketNeti = (d: Awaited<ReturnType<typeof stokDurumu>>) => d.hareket.map(([k, st, m]) => [`${String(k)}:${String(st)}`, m] as [string, number]).sort();

  test('4390: terminal "Malzeme istasyonda yok" Durdurur ve okunamayan değerde reddeder, stok değişmez; Uyarır (satır yokken de) eksiye düşer, ayrılanı düşer, iz ve uyarı yazar; geri alma kapatır', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const e = await emir(ym, hm, a.makine, b.makine, true);
    await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL)',
      [e.op20, await o().vt.tx((db) => istasyonKonumuBul(db, b.id, 'istasyonId'))]);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? e.s10 : null));
    await malKabul(hm, '1');
    await teslimEt({ malzemeId: hm, miktar: '1', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    const ka = await konumu(a.id);
    // Sağlam yol (Test 1): girdi yeterken Uyarır'da da iz ve uyarı yoktur.
    await terminalKipi('gec');
    assert.deepEqual(await terminalSayim(e.e, e.op10, a.id, '1'), { uyari: null });
    assert.deepEqual(await gecisler(e.e), [], 'girdi yeterken iz yok');
    await terminalSayim(e.e, e.op10, a.id, '-1');
    // Durdurur (satırda seçilir; kurulum Uyarır, kullanıcı 11.12) ve okunamayan değerler ('sor', bozuk değer): 3340 iletisi, stok ve iz
    // değişmez (Test 3).
    const once = await stokDurumu(hm, e.e);
    for (const deger of ['durdur']) {
      await terminalKipi(deger);
      await assert.rejects(terminalSayim(e.e, e.op10, a.id, '5'), /^UygulamaHatasi: Hammadde \(UUD-DNM-\d+\) bu istasyonda yetmiyor; 2 eksik\. Hammaddeyi bu istasyona teslim ettirin\.$/, String(deger));
      assert.deepEqual(await stokDurumu(hm, e.e), once, `değer ${JSON.stringify(deger)}: bakiye, ayrılan, hareket değişmez`);
    }
    // Tanıma uymayan saklanan değer ('sor', 'uyar', sayı, nesne) ayar modülünün ilkesiyle okunamaz: sayım yazılmaz, satır gevşemez.
    for (const deger of ['sor', 'uyar', 7, { gec: true }]) {
      await terminalKipi(deger);
      await assert.rejects(terminalSayim(e.e, e.op10, a.id, '5'), /yetmiyor|tanımın türüne uymuyor/, JSON.stringify(deger));
      assert.deepEqual(await stokDurumu(hm, e.e), once, `değer ${JSON.stringify(deger)}: bakiye, ayrılan, hareket değişmez`);
    }
    assert.deepEqual(await gecisler(e.e), [], 'Durdurur: iz yok');
    // Ters sıra: elle satırı Uyarıyla geç iken terminal satırı Durdurur ise terminal durur.
    await ayarYaz('uretim-emirleri.elle-engel-malzeme-yok', 'uyar');
    await terminalKipi('durdur');
    await assert.rejects(terminalSayim(e.e, e.op10, a.id, '5'), /2 eksik/, 'elle satırı terminali geçirmez');
    // Risk k2: operatör kaynağı olmayan terminal kanalı (tezgâh Doğrudan, örnek makine terminali) Uyarır'da da durur. Buradan sonra satır
    // yazılı değil: kurulum varsayılanı Uyarır'dır (kullanıcı 11.12), operatör sayımı geçer, öteki yollar durur.
    await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [TERMINAL_SATIRI]);
    await assert.rejects(terminalSayim(e.e, e.op10, a.id, '5', false), /2 eksik/, 'kaynaksız terminal kanalı geçmez');
    await assert.rejects(sayim(e.e, e.op10, a.id, '5'), /2 eksik/, 'kanalsız yol geçmez');
    // Ters sıra: terminal satırı Uyarır iken elle satırı Durdur ise elle giriş durur.
    await ayarYaz('uretim-emirleri.elle-engel-malzeme-yok', 'durdur');
    await assert.rejects(o().vt.tx((db) => elleEngelleriyle(db, () => uretimSayimiYansit(db, {
      uretimEmriId: e.e, isEmriId: e.op10, istasyonId: a.id, kisiId: kisiler.get('operator')!, fark: '5',
    }))), /2 eksik/, 'terminal satırı elle girişi geçirmez');
    assert.deepEqual(await stokDurumu(hm, e.e), once);
    // Uyarır (satır yok, kurulum): 1 kg lottan, 2 kg partisiz onaylı eksi (kişi sayan); ayrılan statüsüz 2 düşer; iz ve uyarı.
    const r = await terminalSayim(e.e, e.op10, a.id, '5');
    assert.match(r.uyari ?? '', /^Hammadde \(UUD-DNM-\d+\) istasyonda 2 eksik; eksiye düştü, stok düzeltecek\.$/);
    assert.deepEqual([await bakiye(hm, ka, null, 'serbest'), await bakiye(hm, ka, e.s10, 'serbest')], [-2, 3]);
    // OP 10 hammaddeyi kendi statüsüne çevirir: eksik kısım istasyonda partisiz, onaylı eksiden çevrilir (kişi sayan).
    const eksi = await o().vt.sorgu<{ miktar: string; eksi: boolean; kaynak: string | null; kisi: number }>(
      `SELECT miktar::text, onayli_eksi AS eksi, eksi_onay_kaynagi AS kaynak, kisi_id AS kisi FROM stok_hareketi
        WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND parti_id IS NULL AND kaynak_statu_id IS NULL AND tur = 'transfer'`, [hm, e.e]);
    assert.deepEqual(eksi.map((x) => [Number(x.miktar), x.eksi, x.kaynak, x.kisi]), [[2, true, 'kisi', kisiler.get('operator')]]);
    // Ayrılan elle yoluyla aynı: statüsüz ayrılan çevrilen kadar düşer (sıfırın altına inmez), çevrilen 3 kg OP 10 statüsünde ayrılır.
    assert.ok(Number(once.ayrilan.find(([st]) => st === null)?.[1] ?? 0) > 0, JSON.stringify(once.ayrilan));
    assert.deepEqual((await stokDurumu(hm, e.e)).ayrilan, [[e.s10, 3]]);
    const iz = await gecisler(e.e);
    assert.deepEqual(iz.map((x) => [x.kural, x.kip, x.eylem, x.kisi, x.is]), [['malzeme-yok', 'gec', 'sayim', kisiler.get('operator'), e.op10]]);
    assert.match(iz[0]!.ayrinti, /^Hammadde \(UUD-DNM-\d+\) istasyonda 2 eksik; istasyonda eksiye düşer\.$/);
    // Eksi bakiye stok iş kutusunun sayacına girer (elle yoluyla aynı satır yapısı).
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [hm]))!.n, 1);
    // Önceki adımın parçası (OP 20 B'de, girişi B): 0.6 yetmez; kendi statüsünde eksi; hurda da fire eksisi (iz eylem 'hurda').
    const once20 = await stokDurumu(hm, e.e);
    const r20 = await terminalSayim(e.e, e.op20, b.id, '1');
    assert.match(r20.uyari ?? '', /^Önceki adımın parçası \(UUD-DNM-\d+\) istasyonda 0.6 eksik; eksiye düştü, stok düzeltecek\.$/);
    const kb = await konumu(b.id);
    assert.equal(await bakiye(hm, kb, e.s10, 'serbest'), -0.6, 'OP 10 statüsünde B istasyonunda eksi');
    const h = await terminalHurda(e.e, e.op20, b.id, '1');
    assert.match(h.uyari ?? '', /eksiye düştü, stok düzeltecek\.$/);
    assert.deepEqual((await gecisler(e.e)).map((x) => [x.kural, x.kip, x.eylem]), [['malzeme-yok', 'gec', 'sayim'], ['malzeme-yok', 'gec', 'sayim'], ['malzeme-yok', 'gec', 'hurda']]);
    assert.deepEqual(hareketNeti(await stokDurumu(hm, e.e)), konumNeti(await stokDurumu(hm, e.e)), 'bakiye hareket netine eşit');
    // Geri alma: düzeltme sayımları eksiyi kapatır; stok girişten önceki gibidir (iz kalır).
    await terminalHurda(e.e, e.op20, b.id, '-1');
    await terminalSayim(e.e, e.op20, b.id, '-1');
    assert.deepEqual(await stokDurumu(hm, e.e).then((d) => ({ ...d, hareketSayisi: 0 })), { ...once20, hareketSayisi: 0 }, 'OP 20 geri alındı');
    await terminalSayim(e.e, e.op10, a.id, '-5');
    assert.deepEqual([await bakiye(hm, ka, null, 'serbest'), await bakiye(hm, ka, e.s10, 'serbest')], [1, 0]);
    await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = ANY($1)', [[TERMINAL_SATIRI, 'uretim-emirleri.elle-engel-malzeme-yok']]);
  });

  test('4390 Risk k1: önceki istasyonda kısmi parça varken Uyarır önce bütün adayları düşer, yalnız kalanı eksiye çevirir; parça sonradan gelince net çift düşmez', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    // OP 20'nin giriş yeri seçilmemiş: parçayı önceki istasyondan (A) da alır (4338).
    const e = await emir(ym, hm, a.makine, b.makine);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? e.s10 : null));
    await malKabul(hm, '1.2');
    await teslimEt({ malzemeId: hm, miktar: '0.6', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    await terminalSayim(e.e, e.op10, a.id, '1');
    const [ka, kb] = [await konumu(a.id), await o().vt.tx((db) => istasyonKonumuBul(db, b.id, 'istasyonId'))];
    assert.equal(await bakiye(hm, ka, e.s10, 'serbest'), 0.6, 'A istasyonunda bir parça (OP 10 statüsünde)');
    await terminalKipi('gec');
    const r = await terminalSayim(e.e, e.op20, b.id, '2');
    assert.match(r.uyari ?? '', /^Önceki adımın parçası \(UUD-DNM-\d+\) istasyonda 0.6 eksik; eksiye düştü, stok düzeltecek\.$/, 'yalnız kalan 0.6 eksik');
    assert.deepEqual([await bakiye(hm, ka, e.s10, 'serbest'), await bakiye(hm, kb, e.s10, 'serbest')], [0, -0.6], 'A tükendi, yalnız kalan B\'de eksi');
    // Eksik parça sonradan üretilip B'ye taşınınca eksi kapanır; bakiye hareket netine eşittir, A'dan ikinci kez düşülmez.
    await teslimEt({ malzemeId: hm, miktar: '0.6', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    await terminalSayim(e.e, e.op10, a.id, '1');
    await teslimEt({ malzemeId: hm, miktar: '0.6', statuId: e.s10, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    const d = await stokDurumu(hm, e.e);
    assert.deepEqual([await bakiye(hm, ka, e.s10, 'serbest'), await bakiye(hm, kb, e.s10, 'serbest')], [0, 0], 'eksi kapandı, A boş');
    assert.deepEqual(hareketNeti(d), konumNeti(d), 'bakiye hareket netine eşit (çift düşüm yok)');
    await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [TERMINAL_SATIRI]);
  });


  // 4492 (kullanıcı kartı 14.12; Risk U1-U3, Test T3-T12): fazla sayım Uyarır ile eksiye düştükten sonra düzeltme önce aynı emrin eksiden
  // çevrilmiş (hurda, sarf: eksiden düşülmüş) partisiz payını geri alır; eksi kapanır, partili parça yerinde kalır. Yetmezse bugünkü sıra.
  const satirlar = async (m: number, konumId: number) => (await stokDurumu(m, 0)).bakiye.filter(([k]) => k === konumId)
    .map(([, st, p, q, x]) => [st, p === null ? 'partisiz' : 'parti', x, ...(q === 'serbest' ? [] : [q])]);
  const netEsit = async (m: number, e: number) => { const d = await stokDurumu(m, e); assert.deepEqual(hareketNeti(d), konumNeti(d), 'bakiye hareket netine eşit'); };
  // İki adımlı emir, A'da 5 parçalık (3 kg) partili hammadde. Terminal satırı yazılı değil: kurulum Uyarır.
  async function eksiKur(kg = '3') {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const e = await emir(ym, hm, a.makine, b.makine);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? e.s10 : null));
    await malKabul(hm, kg);
    await teslimEt({ malzemeId: hm, miktar: kg, kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    return { ym, hm, a, b, e, ka: await konumu(a.id) };
  }

  test('4492 T3, T12: 5 parti, 6 sayım, -1: eksi kapanır, partili 5 adım statüsünde, partisiz satır yok, ayrılan 5; eksisiz -1 partiden döner', async () => {
    const { hm, a, e, ka } = await eksiKur();
    await terminalSayim(e.e, e.op10, a.id, '5');
    assert.match((await terminalSayim(e.e, e.op10, a.id, '1')).uyari ?? '', /eksiye düştü/);
    await terminalSayim(e.e, e.op10, a.id, '-1');
    assert.deepEqual(await satirlar(hm, ka), [[e.s10, 'parti', 3]], 'yalnız partili 5 parça OP 10 statüsünde; partisiz satır yok');
    assert.deepEqual((await stokDurumu(hm, e.e)).ayrilan, [[e.s10, 3]], 'ayrılan 5 parça; serbestte ayrılan doğmaz');
    await netEsit(hm, e.e);
    // T12 boş veri: eksi yokken -1 bugünkü gibi partiden serbeste döner.
    await terminalSayim(e.e, e.op10, a.id, '-1');
    assert.deepEqual(await satirlar(hm, ka), [[null, 'parti', 0.6], [e.s10, 'parti', 2.4]]);
    await netEsit(hm, e.e);
  });

  test('4492 T4, T5: 7 sayım (tek eksi hareketi), -1 bir eksiyi kapatır, ikinci -1 ötekini; 6 sayım, -2 eksiyi kapatır, kalan partiden', async () => {
    const { hm, a, e, ka } = await eksiKur();
    await terminalSayim(e.e, e.op10, a.id, '5');
    await terminalSayim(e.e, e.op10, a.id, '2');
    await terminalSayim(e.e, e.op10, a.id, '-1');
    assert.deepEqual(await satirlar(hm, ka), [[null, 'partisiz', -0.6], [e.s10, 'partisiz', 0.6], [e.s10, 'parti', 3]], 'bir eksi kapandı, biri kaldı');
    await terminalSayim(e.e, e.op10, a.id, '-1');
    assert.deepEqual(await satirlar(hm, ka), [[e.s10, 'parti', 3]], 'ikinci düzeltme kalan eksiyi kapatır');
    await netEsit(hm, e.e);
    const k = await eksiKur();
    await terminalSayim(k.e.e, k.e.op10, k.a.id, '6');
    await terminalSayim(k.e.e, k.e.op10, k.a.id, '-2');
    assert.deepEqual(await satirlar(k.hm, k.ka), [[null, 'parti', 0.6], [k.e.s10, 'parti', 2.4]], 'eksi kapandı, kalan 1 partiden');
    await netEsit(k.hm, k.e.e);
  });

  test('4492 T6, T7: eksiden sonra parti gelip sayılsa da -1 eksiyi kapatır; eksi elle sayımla kapandıysa -1 bugünkü sırayla partiden', async () => {
    const { hm, a, e, ka } = await eksiKur();
    await terminalSayim(e.e, e.op10, a.id, '6');
    // Serbest toplamı eksiyi de sayar: gelen parti eksiden artakalan kadar kullanılır (1,2 kg gelir, 0,6 kg'ı sayıma yeter).
    await malKabul(hm, '1.2');
    await teslimEt({ malzemeId: hm, miktar: '1.2', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    await terminalSayim(e.e, e.op10, a.id, '1');
    assert.deepEqual((await satirlar(hm, ka)).filter(([st]) => st === null), [[null, 'partisiz', -0.6], [null, 'parti', 0.6]], 'yeni sayım partiden');
    await terminalSayim(e.e, e.op10, a.id, '-1');
    assert.deepEqual(await satirlar(hm, ka), [[null, 'parti', 0.6], [e.s10, 'parti', 3], [e.s10, 'parti', 0.6]], 'eksi kapandı, iki parti OP 10 statüsünde');
    await netEsit(hm, e.e);
    // T7: eksi stok sayımıyla elle kapatılır (partisiz satır 0); düzeltme artık partiden döner, partisiz adım payı yerinde kalır.
    const k = await eksiKur();
    await terminalSayim(k.e.e, k.e.op10, k.a.id, '6');
    const sayan = await kisi('depo');
    // 4997: gözdeki OP 10 parçası da aynı kayıtta sayılır; yerinde olduğu için farkı yoktur.
    await o().vt.tx(async (db) => sayimYap(db, sayan, { konumId: k.ka, satirlar: (await konumAyrintisi(db, k.ka)).bakiyeler.map((b) => ({
      malzemeId: b.malzemeId, partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu ?? 'serbest', beklenenMiktar: b.miktar, sayilanMiktar: b.miktar.startsWith('-') ? '0' : b.miktar })) }));
    const fark = await o().vt.tek<{ id: number; surum: number }>("SELECT id, surum FROM stok_sayim_farki WHERE konum_id = $1 AND malzeme_id = $2 AND durum = 'bekliyor'", [k.ka, k.hm]);
    if (fark) await o().vt.tx((db) => sayimFarkiOnayla(db, kisiler.get('yonetici')!, fark.id, { surum: fark.surum }));
    assert.deepEqual(await satirlar(k.hm, k.ka), [[k.e.s10, 'partisiz', 0.6], [k.e.s10, 'parti', 3]], 'eksi elle kapandı');
    await terminalSayim(k.e.e, k.e.op10, k.a.id, '-1');
    assert.deepEqual(await satirlar(k.hm, k.ka), [[null, 'parti', 0.6], [k.e.s10, 'partisiz', 0.6], [k.e.s10, 'parti', 2.4]], 'açık eksi yok: bugünkü sıra');
    await netEsit(k.hm, k.e.e);
  });

  test('4492 T8: önceki adımın parçası eksiden çevrilmişse (ara adım, kaynak OP 10 statüsü) -1 o statüdeki eksiyi kapatır', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const e = await emir(ym, hm, a.makine, b.makine, false, c.makine);
    const s20 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 20', $1, '#2F6FDE', 'HM') RETURNING id", [`uretim-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym ? (g.opNo === 10 ? e.s10 : g.opNo === 20 ? s20 : null) : null));
    await malKabul(hm, '3');
    await teslimEt({ malzemeId: hm, miktar: '3', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    await terminalSayim(e.e, e.op10, a.id, '5');
    await teslimEt({ malzemeId: hm, miktar: '3', statuId: e.s10, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    await terminalSayim(e.e, e.op20, b.id, '6');
    const kb = await konumu(b.id);
    assert.deepEqual(await satirlar(hm, kb), [[e.s10, 'partisiz', -0.6], [s20, 'partisiz', 0.6], [s20, 'parti', 3]]);
    await terminalSayim(e.e, e.op20, b.id, '-1');
    assert.deepEqual(await satirlar(hm, kb), [[s20, 'parti', 3]], 'OP 10 statüsündeki eksi kapandı, partili 5 OP 20 statüsünde');
    await netEsit(hm, e.e);
  });

  test('4492 T9: aynı istasyonda iki emir; B emrinin -1\'i A emrinin açık eksisini kapatmaz, parçasını da almaz', async () => {
    const { ym, hm, a, b, e, ka } = await eksiKur();
    const f = await emir(ym, hm, a.makine, b.makine);
    // Aynı parçanın iki emri aynı rota statüsünü kullanır.
    await terminalSayim(e.e, e.op10, a.id, '6');
    await malKabul(hm, '1.2');
    await teslimEt({ malzemeId: hm, miktar: '1.2', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    await terminalSayim(f.e, f.op10, a.id, '1');
    assert.deepEqual(await satirlar(hm, ka), [[null, 'partisiz', -0.6], [null, 'parti', 0.6], [e.s10, 'partisiz', 0.6], [e.s10, 'parti', 3], [e.s10, 'parti', 0.6]], 'B emri partiden saydı');
    await terminalSayim(f.e, f.op10, a.id, '-1');
    assert.deepEqual(await satirlar(hm, ka), [[null, 'partisiz', -0.6], [null, 'parti', 1.2], [e.s10, 'partisiz', 0.6], [e.s10, 'parti', 3]],
      'A emrinin eksisi açık, parçası yerinde kalır; B emrinin kendi saydığı parça serbeste döner (4883)');
    await netEsit(hm, e.e);
  });

  test('4492 T10, T11: hurda ve sarf geri almada eksiden sonra partiyle yazılan da olsa -1 eksi çıkışını geri alır; kısmi geri almada kalan onaylı eksi kalır', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const e = await emir(ym, hm, a.makine, b.makine);
    await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL)',
      [e.op20, await o().vt.tx((db) => istasyonKonumuBul(db, b.id, 'istasyonId'))]);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? e.s10 : null));
    await malKabul(hm, '3');
    await teslimEt({ malzemeId: hm, miktar: '3', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    await terminalSayim(e.e, e.op10, a.id, '5');
    const kb = await konumu(b.id);
    // Parça emirsiz gönderilir: emriyle gelen parça eksiyi teslimde kapatır (4748).
    // T10 hurda: eksiyle hurda, parça gelir, partiyle hurda, -1: eksi fire çıkışı geri alınır, partili hurda yerinde.
    assert.match((await terminalHurda(e.e, e.op20, b.id, '1')).uyari ?? '', /eksiye düştü/);
    await teslimEt({ malzemeId: hm, miktar: '0.6', statuId: e.s10, uretimEmriId: null, emirsiz: true, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    await terminalHurda(e.e, e.op20, b.id, '1');
    await terminalHurda(e.e, e.op20, b.id, '-1');
    assert.deepEqual(await satirlar(hm, kb), [], 'hurda: eksi kapandı, partili parça hurdada');
    await netEsit(hm, e.e);
    // T11 sarf: iki parçalık tek eksi sarfı, parça gelir, partiyle sarf; -1 eksi sarfını kısmen geri alır (kalan onaylı eksi kalır),
    // ikinci -1 kalanını kapatır.
    assert.match((await terminalSayim(e.e, e.op20, b.id, '2')).uyari ?? '', /eksiye düştü/);
    await teslimEt({ malzemeId: hm, miktar: '0.6', statuId: e.s10, uretimEmriId: null, emirsiz: true, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    await terminalSayim(e.e, e.op20, b.id, '1');
    await terminalSayim(e.e, e.op20, b.id, '-1');
    assert.deepEqual((await satirlar(hm, kb)).filter(([st]) => st === e.s10), [[e.s10, 'partisiz', -0.6]], 'yarısı kapandı');
    const kalan = await o().vt.sorgu<{ eksi: boolean }>(
      `SELECT onayli_eksi AS eksi FROM stok_hareketi h WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND tur = 'cikis' AND parti_id IS NULL AND cikis_nedeni = 'uretime_sarf'
         AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [hm, e.e]);
    assert.deepEqual(kalan.map((x) => x.eksi), [true], 'kalan eksi çıkışı onaylı eksi işaretini korur');
    await terminalSayim(e.e, e.op20, b.id, '-1');
    assert.deepEqual((await satirlar(hm, kb)).filter(([st]) => st === e.s10), [], 'sarf: eksi kapandı, partili parça sarf edilmiş kalır');
    await netEsit(hm, e.e);
  });

  test('4492 Risk U4: eksi adımında bölünen sarfın kalanı son adımda geri alınır; -3 bütün sarfı geri alır', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const e = await emir(ym, hm, a.makine, b.makine);
    await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL)',
      [e.op20, await o().vt.tx((db) => istasyonKonumuBul(db, b.id, 'istasyonId'))]);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? e.s10 : null));
    await malKabul(hm, '3');
    await teslimEt({ malzemeId: hm, miktar: '3', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    await terminalSayim(e.e, e.op10, a.id, '6');
    const kb = await konumu(b.id);
    // B'de iki parçalık tek eksi sarfı; A'daki partisiz parça B'ye gelince açık eksi bir parçaya iner; sonra partiyle bir sarf.
    assert.match((await terminalSayim(e.e, e.op20, b.id, '2')).uyari ?? '', /eksiye düştü/);
    await teslimEt({ malzemeId: hm, miktar: '0.6', statuId: e.s10, partiId: null, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    assert.deepEqual(await satirlar(hm, kb), [[e.s10, 'partisiz', -0.6]], 'açık eksi bir parça');
    await teslimEt({ malzemeId: hm, miktar: '0.6', statuId: e.s10, uretimEmriId: null, emirsiz: true, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    await terminalSayim(e.e, e.op20, b.id, '1');
    await terminalSayim(e.e, e.op20, b.id, '-3');
    assert.deepEqual(await satirlar(hm, kb), [[e.s10, 'partisiz', 0.6], [e.s10, 'parti', 0.6]], 'B\'ye gelen iki parça yerinde, sarf kalmadı');
    const sarf = await o().vt.tek<{ m: string }>(
      `SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_hareketi h WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND is_emri_id = $3 AND tur = 'cikis' AND cikis_nedeni = 'uretime_sarf'
         AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [hm, e.e, e.op20]);
    assert.equal(Number(sarf!.m), 0, 'OP 20 sarfı tamamen geri alındı');
    await netEsit(hm, e.e);
  });

  // Elle stok sayımıyla (onaylı) bir konumda partisiz serbest bakiyeyi verilen miktara getirir.
  const elleSay = async (konumId: number, malzemeId: number, sayilan: string) => {
    const sayan = await kisi('depo');
    await o().vt.tx((db) => sayimYap(db, sayan, { konumId, satirlar: [{ malzemeId, partiId: null, sayilanMiktar: sayilan }] }));
    const f = await o().vt.tek<{ id: number; surum: number }>("SELECT id, surum FROM stok_sayim_farki WHERE konum_id = $1 AND malzeme_id = $2 AND durum = 'bekliyor'", [konumId, malzemeId]);
    if (f) await o().vt.tx((db) => sayimFarkiOnayla(db, kisiler.get('yonetici')!, f.id, { surum: f.surum }));
  };

  test('4492 Test kod 1: eksi kısmen elle kapanmışsa -2 yalnız açık eksi kadar eksiden, kalanı partiden; partisiz bakiye artıya geçmez', async () => {
    const { hm, a, e, ka } = await eksiKur();
    await terminalSayim(e.e, e.op10, a.id, '5');
    await terminalSayim(e.e, e.op10, a.id, '2');
    // Bir parçalık partisiz hammadde başka istasyonda sayımla bulunur, A'ya getirilir: A'daki eksi yarıya iner.
    const c = await istasyon();
    const kc = await o().vt.tx((db) => istasyonKonumuBul(db, c.id, 'istasyonId'));
    await elleSay(kc, hm, '0.6');
    await teslimEt({ malzemeId: hm, miktar: '0.6', partiId: null, kaynak: { istasyonId: c.id }, hedef: { istasyonId: a.id } });
    assert.deepEqual((await satirlar(hm, ka)).filter(([st]) => st === null), [[null, 'partisiz', -0.6]], 'açık eksi bir parça');
    await terminalSayim(e.e, e.op10, a.id, '-2');
    assert.deepEqual(await satirlar(hm, ka), [[null, 'parti', 0.6], [e.s10, 'partisiz', 0.6], [e.s10, 'parti', 2.4]], 'eksi kapandı (artı değil), kalan partiden');
    await netEsit(hm, e.e);
  });

  test('4492 Test kod 2: hurdanın eksisi elle kapanmışsa -1 bugünkü sırayla en yeni partili fire çıkışını geri alır', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const e = await emir(ym, hm, a.makine, b.makine);
    await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL)',
      [e.op20, await o().vt.tx((db) => istasyonKonumuBul(db, b.id, 'istasyonId'))]);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? e.s10 : null));
    await malKabul(hm, '3');
    await teslimEt({ malzemeId: hm, miktar: '3', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    await terminalSayim(e.e, e.op10, a.id, '6');
    const kb = await konumu(b.id);
    assert.match((await terminalHurda(e.e, e.op20, b.id, '1')).uyari ?? '', /eksiye düştü/);
    // A'daki partisiz OP 10 parçası B'ye gelir: B'nin eksisi elle kapanır. Partili parça önce gelseydi eksiyi teslim kapatırdı (4748).
    await teslimEt({ malzemeId: hm, miktar: '0.6', statuId: e.s10, partiId: null, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    await teslimEt({ malzemeId: hm, miktar: '0.6', statuId: e.s10, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    await terminalHurda(e.e, e.op20, b.id, '1');
    assert.deepEqual(await satirlar(hm, kb), [], 'eksi kapandı, partili parça hurdada');
    await terminalHurda(e.e, e.op20, b.id, '-1');
    assert.deepEqual(await satirlar(hm, kb), [[e.s10, 'parti', 0.6]], 'açık eksi yok: en yeni (partili) fire geri alındı');
    await netEsit(hm, e.e);
  });

  test('4492 Test kod 3: iki emir aynı istasyonda eksiye düşmüş; A kendi eksisini kapattıktan sonra ikinci -1 B\'nin eksisini kapatmaz', async () => {
    const { ym, hm, a, b, e, ka } = await eksiKur();
    const f = await emir(ym, hm, a.makine, b.makine);
    await terminalSayim(e.e, e.op10, a.id, '6');
    await terminalSayim(f.e, f.op10, a.id, '1');
    assert.deepEqual((await satirlar(hm, ka)).filter(([st]) => st === null), [[null, 'partisiz', -1.2]], 'iki emrin eksisi');
    await terminalSayim(e.e, e.op10, a.id, '-1');
    assert.deepEqual((await satirlar(hm, ka)).filter(([st]) => st === null), [[null, 'partisiz', -0.6]], 'A kendi eksisini kapattı');
    await terminalSayim(e.e, e.op10, a.id, '-1');
    assert.deepEqual(await satirlar(hm, ka), [[null, 'partisiz', -0.6], [null, 'parti', 0.6], [e.s10, 'partisiz', 0.6], [e.s10, 'parti', 2.4]],
      'B\'nin eksisi açık; A\'nın ikinci düzeltmesi partiden');
    await netEsit(hm, e.e);
  });
});
