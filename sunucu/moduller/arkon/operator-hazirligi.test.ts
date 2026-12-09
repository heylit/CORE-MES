import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { operatorHazirlikListesi } from '#paylasilan/operator-hazirligi.ts';
import { operatorHazirligiCevabi } from '#paylasilan/sozlesme/arkon.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { operatorHazirliklari } from './disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';

// 4272 (karar 07.12 madde 1, 2, 4; Risk 1-3): "Sıradaki işe hazırlan" operatör hazırlığı. Liste türe göre (yoksa genel), işaret iş emri
// düzeyinde son olay; yeniden gönderim yazmaz, başka cihaz değiştirdiyse 409; listede olmayan madde 400; yazma terminalde üretim ister. Veri uydurmadır.
describe('arkon operatör hazırlığı (4272, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let revId = 0;
  let makineId = 0;
  const PAROLA = 'dogru-parola-1';
  const kisiler = new Map<string, Kullanici>();
  const cerezler = new Map<string, string>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): Kullanici => {
    const k = kisiler.get(ad);
    if (k === undefined) throw new Error(`kişi yok: ${ad}`);
    return k;
  };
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
    kisiler.set(kullaniciAdi, k);
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
  }
  const istek = async (ad: string | null, yontem: 'GET' | 'POST', yol: string, govde?: unknown) => {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, ...(govde === undefined ? {} : { payload: govde as object }),
      headers: { cookie: ad === null ? '' : (cerezler.get(ad) ?? ''), [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
    });
    return { durum: c.statusCode, ham: c.rawPayload, govde: c.headers['content-type']?.toString().includes('json') ? (c.json() as unknown) : null };
  };
  const adim = (): IsEmriGirdisi => ({
    sira: 1, opNo: 10, ad: 'Torna', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const isEmriAc = async (): Promise<number> => {
    const e = await o().vt.tx((db) => uretimEmriAc(db, kim('planlama_proje'), { malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: revId, projeId, isEmirleri: [adim()] }));
    return e.isEmriIdleri[0]!;
  };
  const oku = async (kisi: string, idler: number[]) => {
    const c = await istek(kisi, 'GET', `/arkon/operator-hazirligi?isEmriIdleri=${idler.join(',')}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return operatorHazirligiCevabi.parse(c.govde);
  };
  const isaretle = (kisi: string, ie: number, maddeId: number, isaretli: boolean, beklenen: number | null) =>
    istek(kisi, 'POST', `/arkon/operator-hazirligi/${String(ie)}/isaretle`, { maddeId, isaretli, beklenen });
  const olaySayisi = async (ie: number) => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM arkon_operator_hazirlik_olayi WHERE is_emri_id = $1', [ie]))!.n;
  const genel = async () => (await oku('operator', [])).maddeler.filter((m) => m.tur === null);

  before(async () => {
    ortam = await testVeritabaniKur('arkon_operator_hazirligi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerezler.set('yonetici', String(giris.headers['set-cookie']).split(';')[0] ?? '');
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('AR.OHZ', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    await kisiEkle('planlama_proje', 'planlama_proje');
    await kisiEkle('operator', 'operator');
    await kisiEkle('operator2', 'operator');
    await kisiEkle('sevkiyat', 'sevkiyat');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('OHZ-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('OHZ-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ohz-dnm-1', 'mamul', 'OHZ-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'ohz-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    revId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('OHZM', 'Deneme Merkezi') RETURNING id");
    const istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('OHZI', 'Deneme İstasyonu', $1) RETURNING id", [im?.id]))!.id;
    makineId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('OHZ1', 'Tezgah', $1) RETURNING id", [istasyonId]))!.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('göç tohumu: genel listede bugünkü dört madde, işaret yok', async () => {
    const ie = await isEmriAc();
    const c = await oku('operator', [ie]);
    assert.deepEqual(c.maddeler.map((m) => [m.ad, m.simge, m.tur]), [
      ['Malzeme makine yanında', 'truck', null], ['Takımlar ve ofsetler', 'tool', null], ['Program makineye yüklendi', 'cpu', null], ['Resim incelendi', 'ruler', null],
    ]);
    assert.deepEqual(c.isler, [{ isEmriId: ie, isaretler: [] }]);
  });

  test('işaret son olaydır; yeniden gönderim yazmaz; başka cihaz değiştirdiyse 409; kaldırma da iz bırakır', async () => {
    const ie = await isEmriAc();
    const [m1] = await genel();
    const r = await isaretle('operator', ie, m1!.id, true, null);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    const isaret = (await oku('operator', [ie])).isler[0]!.isaretler[0]!;
    assert.deepEqual([isaret.maddeId, isaret.isaretli, isaret.kisi], [m1!.id, true, 'Deneme operator']);
    assert.equal((await isaretle('operator', ie, m1!.id, true, null)).durum, 200, 'aynı isteğin yeniden gönderimi');
    assert.equal(await olaySayisi(ie), 1);
    // İkinci cihaz kaldırıp yeniden işaretledi: ilk cihazın gördüğü son olay eskidi.
    assert.equal((await isaretle('operator2', ie, m1!.id, false, isaret.sonOlay)).durum, 200);
    const yeni = (await oku('operator2', [ie])).isler[0]!.isaretler[0]!;
    assert.equal((await isaretle('operator2', ie, m1!.id, true, yeni.sonOlay)).durum, 200);
    const red = await isaretle('operator', ie, m1!.id, false, isaret.sonOlay);
    assert.deepEqual([red.durum, (red.govde as { mesaj?: string }).mesaj], [409, 'Başka cihazda değişti · liste yenilendi.']);
    assert.equal(await olaySayisi(ie), 3);
    const son = (await oku('operator', [ie])).isler[0]!.isaretler[0]!;
    assert.deepEqual([son.isaretli, son.kisi], [true, 'Deneme operator2']);
  });

  test('türde açık madde varsa o liste: genel madde 400; kapalı madde 400; disari x/y türe göre', async () => {
    const ie = await isEmriAc();
    const [g1] = await genel();
    const cnc = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO arkon_operator_hazirlik_maddesi (ad, simge, sira, istasyon_turu) VALUES ('ORN bağlama aparatı', 'tool', 10, 'cnc') RETURNING id"))!.id;
    const kapali = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO arkon_operator_hazirlik_maddesi (ad, simge, sira, istasyon_turu, acik) VALUES ('ORN kapalı', 'tool', 20, 'cnc', false) RETURNING id"))!.id;
    try {
      const yanlis = await isaretle('operator', ie, g1!.id, true, null);
      assert.equal(yanlis.durum, 400, JSON.stringify(yanlis.govde));
      assert.equal((await isaretle('operator', ie, kapali, true, null)).durum, 400);
      assert.equal((await isaretle('operator', ie, cnc, true, null)).durum, 200);
      assert.equal((await oku('operator', [ie])).maddeler.some((m) => m.id === kapali), false, 'kapalı madde okunmaz');
      const xy = await o().vt.okumaTx((db) => operatorHazirliklari(db, [{ isEmriId: ie, tur: 'cnc' }, { isEmriId: ie, tur: 'depo' }]));
      assert.deepEqual(xy.get(ie), { x: 0, y: 4 }, 'son satır depo: genel liste');
      assert.deepEqual((await o().vt.okumaTx((db) => operatorHazirliklari(db, [{ isEmriId: ie, tur: 'cnc' }]))).get(ie), { x: 1, y: 1 });
    } finally {
      await o().sahip.sorgu('UPDATE arkon_operator_hazirlik_maddesi SET acik = false WHERE id = ANY($1)', [[cnc, kapali]]);
    }
  });

  test('yetki ve iş: yazma terminalde üretim ister (planlamacı 403); terminalde görünmeyen iş 404', async () => {
    const ie = await isEmriAc();
    const [m1] = await genel();
    assert.equal((await isaretle('planlama_proje', ie, m1!.id, true, null)).durum, 403);
    assert.equal((await isaretle('operator', 2147483000, m1!.id, true, null)).durum, 404);
    assert.equal((await istek(null, 'GET', `/arkon/operator-hazirligi?isEmriIdleri=${String(ie)}`)).durum, 401);
    assert.equal((await istek('operator', 'GET', '/arkon/operator-hazirligi?isEmriIdleri=x')).durum, 400);
    assert.equal(await olaySayisi(ie), 0);
  });

  test('kısıtlar: madde silinmez, olay değişmez, aynı listede aynı ad iki kez olmaz, olay türü sınırlı', async () => {
    const ie = await isEmriAc();
    const [m1] = await genel();
    await assert.rejects(o().sahip.sorgu('DELETE FROM arkon_operator_hazirlik_maddesi WHERE id = $1', [m1!.id]), /arkon_operator_hazirlik_maddesi_silinmez|silinmez/);
    await assert.rejects(o().sahip.sorgu("INSERT INTO arkon_operator_hazirlik_maddesi (ad, simge, sira) VALUES ('Resim incelendi', 'ruler', 99)"), /arkon_operator_hazirlik_maddesi_tekil/);
    await assert.rejects(o().sahip.sorgu("INSERT INTO arkon_operator_hazirlik_olayi (is_emri_id, madde_id, olay, kisi_id) VALUES ($1, $2, 'tamam', $3)", [ie, m1!.id, yoneticiId]),
      /arkon_operator_hazirlik_olayi_olay/);
    await o().sahip.sorgu("INSERT INTO arkon_operator_hazirlik_olayi (is_emri_id, madde_id, olay, kisi_id) VALUES ($1, $2, 'isaretle', $3)", [ie, m1!.id, yoneticiId]);
    await assert.rejects(o().sahip.sorgu("UPDATE arkon_operator_hazirlik_olayi SET olay = 'kaldir' WHERE is_emri_id = $1", [ie]));
    await assert.rejects(o().sahip.sorgu("UPDATE arkon_operator_hazirlik_maddesi SET simge = 'Büyük Harf' WHERE id = $1", [m1!.id]), /arkon_operator_hazirlik_maddesi_simge/);
  });

  test('Test 4272-1 A3: liste sıra, eşitse kimlik sırasıyla gelir (sunucu ve paylaşılan seçim)', async () => {
    const ekle = async (ad: string, sira: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO arkon_operator_hazirlik_maddesi (ad, simge, sira, istasyon_turu) VALUES ($1, 'tool', $2, 'mark') RETURNING id", [ad, sira]))!.id;
    const x = await ekle('ORN sıra 30', 30);
    const y = await ekle('ORN sıra 10 a', 10);
    const z = await ekle('ORN sıra 10 b', 10);
    try {
      const c = await oku('operator', []);
      assert.deepEqual(c.maddeler.filter((m) => m.tur === 'mark').map((m) => m.id), [y, z, x]);
      assert.deepEqual(operatorHazirlikListesi([...c.maddeler].reverse(), 'mark').map((m) => m.id), [y, z, x]);
    } finally {
      await o().sahip.sorgu('UPDATE arkon_operator_hazirlik_maddesi SET acik = false WHERE id = ANY($1)', [[x, y, z]]);
    }
  });

  test('Test 4272-1 A11: Üretim Terminali sayfası olup Arkon rolü olmayan kişi (sevkiyat) okuyamaz (pkgs okuma rolü; 403, işaret görmez)', async () => {
    const ie = await isEmriAc();
    const c = await istek('sevkiyat', 'GET', `/arkon/operator-hazirligi?isEmriIdleri=${String(ie)}`);
    assert.equal(c.durum, 403, JSON.stringify(c.govde));
  });

  test('Test 4272-1 A14: disari x kaldırılan maddeyi saymaz', async () => {
    const ie = await isEmriAc();
    const [m1, m2] = await genel();
    const xy = async () => (await o().vt.okumaTx((db) => operatorHazirliklari(db, [{ isEmriId: ie, tur: 'depo' }]))).get(ie);
    assert.equal((await isaretle('operator', ie, m1!.id, true, null)).durum, 200);
    assert.equal((await isaretle('operator', ie, m2!.id, true, null)).durum, 200);
    assert.deepEqual(await xy(), { x: 2, y: 4 });
    const son = (await oku('operator', [ie])).isler[0]!.isaretler.find((i) => i.maddeId === m1!.id)!;
    assert.equal((await isaretle('operator', ie, m1!.id, false, son.sonOlay)).durum, 200);
    assert.deepEqual(await xy(), { x: 1, y: 4 });
  });

  test('Test 4272-1 G5-G8: kırpılmamış ad, yedi tür dışı istasyon türü, sıfır iş emri reddedilir; madde tablosu boşaltılamaz', async () => {
    const [m1] = await genel();
    await assert.rejects(o().sahip.sorgu("INSERT INTO arkon_operator_hazirlik_maddesi (ad, simge, sira) VALUES (' ORN boşluklu ', 'tool', 50)"), /arkon_operator_hazirlik_maddesi_ad/);
    await assert.rejects(o().sahip.sorgu("INSERT INTO arkon_operator_hazirlik_maddesi (ad, simge, sira, istasyon_turu) VALUES ('ORN tür', 'tool', 50, 'freze')"), /arkon_operator_hazirlik_maddesi_tur/);
    await assert.rejects(o().sahip.sorgu("INSERT INTO arkon_operator_hazirlik_olayi (is_emri_id, madde_id, olay, kisi_id) VALUES (0, $1, 'isaretle', $2)", [m1!.id, yoneticiId]), /arkon_operator_hazirlik_olayi_is_emri/);
    await assert.rejects(o().sahip.sorgu('TRUNCATE arkon_operator_hazirlik_maddesi CASCADE'), /Operatör hazırlık maddesi silinmez/);
    assert.equal((await genel()).length, 4);
  });
});
