import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { eskiSurumMu, type HataGovdesi } from '#paylasilan/hata.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { operasyonKurallariCevabi, operasyonKuraliYazmaCevabi } from '#paylasilan/sozlesme/proses-kural.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 4406 (CAPP K2): operasyon kuralı tablosunun kısıtları, liste ucunun yetkisi (D1) ve yazma uçları (D2).
describe('proses: operasyon kuralları (4406; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let tipTorna = 0;
  const cerez: Record<string, string> = {};

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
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
  const liste = async (kim: string) => {
    const c = await app.inject({ method: 'GET', url: '/api/proses/operasyon-kurallari', headers: { cookie: cerez[kim] ?? '' } });
    return { durum: c.statusCode, govde: c.body ? c.json() as unknown : undefined };
  };
  const yaz = async (kim: string, yol: string, govde: unknown, kimlik = randomUUID()) => {
    const c = await app.inject({
      method: 'POST', url: `/api/proses/operasyon-kurallari${yol}`, headers: { cookie: cerez[kim] ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik }, payload: govde as object,
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as unknown };
  };
  const kural = (x: Record<string, unknown> = {}) => ({ sira: 10, kosul: 'pah', esik: null, deger: null, operasyonTipiId: tipTorna, tanim: 'ORN pah kır', ...x });
  const kurallar = async () => operasyonKurallariCevabi.parse((await liste('proses')).govde).kurallar;
  // Göç kısıtı tablonun sahibiyle (uygulama kullanıcısı değil) doğrudan sınanır; kısıt adı hatadan okunur.
  const ekle = (kosul: string, esik: number | null, deger: string | null, tip = tipTorna, aktif = true) => o().sahip.tek<{ id: number }>(
    `INSERT INTO proses_operasyon_kurali (sira, kosul, esik, deger, operasyon_tipi_id, aktif, olusturan_kisi_id, guncelleyen_kisi_id)
     VALUES (10, $1, $2, $3, $4, $5, $6, $6) RETURNING id`, [kosul, esik, deger, tip, aktif, yoneticiId]);
  async function reddedilir(kisit: string, f: () => Promise<unknown>): Promise<void> {
    await assert.rejects(f, (h: { constraint?: string; code?: string }) => {
      assert.equal(h.constraint, kisit, `beklenen kısıt ${kisit}, gelen ${String(h.constraint)} (${String(h.code)})`);
      return true;
    });
  }

  before(async () => {
    ortam = await testVeritabaniKur('proses_kural');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await kisi('proses', 'proses_muhendisi');
    await kisi('operator', 'operator');
    await kisi('kalite', 'kalite');
    tipTorna = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'TRN'"))!.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('yetki: proses.oku olmayan rol 403, oturumsuz 401; okuyan boş tabloda boş liste alır', async () => {
    assert.equal((await liste('operator')).durum, 403);
    assert.equal((await liste('yok')).durum, 401);
    const c = await liste('proses');
    assert.equal(c.durum, 200);
    assert.deepEqual(operasyonKurallariCevabi.parse(c.govde), { kurallar: [] });
  });

  test('göç: koşula göre eşik ve değer zorunlu ya da yasak (proses_operasyon_kurali_parametre)', async () => {
    await reddedilir('proses_operasyon_kurali_parametre', () => ekle('delik-ld', null, 'kor'));
    await reddedilir('proses_operasyon_kurali_parametre', () => ekle('delik-ld', 5, null));
    await reddedilir('proses_operasyon_kurali_parametre', () => ekle('pah', 2, null));
    await reddedilir('proses_operasyon_kurali_parametre', () => ekle('pah', null, 'x'));
    await reddedilir('proses_operasyon_kurali_parametre', () => ekle('metin', null, null));
    await reddedilir('proses_operasyon_kurali_kosul', () => ekle('tolerans', null, null));
    await reddedilir('proses_operasyon_kurali_esik', () => ekle('delik-cap-alti', 0, null));
    await reddedilir('proses_operasyon_kurali_deger', () => ekle('metin', null, '  '));
    await reddedilir('proses_operasyon_kurali_tip', () => ekle('pah', null, null, 2147483000));
    await ekle('delik-ld', 5, 'kor');
    await ekle('pah', null, null);
    await ekle('tip', null, 'donel');
  });

  test('göç 4408: cep, kanal, yön ve serbest yüzey koşulları; eşik isteyende boş, istemeyende dolu eşik ve değer reddedilir', async () => {
    for (const kosul of ['cep', 'kanal', 'cevresel-kanal']) {
      await ekle(kosul, null, null);
      await reddedilir('proses_operasyon_kurali_parametre', () => ekle(kosul, 2, null));
      await reddedilir('proses_operasyon_kurali_parametre', () => ekle(kosul, null, 'x'));
    }
    for (const kosul of ['cep-derinlik-orani', 'isleme-yonu', 'serbest-yuzey']) {
      await ekle(kosul, 3, null);
      await reddedilir('proses_operasyon_kurali_parametre', () => ekle(kosul, null, null));
      await reddedilir('proses_operasyon_kurali_parametre', () => ekle(kosul, 3, 'x'));
    }
  });

  test('liste: sıra ve kimlikle; pasif kural ve pasif tip işaretli döner', async () => {
    await o().sahip.sorgu('DELETE FROM proses_operasyon_kurali');
    const pasifTip = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'TST'"))!.id;
    const a = (await ekle('tip', null, 'donel'))!.id;
    const b = (await ekle('pah', null, null, tipTorna, false))!.id;
    const c = (await ekle('dis-adayi', null, null, pasifTip))!.id;
    await o().sahip.sorgu('UPDATE proses_operasyon_kurali SET sira = 20 WHERE id = $1', [a]);
    await o().sahip.sorgu('UPDATE istasyonlar_operasyon_tipi SET aktif = false WHERE id = $1', [pasifTip]);
    try {
      const k = operasyonKurallariCevabi.parse((await liste('proses')).govde).kurallar;
      assert.deepEqual(k.map((x) => x.id), [b, c, a]);
      assert.deepEqual(k.map((x) => [x.aktif, x.operasyonTipi.aktif]), [[false, true], [true, false], [true, true]]);
      assert.equal(k[2]!.deger, 'donel');
      assert.equal(k[0]!.guncelleyen, 'Deneme Yönetici');
    } finally {
      await o().sahip.sorgu('UPDATE istasyonlar_operasyon_tipi SET aktif = true WHERE id = $1', [pasifTip]);
    }
  });

  test('yazma yetkisi: proses.oku olup ön rota yazamayan 403 alır, yazan ekler ve kaydeder; oturumsuz 401', async () => {
    await o().sahip.sorgu('DELETE FROM proses_operasyon_kurali');
    assert.equal((await yaz('kalite', '/ekle', kural())).durum, 403);
    assert.equal((await yaz('operator', '/ekle', kural())).durum, 403);
    assert.equal((await yaz('yok', '/ekle', kural())).durum, 401);
    assert.equal((await liste('kalite')).durum, 200, 'kalite okur');
    const e = await yaz('proses', '/ekle', kural());
    assert.equal(e.durum, 200, JSON.stringify(e.govde));
    const { id, surum } = operasyonKuraliYazmaCevabi.parse(e.govde);
    assert.equal((await yaz('kalite', `/${String(id)}/kaydet`, { ...kural({ sira: 20 }), surum, aktif: true })).durum, 403);
    assert.equal((await kurallar()).length, 1);
  });

  test('ekle: kişi ve zaman sunucudan; gövdedeki kişi ve sürüm yok sayılır', async () => {
    await o().sahip.sorgu('DELETE FROM proses_operasyon_kurali');
    const e = await yaz('proses', '/ekle', { ...kural({ kosul: 'delik-ld', esik: 5, deger: 'kor', tanim: '  ' }), guncelleyenKisiId: yoneticiId, surum: 7 });
    assert.equal(e.durum, 200, JSON.stringify(e.govde));
    const [k] = await kurallar();
    assert.deepEqual([k?.kosul, k?.esik, k?.deger, k?.tanim, k?.surum, k?.aktif, k?.guncelleyen], ['delik-ld', 5, 'kor', null, 1, true, 'Deneme proses']);
    const vt = await o().sahip.tek<{ olusturan: number; taze: boolean }>(
      `SELECT olusturan_kisi_id AS olusturan, now() - olusturma < interval '1 minute' AS taze FROM proses_operasyon_kurali WHERE id = $1`, [k!.id]);
    assert.notEqual(vt?.olusturan, yoneticiId);
    assert.equal(vt?.taze, true);
  });

  test('PRS-K2-3 sürüm: kaydet sürümü artırır, pasif yapar; eski sürümle 409; olmayan kural 404', async () => {
    await o().sahip.sorgu('DELETE FROM proses_operasyon_kurali');
    const { id } = operasyonKuraliYazmaCevabi.parse((await yaz('proses', '/ekle', kural())).govde);
    const k1 = await yaz('proses', `/${String(id)}/kaydet`, { ...kural({ sira: 30, kosul: 'havsa' }), surum: 1, aktif: false });
    assert.equal(k1.durum, 200, JSON.stringify(k1.govde));
    assert.equal(operasyonKuraliYazmaCevabi.parse(k1.govde).surum, 2);
    const [k] = await kurallar();
    assert.deepEqual([k?.sira, k?.kosul, k?.aktif, k?.surum], [30, 'havsa', false, 2]);
    const eski = await yaz('proses', `/${String(id)}/kaydet`, { ...kural(), surum: 1, aktif: true });
    assert.equal(eski.durum, 409);
    assert.equal(eskiSurumMu(eski.govde as HataGovdesi), true);
    assert.equal((await yaz('proses', '/2147483000/kaydet', { ...kural(), surum: 1, aktif: true })).durum, 404);
  });

  test('PRS-K2-1 parametre: yanlış eşik ya da değer 400 ve alanı; satır yazılmaz', async () => {
    await o().sahip.sorgu('DELETE FROM proses_operasyon_kurali');
    const alan = async (x: Record<string, unknown>) => {
      const c = await yaz('proses', '/ekle', kural(x));
      assert.equal(c.durum, 400, JSON.stringify(x));
      return (c.govde as HataGovdesi).alan;
    };
    assert.equal(await alan({ kosul: 'delik-ld', esik: null, deger: 'kor' }), 'esik');
    assert.equal(await alan({ kosul: 'pah', esik: 2 }), 'esik');
    assert.equal(await alan({ kosul: 'metin', deger: 'ı' }), 'deger');
    assert.equal(await alan({ kosul: 'tip', deger: 'silindir' }), 'deger');
    assert.equal(await alan({ kosul: 'sertifika', deger: null }), 'deger');
    assert.equal((await kurallar()).length, 0);
  });

  test('PRS-K2-2 pasif tip: yeni kural ve aktif kaydet 400; aynı tipli kural pasif yapılarak kaydedilir', async () => {
    await o().sahip.sorgu('DELETE FROM proses_operasyon_kurali');
    const pasifTip = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'TST'"))!.id;
    const { id } = operasyonKuraliYazmaCevabi.parse((await yaz('proses', '/ekle', kural({ operasyonTipiId: pasifTip }))).govde);
    await o().sahip.sorgu('UPDATE istasyonlar_operasyon_tipi SET aktif = false WHERE id = $1', [pasifTip]);
    try {
      const e = await yaz('proses', '/ekle', kural({ operasyonTipiId: pasifTip }));
      assert.equal(e.durum, 400);
      assert.equal((e.govde as HataGovdesi).alan, 'operasyonTipiId');
      assert.equal((await yaz('proses', `/${String(id)}/kaydet`, { ...kural({ operasyonTipiId: pasifTip }), surum: 1, aktif: true })).durum, 400);
      const tasi = await yaz('proses', `/${String(id)}/kaydet`, { ...kural({ operasyonTipiId: tipTorna }), surum: 1, aktif: true });
      assert.equal(tasi.durum, 200, 'aktif tipe taşınabilir');
      const kapat = await yaz('proses', `/${String(id)}/kaydet`, { ...kural({ operasyonTipiId: pasifTip }), surum: 2, aktif: false });
      assert.equal(kapat.durum, 400, 'başka (pasif) tipe taşınamaz, pasif olsa da');
      const ikinci = operasyonKuraliYazmaCevabi.parse((await yaz('proses', '/ekle', kural({ operasyonTipiId: tipTorna }))).govde);
      await o().sahip.sorgu('UPDATE proses_operasyon_kurali SET operasyon_tipi_id = $1 WHERE id = $2', [pasifTip, ikinci.id]);
      const pasifle = await yaz('proses', `/${String(ikinci.id)}/kaydet`, { ...kural({ operasyonTipiId: pasifTip }), surum: 1, aktif: false });
      assert.equal(pasifle.durum, 200, JSON.stringify(pasifle.govde));
      assert.equal((await yaz('proses', '/ekle', kural({ operasyonTipiId: 2147483000 }))).durum, 400);
    } finally {
      await o().sahip.sorgu('UPDATE istasyonlar_operasyon_tipi SET aktif = true WHERE id = $1', [pasifTip]);
    }
  });

  test('tekrar: aynı istek kimliğiyle iki ekle tek satır yazar', async () => {
    await o().sahip.sorgu('DELETE FROM proses_operasyon_kurali');
    const kimlik = randomUUID();
    const a = await yaz('proses', '/ekle', kural(), kimlik);
    const b = await yaz('proses', '/ekle', kural(), kimlik);
    assert.equal(a.durum, 200);
    assert.equal(b.durum, 200);
    assert.deepEqual(b.govde, a.govde);
    assert.equal((await kurallar()).length, 1);
  });
});
