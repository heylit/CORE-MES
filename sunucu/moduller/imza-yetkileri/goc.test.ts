import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
// Birleştirme göçü yeniden damgalar; dosya sonuyla bulunur.
const GOC_SONU = '_imza_yetkileri_tablolar.sql';

describe('imza yetkileri göçü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  before(async () => {
    ortam = await testSemasiAc('imzagoc');
    klasor = await mkdtemp(join(tmpdir(), 'imza-goc-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('T1: sayfa işlemi bayraksız her role eklenir; önceden verilmiş satırda göç durmaz, başka hiçbir rol satırı değişmez', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(GOC_SONU));
    if (goc === undefined) throw new Error('göç bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });
    await sahip.sorgu(`INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'sayfa.imza-yetkileri' FROM rol WHERE kod = 'kalite'`);
    const digerleri = () => sahip.sorgu(`SELECT rol_id, islem FROM rol_islemi WHERE islem <> 'sayfa.imza-yetkileri' ORDER BY rol_id, islem`);
    const once = await digerleri();
    assert.ok(once.length > 0);

    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [goc]);
    const roller = await sahip.sorgu<{ yonetici: boolean; var: boolean }>(
      `SELECT DISTINCT r.yonetici, EXISTS (SELECT 1 FROM rol_islemi ri WHERE ri.rol_id = r.id AND ri.islem = 'sayfa.imza-yetkileri') AS var FROM rol r ORDER BY 1`,
    );
    assert.deepEqual(roller, [{ yonetici: false, var: true }, { yonetici: true, var: false }]);
    assert.deepEqual(await digerleri(), once);
  });
});
