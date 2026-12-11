import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { benzerParcalarCevabi } from '#paylasilan/sozlesme/proses-benzer.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 4405 D1: benzer parça ucu iskeleti. Okuma proses.oku; rota bilgisi recete-rota.oku ister (Risk k3).
describe('proses: benzer parçalar ucu (4405; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let parca = 0;
  const cerez: Record<string, string> = {};

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function oku(kim: string, malzemeNo: number): Promise<{ durum: number; govde: unknown }> {
    const c = await app.inject({ method: 'GET', url: `/api/proses/benzer-parcalar?malzemeNo=${String(malzemeNo)}`, headers: { cookie: cerez[kim] ?? '' } });
    return { durum: c.statusCode, govde: c.body ? c.json() : undefined };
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

  before(async () => {
    ortam = await testVeritabaniKur('proses_benzer');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await kisi('proses', 'proses_muhendisi');
    await kisi('operator', 'operator');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-BP-', 0) ON CONFLICT (onek) DO NOTHING");
    parca = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('bp-parca', 'mamul', 'ORN-BP-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'bp-parca', com: { ad: 'ORN parça' } }), yoneticiId]))!.no;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('yetki: proses.oku olmayan rol 403, oturumsuz 401; olmayan kart 404', async () => {
    assert.equal((await oku('operator', parca)).durum, 403);
    assert.equal((await oku('yok', parca)).durum, 401);
    assert.equal((await oku('proses', 2147483000)).durum, 404);
  });

  test('iskelet: imza henüz yok, aday listesi boş; kaynak kart künyesiyle döner', async () => {
    const c = await oku('proses', parca);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const g = benzerParcalarCevabi.parse(c.govde);
    assert.deepEqual([g.durum, g.rotaGorunur, g.kaynak.malzeme.id, g.kaynak.olcu, g.adaylar], ['imza-bekliyor', true, parca, null, []]);
  });

  test('Risk k3: proses.oku var, recete-rota.oku yok -> rotaGorunur false', async () => {
    await o().sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'recete-rota.oku' AND rol_id = (SELECT id FROM rol WHERE kod = 'proses_muhendisi')");
    try {
      await giris('proses');
      const g = benzerParcalarCevabi.parse((await oku('proses', parca)).govde);
      assert.equal(g.rotaGorunur, false);
    } finally {
      await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'recete-rota.oku' FROM rol WHERE kod = 'proses_muhendisi' ON CONFLICT DO NOTHING");
    }
  });
});
