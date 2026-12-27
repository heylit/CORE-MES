import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { cakisma } from '#cekirdek/hata.ts';
import type { BelgeKapisiGirdisi } from '#paylasilan/yururluk-kapisi.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { ncKutuphaneCevabi, prosesParcaCevabi, type NcProgramEkleGovdesi, type ProsesParcaCevabi } from '#paylasilan/sozlesme/proses.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { parcaninNcProgramKunyeleri, parcaninNcSurumleri, prosesEcoKapisiKaydet } from './disari.ts';
import { ncPanoSatirlari } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// 3800 dilim 1: NC/CAM program kaydı, takım listesi, aparat ve teknik resim revizyonu kapsamı. Yazma yalnız proses.nc-yaz ile.
describe('proses: NC/CAM programı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let parca = 0;
  let makine = 0;
  let takim = 0;
  let aparat = 0;
  let belgeId = 0;
  let operasyon = 0;
  let ham = 0;
  let tip = 0;
  const cerez: Record<string, string> = {};

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez[kim] ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function tamam<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<T> {
    const c = await istek<T>(kim, yontem, yol, govde);
    assert.equal(c.durum, 200, `${yontem} ${yol}: ${JSON.stringify(c.govde)}`);
    return c.govde;
  }
  async function giris(ad: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez[ad] = String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function kisi(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol!.id);
      for (const r of k.roller) if (r.id !== rol!.id) await rolAl(db, yoneticiId, id, r.id);
    });
    await giris(ad);
  }
  async function kart(kimlik: string, tur: string, sira: number): Promise<number> {
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-NC-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [kimlik, tur, sira, JSON.stringify({ id: kimlik, com: { ad: `ORN ${kimlik}` } }), yoneticiId],
    ))!.no;
  }
  async function revizyonYayinla(sira: number, antet: string, zaman: string): Promise<void> {
    const ozet = randomUUID().replaceAll('-', '').padEnd(64, '0');
    await o().sahip.sorgu('INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, $2, $3)', [ozet, 'pdf', yoneticiId]);
    const rev = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, "not", antet_rev, yukleyen_id) VALUES ($1, $2, $3, 'pdf', NULL, $4, $5) RETURNING id`,
      [belgeId, sira, ozet, antet, yoneticiId]))!.id;
    await o().sahip.sorgu('INSERT INTO belge_merkezi_onizleme (revizyon_id, kare, ozet, kisi_id) VALUES ($1, 0, $2, $3)', [rev, ozet, yoneticiId]);
    await o().sahip.sorgu("UPDATE belge_merkezi_revizyon SET durum = 'eski' WHERE belge_id = $1 AND durum = 'yayinda'", [belgeId]);
    await o().sahip.sorgu("UPDATE belge_merkezi_revizyon SET durum = 'yayinda', yayinlayan_id = $2, yayinlandi = $3::timestamptz WHERE id = $1", [rev, yoneticiId, zaman]);
  }
  const oku = async (kim: string, rev?: string): Promise<ProsesParcaCevabi> =>
    prosesParcaCevabi.parse(await tamam(kim, 'GET', `/proses/parca?malzemeNo=${String(parca)}${rev === undefined ? '' : `&rev=${rev}`}`));
  let kimlikSirasi = 4100;
  const program = (ek: Partial<NcProgramEkleGovdesi> = {}): NcProgramEkleGovdesi => ({
    programKimligi: `O${String(kimlikSirasi++)}`, onRota: null,
    malzemeNo: parca, operasyonId: operasyon, revizyonKodu: null, ad: 'ORN1042_OP10.H', kontrol: 'heidenhain', makineId: makine, camYazilimi: 'ORN-CAM',
    camDosyasi: 'ORN-1042.cam', sifirNoktasi: 'Preset 1 üst yüzey', cevrimSuresiDk: 14.2, durum: 'dogrulandi', aciklama: null,
    takimlar: [{ tNo: '4', malzemeId: takim, tutucu: 'ORN-TUT-SK40', cikintiMm: 32, islem: 'Finiş' }],
    aparatlar: [{ malzemeId: aparat, aciklama: 'Dişli çene' }],
    ...ek,
  });

  // OP numarası her revizyonda sıradan verilir; adımın girdideki numarası kaynak revizyondaki numarasıdır (yeni adımda null).
  const adim = (opNo: number | null, ad: string, giren = false) => ({
    opNo, operasyonTipiId: tip, ad, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: 30, birimSureDk: 2, bagimlilik: 'bekleyen', devirAdedi: null, terminGun: null,
    firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true, adaylar: [], bilesenler: giren ? [{ malzemeId: ham, miktar: 1, fireYuzde: 0 }] : [], yanUrunler: [],
  });
  async function rotaYururluge(malzemeNo: number, revizyonId: number | null, adimlar: ReturnType<typeof adim>[]): Promise<number> {
    const t = await tamam<{ id: number; surum?: number }>('yonetici', 'POST', `/rota/urunler/${String(malzemeNo)}/taslak-ac`, { kaynak: revizyonId === null ? { tur: 'bos' } : { tur: 'revizyon', revizyonId } });
    let k = await tamam<{ surum: number }>('yonetici', 'POST', `/rota/revizyonlar/${String(t.id)}/kaydet`, { surum: t.surum ?? 1, aciklama: null, adimlar });
    k = await tamam('yonetici', 'POST', `/rota/revizyonlar/${String(t.id)}/onaya-gonder`, { surum: k.surum });
    await tamam('yonetici', 'POST', `/rota/revizyonlar/${String(t.id)}/onayla`, { surum: k.surum, yururlugeAl: true });
    return t.id;
  }

  before(async () => {
    ortam = await testVeritabaniKur('proses_nc');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await kisi('mudur', 'uretim_muduru');
    await kisi('proses', 'proses_muhendisi');
    await kisi('plan', 'planlama_muduru');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-NC-', 0) ON CONFLICT (onek) DO NOTHING");
    parca = await kart('nc-parca', 'mamul', 1);
    takim = await kart('nc-takim', 'sarf', 2);
    aparat = await kart('nc-aparat', 'demirbas', 3);
    tip = (await tamam<{ operasyonTipleri: { id: number }[] }>('yonetici', 'GET', '/rota/secenekler')).operasyonTipleri[0]!.id;
    const merkez = await tamam<{ id: number }>('yonetici', 'POST', '/is-merkezleri', { kod: 'NC-IM', ad: 'Deneme merkez', aciklama: null });
    const istasyon = (await tamam<{ id: number }>('yonetici', 'POST', '/istasyonlar', { kod: 'NC-I', ad: 'Deneme istasyon', isMerkeziId: merkez.id })).id;
    makine = (await tamam<{ id: number }>('yonetici', 'POST', '/makineler', { kod: 'ORN-5X-01', ad: 'Deneme 5 eksen', istasyonId: istasyon })).id;
    ham = await kart('nc-ham', 'hammadde', 5);
    await rotaYururluge(parca, null, [adim(null, 'Freze', true)]);
    operasyon = (await oku('yonetici')).operasyonlar[0]!.operasyonId!;
    belgeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN-RES-1042', 'teknik-resim', $1) RETURNING id", [yoneticiId]))!.id;
    await ortam.sahip.sorgu("INSERT INTO belge_merkezi_bag (belge_id, hedef_modul, hedef_id, ekleyen_id) VALUES ($1, 'malzemeler', $2, $3)", [belgeId, parca, yoneticiId]);
    await revizyonYayinla(1, 'B', '2026-10-02T08:00:00Z');
    await revizyonYayinla(2, 'C', '2026-11-20T08:00:00Z');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('yetki (3923 a): proses mühendisi yazar ama onaylı yazamaz (400) ve onaylayamaz (403); üretim müdürü onaylar, onaylayan okunur; halkalar', async () => {
    const red = await istek('proses', 'POST', '/proses/nc-programlari/ekle', program({ durum: 'onayli' }));
    assert.equal(red.durum, 400, `onay ayrı adımdır: ${JSON.stringify(red.govde)}`);
    const bos = await oku('proses');
    assert.deepEqual([bos.revizyonlar.map((r) => [r.kod, r.durum]), bos.seciliRevizyon, bos.ncProgramlari], [[['C', 'yayinda'], ['B', 'eski']], 'C', []]);
    assert.equal(bos.halkalar.find((h) => h.anahtar === 'nc')?.durum, 'yok');

    const e = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/nc-programlari/ekle', program());
    assert.equal((await oku('proses')).halkalar.find((h) => h.anahtar === 'nc')?.durum, 'eksik', 'onaysız program');
    const onayla = `/proses/nc-programlari/${String(e.id)}/onayla`;
    assert.equal((await istek('proses', 'POST', onayla, { surum: e.surum })).durum, 403);
    assert.equal((await istek('mudur', 'POST', onayla, { surum: e.surum + 1 })).durum, 409, 'eski sürüm');
    assert.equal((await tamam<{ surum: number }>('mudur', 'POST', onayla, { surum: e.surum })).surum, e.surum + 1);
    assert.equal((await istek('mudur', 'POST', onayla, { surum: e.surum + 1 })).durum, 400, 'onaylı program yeniden onaylanmaz');
    const d = await oku('proses');
    assert.equal(d.ncProgramlari.length, 1);
    const p = d.ncProgramlari[0]!;
    assert.deepEqual([p.id, p.revizyonKodu, p.makine?.kod, p.cevrimSuresiDk, p.genelYerine], [e.id, null, 'ORN-5X-01', '14.20', false]);
    assert.deepEqual(p.takimlar.map((t) => [t.tNo, t.kart.id, t.cikintiMm]), [['T4', takim, '32.00']]);
    assert.deepEqual(p.aparatlar.map((a) => [a.kart.id, a.aciklama]), [[aparat, 'Dişli çene']]);
    assert.deepEqual([p.durum, p.onaylayan, p.onay !== null], ['onayli', 'Deneme mudur', true]);
    const k = ncKutuphaneCevabi.parse(await tamam('proses', 'GET', '/proses/nc-programlari')).programlar;
    assert.deepEqual(k.map((x) => [x.id, x.malzeme?.no, x.malzeme?.kod, x.opNo, x.makine?.kod, x.durum, x.onaylayan]),
      [[e.id, parca, 'ORN-NC-00001', 10, 'ORN-5X-01', 'onayli', 'Deneme mudur']]);
    assert.equal((await istek('yok', 'GET', '/proses/nc-programlari')).durum, 401);
    assert.deepEqual(Object.fromEntries(d.halkalar.filter((h) => ['nc', 'takim', 'baglama'].includes(h.anahtar)).map((h) => [h.anahtar, h.durum])),
      { nc: 'tamam', takim: 'tamam', baglama: 'tamam' });
  });

  test('revizyon kapsamı: Rev B özel programı Rev B\'de genelin yerine geçer, Rev C\'de görünmez; bilinmeyen revizyon 400', async () => {
    const yanlis = await istek('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ revizyonKodu: 'Z' }));
    assert.equal(yanlis.durum, 400, JSON.stringify(yanlis.govde));
    await tamam('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ revizyonKodu: 'b', ad: '1042B_OP10.H', durum: 'taslak', takimlar: [], aparatlar: [] }));
    const b = await oku('yonetici', 'B');
    assert.deepEqual(b.ncProgramlari.map((p) => [p.ad, p.revizyonKodu]), [['1042B_OP10.H', 'B']], 'kod parçanın revizyon yazımıyla kaydedilir');
    assert.deepEqual(Object.fromEntries(b.halkalar.filter((h) => ['nc', 'takim', 'baglama'].includes(h.anahtar)).map((h) => [h.anahtar, h.durum])),
      { nc: 'eksik', takim: 'eksik', baglama: 'eksik' });
    const c = await oku('yonetici', 'C');
    assert.deepEqual(c.ncProgramlari.map((p) => [p.ad, p.genelYerine]), [['ORN1042_OP10.H', true]]);
  });

  test('kaydetme sürümle: eski sürüm 409; takım listesi yeniden yazılır; eski yapılan program halkayı boşaltır', async () => {
    const { id, surum } = (await oku('yonetici', 'C')).ncProgramlari[0]!;
    const g = { ...program({ takimlar: [{ tNo: 'T1', malzemeId: takim, tutucu: null, cikintiMm: null, islem: 'Kaba' }, { tNo: 'T7', malzemeId: takim, tutucu: null, cikintiMm: 40, islem: null }] }) };
    const { malzemeNo: _m, operasyonId: _o, ...govde } = g;
    // Onaylı program kaydedilince onay düşer (3923-5): istenen "onaylı" doğrulandıya iner, onaylayan silinir.
    const k = await tamam<{ surum: number }>('mudur', 'POST', `/proses/nc-programlari/${String(id)}/kaydet`, { ...govde, durum: 'onayli', surum });
    assert.equal(k.surum, surum + 1);
    const dustu = (await oku('yonetici', 'C')).ncProgramlari[0]!;
    assert.deepEqual([dustu.durum, dustu.onaylayan, dustu.onay], ['dogrulandi', null, null]);
    const eski = await istek('mudur', 'POST', `/proses/nc-programlari/${String(id)}/kaydet`, { ...govde, surum });
    assert.equal(eski.durum, 409, JSON.stringify(eski.govde));
    assert.deepEqual((await oku('yonetici', 'C')).ncProgramlari[0]!.takimlar.map((t) => t.tNo), ['T1', 'T7']);
    await tamam('mudur', 'POST', `/proses/nc-programlari/${String(id)}/kaydet`, { ...govde, durum: 'eski', surum: k.surum });
    const c = await oku('yonetici', 'C');
    assert.deepEqual([c.ncProgramlari.map((p) => p.durum), c.halkalar.find((h) => h.anahtar === 'nc')?.durum], [['eski'], 'yok']);
  });

  test('kurallar veritabanında: aynı ad 409, aynı T no 409, olmayan operasyon 400, aparat demirbaş değilse 400', async () => {
    await tamam('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ ad: 'ORN-AYNI.H' }));
    const ayni = await istek('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ ad: 'orn-ayni.h' }));
    assert.equal(ayni.durum, 409, JSON.stringify(ayni.govde));
    await tamam('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ ad: 'ORN-ŞAFT-ÜST.H' }));
    const turkce = await istek('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ ad: 'orn-şaft-üst.h' }));
    assert.equal(turkce.durum, 409, JSON.stringify(turkce.govde));
    const noktasiz = await istek('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ ad: 'orn-aynı.h' }));
    assert.equal(noktasiz.durum, 409, JSON.stringify(noktasiz.govde));
    const t = await istek('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ ad: 'ORN-T.H', takimlar: [
      { tNo: 'T1', malzemeId: takim, tutucu: null, cikintiMm: null, islem: null }, { tNo: '1', malzemeId: takim, tutucu: null, cikintiMm: null, islem: null }] }));
    assert.equal(t.durum, 409, JSON.stringify(t.govde));
    const op = await istek('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ ad: 'ORN-OP.H', operasyonId: 990 }));
    assert.equal(op.durum, 400, JSON.stringify(op.govde));
    const ap = await istek('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ ad: 'ORN-AP.H', aparatlar: [{ malzemeId: takim, aciklama: null }] }));
    assert.equal(ap.durum, 400, JSON.stringify(ap.govde));
    const yok = await istek('yonetici', 'POST', '/proses/nc-programlari/999999/kaydet', { ...program(), surum: 1 });
    assert.equal(yok.durum, 404, JSON.stringify(yok.govde));
    const mamul = await istek('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ ad: 'ORN-MAMUL.H', takimlar: [{ tNo: 'T2', malzemeId: parca, tutucu: null, cikintiMm: null, islem: null }] }));
    assert.equal(mamul.durum, 400, `mamul kartı takım olamaz: ${JSON.stringify(mamul.govde)}`);
    const tezgah = await istek('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ ad: 'ORN-TZ.H', makineId: 999999 }));
    assert.equal(tezgah.durum, 400, JSON.stringify(tezgah.govde));
    const parcaYok = await istek('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ ad: 'ORN-PY.H', malzemeNo: 999999 }));
    assert.equal(parcaYok.durum, 404, JSON.stringify(parcaYok.govde));
  });

  test('eski programı canlandırma: aynı adlı geçerli program varsa 409', async () => {
    const e = await tamam<{ id: number }>('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ ad: 'ORN-CAN.H', durum: 'eski' }));
    await tamam('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ ad: 'ORN-CAN.H' }));
    const { malzemeNo: _m, operasyonId: _o, ...govde } = program({ ad: 'ORN-CAN.H', durum: 'taslak' });
    const can = await istek('yonetici', 'POST', `/proses/nc-programlari/${String(e.id)}/kaydet`, { ...govde, surum: 1 });
    assert.equal(can.durum, 409, JSON.stringify(can.govde));
  });

  test('teknik resimden kalkan revizyonun programı revizyonu değişmeden kaydedilir ve eski yapılır; başka revizyona taşınamaz', async () => {
    const { id } = await tamam<{ id: number }>('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ revizyonKodu: 'B', ad: 'ORN-KALKAN.H' }));
    await o().sahip.sorgu("UPDATE belge_merkezi_revizyon SET antet_rev = 'B1' WHERE belge_id = $1 AND antet_rev = 'B'", [belgeId]);
    const kalan = (await oku('proses')).revizyonlar.map((r) => r.kod);
    assert.ok(kalan.includes('B'), `programı olan revizyon listede kalır: ${kalan.join(', ')}`);
    const { malzemeNo: _m, operasyonId: _o, ...govde } = program({ revizyonKodu: 'B', ad: 'ORN-KALKAN.H', durum: 'eski' });
    await tamam('yonetici', 'POST', `/proses/nc-programlari/${String(id)}/kaydet`, { ...govde, surum: 1 });
    const tasi = await istek('yonetici', 'POST', `/proses/nc-programlari/${String(id)}/kaydet`, { ...govde, revizyonKodu: 'Z', surum: 2 });
    assert.equal(tasi.durum, 400, JSON.stringify(tasi.govde));
  });

  test('3998-3 onaylanan sürüm donar: ECO kapısı onaydan önce sorulur (false 400, fırlatırsa iletisi), her onay değişmez kayıt; düzenlenip yeniden onaylanınca ikinci kayıt', async () => {
    const e = await tamam<{ id: number; surum: number }>('yonetici', 'POST', '/proses/nc-programlari/ekle', program({ ad: 'ORN1042_OP10_ECO.H' }));
    const onayla = `/proses/nc-programlari/${String(e.id)}/onayla`;
    const sorulan: BelgeKapisiGirdisi[] = [];
    let geri = prosesEcoKapisiKaydet(async (_db, g) => { sorulan.push(g); throw cakisma('ORN durduran kapı'); });
    try {
      assert.equal((await istek('mudur', 'POST', onayla, { surum: e.surum })).durum, 409, 'kapı kapalıyken onay yok');
    } finally { geri(); }
    geri = prosesEcoKapisiKaydet(async () => { throw new Error('ORN kapı iletisi'); });
    try {
      assert.equal((await istek('mudur', 'POST', onayla, { surum: e.surum })).durum, 500, 'kapının hatası işlemi düşürür');
    } finally { geri(); }
    assert.deepEqual(sorulan.map((g) => [g.tur, g.malzemeId, g.revizyonId, g.surum, g.eskiEtiket, g.etiket]), [['nc-programi', parca, e.id, e.surum + 1, null, `ORN1042_OP10_ECO.H sürüm ${String(e.surum + 1)}`]]);
    const kayitlar = () => o().vt.tx(async (db) => (await parcaninNcSurumleri(db, parca)).filter((x) => x.programId === e.id));
    assert.deepEqual(await kayitlar(), [], 'reddedilen onay kayıt bırakmaz');

    geri = prosesEcoKapisiKaydet(async (_db, g) => { sorulan.push(g); });
    try {
      const s1 = (await tamam<{ surum: number }>('mudur', 'POST', onayla, { surum: e.surum })).surum;
      const s2 = (await tamam<{ surum: number }>('yonetici', 'POST', `/proses/nc-programlari/${String(e.id)}/kaydet`,
        { ...program({ ad: 'ORN1042_OP10_ECO.H', takimlar: [] }), surum: s1 })).surum;
      const s3 = (await tamam<{ surum: number }>('mudur', 'POST', onayla, { surum: s2 })).surum;
      assert.deepEqual(sorulan.slice(1).map((g) => [g.surum, g.eskiEtiket]), [[s1, null], [s3, `ORN1042_OP10_ECO.H sürüm ${String(s1)}`]]);
      const k = await kayitlar();
      assert.deepEqual(k.map((x) => [x.surum, x.ad, x.takimSayisi, x.onay !== null]), [[s3, 'ORN1042_OP10_ECO.H', 0, true], [s1, 'ORN1042_OP10_ECO.H', 1, true]], 'yeni önce');
    } finally { geri(); }
    await assert.rejects(o().vt.tx((db) => db.sorgu('UPDATE proses_nc_programi_surumu SET ad = ad')), 'sürüm kaydı değişmez');
    await assert.rejects(o().vt.tx((db) => db.sorgu('DELETE FROM proses_nc_programi_surumu')), 'sürüm kaydı silinmez');
  });

  // 4996: rota yeniden dizilince OP numaraları baştan verilir; program numaranın değil operasyonun programıdır.
  const dosya = async (no: number) => tamam<ProsesParcaCevabi>('proses', 'GET', `/proses/parca?malzemeNo=${String(no)}`);
  const kutuphane = async (id: number) => ncKutuphaneCevabi.parse(await tamam('proses', 'GET', '/proses/nc-programlari')).programlar.find((x) => x.id === id)!;
  const kunye = async (no: number) => (await o().vt.tx((db) => parcaninNcProgramKunyeleri(db, no))).map((x) => [x.ad, x.opNo, x.durum]);
  const onayla = (id: number, surum: number) => istek<{ surum: number; mesaj?: string }>('mudur', 'POST', `/proses/nc-programlari/${String(id)}/onayla`, { surum });

  test('NO-1 rota yeniden dizilince onaylı program kendi operasyonunda kalır; operasyon rotadan kalkınca hiçbir operasyonda görünmez, geri gelince yerine döner (4996)', async () => {
    const p2 = await kart('nc-parca-dizilen', 'mamul', 4);
    const ilk = await rotaYururluge(p2, null, [adim(null, 'ORN kaba', true), adim(null, 'ORN ince')]);
    const kaba = (await dosya(p2)).operasyonlar[0]!;
    const e = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/nc-programlari/ekle', program({ malzemeNo: p2, operasyonId: kaba.operasyonId, ad: 'ORN-KABA.H' }));
    assert.equal((await onayla(e.id, e.surum)).durum, 200);
    await rotaYururluge(p2, ilk, [adim(20, 'ORN ince', true), adim(10, 'ORN kaba')]);
    const d = await dosya(p2);
    assert.deepEqual(d.operasyonlar.map((x) => [x.opNo, x.ad]), [[10, 'ORN ince'], [20, 'ORN kaba']]);
    assert.deepEqual(d.ncProgramlari.map((x) => [x.operasyonId, x.opNo, x.operasyonDurumu, x.durum]), [[kaba.operasyonId, 20, 'rotada', 'onayli']]);
    assert.deepEqual([(await kutuphane(e.id)).opNo, await kunye(p2)], [20, [['ORN-KABA.H', 20, 'onayli']]]);
    // Aynı adla eski numaranın yeni operasyonuna program eklenebilir: ad tekilliği operasyona bakar.
    const ince = await tamam<{ id: number }>('proses', 'POST', '/proses/nc-programlari/ekle', program({ malzemeNo: p2, operasyonId: d.operasyonlar[0]!.operasyonId, ad: 'ORN-KABA.H' }));
    assert.equal((await istek('proses', 'POST', '/proses/nc-programlari/ekle', program({ malzemeNo: p2, operasyonId: kaba.operasyonId, ad: 'orn-kaba.h' }))).durum, 409);

    const kabasiz = await rotaYururluge(p2, ilk, [adim(20, 'ORN ince', true)]);
    const k = (await dosya(p2)).ncProgramlari.find((x) => x.id === e.id)!;
    assert.deepEqual([k.operasyonDurumu, k.kalkanAdi, k.durum], ['kalkan', 'ORN kaba', 'onayli']);
    assert.deepEqual((await kunye(p2)).map((x) => x[1]).sort(), [10, null]);
    assert.ok(kabasiz > 0 && ince.id > 0);
    await rotaYururluge(p2, ilk, [adim(10, 'ORN kaba', true), adim(20, 'ORN ince')]);
    const don = (await dosya(p2)).ncProgramlari.find((x) => x.id === e.id)!;
    assert.deepEqual([don.opNo, don.operasyonDurumu, don.kalkanAdi, don.surum], [10, 'rotada', null, e.surum + 1]);
  });

  test('NO-2 operasyonu belirsiz program: onayı sayılmaz ve verilmez; bağlanınca onay düşer, yeniden onayla kayıt yeni operasyonu dondurur, eski onay kaydı değişmez (4996)', async () => {
    const p3 = await kart('nc-parca-belirsiz', 'mamul', 6);
    const ilk = await rotaYururluge(p3, null, [adim(null, 'ORN kaba', true), adim(null, 'ORN ince')]);
    const [kaba, ince] = (await dosya(p3)).operasyonlar as unknown as [{ operasyonId: number }, { operasyonId: number }];
    const ekle = async (ek: Partial<NcProgramEkleGovdesi>) => tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/nc-programlari/ekle', program({ malzemeNo: p3, ...ek }));
    const e = await ekle({ operasyonId: kaba.operasyonId, ad: 'ORN-ESKI.H' });
    const surum = (await onayla(e.id, e.surum)).govde.surum;
    const halka = async () => (await dosya(p3)).halkalar.find((h) => h.anahtar === 'nc');
    assert.equal((await halka())?.durum, 'tamam');
    await o().sahip.sorgu('UPDATE proses_nc_programi SET operasyon_id = NULL WHERE id = $1', [e.id]);

    const b = (await dosya(p3)).ncProgramlari[0]!;
    assert.deepEqual([b.operasyonId, b.opNo, b.operasyonDurumu, b.durum], [null, 10, 'belirsiz', 'onayli']);
    assert.deepEqual([(await halka())?.durum, (await kutuphane(e.id)).operasyonDurumu, await kunye(p3)], ['eksik', 'belirsiz', [['ORN-ESKI.H', null, 'dogrulandi']]]);
    assert.equal((await o().vt.tx((db) => ncPanoSatirlari(db))).find((x) => x.malzemeId === p3)?.onaysiz, 1);

    const yol = `/proses/nc-programlari/${String(e.id)}/operasyon`;
    // Belirsiz program düzenlenince numarasını yitirmez, tahminle operasyona da bağlanmaz.
    const { malzemeNo: _m, operasyonId: _i, ...govde } = program({ ad: 'ORN-BELIRSIZ.H' });
    const g = await ekle({ operasyonId: kaba.operasyonId, ad: 'ORN-BELIRSIZ.H' });
    await o().sahip.sorgu('UPDATE proses_nc_programi SET operasyon_id = NULL WHERE id = $1', [g.id]);
    await tamam('proses', 'POST', `/proses/nc-programlari/${String(g.id)}/kaydet`, { ...govde, surum: g.surum });
    const duran = (await dosya(p3)).ncProgramlari.find((x) => x.id === g.id)!;
    assert.deepEqual([duran.operasyonId, duran.opNo, duran.operasyonDurumu], [null, 10, 'belirsiz']);
    await o().sahip.sorgu("UPDATE proses_nc_programi SET durum = 'eski' WHERE id = $1", [g.id]);
    assert.equal((await istek('proses', 'POST', `/proses/nc-programlari/${String(g.id)}/operasyon`, { surum: g.surum + 1, operasyonId: ince.operasyonId })).durum, 400, 'eski program bağlanmaz');

    assert.equal((await istek('plan', 'POST', yol, { surum, operasyonId: ince.operasyonId })).durum, 403);
    assert.equal((await istek('yok', 'POST', yol, { surum, operasyonId: ince.operasyonId })).durum, 401);
    assert.equal((await istek('proses', 'POST', yol, { surum: surum - 1, operasyonId: ince.operasyonId })).durum, 409);
    assert.equal((await istek('proses', 'POST', yol, { surum, operasyonId: operasyon })).durum, 400, 'başka parçanın operasyonu');
    const s2 = (await tamam<{ surum: number }>('proses', 'POST', yol, { surum, operasyonId: ince.operasyonId })).surum;
    const y = (await dosya(p3)).ncProgramlari.find((x) => x.id === e.id)!;
    assert.deepEqual([y.operasyonId, y.opNo, y.durum, y.onaylayan, y.onay, y.surum], [ince.operasyonId, 20, 'dogrulandi', null, null, surum + 1]);
    assert.equal((await istek('proses', 'POST', yol, { surum: s2, operasyonId: kaba.operasyonId })).durum, 400, 'rotada duran program taşınmaz');
    assert.equal((await onayla(e.id, s2)).durum, 200);
    const kayitlar = (await o().vt.tx((db) => parcaninNcSurumleri(db, p3))).map((x) => [x.surum, x.operasyonId, x.opNo]);
    assert.deepEqual(kayitlar.sort((x, z) => Number(x[0]) - Number(z[0])), [[surum, kaba.operasyonId, 10], [s2 + 1, ince.operasyonId, 20]]);

    // Doğrulanmış ama belirsiz ya da rotadan kalkmış program onaylanmaz; ad çakışan bağ 409; operasyonsuz program da bağlanır.
    const f = await ekle({ operasyonId: kaba.operasyonId, ad: 'ORN-ESKI.H' });
    await o().sahip.sorgu('UPDATE proses_nc_programi SET operasyon_id = NULL WHERE id = $1', [f.id]);
    const red = await onayla(f.id, f.surum);
    assert.deepEqual([red.durum, /operasyonu belirsiz/.test(String(red.govde.mesaj))], [400, true]);
    assert.equal((await istek('proses', 'POST', `/proses/nc-programlari/${String(f.id)}/operasyon`, { surum: f.surum, operasyonId: ince.operasyonId })).durum, 409, 'aynı operasyonda aynı ad');
    const bos = await ekle({ operasyonId: null, ad: 'ORN-SERBEST.H' });
    await tamam('proses', 'POST', `/proses/nc-programlari/${String(bos.id)}/operasyon`, { surum: bos.surum, operasyonId: ince.operasyonId });
    await rotaYururluge(p3, ilk, [adim(10, 'ORN kaba', true)]);
    assert.equal((await onayla(bos.id, bos.surum + 1)).durum, 400, 'rotadan kalkan operasyonun programı onaylanmaz');
    const { operasyonId: _o, ...eskiSayfa } = program({ malzemeNo: p3, ad: 'ORN-ESKI-SAYFA.H' });
    assert.equal((await istek('proses', 'POST', '/proses/nc-programlari/ekle', { ...eskiSayfa, opNo: 10 })).durum, 400, 'numara gönderen eski sayfa');
  });

  test('NO-4 araya giren operasyon ekranda 20, defterde 30 iken program eklenir, okunur, kaydedilir ve onaylanır; ekranda hep 20 (4996)', async () => {
    const p4 = await kart('nc-parca-araya', 'mamul', 7);
    const ilk = await rotaYururluge(p4, null, [adim(null, 'ORN kaba', true), adim(null, 'ORN ince')]);
    await rotaYururluge(p4, ilk, [adim(10, 'ORN kaba', true), adim(null, 'ORN araya'), adim(20, 'ORN ince')]);
    const araya = (await dosya(p4)).operasyonlar[1]!;
    assert.deepEqual([araya.opNo, araya.ad], [20, 'ORN araya']);
    const gir = program({ malzemeNo: p4, operasyonId: araya.operasyonId, ad: 'ORN-ARAYA.H' });
    const e = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/nc-programlari/ekle', gir);
    const oku4 = async () => { const x = (await dosya(p4)).ncProgramlari[0]!; return [x.operasyonId, x.opNo, (await kutuphane(e.id)).opNo, x.durum]; };
    assert.deepEqual(await oku4(), [araya.operasyonId, 20, 20, 'dogrulandi']);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT op_no AS n FROM proses_nc_programi WHERE id = $1', [e.id]))?.n, 30, 'sütunda defterin değişmez numarası');
    const { malzemeNo: _m, operasyonId: _o, ...govde } = gir;
    const k = await tamam<{ surum: number }>('proses', 'POST', `/proses/nc-programlari/${String(e.id)}/kaydet`, { ...govde, surum: e.surum });
    assert.deepEqual(await oku4(), [araya.operasyonId, 20, 20, 'dogrulandi']);
    assert.equal((await onayla(e.id, k.surum)).durum, 200);
    assert.deepEqual([await oku4(), await kunye(p4)], [[araya.operasyonId, 20, 20, 'onayli'], [['ORN-ARAYA.H', 20, 'onayli']]]);
  });

  test('NO-5 ön rotanın "yeni NC" sayımı onaylı programı bugünkü numarasıyla bulur; belirsiz ve rotadan kalkmış program sayılmaz (4996)', async () => {
    const p5 = await kart('nc-parca-on-rota', 'mamul', 8);
    const ilk = await rotaYururluge(p5, null, [adim(null, 'ORN kaba', true), adim(null, 'ORN ince')]);
    const kaba = (await dosya(p5)).operasyonlar[0]!;
    const satir = (opNo: number) => ({
      opNo, sinif: 'torna', operasyonTipiId: null, tanim: null, disIslem: null, disTur: null, standart: null, istasyonId: null, makineIdleri: [], aparat: null, takim: null, takimNotu: null,
      olcumAleti: null, ayarDk: null, birimDk: null, onerilenAyarDk: null, onerilenBirimDk: null,
    });
    const onRota = await tamam<{ id: number }>('proses', 'POST', '/proses/on-rotalar/ekle', {
      tanim: 'ORN dizilen', malzemeNo: p5, hamMalzeme: null, hamOlcu: null, sartnameNotu: null, ustId: null, balonNo: null, miktar: null, teminTipi: 'uretim', sertifikalar: [], notlar: null,
      operasyonlar: [satir(10), satir(20)],
    });
    const onayli = async () => (await tamam<{ onRota: { operasyonlar: { opNo: number; onayliNc: boolean | null }[] } }>('proses', 'GET', `/proses/on-rotalar/${String(onRota.id)}`))
      .onRota.operasyonlar.map((x) => [x.opNo, x.onayliNc]);
    const e = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/nc-programlari/ekle', program({ malzemeNo: p5, operasyonId: kaba.operasyonId, ad: 'ORN-ONROTA.H' }));
    assert.deepEqual(await onayli(), [[10, false], [20, false]]);
    assert.equal((await onayla(e.id, e.surum)).durum, 200);
    assert.deepEqual(await onayli(), [[10, true], [20, false]]);
    await rotaYururluge(p5, ilk, [adim(20, 'ORN ince', true), adim(10, 'ORN kaba')]);
    assert.deepEqual(await onayli(), [[10, false], [20, true]], 'numara bugünkü rotadan');
    await rotaYururluge(p5, ilk, [adim(20, 'ORN ince', true)]);
    assert.deepEqual(await onayli(), [[10, false], [20, false]], 'kalkan operasyon sayılmaz');
    await rotaYururluge(p5, ilk, [adim(10, 'ORN kaba', true), adim(20, 'ORN ince')]);
    assert.deepEqual(await onayli(), [[10, true], [20, false]]);
    await o().sahip.sorgu('UPDATE proses_nc_programi SET operasyon_id = NULL WHERE id = $1', [e.id]);
    assert.deepEqual(await onayli(), [[10, false], [20, false]], 'belirsiz program sayılmaz');
  });

  test('NO-6 bağlanan taslak taslak kalır; rotadan kalkmış operasyona program bağlanmaz (4996)', async () => {
    const p6 = await kart('nc-parca-taslak', 'mamul', 9);
    const ilk = await rotaYururluge(p6, null, [adim(null, 'ORN kaba', true), adim(null, 'ORN ince')]);
    const [kaba, ince] = (await dosya(p6)).operasyonlar;
    await rotaYururluge(p6, ilk, [adim(10, 'ORN kaba', true)]);
    const e = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/nc-programlari/ekle', program({ malzemeNo: p6, operasyonId: null, ad: 'ORN-TASLAK.H', durum: 'taslak' }));
    const yol = `/proses/nc-programlari/${String(e.id)}/operasyon`;
    assert.equal((await istek('proses', 'POST', yol, { surum: e.surum, operasyonId: ince!.operasyonId })).durum, 400, 'yürürlükteki rotada yok');
    await tamam('proses', 'POST', yol, { surum: e.surum, operasyonId: kaba!.operasyonId });
    assert.deepEqual((await dosya(p6)).ncProgramlari.map((x) => [x.operasyonId, x.durum]), [[kaba!.operasyonId, 'taslak']]);
  });
});
