import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

// 4405 D1 (Risk k1): şekil imzası analizden türeyen veridir; analizi silmeyi ve yeniden analizi kilitlemez.
describe('geometri: şekil imzası tablosu (4405; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const analiz = (revizyonId: number): Promise<unknown> => o().sahip.sorgu(
    `INSERT INTO geometri_analiz (revizyon_id, belge_id, ozet, motor, kutu_x_mm, kutu_y_mm, kutu_z_mm, obb_a_mm, obb_b_mm, obb_c_mm, cap_mm, obb_yon,
       hacim_mm3, alan_mm2, govde_sayisi, kapali, ucgen_sayisi, hesap_suresi_ms)
     VALUES ($1, 1, $2, 'deneme', 40, 20, 10, 40, 20, 10, 22.3607, '{1,0,0,0,1,0,0,0,1}', 8000, 2800, 1, true, 12, 1)`,
    [revizyonId, 'a'.repeat(64)],
  );
  const imza = (revizyonId: number, surum: number | null = 1, vektor = '{0.5,0.25,1}'): Promise<unknown> => o().sahip.sorgu(
    `INSERT INTO geometri_sekil_imzasi (revizyon_id, imza_surumu, analiz_zamani, donel, kaba, vektor)
     SELECT revizyon_id, $2, hesap_zamani, false, false, $3::numeric[] FROM geometri_analiz WHERE revizyon_id = $1`,
    [revizyonId, surum, vektor],
  );
  const sayi = async (revizyonId: number): Promise<number> =>
    (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM geometri_sekil_imzasi WHERE revizyon_id = $1', [revizyonId]))!.n;

  before(async () => { ortam = await testVeritabaniKur('geometri_imza'); });
  after(async () => { await ortam?.kaldir(); });

  test('tablo boş başlar; analizsiz imza yazılamaz (yabancı anahtar)', async () => {
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM geometri_sekil_imzasi'))!.n, 0);
    await assert.rejects(o().sahip.sorgu(
      "INSERT INTO geometri_sekil_imzasi (revizyon_id, imza_surumu, analiz_zamani, donel, kaba, vektor) VALUES (9001, 1, now(), false, false, '{1}')",
    ), /geometri_sekil_imzasi_revizyon_id_fkey/);
  });

  test('analiz başına tek imza; sürüm boş ya da sıfır olamaz; vektör boş olamaz', async () => {
    await analiz(101);
    await imza(101);
    await assert.rejects(imza(101), /geometri_sekil_imzasi_pkey/);
    await analiz(102);
    await assert.rejects(imza(102, null), /imza_surumu/);
    await assert.rejects(imza(102, 0), /geometri_sekil_imzasi_surum/);
    await assert.rejects(imza(102, 1, '{}'), /geometri_sekil_imzasi_vektor/);
    assert.equal(await sayi(102), 0);
  });

  test('analiz silinince imzası da silinir; yeniden analiz (aynı revizyon) imzayı kilitlemez', async () => {
    await analiz(201);
    await imza(201);
    await o().sahip.sorgu("UPDATE geometri_analiz SET hesap_zamani = hesap_zamani + interval '1 second' WHERE revizyon_id = 201");
    const eski = await o().sahip.tek<{ eski: boolean }>(
      'SELECT i.analiz_zamani < a.hesap_zamani AS eski FROM geometri_sekil_imzasi i JOIN geometri_analiz a USING (revizyon_id) WHERE revizyon_id = 201',
    );
    assert.equal(eski!.eski, true, 'yeniden analiz imzayı eski gösterir');
    await o().sahip.sorgu('DELETE FROM geometri_analiz WHERE revizyon_id = 201');
    assert.equal(await sayi(201), 0);
  });
});
