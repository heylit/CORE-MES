import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { SahipsizStatuluCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { elleEngelleriyle, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { emirlerinNetSarfi, emirlerinZincirdekiMiktari, isEmriMalzemeHazirliklari, sahipsizStatuluStoklar } from './disari.ts';
import { adimParcasi, adimStatusuCozucusuKaydet, bakiyeDegistir, emirBirlestiYansit, hareket, istasyonKonumuBul, kilitliYeter, uretimPartisi, uretimSayimiYansit } from './servis.ts';
import { FASON_GKK_ACIKLAMASI, hareketYaz } from './sorgular.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// B-2482-8 (2527-1): ilk adımın statüye çevirdiği hammadde emrin zincirinde sayılır; net sarfla toplamı emre verilendir. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = { depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama'], operator: ['stok.istek'] };

describe('stok: emrin statü zincirindeki miktarı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let projeId = 0;
  let sira = 0;
  // Emrin kaynak rotası gerçek bir revizyondur; ürün başına bir kez, iptal durumunda açılır.
  const revizyonlar = new Map<number, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function giris(ad: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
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
    await giris(ad);
  }
  async function kart(tur: 'hammadde' | 'yarimamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['BIS-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'BIS-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`bis-dnm-${sira}`, tur, sira, JSON.stringify({ id: `bis-dnm-${sira}`, com: { ad: `İstek deneme ${sira}`, birim: 'kg' } }), kisiler.get('yonetici')],
    ))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`BIM${sira}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`BIS${sira}`, `Deneme istasyon ${sira}`, im!.id]);
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist!.id]);
    const makine = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`BM-${ist!.id}`, 'Tezgah', ist!.id]);
    return { id: ist!.id, makine: makine!.id };
  }
  // İki adımlı emir; OP 10'un bileşeni adet başına 1 kg, kopyada fire payıyla.
  async function emir(ym: number, hm: number | null, a: number, b: number, adet: number, fireYuzde: string): Promise<number> {
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`BIS${String(++sira)}`]))!.id;
    const adim = (s: number, makine: number, bilesenler: { malzemeNo: number; miktar: string; fireYuzde?: string }[]): IsEmriGirdisi => ({
      sira: s, opNo: s * 10, ad: `Adım ${s}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    const rev = revizyonlar.get(ym) ?? (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       SELECT $1, 'yarimamul', 'ZZ', 'iptal', p.id, p.id, now() FROM (SELECT min(id) AS id FROM kisi) p RETURNING id`, [ym]))!.id;
    revizyonlar.set(ym, rev);
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    return (await o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: ym, adet, teslim: null, kaynakRotaRevizyonId: rev,
      isEmirleri: [adim(1, a, hm === null ? [] : [{ malzemeNo: hm, miktar: '1', fireYuzde }]), adim(2, b, [])],
    }))).uretimEmriId;
  }
  const sayim = (e: number, isEmriId: number, istasyonId: number, fark: string) =>
    o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId, kisiId: kisiler.get('operator')!, fark }));
  const kabulKonumu = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
  const malKabul = async (malzemeId: number, miktar: string): Promise<void> => {
    const c = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  // 3340: sayım girdiyi yalnız istasyondan düşer, eksiye yazmaz; hammadde önce istasyona taşınır.
  const istasyonaTasi = async (malzemeId: number, istasyonId: number, miktar: string): Promise<void> => {
    const hedefKonumId = await o().vt.tx((db) => istasyonKonumuBul(db, istasyonId, 'istasyonId'));
    const t = await istek('depo', 'POST', '/stok/tasima', { malzemeId, kaynakKonumId: await kabulKonumu(), hedefKonumId, miktar });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_zincir');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici');
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.ZNC', 'Deneme proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator', 'planlama_proje']) await kisiEkle(rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { adimStatusuCozucusuKaydet(async () => null); await ortam?.kaldir(); });

  const miktar = async (f: (db: Parameters<typeof emirlerinNetSarfi>[0], idler: number[]) => Promise<{ malzemeId: number; miktar: string }[]>, e: number, hm: number): Promise<number> =>
    Number((await o().vt.tx((db) => f(db, [e]))).find((x) => x.malzemeId === hm)?.miktar ?? 0);

  test('OP 10 çevirince zincirde 6, net sarf 4 (elle): toplam 10; OP 20 statüden sarf edince zincir 0, net sarf 10', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const e = await emir(ym, hm, a.makine, a.makine, 10, '0');
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`zincir-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, '10');
    const sarf = await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: hm, konumId: await kabulKonumu(), miktar: '4', cikisNedeni: 'uretime_sarf', uretimEmriId: e });
    assert.equal(sarf.durum, 200, JSON.stringify(sarf.govde));
    assert.deepEqual([await miktar(emirlerinZincirdekiMiktari, e, hm), await miktar(emirlerinNetSarfi, e, hm)], [0, 4]);
    await istasyonaTasi(hm, a.id, '6');
    // 4235: sayım satırı olaydan önce yazılır (uretim-emirleri); elle verilenin havuz payı oradan okunur.
    const satir = (ie: number) => o().sahip.sorgu(
      "INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id) VALUES ($1, $2, $3, 'saglam', 10, false, $4)", [e, kisiler.get('operator'), a.id, ie]);
    await satir(op10!);
    await sayim(e, op10!, a.id, '10');
    assert.deepEqual([await miktar(emirlerinZincirdekiMiktari, e, hm), await miktar(emirlerinNetSarfi, e, hm)], [6, 4], 'OP 10 sonrası: verilen 10');
    await satir(op20!);
    await sayim(e, op20!, a.id, '10');
    assert.deepEqual([await miktar(emirlerinZincirdekiMiktari, e, hm), await miktar(emirlerinNetSarfi, e, hm)], [0, 10], 'son adım sonrası: verilen yine 10');
  });

  // 4275 D2c-3 (Risk s2): elle verilen hammadde + doğrusal rota. Son adım elle girişte (Uyarıyla geç) önceki adımın parçası istasyonunda
  // yokken eksiye düşer; önceki adımın sayımı sonra gelir. Sonda statünün bütün konumlardaki toplamı 0, zincir 0, net sarf ihtiyaç kadar.
  test('4275 D2c-3: önceki parça eksiye düşünce geç gelen önceki adım sayımı zinciri kapatır; çift sarf yok', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const e = await emir(ym, hm, a.makine, b.makine, 10, '0');
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`zincir-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, '10');
    const sarf = await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: hm, konumId: await kabulKonumu(), miktar: '4', cikisNedeni: 'uretime_sarf', uretimEmriId: e });
    assert.equal(sarf.durum, 200, JSON.stringify(sarf.govde));
    await istasyonaTasi(hm, a.id, '6');
    const satir = (ie: number, ist: number) => o().sahip.sorgu(
      "INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id) VALUES ($1, $2, $3, 'saglam', 10, false, $4)", [e, kisiler.get('operator'), ist, ie]);
    await satir(op20!, b.id);
    const { engeller } = await o().vt.tx((db) => elleEngelleriyle(db, () => uretimSayimiYansit(db, {
      uretimEmriId: e, isEmriId: op20!, istasyonId: b.id, kisiId: kisiler.get('operator')!, fark: '10',
    })));
    assert.deepEqual(engeller.map((x) => x.kod), ['malzeme-yok']);
    const s10Toplam = async () => Number((await o().vt.tek<{ m: string | null }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2', [hm, s10]))!.m);
    assert.ok(await s10Toplam() < 0, 'önceki adımın parçası B istasyonunda eksiye düştü');
    await satir(op10!, a.id);
    await sayim(e, op10!, a.id, '10');
    assert.equal(await s10Toplam(), 0, 'geç gelen OP 10 sayımı statünün toplamını kapatır');
    assert.deepEqual([await miktar(emirlerinZincirdekiMiktari, e, hm), await miktar(emirlerinNetSarfi, e, hm)], [0, 10], 'zincir 0, net sarf ihtiyaç kadar (çift sarf yok)');
  });

  // 3340 (T2): ara adım önceki adımın statüsündeki parçayı kendi istasyonunda çevirir; yoksa ileti hammaddeyi değil önceki adımın parçasını söyler.
  test('3340: ara adımın istasyonunda önceki adımın parçası yoksa çevirme yazılmaz; ileti önceki adımın parçasını söyler', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`BIS${String(++sira)}`]))!.id;
    const adim = (s: number, makine: number, bilesenler: { malzemeNo: number; miktar: string }[]): IsEmriGirdisi => ({
      sira: s, opNo: s * 10, ad: `Adım ${s}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    const rev = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       SELECT $1, 'yarimamul', 'ZZ', 'iptal', p.id, p.id, now() FROM (SELECT min(id) AS id FROM kisi) p RETURNING id`, [ym]))!.id;
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const e = (await o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: rev,
      isEmirleri: [adim(1, a.makine, [{ malzemeNo: hm, miktar: '1' }]), adim(2, b.makine, []), adim(3, b.makine, [])],
    }))).uretimEmriId;
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const statu = async (ad: string) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [ad, `zincir-${randomBytes(4).toString('hex')}`]))!.id;
    const [s10, s20] = [await statu('OP 10'), await statu('OP 20')];
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo !== ym ? null : g.opNo === 10 ? s10 : g.opNo === 20 ? s20 : null));
    await malKabul(hm, '10');
    await istasyonaTasi(hm, a.id, '10');
    await sayim(e, op10!, a.id, '10');
    const s10Bakiye = () => o().vt.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2', [hm, s10]);
    assert.equal(Number((await s10Bakiye())?.m), 10, 'OP 10 sayımı hammaddeyi OP 10 statüsüne çevirir (A istasyonunda)');
    // 4338: giriş yeri seçilmemiş OP 20 parçayı önceki istasyondan (A) da alır; ileti için giriş B'nin kendisi seçilir.
    const kb = await o().vt.tx((db) => istasyonKonumuBul(db, b.id, 'istasyonId'));
    await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL)', [op20, kb]);
    await assert.rejects(sayim(e, op20!, b.id, '4'),
      /^UygulamaHatasi: Önceki adımın parçası \(BIS-DNM-\d+\) bu istasyonda yetmiyor; 4 eksik\. Parçayı bu istasyona teslim ettirin\.$/);
    assert.equal(Number((await s10Bakiye())?.m), 10, 'çevirme yazılmadı; A istasyonundaki parça düşülmedi');
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE statu_id = $1 AND miktar <> 0', [s20]))?.n, 0, 'OP 20 statüsü açılmadı');
  });

  // 3340 (T1): kilitli satır kilitsiz okunandan az kaldıysa (aynı anda başka kayıt düştü) sayım 409 ile yeniden istenir; satır eksiye inmez.
  // 3764 a: hazırlığın malzeme maddesi sayımla aynı kaynağa bakar; depodaki hammadde "Tamam" değildir.
  test('3764: hazırlık malzeme maddesi yalnız istasyondaki stokla tamam; depoda olan hammadde eksik (uyarı) gösterilir', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const e = await emir(ym, hm, a.makine, a.makine, 10, '0');
    const op10 = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e]))[0]!.id;
    const hal = async () => (await o().vt.okumaTx((db) => isEmriMalzemeHazirliklari(db, [op10]))).get(op10);
    assert.deepEqual(await hal(), { durum: 'yok', secildi: true }, 'stok hiç yok');
    await malKabul(hm, '10');
    assert.deepEqual(await hal(), { durum: 'yok', secildi: true }, 'hammadde depoda, istasyonda değil: hazırlık Tamam demez');
    await istasyonaTasi(hm, a.id, '10');
    assert.deepEqual(await hal(), { durum: 'tamam', secildi: true }, 'istasyona teslim edildi');
  });

  test('3340: kilitten sonra satırda istenenden az kaldıysa çakışma; yeterse geçer', async () => {
    const hm = await kart('hammadde');
    const konumId = await kabulKonumu();
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, '1', now())", [hm, konumId]);
    const anahtar = { malzemeId: hm, konumId, partiId: null, statuId: null };
    await assert.rejects(o().vt.tx((db) => kilitliYeter(db, anahtar, 1500n)),
      (h: { kod?: string; message?: string }) => h.kod === 'CAKISMA' && h.message === 'Stok bu sırada başka kayıtla düştü; yeniden sayın.');
    await o().vt.tx((db) => kilitliYeter(db, anahtar, 1000n));
  });

  test('sayım geri alınınca (eksi sayım) zincirden çıkar', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const e = await emir(ym, hm, a.makine, a.makine, 10, '0');
    const [op10] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`zincir-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, '10');
    await istasyonaTasi(hm, a.id, '10');
    await sayim(e, op10!, a.id, '10');
    assert.equal(await miktar(emirlerinZincirdekiMiktari, e, hm), 10);
    await sayim(e, op10!, a.id, '-10');
    assert.equal(await miktar(emirlerinZincirdekiMiktari, e, hm), 0);
  });

  test('2534: parti birleşince zincir hedef emre geçer (amir bekleyen yarı mamulü acil emre alır); kaynak emirde kalmaz', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const kaynak = await emir(ym, hm, a.makine, a.makine, 10, '0');
    const hedef = await emir(ym, hm, a.makine, a.makine, 10, '0');
    const [op10] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [kaynak])).map((x) => x.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`zincir-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, '10');
    await istasyonaTasi(hm, a.id, '10');
    await sayim(kaynak, op10!, a.id, '10');
    assert.deepEqual([await miktar(emirlerinZincirdekiMiktari, kaynak, hm), await miktar(emirlerinZincirdekiMiktari, hedef, hm)], [10, 0]);
    // Birleşmeyi uretim-emirleri yazar (kaynak iptal, birleştiği emir hedef); stok olayı ardından gelir.
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [kaynak, hedef]);
    await o().vt.tx((db) => emirBirlestiYansit(db, { uretimEmriId: kaynak, hedefEmirId: hedef, kisiId: kisiler.get('yonetici')! }));
    assert.deepEqual([await miktar(emirlerinZincirdekiMiktari, kaynak, hm), await miktar(emirlerinZincirdekiMiktari, hedef, hm)], [0, 10],
      'birleşmeden sonra statüdeki 10 kg hedef emrin zincirindedir');
  });

  // 4335: birleşmeli kolun (bölünen parti, birleşme OP 20) son adımı emrin son adımı değildir: kol OP 10 parçayı statüye çevirir, ürün girmez.
  // Kol üste katılınca üstün OP 20'si kolun parçasını da statüden tüketir; ürün yalnız orada, emir adedi kadar girer. Kol burada
  // uretim-emirleri'nin açtığı biçimde elle kurulur (bölme, birleşme planı ve katılım uretim-emirleri testlerinde sınanır).
  // ikinci: üstün OP 20'si başka istasyonda (4338: OP 20 öncülün istasyonundan tüketir).
  async function kolKur(hm: number | null, birlesmeOpNo: number | null, ikinci?: { id: number; makine: number }): Promise<{ ym: number; ist: number; e: number; kol: number; op: number[]; kolOp: number[]; bakiye: (m: number, s: number | null) => Promise<number>; eksi: (m: number[]) => Promise<number> }> {
    const ym = await kart('yarimamul');
    const a = await istasyon();
    const e = await emir(ym, hm, a.makine, (ikinci ?? a).makine, 10, '0');
    const kol = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, malzeme_no, kaynak_rota_revizyonu_id, durum, ust_emir_id, bolunme_sira, birlesme_op_no, proje_id)
       SELECT parca_no, parca_ad, 4, acan_id, malzeme_no, kaynak_rota_revizyonu_id, 'planli', id, 1, $2, proje_id FROM uretim_emri WHERE id = $1 RETURNING id`, [e, birlesmeOpNo]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 6 WHERE id = $1', [e]);
    const op = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const kolOp: number[] = [];
    for (const [i, kaynak] of op.entries()) {
      if (birlesmeOpNo !== null && (i + 1) * 10 >= birlesmeOpNo) break;
      kolOp.push((await o().sahip.tek<{ id: number }>(
        `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, makine_id, bagimlilik)
         SELECT $2, sira, op_no, operasyon_tipi_id, ad, makine_id, bagimlilik FROM uretim_emirleri_is_emri WHERE id = $1 RETURNING id`, [kaynak, kol]))!.id);
      if (i === 0 && hm !== null) await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar, fire_yuzde) VALUES ($1, $2, 1, 0)', [kolOp[0], hm]);
    }
    const konum = await o().vt.tx((db) => istasyonKonumuBul(db, a.id, 'istasyonId'));
    const bakiye = async (m: number, statuId: number | null): Promise<number> => Number((await o().vt.tek<{ m: string }>(
      'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT DISTINCT FROM $3', [m, konum, statuId]))!.m);
    const eksi = async (m: number[]): Promise<number> => Number((await o().vt.tek<{ n: string }>(
      'SELECT count(*)::text AS n FROM stok_bakiye WHERE malzeme_id = ANY($1) AND miktar < 0', [m]))!.n);
    return { ym, ist: a.id, e, kol, op, kolOp, bakiye, eksi };
  }
  const op10Statusu = async (ym: number): Promise<number> => {
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`zincir-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    return s10;
  };

  test('4335: birleşmeli kolun son adımı statüye çevirir (numunesi statüdeki parça); ürün yalnız üstün son adımında, emir adedi kadar; eksi yok', async () => {
    const hm = await kart('hammadde');
    const k = await kolKur(hm, 20);
    const s10 = await op10Statusu(k.ym);
    await malKabul(hm, '10');
    await istasyonaTasi(hm, k.ist, '10');
    await sayim(k.kol, k.kolOp[0]!, k.ist, '4');
    assert.deepEqual([await k.bakiye(hm, s10), await k.bakiye(k.ym, null)], [4, 0], 'kolun son adımı ürün girmez, HM\'yi OP 10 statüsüne çevirir');
    const numune = await o().vt.tx((db) => adimParcasi(db, k.kol, k.kolOp[0]!, 1000n));
    assert.deepEqual([numune?.malzemeId, numune?.statuId], [hm, s10], 'kol son adımının numunesi ve kalite kararı statüdeki HM\'yi arar');
    await o().vt.tx((db) => emirBirlestiYansit(db, { uretimEmriId: k.kol, hedefEmirId: k.e, kisiId: kisiler.get('yonetici')! }));
    await sayim(k.e, k.op[0]!, k.ist, '6');
    assert.equal((await sayim(k.e, k.op[1]!, k.ist, '10')).uyari, null);
    assert.deepEqual([await k.bakiye(hm, s10), await k.bakiye(hm, null), await k.bakiye(k.ym, null)], [0, 0, 10], 'ürün yalnız üstün OP 20\'sinde, 10 adet');
    assert.equal(await k.eksi([k.ym, hm]), 0);
  });

  // 4338 (Risk n1): OP 20 başka istasyondadır ve giriş yeri seçilmemiştir; öncülün (OP 10) istasyonunda emrin payı emrin ve üste birleşmiş
  // kolun oraya bıraktığı kadardır. Kolun parçası sayılmazsa üst kendi 6'sından fazlasını alamaz.
  test('4338: birleşmiş kolun öncül istasyonda bıraktığı parça üstün sonraki adımında düşülür (Risk n1)', async () => {
    const hm = await kart('hammadde');
    const b = await istasyon();
    const k = await kolKur(hm, 20, b);
    const s10 = await op10Statusu(k.ym);
    await malKabul(hm, '10');
    await istasyonaTasi(hm, k.ist, '10');
    await sayim(k.kol, k.kolOp[0]!, k.ist, '4');
    // Katılım uretim-emirleri'nde yazılır (kol iptal, birleştiği emir üst); stok olayı ardından gelir.
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [k.kol, k.e]);
    await o().vt.tx((db) => emirBirlestiYansit(db, { uretimEmriId: k.kol, hedefEmirId: k.e, kisiId: kisiler.get('yonetici')! }));
    await sayim(k.e, k.op[0]!, k.ist, '6');
    assert.equal(await k.bakiye(hm, s10), 10, 'öncülün istasyonunda kolun 4\'ü ve üstün 6\'sı');
    await sayim(k.e, k.op[1]!, b.id, '10');
    const kb = await o().vt.tx((db) => istasyonKonumuBul(db, b.id, 'istasyonId'));
    const urun = Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [k.ym, kb]))!.m);
    assert.deepEqual([await k.bakiye(hm, s10), urun, await k.eksi([k.ym, hm])], [0, 10, 0], 'kolun parçası dahil 10 adet OP 20\'de tüketildi');
  });

  test('4335: birleşmesiz kolun son adımı emrin son adımıdır: ürünü girer', async () => {
    const hm = await kart('hammadde');
    const k = await kolKur(hm, null);
    const s10 = await op10Statusu(k.ym);
    await malKabul(hm, '4');
    await istasyonaTasi(hm, k.ist, '4');
    await sayim(k.kol, k.kolOp[0]!, k.ist, '4');
    await sayim(k.kol, k.kolOp[1]!, k.ist, '4');
    assert.deepEqual([await k.bakiye(hm, s10), await k.bakiye(k.ym, null), await k.eksi([k.ym, hm])], [0, 4, 0]);
  });

  // Risk z2: kolun sonuna eklenen ek adım (bölmede ekAdimlar) rotada yoktur; Reçete ve Rota onun statüsünü rotadaki önceki adımınki
  // verir (recete-rota rotadaOlmayanAdiminOncesi). Çözücü burada bunu taklit eder: ek adım çevirmez, üst birleşme adımı eksisiz tüketir.
  test('4335: kolun son adımı ek adımsa (rota dışı) parça son rota adımının statüsünde kalır; üst birleşme adımı eksisiz', async () => {
    const hm = await kart('hammadde');
    const k = await kolKur(hm, 20);
    const s10 = await op10Statusu(k.ym);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === k.ym && (g.opNo === 10 || g.opNo === 15) ? s10 : null));
    const ek = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, makine_id, bagimlilik, tur, ek_aciklama)
       SELECT uretim_emri_id, 2, 15, operasyon_tipi_id, 'Ek kontrol', makine_id, bagimlilik, 'ek', 'Deneme ek adımı' FROM uretim_emirleri_is_emri WHERE id = $1 RETURNING id`, [k.kolOp[0]]))!.id;
    await malKabul(hm, '10');
    await istasyonaTasi(hm, k.ist, '10');
    await sayim(k.kol, k.kolOp[0]!, k.ist, '4');
    await sayim(k.kol, ek, k.ist, '4');
    assert.deepEqual([await k.bakiye(hm, s10), await k.bakiye(k.ym, null)], [4, 0], 'ek adım ürün girmez, statüde kalır');
    await o().vt.tx((db) => emirBirlestiYansit(db, { uretimEmriId: k.kol, hedefEmirId: k.e, kisiId: kisiler.get('yonetici')! }));
    await sayim(k.e, k.op[0]!, k.ist, '6');
    assert.equal((await sayim(k.e, k.op[1]!, k.ist, '10')).uyari, null);
    assert.deepEqual([await k.bakiye(hm, s10), await k.bakiye(k.ym, null), await k.eksi([k.ym, hm])], [0, 10, 0]);
  });

  test('4335: girdisiz rotada birleşmeli kolun son adımı stok yazmaz; ürün üstün son adımında bir kez', async () => {
    const k = await kolKur(null, 20);
    await sayim(k.kol, k.kolOp[0]!, k.ist, '4');
    assert.equal(await k.bakiye(k.ym, null), 0, 'kolun son adımı ürün girmez');
    await o().vt.tx((db) => emirBirlestiYansit(db, { uretimEmriId: k.kol, hedefEmirId: k.e, kisiId: kisiler.get('yonetici')! }));
    await sayim(k.e, k.op[0]!, k.ist, '6');
    await sayim(k.e, k.op[1]!, k.ist, '10');
    assert.equal(await k.bakiye(k.ym, null), 10, 'ürün 10 (kolunki ikinci kez girmez)');
  });

  // 4335 D2 (Risk z1): girdisiz rotada fason dönüşü kabule emrin ürünü olarak, emrin partisinde girer (3871 a). Kolun dönüşü kolun
  // partisindedir; kol üste birleşince üstün son adımı onu emrinki gibi alır, yeniden girmez. GKK kararı bekleyen kol dönüşü de üstün son
  // adımını durdurur (3888 a). Dönüşün karantinaya girişi ve GKK kararı burada stok servisinin yazdığı biçimde elle kurulur (fason akışı
  // akis-sagligi testinde).
  test('4335 D2: girdisiz rotada birleşmiş kolun fason dönüşünü üstün son adımı alır; kabul 0, ürün emir adedi; geri alma kabule taşır; karar bekleyen durdurur', async () => {
    const k = await kolKur(null, 20);
    const kisiId = kisiler.get('yonetici')!;
    const karantina = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, $1, 'karantina' FROM stok_depo WHERE kod = 'ANA' RETURNING id", [`KRN-${String(k.kol)}`]))!.id;
    const kabul = await kabulKonumu();
    const partiId = await o().vt.tx(async (db) => {
      const parti = await uretimPartisi(db, { malzemeId: k.ym, uretimEmriId: k.kol, refakatPartisiId: null, kisiId });
      await hareketYaz(db, hareket({ tur: 'giris', malzemeId: k.ym, miktar: '4', kisiId, partiId: parti, partiSecimi: 'giris', hedefKonumId: karantina,
        hedefKaliteDurumu: 'karar_bekliyor', girisKaynagi: 'uretim', uretimEmriId: k.kol, aciklama: 'Deneme fason dönüşü' }));
      await bakiyeDegistir(db, { malzemeId: k.ym, konumId: karantina, partiId: parti, statuId: null, kaliteDurumu: 'karar_bekliyor', fark: 4000n });
      return parti;
    });
    const gkk = (miktar: string) => o().vt.tx(async (db) => {
      await hareketYaz(db, hareket({ tur: 'transfer', malzemeId: k.ym, miktar, kisiId, partiId, partiSecimi: 'kisi', kaynakKonumId: karantina, hedefKonumId: kabul,
        kaynakKaliteDurumu: 'karar_bekliyor', hedefKaliteDurumu: 'serbest', uretimEmriId: k.kol, aciklama: `${FASON_GKK_ACIKLAMASI} · deneme` }));
      await bakiyeDegistir(db, { malzemeId: k.ym, konumId: karantina, partiId, statuId: null, kaliteDurumu: 'karar_bekliyor', fark: -BigInt(Number(miktar) * 1000) });
      await bakiyeDegistir(db, { malzemeId: k.ym, konumId: kabul, partiId, statuId: null, kaliteDurumu: 'serbest', fark: BigInt(Number(miktar) * 1000) });
    });
    const kabulde = async (): Promise<number> => Number((await o().vt.tek<{ m: string }>(
      'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3', [k.ym, kabul, partiId]))!.m);
    await gkk('3');
    await sayim(k.kol, k.kolOp[0]!, k.ist, '4');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [k.kol, k.e]);
    await o().vt.tx((db) => emirBirlestiYansit(db, { uretimEmriId: k.kol, hedefEmirId: k.e, kisiId }));
    await sayim(k.e, k.op[0]!, k.ist, '6');
    await assert.rejects(sayim(k.e, k.op[1]!, k.ist, '10'), /GKK kararı bekliyor/, 'kolun karar bekleyen dönüşü üstün son adımını durdurur');
    await gkk('1');
    await sayim(k.e, k.op[1]!, k.ist, '10');
    assert.deepEqual([await kabulde(), await k.bakiye(k.ym, null)], [0, 10], 'kolun 4 dönüşü alınır, 6 yeni girer; çift sayım yok');
    await sayim(k.e, k.op[1]!, k.ist, '-10');
    assert.deepEqual([await kabulde(), await k.bakiye(k.ym, null)], [4, 0], 'geri alma kolun dönüşünü kabule geri taşır');
  });

  test('2534: müdür rezerveyi kaldırınca zincir emirden çıkar; aynı ürünün başka emri statüdeki malzemeyi kullanırsa zinciri eksiye inmez, sarf onun net sarfıdır', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const ilk = await emir(ym, hm, a.makine, a.makine, 10, '0');
    const ikinci = await emir(ym, hm, a.makine, a.makine, 10, '0');
    const opler = async (e: number) => (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const [op10] = await opler(ilk);
    const [, op20] = await opler(ikinci);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`zincir-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, '10');
    await istasyonaTasi(hm, a.id, '10');
    await sayim(ilk, op10!, a.id, '10');
    const k = await istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: hm, statuId: s10, uretimEmriId: ilk, neden: 'Deneme: acil emre verilecek' });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    assert.equal(await miktar(emirlerinZincirdekiMiktari, ilk, hm), 0, 'kaldırılan ayrılan zincirden çıkar');
    await sayim(ikinci, op20!, a.id, '10');
    assert.deepEqual([await miktar(emirlerinZincirdekiMiktari, ikinci, hm), await miktar(emirlerinNetSarfi, ikinci, hm)], [0, 10], 'ikinci emrin zinciri eksi olmaz; 10 kg onun sarfı');
    const verilen = async (e: number) => await miktar(emirlerinZincirdekiMiktari, e, hm) + await miktar(emirlerinNetSarfi, e, hm);
    assert.equal(await verilen(ilk) + await verilen(ikinci), 10, 'iki emrin verileni toplamı ihtiyaç kadar (10 kg): çift sayım ve kayıp yok');
  });

  test('2547 a (B-2482-12): rezervesi kaldırılan statülü stok sahipsiz listesinde görünür; emre ayrılan kısmı görünmez', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const e = await emir(ym, hm, a.makine, a.makine, 10, '0');
    const [op10] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`zincir-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, '10');
    await istasyonaTasi(hm, a.id, '10');
    await sayim(e, op10!, a.id, '10');
    const liste = async () => {
      const c = await istek<SahipsizStatuluCevabi>('depo', 'GET', '/stok/sahipsiz-statulu');
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.satirlar.filter((x) => x.malzemeId === hm);
    };
    assert.deepEqual(await liste(), [], 'statüdeki 10 kg emre ayrılı: sahipsiz yok');
    const k = await istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: hm, statuId: s10, uretimEmriId: e, miktar: '4', neden: 'Deneme: başka emre verilecek' });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    const [satir, ...fazla] = await liste();
    assert.equal(fazla.length, 0);
    assert.deepEqual([satir?.statuId, Number(satir?.miktar), Number(satir?.ayrilan), Number(satir?.sahipsiz), satir?.konumlar.length], [s10, 10, 6, 4, 1]);
    assert.equal(satir?.kaynakEmirId, e, '2561 a: statüye sokan emir');
    assert.equal(typeof satir?.kaynakEmirNo, 'string');
    assert.ok(satir?.sonHareket != null && !Number.isNaN(Date.parse(satir.sonHareket)), '2561 a: son hareket zamanı');
    assert.equal(await miktar(emirlerinZincirdekiMiktari, e, hm), 6, 'emrin zinciri ayrılı kalan 6 kg');
    const plana = async () => (await sahipsizStatuluStoklar(o().vt)).filter((x) => x.malzemeId === hm).map((x) => [x.kaliteDurumu, Number(x.sahipsiz)]);
    assert.deepEqual(await plana(), [['serbest', 4]], 'plan okuması serbest sahipsizi sayar');
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'red' WHERE malzeme_id = $1 AND statu_id = $2", [hm, s10]);
    assert.deepEqual(await liste(), [], 'red statülü stok sahipsiz listesinde yok');
    assert.deepEqual(await plana(), [], 'red statülü stok plan okumasında yok');
    const yetkisiz = await app.inject({ method: 'GET', url: '/api/stok/sahipsiz-statulu' });
    assert.equal(yetkisiz.statusCode, 401, 'oturumsuz okunmaz');
  });
});
