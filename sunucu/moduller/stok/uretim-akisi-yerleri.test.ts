import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { adimNeredenYerleri, adimYerOzetleri, istasyondaParcaOlanAdimlar } from './disari.ts';
import { adimBilgisi, adimStatusuCozucusuKaydet, uretimSayimiYansit } from './servis.ts';
import { adimlariOku, okunanAdim } from './servis/adim-okumasi.ts';
import * as sorgular from './sorgular.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4248 G5 (Test bakışı D1-D3, maddeler 2-6): adımın Giren, Nereden ve Nereye özeti ile Nereden yer listesi gerçek emir ve stokla.
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string; alan?: string }

describe('stok: üretim akışı adım yerleri (4248 G5, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let projeId = 0;
  let sira = 0;
  const statuler = new Map<number, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yonetici = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const id = await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `ORN ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    });
    kisiler.set(ad, id);
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kart(tur: 'hammadde' | 'yarimamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-UAY-', 0) ON CONFLICT (onek) DO NOTHING");
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-UAY-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-uay-${sira}`, tur, sira, JSON.stringify({ id: `orn-uay-${sira}`, com: { ad: `ORN akış ${sira}` } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(): Promise<number> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`OYM${sira}`, 'ORN merkez']);
    const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`OYI${sira}`, `ORN istasyon ${sira}`, im!.id]))!.id;
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist]);
    return ist;
  }
  const kabulKonumu = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
  const gonder = (kim: string, g: Record<string, unknown>) =>
    istek<TeslimCevabi & Hata>(kim, 'POST', '/stok/teslimler/gonder', { statuId: null, not: null, kaynakKimligi: randomUUID(), ...g });

  before(async () => {
    ortam = await testVeritabaniKur('stok_uretim_akisi_yerleri');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerezler.set('yonetici', String(g.headers['set-cookie']).split(';')[0] ?? '');
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.UAY', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    for (const i of ['stok.giris', 'stok.transfer', 'stok.istek']) {
      await ortam.vt.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, $1 FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING", [i]);
    }
    await ortam.vt.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.istek' FROM rol WHERE kod = 'operator' ON CONFLICT DO NOTHING");
    await ortam.sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'stok.istek' AND rol_id = (SELECT id FROM rol WHERE kod = 'sevkiyat')");
    for (const rol of ['depo', 'operator', 'sevkiyat']) await kisiEkle(rol, rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { adimStatusuCozucusuKaydet(async () => null); await ortam?.kaldir(); });

  // İki adımlı emir: OP 10 (A) HM'yi OP 10 statüsüne çevirir; çıktı (HM, OP 10 statüsü) A istasyonunda durur. OP 20 B'dedir.
  async function emirKur(op20Girdisi: number | null = null) {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    sira += 1;
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'ORN tip', 'TAL') RETURNING id", [`OYT-${sira}`]))!.id;
    const makine = async (ist: number) => (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`OYK-${ist}`, 'ORN tezgah', ist]))!.id;
    const adim = async (s: number, ist: number, bilesenler: { malzemeNo: number; miktar: string }[]): Promise<IsEmriGirdisi> => ({
      sira: s, opNo: s * 10, ad: `Adım ${s}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: await makine(ist) }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    const revizyon = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'yarimamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [ym, kisiler.get('yonetici')]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const isEmirleri = [await adim(1, a, [{ malzemeNo: hm, miktar: '0.6' }]), await adim(2, b, op20Girdisi === null ? [] : [{ malzemeNo: op20Girdisi, miktar: '1' }])];
    const { uretimEmriId: e } = await o().vt.tx((db) => uretimEmriAc(db, planlamaci, { projeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri }));
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`uretim-${randomBytes(4).toString('hex')}`]))!.id;
    statuler.set(ym, s10);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.opNo === 10 ? statuler.get(g.malzemeNo) ?? null : null));
    const kabul = await istek<Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '100' }] });
    assert.equal(kabul.durum, 200, JSON.stringify(kabul.govde));
    const g = await gonder('depo', { malzemeId: hm, miktar: '6', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a } });
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '6' })).durum, 200);
    await o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId: op10!, istasyonId: a, kisiId: kisiler.get('operator')!, fark: '10' }));
    const ka = (await o().vt.tx((db) => sorgular.istasyonKonumu(db, a)))!;
    // B henüz iş görmedi: istasyon konumu ilk işinde açılır; deneme için elle açılır.
    const kb = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT depo_id, $1, 'istasyon', 'ORN B', $2::int FROM stok_konum WHERE id = $3 RETURNING id", [`ORN-B-${sira}`, b, ka]))!.id;
    return { e, op10: op10!, op20: op20!, hm, s10, a, b, ka, kb };
  }
  const ozet = async (x: Awaited<ReturnType<typeof emirKur>>, op: 'op10' | 'op20') =>
    (await o().vt.tx((db) => adimYerOzetleri(db, [{ isEmriId: x[op], uretimEmriId: x.e, istasyonId: op === 'op10' ? x.a : x.b }]))).get(x[op])!;
  const bakiye = (x: { hm: number; s10: number }, konum: number, kalite: string, miktar: string) => o().sahip.sorgu(
    'INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, now())', [x.hm, konum, x.s10, kalite, miktar]);

  test('toplu adım okuması yazma işleminde bellekte tutulmaz: aynı işlemde değişen girdi yeniden okunur; salt okunur işlemde tutulur', async () => {
    const x = await emirKur();
    const miktar = async (db: Db) => (await adimBilgisi(db, x.op10))?.girdiler.map((g) => Number(g.miktar));
    await o().sahip.tx(async (db) => {
      await adimlariOku(db, [x.op10]);
      assert.deepEqual(await miktar(db), [0.6]);
      await db.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET miktar = 0.8 WHERE is_emri_id = $1', [x.op10]);
      assert.deepEqual(await miktar(db), [0.8], 'işlem içindeki değişiklik görülür');
    });
    await o().vt.okumaTx(async (db) => {
      await adimlariOku(db, [x.op10]);
      assert.equal(okunanAdim(db, x.op10)?.uretimEmriId, x.e, 'salt okunur işlemde adım bellekten gelir');
      assert.deepEqual(await miktar(db), [0.8]);
    });
  });

  test('Giren: rota girdisi önce gelir; girdisi olmayan adımda önceki adımın parçası statüsüyle (Test 2)', async () => {
    const x = await emirKur();
    assert.deepEqual([(await ozet(x, 'op10')).giren?.malzemeId], [x.hm], 'ilk adım rota girdisi');
    const op20 = await o().vt.tx((db) => adimYerOzetleri(db, [{ isEmriId: x.op20, uretimEmriId: x.e, istasyonId: x.b }]));
    assert.equal(op20.get(x.op20)?.giren?.malzemeId, x.hm, 'girdisiz adım önceki adımın parçası');
    const sarf = await kart('hammadde');
    const y = await emirKur(sarf);
    assert.equal((await ozet(y, 'op20')).giren?.malzemeId, sarf, 'rota girdisi olan adımda taşınan parça değil rota girdisi');
  });

  test("Nereye: hareketi geri alınan teslim, teslim kapalı kalsa da sayılmaz; teslim alınan 'alindi' (Test 3)", async () => {
    const x = await emirKur();
    const c = await gonder('operator', { malzemeId: x.hm, miktar: '1.2', statuId: x.s10, kaynak: { istasyonId: x.a }, hedef: { istasyonId: x.b }, uretimEmriId: x.e, birak: true });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await o().sahip.sorgu(
      'INSERT INTO stok_uretim_akisi_teslimi (teslim_id, uretim_emri_id, kaynak_is_emri_id, rota_disi, gerekce, kisi_id) VALUES ($1, $2, $3, false, NULL, $4)',
      [c.govde.teslim.id, x.e, x.op10, kisiler.get('operator')]);
    const alindi = await ozet(x, 'op10');
    assert.deepEqual([alindi.nereye?.id, alindi.nereyeTeslim?.id, alindi.nereyeTeslim?.durum], [x.kb, c.govde.teslim.id, 'alindi']);
    const hareketId = (await o().vt.tek<{ id: number }>('SELECT hareket_id::int AS id FROM stok_teslim WHERE id = $1', [c.govde.teslim.id]))!.id;
    const geri = await istek('yonetici', 'POST', `/stok/hareketler/${String(hareketId)}/geri-al`, { aciklama: null });
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    // Geri alma teslimi iptal eder; kapalı kalmış eski kayıt da (iptal yazılmadan önceki veri) hareketin geri alındığına bakar.
    await o().sahip.sorgu("UPDATE stok_teslim SET durum = 'teslim', alinan = 1.2 WHERE id = $1 AND hareket_id = $2", [c.govde.teslim.id, hareketId]);
    assert.equal((await o().vt.tek<{ durum: string }>('SELECT durum FROM stok_teslim WHERE id = $1', [c.govde.teslim.id]))!.durum, 'teslim', 'durum kapalı (teslim) kaldı');
    const sonra = await ozet(x, 'op10');
    assert.deepEqual([sonra.nereyeTeslim, sonra.nereye?.id], [null, x.ka], 'çıktı yeniden istasyonda');
  });

  test("Nereden isteği: açık istek 'istendi', teslim edilen 'alindi'; iptal edilen sayılmaz (Test 4)", async () => {
    const x = await emirKur();
    const id = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_malzeme_istegi (no, kaynak_kimligi, malzeme_id, miktar, istasyon_id, uretim_emri_id, kisi_id) VALUES ($1, $1, $2, 2, $3, $4, $5) RETURNING id",
      [`MI-ORN-${String(x.e)}`, x.hm, x.a, x.e, kisiler.get('operator')]))!.id;
    assert.deepEqual((await ozet(x, 'op10')).neredenIstek, { id, durum: 'istendi', kaynakIstasyonId: null });
    await o().sahip.sorgu("UPDATE stok_malzeme_istegi SET durum = 'teslim', karsilanan = 2, kapatan_kisi_id = $2 WHERE id = $1", [id, kisiler.get('depo')]);
    assert.equal((await ozet(x, 'op10')).neredenIstek?.durum, 'alindi');
    await o().sahip.sorgu("UPDATE stok_malzeme_istegi SET durum = 'iptal', karsilanan = NULL WHERE id = $1", [id]);
    assert.equal((await ozet(x, 'op10')).neredenIstek, null);
  });

  test('Nereden: sarf yokken istasyon ancak girdi orada serbestse; yalnız kalite bekleyen ya da red varsa yok (Test 5)', async () => {
    const x = await emirKur();
    assert.equal((await ozet(x, 'op20')).nereden, null, 'B istasyonunda parça yok');
    await bakiye(x, x.kb, 'karar_bekliyor', '2');
    await bakiye(x, x.kb, 'red', '1');
    assert.equal((await ozet(x, 'op20')).nereden, null, 'kalite bekleyen ve red parça Nereden olmaz');
    await bakiye(x, x.kb, 'serbest', '1');
    assert.equal((await ozet(x, 'op20')).nereden?.id, x.kb);
    // Yoldaki teslime ayrılan miktar serbest değildir: tamamı yoldaysa istasyon Nereden olmaz.
    await o().sahip.sorgu(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, statu_id, gonderen_kisi_id)
       VALUES ($1, $1, $2, 1, $3, $4, $5, $6)`, [`T-ORN-${String(x.e)}`, x.hm, x.kb, x.ka, x.s10, kisiler.get('operator')]);
    assert.equal((await ozet(x, 'op20')).nereden, null);
  });

  // 4298 (Risk n2): üretim emirleri bekleyen adımı dış kontrole çevirmeden önce istasyonunda parça olup olmadığını sorar.
  test('istasyonda parça: girdisi istasyonda serbest ya da istasyona istekle teslim alınmış adım parçalıdır; kalite bekleyen ve boş istasyon değil (4298 n2)', async () => {
    const sor = (x: Awaited<ReturnType<typeof emirKur>>) => o().vt.tx((db) => istasyondaParcaOlanAdimlar(db, [{ isEmriId: x.op20, uretimEmriId: x.e, istasyonId: x.b }]));
    const x = await emirKur();
    assert.deepEqual([...await sor(x)], [], 'OP 20 istasyonu boş');
    await bakiye(x, x.kb, 'karar_bekliyor', '2');
    assert.deepEqual([...await sor(x)], [], 'kalite bekleyen parça serbest değil');
    await bakiye(x, x.kb, 'serbest', '1');
    assert.deepEqual([...await sor(x)], [x.op20]);
    const y = await emirKur();
    await o().sahip.sorgu(
      "INSERT INTO stok_malzeme_istegi (no, kaynak_kimligi, malzeme_id, miktar, istasyon_id, uretim_emri_id, kisi_id) VALUES ($1, $1, $2, 2, $3, $4, $5)",
      [`MI-ORN-N2-${String(y.e)}`, y.hm, y.b, y.e, kisiler.get('operator')]);
    assert.deepEqual([...await sor(y)], [], 'açık istek parça değil');
    await o().sahip.sorgu("UPDATE stok_malzeme_istegi SET durum = 'teslim', karsilanan = 2, kapatan_kisi_id = $2 WHERE uretim_emri_id = $1", [y.e, kisiler.get('depo')]);
    assert.deepEqual([...await sor(y)], [y.op20], 'teslim alınmış istek');
  });

  // Test bakışı (4298 D2b): sarf kolu tek başına; girdi depodan doğrudan sarf edildi, istasyonda serbest ya da teslim alınmış istek yok.
  test('istasyonda parça: girdisi sarf edilmiş adım parçalıdır, sarf istasyondan olmasa da (4298 n2)', async () => {
    const girdi = await kart('hammadde');
    const x = await emirKur(girdi);
    const sor = () => o().vt.tx((db) => istasyondaParcaOlanAdimlar(db, [{ isEmriId: x.op20, uretimEmriId: x.e, istasyonId: x.b }]));
    assert.deepEqual([...await sor()], [], 'sarf yok');
    await o().sahip.sorgu(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('cikis', pg_current_xact_id(), $5) RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, malzeme_id, kaynak_konum_id, miktar, cikis_nedeni, uretim_emri_id, is_emri_id, kisi_id, onayli_eksi, eksi_onay_kaynagi)
               VALUES ('cikis', $1, $2, '1', 'uretime_sarf', $3, $4, $5, true, 'kisi') RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`,
      [girdi, await kabulKonumu(), x.e, x.op20, kisiler.get('depo')]);
    const oz = await ozet(x, 'op20');
    assert.deepEqual([oz.giren?.miktar != null, oz.nereden?.id === oz.istasyonKonumId, oz.neredenIstek], [true, false, null], 'yalnız sarf kolu');
    assert.deepEqual([...await sor()], [x.op20]);
  });

  test('Nereden yer listesi: istasyonda yalnız red varsa "Red (karantinada)", yalnız kalite bekleyen varsa "Kalite kararı bekliyor"; serbest varsa etkin (Test 6)', async () => {
    const yerler = async (x: Awaited<ReturnType<typeof emirKur>>) =>
      o().vt.tx((db) => adimNeredenYerleri(db, { isEmriId: x.op20, uretimEmriId: x.e, istasyonId: x.b }, { malzemeId: x.hm, statuId: x.s10 }));
    const istasyonda = async (x: Awaited<ReturnType<typeof emirKur>>) => {
      const y = (await yerler(x)).find((s) => s.konum.id === x.kb);
      return [y?.serbest ?? null, y?.pasif ?? null];
    };
    const x = await emirKur();
    await bakiye(x, x.kb, 'red', '2');
    assert.deepEqual(await istasyonda(x), [null, 'Red (karantinada)']);
    const y = await emirKur();
    await bakiye(y, y.kb, 'karar_bekliyor', '3');
    assert.deepEqual(await istasyonda(y), [null, 'Kalite kararı bekliyor']);
    await bakiye(y, y.kb, 'serbest', '1');
    const etkin = await istasyonda(y);
    assert.deepEqual([Number(etkin[0]), etkin[1]], [1, null]);
    assert.equal((await yerler(y))[0]?.konum.id, y.kb, 'adımın istasyonu önde');
  });
});
