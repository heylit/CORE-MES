import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { istekBoyutlari } from '#cekirdek/istek-olcumu.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { emirDuzenleGovdesi, isEmriDuzenleGovdesi, type AdimliEmirAyrintisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { isEmirleriDegistiDinle, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import {
  BASLANGIC_TESLIMDEN_SONRA, DUZENLE_BEKLEYENDE, EMIR_TESLIM_BAGLI, KILIT_DIS_KONTROL, KILIT_FASON_KAYNAK, KILIT_FASON_TUR, KILIT_IS_BASLADI, KILIT_IS_BITTI,
  KILIT_IS_IPTAL, KILIT_KAPANDI, KILIT_ONCELIK, KILIT_SMARTES, KILIT_TESLIM, ONCELIK_BASLAMIS, TUR_DEGISMEZ, emirDuzenlemeIhlali, emirKilitleri,
  isEmriDuzenlemeIhlali, isEmriKilitleri,
} from './kurallar.ts';
import { smartesYazariyla } from './smartes-kaynagi.ts';
import { bekleyenIsEmriIceriginiYaz } from './sorgular.ts';
import { oturumlariTazele } from '../../test-ortak.ts';

// 4549 D4: başlamamış iş emrinin adı, türü ve süreleri; emrin başlangıç, teslim ve açıklaması. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string; alan?: string }

describe('4549 D4 düzenleme kuralları (saf)', () => {
  const i = { durum: 'bekliyor' as const, tur: 'rota' as const, kontrolDisi: false, ekAciklama: null, operasyonTipiId: 1, fasonFirmaId: null, fasonFirmasiz: false };
  test('iş emri: yalnız bekleyende; tür kontrol, fason, rework ve tamir adımında ve kontrol türüne geçişte değişmez', () => {
    assert.equal(isEmriDuzenlemeIhlali(i, 2, [9]), null);
    assert.equal(isEmriDuzenlemeIhlali(i, undefined, [9]), null);
    assert.equal(isEmriDuzenlemeIhlali({ ...i, durum: 'calisiyor' }, undefined, [9]), DUZENLE_BEKLEYENDE);
    assert.equal(isEmriDuzenlemeIhlali({ ...i, durum: 'tamam' }, undefined, [9]), DUZENLE_BEKLEYENDE);
    assert.equal(isEmriDuzenlemeIhlali(i, 9, [9]), TUR_DEGISMEZ, 'kontrol türüne geçiş');
    assert.equal(isEmriDuzenlemeIhlali({ ...i, kontrolDisi: true }, 2, [9]), TUR_DEGISMEZ, 'dış kontrol adımı');
    assert.equal(isEmriDuzenlemeIhlali({ ...i, fasonFirmaId: 4 }, 2, [9]), TUR_DEGISMEZ, 'fason');
    assert.equal(isEmriDuzenlemeIhlali({ ...i, fasonFirmasiz: true }, 2, [9]), TUR_DEGISMEZ, 'firmasız fason');
    assert.equal(isEmriDuzenlemeIhlali({ ...i, muayene: { yer: 'bizde', yapan: 'musteri', haberGun: 3, belgeler: [] } }, 2, [9]), TUR_DEGISMEZ, 'bizdeki kaynağında muayene');
    for (const tur of ['rework', 'tamir'] as const) assert.equal(isEmriDuzenlemeIhlali({ ...i, tur }, 2, [9]), TUR_DEGISMEZ, tur);
    // Aynı türü yeniden yazmak tür değişimi değildir; fason adımın adı ve süresi düzenlenir.
    assert.equal(isEmriDuzenlemeIhlali({ ...i, fasonFirmaId: 4 }, 1, [9]), null);
  });
  test('emir: siparişe bağlı teslim değişmez; başlangıç teslimden sonra olamaz', () => {
    const e = { teslimBagli: false, teslim: '2026-12-30', baslangic: '2026-12-20' };
    assert.equal(emirDuzenlemeIhlali(e, { teslim: '2026-12-31' }), null);
    assert.equal(emirDuzenlemeIhlali({ ...e, teslimBagli: true }, { teslim: '2026-12-31' }), EMIR_TESLIM_BAGLI);
    assert.equal(emirDuzenlemeIhlali({ ...e, teslimBagli: true }, { teslim: '2026-12-30', baslangic: '2026-12-21' }), null, 'aynı teslim değişim değil');
    assert.equal(emirDuzenlemeIhlali(e, { baslangic: '2026-12-31' }), BASLANGIC_TESLIMDEN_SONRA);
    assert.equal(emirDuzenlemeIhlali(e, { teslim: null, baslangic: '2027-01-05' }), null);
  });
  test('4710 emir kilitleri: SmartES önce, kapalı emirde hepsi; bağlı teslim ve başlamış emrin önceliği tek başına', () => {
    const e = { durum: 'planli' as const, arsiv: false, smartesKaynakli: false, teslimBagli: false };
    assert.deepEqual(emirKilitleri(e), { hepsi: null, teslim: null, oncelik: null });
    assert.deepEqual(emirKilitleri({ ...e, durum: 'taslak' }), { hepsi: null, teslim: null, oncelik: null });
    assert.deepEqual(emirKilitleri({ ...e, durum: 'basladi', teslimBagli: true }), { hepsi: null, teslim: KILIT_TESLIM, oncelik: KILIT_ONCELIK });
    for (const x of [{ durum: 'bitti' as const }, { durum: 'iptal' as const }, { arsiv: true }]) {
      assert.deepEqual(emirKilitleri({ ...e, ...x, teslimBagli: true }), { hepsi: KILIT_KAPANDI, teslim: KILIT_KAPANDI, oncelik: KILIT_KAPANDI });
    }
    assert.equal(emirKilitleri({ ...e, durum: 'bitti', smartesKaynakli: true }).hepsi, KILIT_SMARTES);
  });
  test('4710 iş emri kilitleri: çalışanda yalnız öteki makineler açık; tür, fason ve dış kontrol kendi nedeniyle; biten ve iptalde hepsi', () => {
    const e = { durum: 'basladi' as const, arsiv: false, smartesKaynakli: false };
    const hepsi = (n: string) => ({ is: n, tur: n, makine: n, adaylar: n });
    const acik = { is: null, tur: null, makine: null, adaylar: null };
    assert.deepEqual(isEmriKilitleri(e, i), acik);
    assert.deepEqual(isEmriKilitleri(e, { ...i, durum: 'calisiyor' }), { ...hepsi(KILIT_IS_BASLADI), adaylar: null });
    assert.deepEqual(isEmriKilitleri(e, { ...i, durum: 'tamam' }), hepsi(KILIT_IS_BITTI));
    assert.deepEqual(isEmriKilitleri(e, { ...i, durum: 'iptal' }), hepsi(KILIT_IS_IPTAL));
    for (const f of [{ fasonFirmaId: 4 }, { fasonFirmasiz: true }]) {
      assert.deepEqual(isEmriKilitleri(e, { ...i, ...f }), { is: null, tur: KILIT_FASON_TUR, makine: KILIT_FASON_KAYNAK, adaylar: KILIT_FASON_KAYNAK });
    }
    assert.deepEqual(isEmriKilitleri(e, { ...i, fasonFirmaId: 4, durum: 'calisiyor' }), { ...hepsi(KILIT_IS_BASLADI), adaylar: KILIT_FASON_KAYNAK });
    assert.deepEqual(isEmriKilitleri(e, { ...i, tur: 'rework' }), { ...acik, tur: TUR_DEGISMEZ });
    assert.deepEqual(isEmriKilitleri(e, { ...i, kontrolDisi: true }), { is: null, tur: TUR_DEGISMEZ, makine: KILIT_DIS_KONTROL, adaylar: KILIT_DIS_KONTROL });
    assert.deepEqual(isEmriKilitleri({ ...e, smartesKaynakli: true }, i), hepsi(KILIT_SMARTES));
    assert.deepEqual(isEmriKilitleri({ ...e, arsiv: true }, i), hepsi(KILIT_KAPANDI));
  });
  test('gövde: değişecek alan olmadan reddedilir', () => {
    assert.equal(isEmriDuzenleGovdesi.safeParse({ opNo: 10, surum: 1 }).success, false);
    assert.equal(isEmriDuzenleGovdesi.safeParse({ opNo: 10, ad: 'X', surum: 1 }).success, true);
    assert.equal(emirDuzenleGovdesi.safeParse({ surum: 1 }).success, false);
    assert.equal(emirDuzenleGovdesi.safeParse({ aciklama: null, surum: 1 }).success, true);
    assert.equal(emirDuzenleGovdesi.safeParse({ oncelik: 1, surum: 1 }).success, true);
    for (const oncelik of [0, 5, null]) assert.equal(emirDuzenleGovdesi.safeParse({ oncelik, surum: 1 }).success, false);
  });
});

describe('4549 D4 iş emri ve üretim emri düzenleme (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();
  let tipId = 0;
  let tip2 = 0;
  let ist = 0;
  let urunNo = 0;
  let rev = 0;
  let sayac = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    // Komut uçları tekrar korumalıdır: her istek kendi kimliğiyle gider.
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '', ...(yontem === 'POST' ? { 'istek-kimligi': randomUUID() } : {}) },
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
  const makine = async (aktif = true, istasyon?: number): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id, aktif) VALUES ($1, $2, $3, $4) RETURNING id',
      [`DZNMK${String(sayac)}`, `ORN tezgah ${String(sayac)}`, istasyon ?? ist, aktif]))!.id;
  };
  const ac = async (birincil: number, adimSayisi = 1): Promise<number> => {
    const adim = (n: number): IsEmriGirdisi => ({
      sira: n, opNo: n * 10, ad: `Adım ${String(n)}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: birincil }, ayarSuresiDk: '10.00', birimSureDk: '1.5000',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [],
    });
    return (await o().vt.tx((db) => uretimEmriAc(db, kullanicilar.get('planlama_proje')!, {
      projeId, malzemeNo: urunNo, adet: 3, teslim: null, oncelik: 3, kaynakRotaRevizyonId: rev, isEmirleri: Array.from({ length: adimSayisi }, (_, n) => adim(n + 1)),
    }))).uretimEmriId;
  };
  const surum = async (id: number) => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
  const isEmriSatiri = async (id: number) => (await o().sahip.tek<{ id: number; ad: string; tip: number; ayar: string | null; birim: string | null; makine: number | null }>(
    `SELECT id, ad, operasyon_tipi_id AS tip, ayar_suresi_dk::text AS ayar, birim_sure_dk::text AS birim, makine_id AS makine
       FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10`, [id]))!;
  const duzenle = async (id: number, g: object, kisi = 'planlama_proje', s?: number) =>
    istek<{ emir: AdimliEmirAyrintisi } & Hata>(kisi, 'POST', `/adimli-emirler/${id}/is-emri-duzenle`, { opNo: 10, ...g, surum: s ?? await surum(id) });
  const emirDuzenle = async (id: number, g: object, kisi = 'planlama_proje', s?: number) =>
    istek<{ emir: AdimliEmirAyrintisi } & Hata>(kisi, 'POST', `/adimli-emirler/${id}/duzenle`, { ...g, surum: s ?? await surum(id) });
  const gkkTipi = async () => (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK' AND grup = 'KAL'"))!.id;

  before(async () => {
    ortam = await testVeritabaniKur('uretim_is_emri_duzenle');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.DZN', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator']] as const) await kisiEkle(ad, rol);
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('DZNM', 'Deneme Merkezi') RETURNING id");
    ist = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('DZNI', 'Deneme İstasyonu', $1) RETURNING id", [im?.id]))!.id;
    await ortam.sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    tipId = (await ortam.sahip.tek<{ id: number }>(
      `INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup, varsayilan_ayar_dk, varsayilan_birim_dk, varsayilan_istasyon_id)
       VALUES ('DZN-T', 'Deneme tipi', 'TAL', 7, 2, $1) RETURNING id`, [ist]))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('DZN-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('dzn-1', 'mamul', 'DZN-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'dzn-1', com: { ad: 'ORN mamul', birim: 'adet' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id", [urunNo, yoneticiId]))!.id;
    tip2 = (await ortam.sahip.tek<{ id: number }>(
      `INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup, varsayilan_ayar_dk, varsayilan_birim_dk, varsayilan_istasyon_id)
       VALUES ('DZN-T2', 'Deneme tipi 2', 'TAL', 5, 1, $1) RETURNING id`, [ist]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('rotalı emirde bekleyen iş emri: ad, tür ve süreler yazılır; aday ve makine aynı, rota revizyonu aynı; sürüm artar, olay bir kez, iz defterde', async () => {
    const [m1, m2] = [await makine(), await makine()];
    const id = await ac(m1);
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_adayi (is_emri_id, makine_id, birim_sure_dk) SELECT id, $2, 3 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [id, m2]);
    const revOnce = await o().sahip.tek('SELECT row_to_json(r)::text AS j FROM rota_revizyonu r WHERE id = $1', [rev]);
    const once = await surum(id);
    const gelen: number[] = [];
    const birak = isEmirleriDegistiDinle(async (_db, olay) => { gelen.push(olay.uretimEmriId); });
    try {
      const c = await duzenle(id, { ad: 'ORN yeni ad', operasyonTipiId: tip2, ayarSuresiDk: '20', birimSureDk: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal(c.govde.emir.isEmirleri[0]?.ad, 'ORN yeni ad');
    } finally { birak(); }
    assert.deepEqual(gelen, [id]);
    const i = await isEmriSatiri(id);
    assert.deepEqual([i.ad, i.tip, Number(i.ayar), i.birim, i.makine], ['ORN yeni ad', tip2, 20, null, m1]);
    assert.equal(await surum(id), once + 1);
    const aday = await o().sahip.tek<{ birim: string }>('SELECT birim_sure_dk::text AS birim FROM uretim_emirleri_is_emri_adayi WHERE is_emri_id = $1', [i.id]);
    assert.equal(Number(aday?.birim), 3, 'adayın kendi süresi kalır');
    assert.deepEqual(await o().sahip.tek('SELECT row_to_json(r)::text AS j FROM rota_revizyonu r WHERE id = $1', [rev]), revOnce, 'rota değişmez');
    assert.equal((await o().sahip.tek<{ r: number }>('SELECT kaynak_rota_revizyonu_id AS r FROM uretim_emri WHERE id = $1', [id]))!.r, rev);
    const iz = await o().sahip.sorgu<{ kisi: number | null }>(
      "SELECT kisi_id AS kisi FROM denetim_degisiklik WHERE tablo = 'uretim_emirleri_is_emri' AND anahtar = jsonb_build_object('id', $1::int) AND islem = 'guncelle'", [i.id]);
    assert.ok(iz.length >= 1 && iz.every((x) => x.kisi === kullanicilar.get('planlama_proje')!.id), JSON.stringify(iz));
    // Verilmeyen alan değişmez.
    assert.equal((await duzenle(id, { birimSureDk: '2.5' })).durum, 200);
    const j = await isEmriSatiri(id);
    assert.deepEqual([j.ad, j.tip, Number(j.ayar), Number(j.birim)], ['ORN yeni ad', tip2, 20, 2.5]);
  });

  test('çalışan, bitmiş iş emri ve kapalı emir 409; kontrol türüne ve rework adımında tür 409; eski sürüm 409; yetkisiz 403; bilinmeyen tür 400', async () => {
    const m1 = await makine();
    const id = await ac(m1);
    assert.equal((await duzenle(id, { operasyonTipiId: await gkkTipi() })).govde.mesaj, TUR_DEGISMEZ);
    assert.equal((await duzenle(id, { operasyonTipiId: 999999 })).durum, 400);
    const pasifTip = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup, aktif, varsayilan_istasyon_id) VALUES ('DZN-P', 'Deneme pasif tip', 'TAL', false, $1) RETURNING id`, [ist]))!.id;
    assert.equal((await duzenle(id, { operasyonTipiId: pasifTip })).durum, 400, 'pasif türe geçilmez');
    assert.equal((await duzenle(id, { operasyonTipiId: tipId, ad: 'Adım 1' })).durum, 200, 'aynı tür yeniden yazılır');
    assert.equal((await duzenle(id, { ad: 'X' }, 'planlama_proje', (await surum(id)) + 3)).durum, 409);
    assert.equal((await duzenle(id, { ad: 'X' }, 'operator')).durum, 403);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET tur = 'rework' WHERE uretim_emri_id = $1", [id]);
    const r = await duzenle(id, { operasyonTipiId: tip2 });
    assert.equal(r.durum, 409, JSON.stringify(r.govde));
    assert.equal(r.govde.mesaj, TUR_DEGISMEZ);
    assert.equal((await duzenle(id, { ad: 'ORN rework adı' })).durum, 200, 'rework adımının adı değişir');
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE uretim_emri_id = $1", [id]);
    const c = await duzenle(id, { ad: 'Y' });
    assert.equal(c.durum, 409);
    assert.equal(c.govde.mesaj, DUZENLE_BEKLEYENDE);
    const kapali = await ac(m1);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [kapali]);
    assert.equal((await duzenle(kapali, { ad: 'Z' })).durum, 409);
    assert.equal((await emirDuzenle(kapali, { aciklama: 'Z' })).durum, 409);
    assert.equal((await isEmriSatiri(kapali)).ad, 'Adım 1');
  });

  test('eşanlı başlatma: dar yazım yalnız bekleyen satırı yazar (denetimden sonra başlamış iş emri 0 satır döner)', async () => {
    const id = await ac(await makine());
    const i = await isEmriSatiri(id);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [i.id]);
    const y = await o().vt.tx((db) => bekleyenIsEmriIceriginiYaz(db, i.id, { ad: 'ORN geç', operasyonTipiId: tipId, ayarSuresiDk: null, birimSureDk: null }));
    assert.equal(y, null);
    assert.equal((await isEmriSatiri(id)).ad, 'Adım 1');
  });

  test('emir düzenle: başlangıç, teslim, açıklama; verilmeyen alan değişmez; siparişe bağlı teslim 409; başlangıç > teslim 400; eski sürüm 409; iz', async () => {
    const id = await ac(await makine());
    const once = await surum(id);
    const c = await emirDuzenle(id, { baslangic: '2026-12-20', teslim: '2026-12-30', aciklama: 'ORN not' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const e = async () => (await o().sahip.tek<{ b: string | null; t: string | null; a: string | null; bagli: boolean }>(
      "SELECT to_char(baslangic, 'YYYY-MM-DD') AS b, to_char(teslim, 'YYYY-MM-DD') AS t, aciklama AS a, teslim_bagli AS bagli FROM uretim_emri WHERE id = $1", [id]))!;
    assert.deepEqual(await e(), { b: '2026-12-20', t: '2026-12-30', a: 'ORN not', bagli: false });
    assert.equal(await surum(id), once + 1);
    // Yalnız teslim gönderilince açıklama ve başlangıç kalır; olay bir kez (plan bayat, SmartES teslim gönderimi).
    const gelen: number[] = [];
    const birak = isEmirleriDegistiDinle(async (_db, olay) => { gelen.push(olay.uretimEmriId); });
    try { assert.equal((await emirDuzenle(id, { teslim: '2026-12-31' })).durum, 200); } finally { birak(); }
    assert.deepEqual(gelen, [id]);
    assert.deepEqual(await e(), { b: '2026-12-20', t: '2026-12-31', a: 'ORN not', bagli: false });
    assert.equal((await emirDuzenle(id, { teslim: '2026-12-30' })).durum, 200);
    assert.equal((await emirDuzenle(id, { aciklama: null })).durum, 200);
    assert.deepEqual(await e(), { b: '2026-12-20', t: '2026-12-30', a: null, bagli: false });
    const ters = await emirDuzenle(id, { baslangic: '2027-01-10' });
    assert.equal(ters.durum, 400);
    assert.equal(ters.govde.mesaj, BASLANGIC_TESLIMDEN_SONRA);
    assert.equal((await emirDuzenle(id, { aciklama: 'X' }, 'planlama_proje', once)).durum, 409, 'eski sürüm');
    assert.equal((await emirDuzenle(id, { aciklama: 'X' }, 'operator')).durum, 403);
    await o().sahip.sorgu('UPDATE uretim_emri SET teslim_bagli = true WHERE id = $1', [id]);
    const bagli = await emirDuzenle(id, { teslim: '2027-01-15' });
    assert.equal(bagli.durum, 409);
    assert.equal(bagli.govde.mesaj, EMIR_TESLIM_BAGLI);
    assert.equal((await emirDuzenle(id, { aciklama: 'ORN bağlı emirde açıklama' })).durum, 200, 'bağlı emirde teslim dışı alan değişir');
    const iz = await o().sahip.sorgu("SELECT 1 FROM denetim_degisiklik WHERE tablo = 'uretim_emri' AND anahtar = jsonb_build_object('id', $1::int) AND islem = 'guncelle'", [id]);
    assert.ok(iz.length >= 1);
  });

  // 4710 (Risk K1): /duzenle'deki öncelik, /oncelik ucuyla aynı kural ve deftere uyar.
  test('emir düzenle öncelik: öteki alanla tek sürüm ve tek olay, defterde eski ve yeni; aynı öncelik deftere yazılmaz; başlamış emirde 409 ve hiçbir alan yazılmaz', async () => {
    const id = await ac(await makine());
    const once = await surum(id);
    const e = async () => (await o().sahip.tek<{ o: number; b: string | null }>("SELECT oncelik AS o, to_char(baslangic, 'YYYY-MM-DD') AS b FROM uretim_emri WHERE id = $1", [id]))!;
    const defter = () => o().sahip.sorgu<{ eski: number; yeni: number; kisi: number }>(
      'SELECT eski_oncelik AS eski, yeni_oncelik AS yeni, kisi_id AS kisi FROM uretim_emirleri_oncelik_degisimi WHERE uretim_emri_id = $1 ORDER BY id', [id]);
    const gelen: number[] = [];
    const birak = isEmirleriDegistiDinle(async (_db, olay) => { gelen.push(olay.uretimEmriId); });
    try {
      const c = await emirDuzenle(id, { oncelik: 1, baslangic: '2027-01-04' });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal(c.govde.emir.oncelik, 1);
    } finally { birak(); }
    assert.deepEqual([await e(), await surum(id), gelen], [{ o: 1, b: '2027-01-04' }, once + 1, [id]]);
    const kisi = kullanicilar.get('planlama_proje')!.id;
    assert.deepEqual(await defter(), [{ eski: 3, yeni: 1, kisi }]);
    assert.equal((await emirDuzenle(id, { oncelik: 1, aciklama: 'ORN' })).durum, 200);
    assert.equal((await defter()).length, 1, 'aynı öncelik değişim değil');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'basladi', baslama = now() WHERE id = $1", [id]);
    const [surumu, sonra] = [await surum(id), await e()];
    const r = await emirDuzenle(id, { oncelik: 2, baslangic: '2027-01-08' });
    assert.deepEqual([r.durum, r.govde.mesaj], [409, ONCELIK_BASLAMIS]);
    assert.deepEqual([await e(), await surum(id), (await defter()).length], [sonra, surumu, 1]);
    assert.equal((await emirDuzenle(id, { baslangic: '2027-01-08' })).durum, 200, 'başlamış emirde öncelik dışı alan değişir');
  });

  // 4710 (Risk K2): terminaldeki iş de düzenlenir; neyin ne olduğu değişiklik defterinden okunur.
  test('iş emri değişikliğinin eski ve yeni adı ile süresi değişiklik defterindedir', async () => {
    const id = await ac(await makine());
    const i = await isEmriSatiri(id);
    assert.equal((await duzenle(id, { ad: 'ORN sonraki ad', birimSureDk: '4' })).durum, 200);
    const iz = await o().sahip.tek<{ d: Record<string, { eski: unknown; yeni: unknown }> }>(
      "SELECT alanlar AS d FROM denetim_degisiklik WHERE tablo = 'uretim_emirleri_is_emri' AND anahtar = jsonb_build_object('id', $1::int) AND islem = 'guncelle' ORDER BY id DESC LIMIT 1", [i.id]);
    assert.deepEqual(iz?.d['ad'], { eski: 'Adım 1', yeni: 'ORN sonraki ad' });
    assert.deepEqual([Number(iz?.d['birim_sure_dk']?.eski), Number(iz?.d['birim_sure_dk']?.yeni)], [1.5, 4]);
  });

  test('4710 ayrıntı ve komut cevabı kilitleri taşır: emir ve her iş emri, sunucunun kuralıyla', async () => {
    const id = await ac(await makine());
    const oku = async () => (await istek<{ emir: AdimliEmirAyrintisi }>('planlama_proje', 'GET', `/adimli-emirler/${id}`)).govde.emir.kilitler;
    const acik = { is: null, tur: null, makine: null, adaylar: null };
    assert.deepEqual(await oku(), { hepsi: null, teslim: null, oncelik: null, isEmirleri: [{ opNo: 10, ...acik }] });
    assert.deepEqual((await duzenle(id, { ad: 'ORN' })).govde.emir.kilitler?.isEmirleri, [{ opNo: 10, ...acik }], 'komut cevabında da var');
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE uretim_emri_id = $1", [id]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'basladi', baslama = now(), teslim_bagli = true WHERE id = $1", [id]);
    assert.deepEqual(await oku(), {
      hepsi: null, teslim: KILIT_TESLIM, oncelik: KILIT_ONCELIK,
      isEmirleri: [{ opNo: 10, is: KILIT_IS_BASLADI, tur: KILIT_IS_BASLADI, makine: KILIT_IS_BASLADI, adaylar: null }],
    });
  });

  // 4710 (Risk K3): kilitler zaten okunan satırlardan hesaplanır; iş emri sayısı sorgu sayısını büyütmez.
  test('emir ayrıntısının sorgu sayısı iş emri sayısıyla artmaz', async () => {
    const m = await makine();
    const olc = async (adimSayisi: number): Promise<number> => {
      const id = await ac(m, adimSayisi);
      const yol = `/adimli-emirler/${id}`;
      await istek('planlama_proje', 'GET', yol);
      const sorgu = () => istekBoyutlari().filter((b) => b.yol === '/api/adimli-emirler/:id' && b.yontem === 'GET').reduce((t, b) => t + b.toplamSorgu, 0);
      await oturumlariTazele(o().vt);
      const once = sorgu();
      const c = await istek<{ emir: AdimliEmirAyrintisi }>('planlama_proje', 'GET', yol);
      assert.equal(c.govde.emir.kilitler?.isEmirleri.length, adimSayisi);
      return sorgu() - once;
    };
    // İlk adımın öncesi yoktur, eksik adet okuması iki adımla başlar.
    const [az, cok] = [await olc(2), await olc(10)];
    assert.ok(az > 0, 'sorgu sayılmadı');
    assert.equal(cok, az);
  });

  test('SmartES emrinde iki düzenleme de 409', async () => {
    const m1 = await makine();
    const e = await o().vt.tx((db) => smartesYazariyla(db, async () => {
      const id = (await db.tek<{ id: number }>(
        `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, acilis_kaynagi, smartes_no, malzeme_no)
         VALUES ('ORN-P', 'ORN parça', 5, $1, $2, 'smartes', 'ORN-TMI-DZN', $3) RETURNING id`, [ist, yoneticiId, urunNo]))!.id;
      await db.sorgu(
        `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, ad, istasyon_id, operasyon_tipi_id, smartes_id, makine_id)
         VALUES ($1, 1, 10, 'ORN adım', $2, $3, 4549101, $4)`, [id, ist, tipId, m1]);
      return id;
    }));
    assert.equal((await duzenle(e, { ad: 'X' })).durum, 409);
    assert.equal((await emirDuzenle(e, { aciklama: 'X' })).durum, 409);
    assert.equal((await isEmriSatiri(e)).ad, 'ORN adım');
    const okuma = await istek<{ emir: AdimliEmirAyrintisi }>('planlama_proje', 'GET', `/adimli-emirler/${e}`);
    assert.equal(okuma.govde.emir.smartesKaynakli, true, 'ekran düzenlemeyi gizlesin diye');
    assert.deepEqual([okuma.govde.emir.kilitler?.hepsi, okuma.govde.emir.kilitler?.isEmirleri[0]?.makine], [KILIT_SMARTES, KILIT_SMARTES]);
    assert.equal((await istek<{ emir: AdimliEmirAyrintisi }>('planlama_proje', 'GET', `/adimli-emirler/${await ac(await makine())}`)).govde.emir.smartesKaynakli, false);
  });
});
