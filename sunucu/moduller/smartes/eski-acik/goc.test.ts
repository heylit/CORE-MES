import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc, type TestVeritabani } from '#cekirdek/test-vt.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../../gocler/', import.meta.url));
// Birleştirme göçü yeniden damgalar; dosya sonuyla bulunur.
const GOC_SONU = '_smartes_eski_acik.sql';

describe('SmartES\'te açık kalan eski işler göçü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  before(async () => {
    ortam = await testSemasiAc('smartes_eski_acik_goc');
    klasor = await mkdtemp(join(tmpdir(), 'eski-acik-goc-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('5424 K12: yalnız SmartES\'in kabul ettiği, kapanmamış ve elle eşlenmemiş iş imlenir; giden satırları değişmez, silinen satırın imi de gider', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(GOC_SONU))!;
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });
    await sahip.sorgu(`INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, ozet, durum, son_deneme, son_hata, sonraki_deneme, smartes_id, bag_zamani) VALUES
      (1, 'ORN-1', '[]', 'gonderildi', now(), NULL, NULL, NULL, NULL), (2, 'ORN-2', '[]', 'hata', now(), 'ORN', now(), NULL, NULL), (3, 'ORN-3', '[]', 'hata', now(), 'ORN', NULL, NULL, NULL),
      (4, 'ORN-4', '[]', 'kapandi', now(), NULL, NULL, NULL, NULL), (5, 'ORN-5', NULL, 'hata', now(), 'ORN', now(), NULL, NULL), (6, 'ORN-6', '[]', 'gonderildi', now(), NULL, NULL, 9, now())`);
    const gidenler = () => sahip.sorgu('SELECT * FROM smartes_giden ORDER BY is_emri_id');
    const once = await gidenler();
    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [goc]);
    const imler = () => sahip.sorgu<{ id: number; istendi: Date | null }>('SELECT is_emri_id AS id, istendi FROM smartes_eski_acik ORDER BY 1');
    assert.deepEqual([await imler(), await gidenler()], [[1, 2, 3].map((id) => ({ id, istendi: null })), once]);
    await sahip.sorgu('DELETE FROM smartes_giden WHERE is_emri_id = 2');
    assert.deepEqual((await imler()).map((x) => x.id), [1, 3]);
  });
});
