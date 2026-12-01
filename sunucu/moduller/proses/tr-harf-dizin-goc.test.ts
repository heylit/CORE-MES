import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

// 4045: lower() Türkçe yerel ayarda I'yi ı'ya çevirdiği için harf farkıyla aynı ad iki kez girilebiliyordu.
// Tekil dizinler Türkçe büyük harfleri önce translate ile küçültür; sonuç harmanlama ayarına bağlı kalmaz.
const GERCEK_KLASOR = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC = '20261201100612_kalibrasyon_olcu_aleti_turu_ad_tek_tr_harf.sql';

describe('4045: Türkçe harfli tekil dizinler (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';

  const acik = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  before(async () => {
    ortam = await testSemasiAc('gocturkharf');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-gocturkharf-'));
  });

  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('harf farkıyla çift ad varken göç durur, yalnız kimlik yazar, veri değişmez; ayrılınca uygulanır ve ı/I, ş/Ş aynı sayılır', async () => {
    const hepsi = (await readdir(GERCEK_KLASOR)).filter((ad) => ad.endsWith('.sql')).sort();
    const sira = hepsi.indexOf(GOC);
    assert.equal(sira > 0, true, '4045 göçü bulunamadı');
    for (const ad of hepsi.slice(0, sira)) await copyFile(join(GERCEK_KLASOR, ad), join(klasor, ad));

    const { ayar, sema, vt } = acik();
    await gocleriUygula(ayar, klasor, { sema });
    const ekle = async (ad: string): Promise<number> =>
      (await vt.tek<{ id: number }>('INSERT INTO olcu_aleti_turu (ad) VALUES ($1) RETURNING id', [ad]))!.id;
    // Eski dizin (yalnız lower) bu ikisini ayrı sayar: lower('ORN-I') = 'orn-i', 'orn-ı' değişmez.
    const buyuk = await ekle('ORN-ALET-I');
    const kucuk = await ekle('orn-alet-ı');

    const hata = await gocleriUygula(ayar, GERCEK_KLASOR, { sema }).then(() => null, (h: unknown) => h);
    assert.ok(hata instanceof Error, 'göç durmalıydı');
    assert.match(hata.message, new RegExp(`\\(olcu_aleti_turu id\\): ${buyuk}, ${kucuk}\\.`));
    assert.doesNotMatch(hata.message, /ORN-ALET/i);
    assert.deepEqual(
      await vt.sorgu('SELECT ad FROM olcu_aleti_turu WHERE id = ANY($1::int[]) ORDER BY id', [[buyuk, kucuk]]),
      [{ ad: 'ORN-ALET-I' }, { ad: 'orn-alet-ı' }],
    );

    await vt.sorgu('UPDATE olcu_aleti_turu SET ad = $1 WHERE id = $2', ['orn-alet-2', kucuk]);
    await gocleriUygula(ayar, GERCEK_KLASOR, { sema });

    const tekrar = (ad: string) => assert.rejects(vt.sorgu('INSERT INTO olcu_aleti_turu (ad) VALUES ($1)', [ad]), /olcu_aleti_turu_ad_tek/);
    await tekrar('orn-alet-ı');
    await tekrar('ORN-ALET-İ');
    await ekle('ORN-ŞİŞE ÖLÇER');
    await tekrar('orn-şişe ölçer');
    await tekrar('ORN-ŞIŞE ÖLÇER');
  });

  test('lower() kullanan her tekil dizin Türkçe harfleri translate ile küçültür (yeni dizin de bu kalıba uyar)', async () => {
    const { vt } = acik();
    const dizinler = await vt.sorgu<{ ad: string; tanim: string }>(
      // Önce bu şemanın dizinleri ayrılır: pg_indexes tanımı süzgeçten önce çözebilir ve koşut testin o an düşürdüğü
      // şemadaki dizinde "could not open relation" verir (4077'de kararsız bulundu).
      `WITH bu AS MATERIALIZED (
         SELECT i.indexrelid AS oid, c.relname AS ad FROM pg_index i
           JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND i.indisunique
       ), tanimli AS MATERIALIZED (SELECT ad, pg_get_indexdef(oid) AS tanim FROM bu)
       SELECT ad, tanim FROM tanimli WHERE tanim LIKE '%lower(%' ORDER BY ad`,
    );
    assert.ok(dizinler.length >= 16, `beklenen en az 16 dizin, bulunan ${dizinler.length}`);
    const eksik = dizinler.filter((d) => !d.tanim.includes("translate(") || !d.tanim.includes("'IİıŞĞÜÖÇ'")).map((d) => d.ad);
    assert.deepEqual(eksik, [], `Türkçe harfleri translate(..., 'IİıŞĞÜÖÇ', 'iiişğüöç') ile küçültmeyen tekil dizin: ${eksik.join(', ')}`);
  });
});
