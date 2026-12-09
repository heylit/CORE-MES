import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

// 4324 D0: müşteri tarafı kök neden tablosu boş kurulur; kısıtlar adıyla. Uç ve okuma D1'de.
describe('siparisler teslim kök nedeni göçü (4324, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  let siparisId = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_otif');
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme otif', kullaniciAdi: 'otif-1', parola: 'dogru-parola-1' }));
    const firma = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN-Musteri OTIF', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
    siparisId = (await ortam.sahip.tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
       VALUES ('SS-2026-901', $1, '2026-12-01', '2026-12-20', 20, $2) RETURNING id`, [firma, yoneticiId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('4324 göç: tablo boş kurulur; kod biçimi, "diğer" açıklaması, sıra sınırları ve (sipariş, kalem, takvim) tekliği', async () => {
    const say = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM siparisler_teslim_kok_neden'))!.n;
    assert.equal(await say(), 0);
    const ekle = (kalem: number, takvim: number, kod: string, aciklama: string | null = null) => o().sahip.sorgu(
      `INSERT INTO siparisler_teslim_kok_neden (siparis_id, kalem_sira, takvim_sira, termin, kod, aciklama, yazan_id)
       VALUES ($1, $2, $3, '2026-12-05', $4, $5, $6)`, [siparisId, kalem, takvim, kod, aciklama, yoneticiId]);
    const kisit = (ad: string) => (h: { constraint?: string }) => h.constraint === ad;
    await assert.rejects(ekle(1, 0, 'Malzeme'), kisit('siparisler_teslim_kok_neden_kod'));
    await assert.rejects(ekle(1, 0, 'diger'), kisit('siparisler_teslim_kok_neden_diger'));
    await assert.rejects(ekle(0, 0, 'malzeme'), kisit('siparisler_teslim_kok_neden_kalem_sira'));
    await assert.rejects(ekle(1, 51, 'malzeme'), kisit('siparisler_teslim_kok_neden_takvim_sira'));
    await ekle(1, 0, 'malzeme');
    await ekle(1, 1, 'diger', 'ORN-aciklama');
    await assert.rejects(ekle(1, 0, 'fason'), kisit('siparisler_teslim_kok_neden_tek'));
    assert.equal(await say(), 2);
  });
});
