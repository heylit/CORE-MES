import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { AZAMI_ADAY, adimAdaylariGovdesi, type AdimliEmirAyrintisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, isEmirleriDegistiDinle, isEmriAdayMakineleri, planlananKaynakCozucusu, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { ADAY_BIRINCIL, ADAY_FASON, ADAY_KAPALI, ADIM_BASLAMIS, adayListesiIhlali } from './kurallar.ts';
import { smartesYazariyla } from './smartes-kaynagi.ts';
import { adayMakinedeBaslarsaBirincilYap } from './is-emri-servis.ts';
import { isEmirleriGetir } from './sorgular.ts';

// 4549 D2: iş emrine birincilin yanında aday makine ya da kişi yazılır; SmartES emrinde aday yalnız senkronla. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string; alan?: string }

describe('4549 aday listesi kuralı (saf)', () => {
  const temel = { durum: 'bekliyor' as const, kaynakTuru: 'makine' as const, birincil: { makineId: 1, kisiId: null }, adaylar: [{ tur: 'makine' as const, id: 2 }] };
  test('bekleyen ve çalışan iş emrinde serbest; fason, bitmiş, iptal ve birincili içeren liste ihlal', () => {
    assert.equal(adayListesiIhlali(temel), null);
    assert.equal(adayListesiIhlali({ ...temel, durum: 'calisiyor' }), null);
    assert.equal(adayListesiIhlali({ ...temel, adaylar: [] }), null);
    assert.equal(adayListesiIhlali({ ...temel, kaynakTuru: 'fason' }), ADAY_FASON);
    for (const d of ['tamam', 'iptal'] as const) assert.equal(adayListesiIhlali({ ...temel, durum: d }), ADAY_KAPALI, d);
    assert.equal(adayListesiIhlali({ ...temel, adaylar: [{ tur: 'makine', id: 1 }] }), ADAY_BIRINCIL);
    // Aynı kimlikli kişi makineyle karışmaz.
    assert.equal(adayListesiIhlali({ ...temel, adaylar: [{ tur: 'kisi', id: 1 }] }), null);
    assert.equal(adayListesiIhlali({ ...temel, birincil: { makineId: null, kisiId: 7 }, kaynakTuru: 'kisi', adaylar: [{ tur: 'kisi', id: 7 }] }), ADAY_BIRINCIL);
  });

  test('gövde: aynı kaynak iki kez ve sınırı aşan liste reddedilir', () => {
    const g = (adaylar: unknown) => adimAdaylariGovdesi.safeParse({ opNo: 10, adaylar, surum: 1 }).success;
    assert.equal(g([]), true);
    assert.equal(g([{ tur: 'makine', id: 2 }, { tur: 'kisi', id: 2 }]), true);
    assert.equal(g([{ tur: 'makine', id: 2 }, { tur: 'makine', id: 2 }]), false);
    assert.equal(g(Array.from({ length: AZAMI_ADAY }, (_, i) => ({ tur: 'makine', id: i + 1 }))), true);
    assert.equal(g(Array.from({ length: AZAMI_ADAY + 1 }, (_, i) => ({ tur: 'makine', id: i + 1 }))), false);
    assert.equal(g([{ tur: 'fason', id: 2 }]), false);
  });
});

describe('4549 iş emri adayları (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();
  let tipId = 0;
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
  let ist2 = 0;
  const makine = async (aktif = true, istasyon?: number): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id, aktif) VALUES ($1, $2, $3, $4) RETURNING id',
      [`ADYMK${String(sayac)}`, `ORN tezgah ${String(sayac)}`, istasyon ?? ist, aktif]))!.id;
  };
  const ac = async (birincil: number): Promise<number> => {
    const adim: IsEmriGirdisi = {
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: birincil }, ayarSuresiDk: '10.00', birimSureDk: '1.5000',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [],
    };
    return (await o().vt.tx((db) => uretimEmriAc(db, kullanicilar.get('planlama_proje')!, {
      projeId, malzemeNo: urunNo, adet: 3, teslim: null, oncelik: 3, kaynakRotaRevizyonId: rev, isEmirleri: [adim],
    }))).uretimEmriId;
  };
  const surum = async (id: number) => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
  const yaz = async (id: number, adaylar: unknown, kisi = 'planlama_proje', s?: number) =>
    istek<{ emir: AdimliEmirAyrintisi } & Hata>(kisi, 'POST', `/adimli-emirler/${id}/adim-adaylari`, { opNo: 10, adaylar, surum: s ?? await surum(id) });
  const adaylar = async (id: number) => (await o().sahip.sorgu<{ makine: number | null; kisi: number | null; birim: string | null }>(
    `SELECT a.makine_id AS makine, a.kisi_id AS kisi, a.birim_sure_dk::text AS birim FROM uretim_emirleri_is_emri_adayi a
      JOIN uretim_emirleri_is_emri i ON i.id = a.is_emri_id WHERE i.uretim_emri_id = $1 ORDER BY a.makine_id NULLS LAST, a.kisi_id`, [id]));

  before(async () => {
    ortam = await testVeritabaniKur('uretim_is_emri_adaylari');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.ADY', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator']] as const) await kisiEkle(ad, rol);
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ADYM', 'Deneme Merkezi') RETURNING id");
    ist = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ADYI', 'Deneme İstasyonu', $1) RETURNING id", [im?.id]))!.id;
    ist2 = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ADYI2', 'Deneme İstasyonu 2', $1) RETURNING id", [im?.id]))!.id;
    await ortam.sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    tipId = (await ortam.sahip.tek<{ id: number }>(
      `INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup, varsayilan_ayar_dk, varsayilan_birim_dk, varsayilan_istasyon_id)
       VALUES ('ADY-T', 'Deneme tipi', 'TAL', 7, 2, $1) RETURNING id`, [ist]))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ADY-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ady-1', 'mamul', 'ADY-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'ady-1', com: { ad: 'ORN mamul', birim: 'adet' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id", [urunNo, yoneticiId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('liste bütün yazılır: ekleme, çıkarma, kalan adayın süresi korunur; emir sürümü artar; ayrıntıda görünür; olay bir kez', async () => {
    const [m1, m2, m3] = [await makine(), await makine(), await makine()];
    const id = await ac(m1);
    const gelen: number[] = [];
    const birak = isEmirleriDegistiDinle(async (_db, olay) => { gelen.push(olay.uretimEmriId); });
    try {
      const once = await surum(id);
      const c = await yaz(id, [{ tur: 'makine', id: m2 }, { tur: 'makine', id: m3 }]);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal(await surum(id), once + 1);
      assert.deepEqual((await adaylar(id)).map((a) => a.makine), [m2, m3]);
      assert.deepEqual(c.govde.emir.isEmirleri[0]?.adaylar.map((a) => a.kaynak.id).sort(), [m2, m3].sort());
    } finally { birak(); }
    assert.deepEqual(gelen, [id]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri_adayi SET birim_sure_dk = 4 WHERE makine_id = $1", [m2]);
    assert.equal((await yaz(id, [{ tur: 'makine', id: m2 }])).durum, 200);
    assert.deepEqual((await adaylar(id)).map((a) => [a.makine, Number(a.birim)]), [[m2, 4]], 'kalan adayın süresi korunur, çıkan silinir');
    assert.equal((await yaz(id, [])).durum, 200);
    assert.deepEqual(await adaylar(id), []);
  });

  test('ret: eski sürüm 409, birincil, aynı kaynak iki kez ve pasif makine 400 (doğrulama), yetkisiz 403, bilinmeyen op 404', async () => {
    const [m1, m2] = [await makine(), await makine()];
    const pasif = await makine(false);
    const id = await ac(m1);
    assert.equal((await yaz(id, [{ tur: 'makine', id: m2 }], 'planlama_proje', (await surum(id)) + 5)).durum, 409);
    const b = await yaz(id, [{ tur: 'makine', id: m1 }]);
    assert.equal(b.durum, 400);
    assert.equal(b.govde.mesaj, ADAY_BIRINCIL);
    assert.equal((await yaz(id, [{ tur: 'makine', id: m2 }, { tur: 'makine', id: m2 }])).durum, 400);
    assert.equal((await yaz(id, [{ tur: 'makine', id: pasif }])).durum, 400);
    assert.equal((await yaz(id, [{ tur: 'makine', id: m2 }], 'operator')).durum, 403);
    const yok = await istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${id}/adim-adaylari`, { opNo: 99, adaylar: [], surum: await surum(id) });
    assert.equal(yok.durum, 404);
    assert.deepEqual(await adaylar(id), [], 'reddedilen yazma iz bırakmaz');
  });

  test('bitmiş iş emrinin ve kapalı üretim emrinin adayları değişmez (409)', async () => {
    const [m1, m2] = [await makine(), await makine()];
    const id = await ac(m1);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE uretim_emri_id = $1", [id]);
    const c = await yaz(id, [{ tur: 'makine', id: m2 }]);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.equal(c.govde.mesaj, ADAY_KAPALI);
    // Kapalı (iptal) üretim emrinde iş emri beklese de liste değişmez.
    const kapali = await ac(m1);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [kapali]);
    const k = await yaz(kapali, [{ tur: 'makine', id: m2 }]);
    assert.equal(k.durum, 409, JSON.stringify(k.govde));
    assert.deepEqual(await adaylar(kapali), []);
  });

  test('SmartES emrinin iş emri adayı yalnız senkron işaretiyle yazılır ve silinir; CORE emri etkilenmez', async () => {
    const [m1, m2] = [await makine(), await makine()];
    const { adim } = await o().vt.tx((db) => smartesYazariyla(db, async () => {
      const e = (await db.tek<{ id: number }>(
        `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, acilis_kaynagi, smartes_no, malzeme_no)
         VALUES ('ORN-P', 'ORN parça', 5, $1, $2, 'smartes', 'ORN-TMI-ADY', $3) RETURNING id`, [ist, yoneticiId, urunNo]))!.id;
      const a = (await db.tek<{ id: number }>(
        `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, ad, istasyon_id, operasyon_tipi_id, smartes_id, makine_id)
         VALUES ($1, 1, 10, 'ORN adım', $2, $3, 4549001, $4) RETURNING id`, [e, ist, tipId, m1]))!.id;
      return { adim: a };
    }));
    const ekle = 'INSERT INTO uretim_emirleri_is_emri_adayi (is_emri_id, makine_id) VALUES ($1, $2)';
    await assert.rejects(o().vt.sorgu(ekle, [adim, m2]), /SmartES/);
    await o().vt.tx((db) => smartesYazariyla(db, () => db.sorgu(ekle, [adim, m2])));
    await assert.rejects(o().vt.sorgu('UPDATE uretim_emirleri_is_emri_adayi SET birim_sure_dk = 1 WHERE is_emri_id = $1', [adim]), /SmartES/);
    await assert.rejects(o().vt.sorgu('DELETE FROM uretim_emirleri_is_emri_adayi WHERE is_emri_id = $1', [adim]), /SmartES/);
    await o().vt.tx((db) => smartesYazariyla(db, () => db.sorgu('DELETE FROM uretim_emirleri_is_emri_adayi WHERE is_emri_id = $1', [adim])));
    // Uçtan gelen yazma tetiğe takılır ve 409 döner (servis SmartES kaynağını ayrıca denetlemez; son koruma tetiktir).
    const emirId = (await o().sahip.tek<{ id: number }>('SELECT uretim_emri_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [adim]))!.id;
    const uc = await yaz(emirId, [{ tur: 'makine', id: m2 }]);
    assert.equal(uc.durum, 409, JSON.stringify(uc.govde));
    assert.deepEqual(await adaylar(emirId), []);
    // CORE emrinde aynı yazma işaretsiz geçer (uç yolunu yukarıdaki testler sınar).
    const core = await ac(m1);
    const coreAdim = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [core]))!.id;
    await o().vt.sorgu(ekle, [coreAdim, m2]);
    await o().vt.sorgu('DELETE FROM uretim_emirleri_is_emri_adayi WHERE is_emri_id = $1', [coreAdim]);
  });

  test('D3: aynı istasyondaki aday makinede başlatma o makineyi birincil yapar; süre takası, eski birincil aday olur, defterde iz', async () => {
    const [m1, m2] = [await makine(), await makine()];
    const uzak = await makine(true, ist2);
    const id = await ac(m1);
    assert.equal((await yaz(id, [{ tur: 'makine', id: m2 }, { tur: 'makine', id: uzak }])).durum, 200);
    const isEmri = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [id]))!.id;
    // Yeni aday iş emrinin süresiyle girer; aday kendi süresini taşıyabilir.
    assert.deepEqual((await adaylar(id)).map((a) => [a.makine, Number(a.birim)]), [[m2, 1.5], [uzak, 1.5]]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_adayi SET birim_sure_dk = 2.5 WHERE is_emri_id = $1 AND makine_id = $2', [isEmri, m2]);
    assert.deepEqual([...(await o().vt.tx((db) => isEmriAdayMakineleri(db, [isEmri])))], [[isEmri, [m2, uzak]]]);
    // Uç katmanı yazan kişiyi işlem ayarına koyar (defter kişisi); doğrudan çağrıda test koyar.
    const olaylar: number[] = [];
    const birak = isEmirleriDegistiDinle(async (_db, olay) => { olaylar.push(olay.uretimEmriId); });
    try {
      await o().vt.tx(async (db) => {
        await db.sorgu("SELECT set_config('tmiv2.kisi_id', $1, true)", [String(kullanicilar.get('operator')!.id)]);
        return emirBaslat(db, kullanicilar.get('operator')!, id, [m2]);
      });
    } finally { birak(); }
    assert.deepEqual(olaylar, [id], 'plan ve SmartES yeni birincili görsün');
    const sonra = (await o().sahip.tek<{ makine: number; birim: string; istasyon: number; durum: string }>(
      'SELECT makine_id AS makine, birim_sure_dk::text AS birim, istasyon_id AS istasyon, durum FROM uretim_emirleri_is_emri WHERE id = $1', [isEmri]))!;
    assert.deepEqual([sonra.makine, Number(sonra.birim), sonra.istasyon, sonra.durum], [m2, 2.5, ist, 'calisiyor']);
    assert.deepEqual((await adaylar(id)).map((a) => [a.makine, Number(a.birim)]), [[m1, 1.5], [uzak, 1.5]]);
    const iz = await o().sahip.sorgu<{ alanlar: Record<string, { eski: unknown; yeni: unknown }>; kisi_id: number | null }>(
      `SELECT alanlar, kisi_id FROM denetim_degisiklik WHERE tablo = 'uretim_emirleri_is_emri' AND anahtar = jsonb_build_object('id', $1::int)
        AND alanlar ? 'makine_id' ORDER BY id`, [isEmri]);
    assert.deepEqual(iz.map((r) => r.alanlar['makine_id']), [{ eski: m1, yeni: m2 }]);
    assert.equal(iz[0]?.kisi_id, kullanicilar.get('operator')!.id);
    // İkinci aday aynı işi başlatamaz (emir kilidi, iş emri artık çalışıyor).
    await assert.rejects(o().vt.tx((db) => emirBaslat(db, kullanicilar.get('operator')!, id, [m1], undefined, isEmri)), (h: Error) => h.message === ADIM_BASLAMIS);
  });

  test('D3: birincil makinede ya da aday olmayan makinede başlatma birincili değiştirmez; başka istasyondaki aday birincil olmaz', async () => {
    const [m1, m2, m3] = [await makine(), await makine(), await makine()];
    const uzak = await makine(true, ist2);
    const id = await ac(m1);
    assert.equal((await yaz(id, [{ tur: 'makine', id: m2 }, { tur: 'makine', id: uzak }])).durum, 200);
    await o().vt.tx((db) => emirBaslat(db, kullanicilar.get('operator')!, id, [m3]));
    const birincil = async (e: number) => (await o().sahip.tek<{ m: number }>('SELECT makine_id AS m FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [e]))!.m;
    assert.equal(await birincil(id), m1, 'aday olmayan makine');
    const id2 = await ac(m1);
    assert.equal((await yaz(id2, [{ tur: 'makine', id: m2 }])).durum, 200);
    await o().vt.tx((db) => emirBaslat(db, kullanicilar.get('operator')!, id2, [m1]));
    assert.equal(await birincil(id2), m1, 'birincilde');
    assert.deepEqual((await adaylar(id2)).map((a) => a.makine), [m2]);
    // Başka istasyondaki aday: başlatma seçimi onu reddeder; takas kuralı da ayrıca birincil yapmaz (savunma).
    const id3 = await ac(m1);
    assert.equal((await yaz(id3, [{ tur: 'makine', id: uzak }])).durum, 200);
    const takas = await o().vt.tx(async (db) => {
      const ie = (await isEmirleriGetir(db, [id3]))[0]!;
      return adayMakinedeBaslarsaBirincilYap(db, kullanicilar.get('operator')!.id, ie, [uzak]);
    });
    assert.equal(takas, false);
    assert.equal(await birincil(id3), m1, 'başka istasyondaki aday');
    await assert.rejects(o().vt.tx((db) => emirBaslat(db, kullanicilar.get('operator')!, id3, [uzak])));
    assert.equal(await birincil(id3), m1);
  });

  test('pasif kişi aday olmaz (400)', async () => {
    const m1 = await makine();
    const id = await ac(m1);
    const pasif = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN pasif', kullaniciAdi: 'ady-pasif', parola: PAROLA }));
    await o().sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [pasif]);
    assert.equal((await yaz(id, [{ tur: 'kisi', id: pasif }])).durum, 400);
    assert.equal((await yaz(id, [{ tur: 'kisi', id: kullanicilar.get('operator')!.id }])).durum, 200);
  });

  test('4639: ana makine kaldırılınca (kaynak null) istasyon kalır, makine adayları düşer, kişi adayı kalır; olay bir kez; başlamışta 409', async () => {
    const [m1, m2] = [await makine(), await makine()];
    const id = await ac(m1);
    const kisi = kullanicilar.get('operator')!.id;
    assert.equal((await yaz(id, [{ tur: 'makine', id: m2 }, { tur: 'kisi', id: kisi }])).durum, 200);
    const kaldir = async () => istek<{ emir: AdimliEmirAyrintisi } & Hata>('planlama_proje', 'POST', `/adimli-emirler/${id}/adim-kaynagi`, { opNo: 10, kaynak: null, surum: await surum(id) });
    const gelen: number[] = [];
    const birak = isEmirleriDegistiDinle(async (_db, olay) => { gelen.push(olay.uretimEmriId); });
    try {
      const c = await kaldir();
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const ie = c.govde.emir.isEmirleri[0];
      assert.equal(ie?.kaynak, null);
      assert.equal(ie?.istasyon?.id, ist, 'istasyon kalır: iş istasyonun bütün terminallerinde görünür');
      assert.equal(c.govde.emir.siradaki?.istasyon?.id, ist);
    } finally { birak(); }
    assert.deepEqual(gelen, [id]);
    assert.deepEqual((await adaylar(id)).map((a) => [a.makine, a.kisi]), [[null, kisi]]);
    // Makinesiz iş istasyonun herhangi bir makinesinde başlar.
    await o().vt.tx(async (db) => {
      await db.sorgu("SELECT set_config('tmiv2.kisi_id', $1, true)", [String(kullanicilar.get('operator')!.id)]);
      return emirBaslat(db, kullanicilar.get('operator')!, id, [m1]);
    });
    assert.equal((await kaldir()).durum, 409, 'başlamış iş emrinin kaynağı değişmez');
  });

  test('4659: planlanan kaynak canlı plandan salt okunur gelir; plansız null, çözücüsüz alan yok; seçilen ondan bağımsız', async () => {
    const [m1, m2] = [await makine(), await makine()];
    const [planli, kisili, plansiz] = [await ac(m1), await ac(m1), await ac(m1)];
    const isEmriIdsi = async (e: number) => (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [e]))!.id;
    const kisi = kullanicilar.get('operator')!.id;
    await o().sahip.sorgu(
      "INSERT INTO plan_yerlesimi (is_emri_id, makine_id, kisi_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, NULL, now(), now() + interval '1 hour', $4), ($3, NULL, $5, now(), now() + interval '1 hour', $4)",
      [await isEmriIdsi(planli), m2, await isEmriIdsi(kisili), yoneticiId, kisi]);
    const yer = async (e: number) => (await o().sahip.tek<{ b: Date; s: Date }>('SELECT baslangic AS b, bitis AS s FROM plan_yerlesimi WHERE is_emri_id = $1', [await isEmriIdsi(e)]))!;
    const oku = async (e: number) => {
      const c = await istek<{ emir: AdimliEmirAyrintisi }>('planlama_proje', 'GET', `/adimli-emirler/${e}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.emir.isEmirleri[0]!;
    };
    const p = await oku(planli);
    assert.deepEqual([p.planlanan?.tur, p.planlanan?.id, p.kaynak?.id], ['makine', m2, m1], 'planlanan plandaki makine, seçilen iş emrindeki');
    const k = await oku(kisili);
    assert.deepEqual([k.planlanan?.tur, k.planlanan?.id], ['kisi', kisi]);
    // 5657: saat de aynı yerleşimdendir; kişiye planlanan işte de gelir.
    for (const [e, i] of [[planli, p], [kisili, k]] as const) {
      const y = await yer(e);
      assert.deepEqual([i.planBaslangic, i.planBitis], [y.b.toISOString(), y.s.toISOString()]);
    }
    // Ad plandaki kaynağın gerçek adıdır (iş emrinde geçmeyen makine ve kişi de adıyla gelir).
    const makineAdi = (await o().sahip.tek<{ ad: string }>('SELECT ad FROM makine WHERE id = $1', [m2]))!.ad;
    assert.equal(p.planlanan?.ad, makineAdi);
    assert.equal(k.planlanan?.ad, (await o().sahip.tek<{ ad: string }>('SELECT ad FROM kisi WHERE id = $1', [kisi]))!.ad);
    const q = await oku(plansiz);
    assert.deepEqual([q.planlanan, q.planBaslangic, q.planBitis], [null, null, null], 'plansız iş emri');
    // 5657: seçilen değişince planlanan yerinde kalır; adım başlayıp bitince de silinmez.
    const m3 = await makine();
    assert.equal((await istek('planlama_proje', 'POST', `/adimli-emirler/${planli}/adim-kaynagi`, { opNo: 10, kaynak: { tur: 'makine', id: m3 }, surum: await surum(planli) })).durum, 200);
    const d = await oku(planli);
    assert.deepEqual([d.kaynak?.id, d.planlanan?.id, d.planBaslangic, d.planBitis], [m3, m2, p.planBaslangic, p.planBitis]);
    for (const durum of ['calisiyor', 'tamam']) {
      await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = $2, baslama = now(), bitis = CASE WHEN $2 = 'tamam' THEN now() END, saglam_adet = CASE WHEN $2 = 'tamam' THEN 1 END WHERE id = $1", [await isEmriIdsi(planli), durum]);
      const x = await oku(planli);
      assert.deepEqual([x.durum, x.planlanan?.id, x.planBaslangic, x.planBitis], [durum, m2, p.planBaslangic, p.planBitis]);
    }
    const onceki = planlananKaynakCozucusu(null);
    try {
      const x = await oku(planli);
      for (const alan of ['planlanan', 'planBaslangic', 'planBitis']) assert.equal(alan in x, false, `plan okunamazsa ${alan} yazılmaz, "plansız" uydurulmaz`);
    } finally { planlananKaynakCozucusu(onceki); }
  });

  test('4669: planda bölünmüş işin payları salt okunur gelir; tek parçada ve bölünmemişte alan yok', async () => {
    const m1 = await makine();
    const [bolunmus, tekParca, butun] = [await ac(m1), await ac(m1), await ac(m1)];
    const isEmriIdsi = async (e: number) => (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [e]))!.id;
    const kisi = kullanicilar.get('operator')!.id;
    const [b, t, u] = [await isEmriIdsi(bolunmus), await isEmriIdsi(tekParca), await isEmriIdsi(butun)];
    await o().sahip.sorgu(
      "INSERT INTO plan_yerlesimi (is_emri_id, makine_id, kisi_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $4, NULL, '2026-10-05T06:00:00Z'::timestamptz, '2026-10-05T06:00:00Z'::timestamptz + interval '2 hour', $5), ($2, $4, NULL, '2026-10-05T06:00:00Z'::timestamptz, '2026-10-05T06:00:00Z'::timestamptz + interval '1 hour', $5), ($3, $4, NULL, '2026-10-05T06:00:00Z'::timestamptz, '2026-10-05T06:00:00Z'::timestamptz + interval '1 hour', $5)",
      [b, t, u, m1, yoneticiId]);
    await o().sahip.sorgu(
      "INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, kisi_id, baslangic, bitis) VALUES ($1, 1, 6, $3, NULL, '2026-10-05T06:00:00Z'::timestamptz, '2026-10-05T06:00:00Z'::timestamptz + interval '1 hour'), ($1, 2, 4, NULL, $4, '2026-10-05T06:00:00Z'::timestamptz, '2026-10-05T06:00:00Z'::timestamptz + interval '2 hour'), ($2, 1, 10, $3, NULL, '2026-10-05T06:00:00Z'::timestamptz, '2026-10-05T06:00:00Z'::timestamptz + interval '1 hour')",
      [b, t, m1, kisi]);
    const oku = async (e: number) => {
      const c = await istek<{ emir: AdimliEmirAyrintisi }>('planlama_proje', 'GET', `/adimli-emirler/${e}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.emir.isEmirleri[0]!;
    };
    const p = await oku(bolunmus);
    assert.deepEqual(p.planPaylari?.map((x) => [x.kaynak.tur, x.kaynak.id, x.adet]), [['makine', m1, 6], ['kisi', kisi, 4]]);
    // 5657: her payın kendi saati; işinki payların en erken başlangıcı ve en geç bitişidir.
    const anlar = p.planPaylari!.map((x) => [x.baslangic, x.bitis].map((z) => Date.parse(z!)));
    assert.deepEqual(anlar.map(([x, y]) => y! - x!), [3_600_000, 7_200_000]);
    assert.deepEqual([Date.parse(p.planBaslangic!), Date.parse(p.planBitis!)], [anlar[0]![0], anlar[1]![1]]);
    assert.equal(p.planPaylari?.[1]?.kaynak.ad, (await o().sahip.tek<{ ad: string }>('SELECT ad FROM kisi WHERE id = $1', [kisi]))!.ad, 'payın adı gerçek ad');
    assert.equal('planPaylari' in (await oku(tekParca)), false, 'tek parça bölme değildir');
    assert.equal('planPaylari' in (await oku(butun)), false, 'bölünmemiş iş');
  });

  test('yeni kilit deneme temizliğinde kapanan tetikler listesinde', async () => {
    const r = await o().sahip.tek<{ v: boolean }>("SELECT ayarlar_temizlik_kapanir_tetik('uretim_emirleri_is_emri_adayi_smartes_kilidi') AS v");
    assert.equal(r?.v, true);
  });
});
