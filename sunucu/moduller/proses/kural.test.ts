import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { operasyonKurallariCevabi } from '#paylasilan/sozlesme/proses-kural.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 4406 (CAPP K2) D1: operasyon kuralı tablosunun kısıtları ve liste ucunun yetkisi. Yazma uçları D2'de.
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
    await reddedilir('proses_operasyon_kurali_kosul', () => ekle('cep', null, null));
    await reddedilir('proses_operasyon_kurali_esik', () => ekle('delik-cap-alti', 0, null));
    await reddedilir('proses_operasyon_kurali_deger', () => ekle('metin', null, '  '));
    await reddedilir('proses_operasyon_kurali_tip', () => ekle('pah', null, null, 2147483000));
    await ekle('delik-ld', 5, 'kor');
    await ekle('pah', null, null);
    await ekle('tip', null, 'donel');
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
});
