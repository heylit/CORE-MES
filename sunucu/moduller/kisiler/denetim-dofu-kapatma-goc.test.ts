import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

// 4881 D3b: izin elle değiştirilmiş yetki tablosunun üstüne gelir. Dağılımın kendisini araclar/yetki-matrisi.test.ts ölçer.
const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC = '_kisiler_denetim_dofu_kapatma.sql';

describe('Denetim DÖF kapatma izni göçü (4881, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  let goc = '';
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const satirlar = async (): Promise<string[]> => (await o().sahip.sorgu<{ s: string }>(
    "SELECT r.kod || ' ' || ri.islem AS s FROM rol_islemi ri JOIN rol r ON r.id = ri.rol_id ORDER BY 1")).map((x) => x.s);
  async function gocuUygula(): Promise<void> {
    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    await gocleriUygula(o().ayar, klasor, { sema: o().sema });
  }

  beforeEach(async () => {
    ortam = await testSemasiAc('dofkapatmagoc');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-dofkapatmagoc-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    goc = hepsi.find((ad) => ad.endsWith(GOC)) ?? '';
    assert.ok(goc, 'Denetim DÖF kapatma göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
  });
  afterEach(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
    ortam = undefined;
  });

  test('ekrandan verilmiş satır kalır, yalnız eksik satır eklenir; rol açılmaz, kişi atanmaz', async () => {
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'kalite-merkezi.denetim-dofu-kapat' FROM rol WHERE kod IN ('genel_mudur', 'mudur')");
    const [once, kisiOnce, rolOnce] = [await satirlar(), await o().sahip.sorgu('SELECT * FROM kisi_rolu'), await o().sahip.sorgu('SELECT * FROM rol ORDER BY id')];
    await gocuUygula();
    const sonra = await satirlar();
    assert.deepEqual(once.filter((s) => !sonra.includes(s)), []);
    assert.deepEqual(sonra.filter((s) => !once.includes(s)), ['genel_mudur_yardimcisi kalite-merkezi.denetim-dofu-kapat']);
    assert.deepEqual([await o().sahip.sorgu('SELECT * FROM kisi_rolu'), await o().sahip.sorgu('SELECT * FROM rol ORDER BY id')], [kisiOnce, rolOnce]);
  });

  test('beklenen rol yoksa göç adını söyleyerek durur ve hiçbir satır yazmaz', async () => {
    await o().sahip.sorgu("UPDATE rol SET kod = 'gmy_eski' WHERE kod = 'genel_mudur_yardimcisi'");
    const once = await satirlar();
    await assert.rejects(gocuUygula(), /Beklenen rol bulunamadı: genel_mudur_yardimcisi/);
    assert.deepEqual(await satirlar(), once);
  });
});
