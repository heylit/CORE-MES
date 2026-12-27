import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

// 4952: değişiklik yönetimi dağılımı, elle değiştirilmiş yetki tablosunun üstüne gelir. Dağılımın kendisini
// araclar/yetki-matrisi.test.ts satır satır ölçer.
const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC = '_kisiler_degisiklik_yetkileri.sql';

describe('Değişiklik yetkileri göçü (4952, gerçek PostgreSQL)', () => {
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
    ortam = await testSemasiAc('degisiklikyetki');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-degisiklikyetki-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    goc = hepsi.find((ad) => ad.endsWith(GOC)) ?? '';
    assert.ok(goc, 'Değişiklik yetkileri göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
  });
  afterEach(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
    ortam = undefined;
  });

  test('K41: ekrandan verilmiş satırlar olduğu gibi kalır; göç yalnız ekler, rol açmaz, kişi atamaz', async () => {
    await o().sahip.sorgu(
      `INSERT INTO rol_islemi (rol_id, islem) SELECT r.id, m.islem FROM (VALUES
         ('planlama_muduru', 'degisiklik-yonetimi.yayinla'), ('operator', 'degisiklik-yonetimi.kapat')) AS m (kod, islem) JOIN rol r ON r.kod = m.kod`);
    const [once, kisiOnce, rolOnce] = [await satirlar(), await o().sahip.sorgu('SELECT * FROM kisi_rolu'), await o().sahip.sorgu('SELECT * FROM rol ORDER BY id')];
    await gocuUygula();
    const sonra = await satirlar();
    assert.deepEqual(once.filter((s) => !sonra.includes(s)), [], 'eski satır silinmez');
    // Proses Mühendisi kurulda imzalamaz; birim adına imza ve ilk kilit yeni kimseye verilmez.
    const eklenen = sonra.filter((s) => !once.includes(s));
    assert.deepEqual(eklenen.filter((s) => /ccb-karar|konfigurasyon-kilitle/.test(s)), []);
    assert.deepEqual(eklenen.filter((s) => / degisiklik-yonetimi\.ccb-/.test(s)), [
      'cam degisiklik-yonetimi.ccb-tasarim', 'kalite degisiklik-yonetimi.ccb-kalite', 'planlama_muduru degisiklik-yonetimi.ccb-planlama',
      'planlama_proje degisiklik-yonetimi.ccb-planlama', 'uretim_muduru degisiklik-yonetimi.ccb-uretim',
    ]);
    assert.deepEqual([await o().sahip.sorgu('SELECT * FROM kisi_rolu'), await o().sahip.sorgu('SELECT * FROM rol ORDER BY id')], [kisiOnce, rolOnce]);
  });

  test('K41: beklenen rol yoksa göç hangi rol olduğunu söyleyerek durur ve hiçbir satır yazmaz', async () => {
    await o().sahip.sorgu("UPDATE rol SET kod = 'cam_eski' WHERE kod = 'cam'");
    const once = await satirlar();
    await assert.rejects(gocuUygula(), /Beklenen rol bulunamadı: cam/);
    assert.deepEqual(await satirlar(), once);
  });
});
