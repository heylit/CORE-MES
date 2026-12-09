import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

// 4324 D0: tedarikçi tarafı kök neden tablosu boş kurulur; kısıtlar adıyla. Uç ve okuma D2'de.
describe('satın alma teslim kök nedeni göçü (4324, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  before(async () => {
    ortam = await testVeritabaniKur('satin_alma_otif');
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme otif', kullaniciAdi: 'sa-otif-1', parola: 'dogru-parola-1' }));
  });
  after(async () => { await ortam?.kaldir(); });

  test('4324 göç: tablo boş kurulur; kod biçimi, "diğer" açıklaması ve satır tekliği', async () => {
    const say = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM satin_alma_teslim_kok_neden'))!.n;
    assert.equal(await say(), 0);
    const [talep, teklif, kalem] = [randomUUID(), randomUUID(), randomUUID()];
    const ekle = (kod: string, aciklama: string | null = null, k = kalem) => o().sahip.sorgu(
      `INSERT INTO satin_alma_teslim_kok_neden (talep_id, teklif_id, kalem_id, termin, kod, aciklama, yazan_id)
       VALUES ($1, $2, $3, '2026-12-05', $4, $5, $6)`, [talep, teklif, k, kod, aciklama, yoneticiId]);
    const kisit = (ad: string) => (h: { constraint?: string }) => h.constraint === ad;
    await assert.rejects(ekle('Fason'), kisit('satin_alma_teslim_kok_neden_kod'));
    await assert.rejects(ekle('diger'), kisit('satin_alma_teslim_kok_neden_diger'));
    await ekle('fason');
    await assert.rejects(ekle('kalite'), kisit('satin_alma_teslim_kok_neden_tek'));
    await ekle('diger', 'ORN-aciklama', randomUUID());
    assert.equal(await say(), 2);
  });
});
