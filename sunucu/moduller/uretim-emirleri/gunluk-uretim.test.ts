import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { gunlukUretim } from './servis.ts';

// Ana sayfanın günlük üretimi: biten sayısı parçadır (emrin çıkış adımı), operasyon toplamı değildir.
describe('günlük biten parça (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let kisiId = 0;
  let istasyonId = 0;
  let tipId = 0;
  let malzemeNo = 0;
  let hurdaNedeni = 0;
  let sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kimlik = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const emir = (ek: { ust?: number; birlesmeOp?: number } = {}) => {
    sayac += 1;
    return kimlik(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, durum, ust_emir_id, bolunme_sira, birlesme_op_no)
       VALUES ($1, 'ORN-P', 'ORN-Parça', 10, $2, $3, 'planli', $4, $5, $6) RETURNING id`,
      [`ORN-GU-${sayac}`, kisiId, malzemeNo, ek.ust ?? null, ek.ust === undefined ? null : 1, ek.birlesmeOp ?? null]);
  };
  const adim = (emirId: number, sira: number, biten: number | null = null) => kimlik(
    `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id, durum, baslama, bitis, saglam_adet)
     VALUES ($1, $2, $2 * 10, $3, 'ORN-Adım', $4, CASE WHEN $5::int IS NULL THEN 'bekliyor' ELSE 'tamam' END,
             CASE WHEN $5::int IS NULL THEN NULL ELSE now() END, CASE WHEN $5::int IS NULL THEN NULL ELSE now() END, $5) RETURNING id`,
    [emirId, sira, tipId, istasyonId, biten]);
  const say = (emirId: number, isEmriId: number | null, adet: number, tur: 'saglam' | 'hurda' = 'saglam', kaynak: 'gecmis' | null = null) => o().sahip.sorgu(
    `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme, is_emri_id, kaynak)
     VALUES ($1, $2, $3, $4, $5, $6, $5 < 0, $7, $8)`,
    [emirId, kisiId, istasyonId, tur, adet, tur === 'hurda' ? hurdaNedeni : null, isEmriId, kaynak]);
  // Sayım defterinden satır silinmez: her test kendi eklediğini, başındaki toplama göre okur.
  let baslangic = { biten: 0, islenen: 0, hurda: 0 };
  const toplam = async () => {
    const { gunler } = await gunlukUretim(o().vt, 1);
    assert.ok(gunler.length <= 1);
    return gunler[0] ?? { biten: 0, islenen: 0, hurda: 0 };
  };
  const bugun = async () => {
    const t = await toplam();
    return { biten: t.biten - baslangic.biten, islenen: t.islenen - baslangic.islenen, hurda: t.hurda - baslangic.hurda };
  };

  before(async () => {
    ortam = await testVeritabaniKur('gunluk_uretim');
    kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    tipId = await kimlik("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORN-GUT', 'ORN tipi', 'TAL') RETURNING id");
    const merkez = await kimlik("INSERT INTO is_merkezi (kod, ad) VALUES ('ORN-GUM', 'ORN merkez') RETURNING id");
    istasyonId = await kimlik("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ORN-GUI', 'ORN istasyon', $1) RETURNING id", [merkez]);
    hurdaNedeni = await kimlik("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-GUH', 'ORN neden', 972) RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('GU-', 0) ON CONFLICT (onek) DO NOTHING");
    malzemeNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('gu-1', 'mamul', 'GU-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'gu-1', com: { ad: 'ORN-Mamul' } }), kisiId]))!.no;
  });
  beforeEach(async () => { baslangic = await toplam(); });
  after(async () => { await ortam?.kaldir(); });

  test('üç adımdan geçen parça bir kez biter; düzeltme düşer, hurda her adımdan toplanır', async () => {
    const e = await emir();
    const [a, b, c] = [await adim(e, 1), await adim(e, 2), await adim(e, 3)];
    await say(e, a, 10);
    await say(e, a, 1, 'hurda');
    assert.deepEqual(await bugun(), { biten: 0, islenen: 10, hurda: 1 }, 'ilk adımda parça bitmez, gün yine listededir');
    await say(e, b, 9);
    await say(e, b, 2, 'hurda');
    await say(e, c, 8);
    await say(e, c, -1);
    assert.deepEqual(await bugun(), { biten: 7, islenen: 26, hurda: 3 });
  });

  test('üst emre katılacak kolun son adımı bitiş değildir; kendi yolunda biten partininki bitiştir', async () => {
    const ust = await emir();
    await adim(ust, 1);
    const son = await adim(ust, 3);
    const kol = await emir({ ust, birlesmeOp: 30 });
    await say(kol, await adim(kol, 2), 4);
    assert.deepEqual(await bugun(), { biten: 0, islenen: 4, hurda: 0 });
    await say(ust, son, 10);
    const parti = await emir({ ust });
    await adim(parti, 1);
    await say(parti, await adim(parti, 2), 5);
    assert.deepEqual(await bugun(), { biten: 15, islenen: 19, hurda: 0 });
  });

  test('sayım satırı olmayan çıkış adımı (fason, kontrol) bittiği gün kapanış sağlamıyla girer; ara adımı girmez', async () => {
    const e = await emir();
    await adim(e, 2, 8);
    await adim(e, 1, 9);
    assert.deepEqual(await bugun(), { biten: 8, islenen: 0, hurda: 0 });
    const sayimli = await emir();
    await say(sayimli, await adim(sayimli, 1, 6), 6);
    assert.deepEqual(await bugun(), { biten: 14, islenen: 6, hurda: 0 }, 'sayımı olan adımın kapanışı ikinci kez eklenmez');
  });

  test('geçmiş girişi hiçbir yoldan girmez; adımsız emrin sayımı bitiştir', async () => {
    const e = await emir();
    await say(e, await adim(e, 1, 3), 3, 'saglam', 'gecmis');
    assert.deepEqual(await bugun(), { biten: 0, islenen: 0, hurda: 0 });
    await say(await emir(), null, 2);
    assert.deepEqual(await bugun(), { biten: 2, islenen: 2, hurda: 0 });
  });
});
