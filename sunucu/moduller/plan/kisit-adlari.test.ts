import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

// Kısıtlar adlandırılır (P-B10, P-B22): PostgreSQL'in verdiği `_pkey` / `_fkey` adı hata iletisinde ve testte tabloya göre değişir.
describe('plan anahtar adları (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;

  before(async () => { ortam = await testVeritabaniKur('plan_kisit'); });
  after(async () => { await ortam?.kaldir(); });

  test('plan_senaryo_yerlesimi birincil anahtarı, plan_ayari ve plan_senaryo_ayari birincil ve yabancı anahtarları adlıdır', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const satirlar = await ortam.sahip.sorgu<{ tablo: string; ad: string; tur: string; tanim: string }>(
      `SELECT c.conrelid::regclass::text AS tablo, c.conname AS ad, c.contype::text AS tur, pg_get_constraintdef(c.oid) AS tanim
         FROM pg_constraint c
        WHERE c.conrelid = ANY (ARRAY['plan_senaryo_yerlesimi', 'plan_ayari', 'plan_senaryo_ayari']::regclass[])
          AND (c.contype = 'p' OR (c.contype = 'f' AND c.conrelid <> 'plan_senaryo_yerlesimi'::regclass))
        ORDER BY 1, 2`,
    );
    assert.deepEqual(satirlar.map((s) => [s.tablo, s.ad, s.tanim]), [
      ['plan_ayari', 'plan_ayari_degistiren', 'FOREIGN KEY (degistiren_kisi_id) REFERENCES kisi(id)'],
      ['plan_ayari', 'plan_ayari_tekil', 'PRIMARY KEY (tek)'],
      ['plan_senaryo_ayari', 'plan_senaryo_ayari_senaryo', 'FOREIGN KEY (senaryo_id) REFERENCES plan_senaryosu(id)'],
      ['plan_senaryo_ayari', 'plan_senaryo_ayari_tekil', 'PRIMARY KEY (senaryo_id)'],
      ['plan_senaryo_yerlesimi', 'plan_senaryo_yerlesimi_tekil', 'PRIMARY KEY (senaryo_id, is_emri_id)'],
    ]);
  });

  test('5217: fason dönüşü çıkıştan önce olamaz, izi boş olamaz, işe bağlıdır; geçerli satır girer', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { sahip } = ortam;
    const satirlar = await sahip.sorgu<{ ad: string }>(
      `SELECT conname AS ad FROM pg_constraint WHERE conrelid = ANY (ARRAY['plan_fason_donusu', 'plan_senaryo_fason_donusu']::regclass[]) AND contype IN ('p', 'f', 'c') ORDER BY 1`);
    assert.deepEqual(satirlar.map((x) => x.ad), ['plan_fason_donusu_is_emri', 'plan_fason_donusu_izi_dolu', 'plan_fason_donusu_sirasi', 'plan_fason_donusu_tekil',
      'plan_senaryo_fason_donusu_is_emri', 'plan_senaryo_fason_donusu_izi_dolu', 'plan_senaryo_fason_donusu_senaryo', 'plan_senaryo_fason_donusu_sirasi', 'plan_senaryo_fason_donusu_tekil']);
    const yaz = (izi: string, donus: string) => sahip.sorgu("INSERT INTO plan_fason_donusu (is_emri_id, onculler, izi, cikis, donus) VALUES (1, '{}', $1, '2030-01-02', $2)", [izi, donus]);
    await assert.rejects(yaz('a', '2030-01-01'), /plan_fason_donusu_sirasi/);
    await assert.rejects(yaz(' ', '2030-01-03'), /plan_fason_donusu_izi_dolu/);
    // Olmayan iş emrine satır yalnız yabancı anahtara takılır: satırın kendisi geçerlidir.
    await assert.rejects(yaz('a', '2030-01-02'), /plan_fason_donusu_is_emri/);
  });

  test('5548: ürün planının kısıtları adlıdır; ayın ilk günü, aralık ve boş satır reddedilir; ay satırı olmayan plan kartın silinmesini engellemez', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { sahip } = ortam;
    const satirlar = await sahip.sorgu<{ ad: string }>(
      `SELECT conname AS ad FROM pg_constraint WHERE conrelid = ANY (ARRAY['plan_urun_plani', 'plan_urun_aylik_adet']::regclass[]) AND contype IN ('p', 'f', 'c') ORDER BY 1`);
    assert.deepEqual(satirlar.map((x) => x.ad), ['plan_urun_aylik_adet_araligi', 'plan_urun_aylik_adet_ayin_ilk_gunu', 'plan_urun_aylik_adet_dolu', 'plan_urun_aylik_adet_gelen_araligi',
      'plan_urun_aylik_adet_malzeme', 'plan_urun_aylik_adet_plan', 'plan_urun_aylik_adet_tekil', 'plan_urun_plani_malzeme', 'plan_urun_plani_surum', 'plan_urun_plani_tekil', 'plan_urun_plani_yazan']);
    const yaz = (ay: string, adet: string, gelen: string) => sahip.sorgu('INSERT INTO plan_urun_aylik_adet (malzeme_no, ay, adet, gelen_adet) VALUES (1, $1, $2, $3)', [ay, adet, gelen]);
    await assert.rejects(yaz('2030-01-02', '1', '1'), /plan_urun_aylik_adet_ayin_ilk_gunu/);
    for (const x of ['-1', '10000000', 'NaN']) {
      await assert.rejects(yaz('2030-01-01', x, '1'), /plan_urun_aylik_adet_araligi/, x);
      await assert.rejects(yaz('2030-01-01', '1', x), /plan_urun_aylik_adet_gelen_araligi/, x);
    }
    await assert.rejects(yaz('2030-01-01', '0', '0'), /plan_urun_aylik_adet_dolu/);
    // Olmayan plana satır yalnız yabancı anahtara takılır: satırın kendisi geçerlidir.
    await assert.rejects(yaz('2030-01-01', '0', '5'), /plan_urun_aylik_adet_(plan|malzeme)/);
  });
});
