import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

// 4877: kurul imzaları var olan rollere, elle değiştirilmiş yetki tablosunun üstüne gelir. Dağılımın kendisini
// araclar/yetki-matrisi.test.ts satır satır ölçer.
const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC = '_kisiler_kurul_imza_yetkileri.sql';

describe('Kurul imza yetkileri göçü (4877, gerçek PostgreSQL)', () => {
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
    ortam = await testSemasiAc('kurulyetkigoc');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-kurulyetkigoc-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    goc = hepsi.find((ad) => ad.endsWith(GOC)) ?? '';
    assert.ok(goc, 'Kurul imza yetkileri göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
  });
  afterEach(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
    ortam = undefined;
  });

  test('KR-17: ekrandan verilmiş satırlar olduğu gibi kalır; göç yalnız eksik satırları ekler, rol açmaz, kişi atamaz', async () => {
    await o().sahip.sorgu(
      `INSERT INTO rol_islemi (rol_id, islem) SELECT r.id, m.islem FROM (VALUES
         ('uretim_muduru', 'kalite-merkezi.kurul-uretim'), ('operator', 'kalite-merkezi.kurul-cam')) AS m (kod, islem) JOIN rol r ON r.kod = m.kod`);
    const [once, kisiOnce, rolOnce] = [await satirlar(), await o().sahip.sorgu('SELECT * FROM kisi_rolu'), await o().sahip.sorgu('SELECT * FROM rol ORDER BY id')];
    await gocuUygula();
    const sonra = await satirlar();
    assert.deepEqual(once.filter((s) => !sonra.includes(s)), [], 'eski satır silinmez');
    assert.deepEqual(sonra.filter((s) => !once.includes(s)), [
      'cam kalite-merkezi.kurul-cam', 'cam sayfa.onaylar', 'genel_mudur kalite-merkezi.kurul-genel-mudur', 'kalite kalite-merkezi.kurul-kalite',
      'mudur kalite-merkezi.kurul-kalite-yonetim', 'satin_alma kalite-merkezi.kurul-satin-alma', 'satin_alma_muduru kalite-merkezi.kurul-satin-alma',
    ]);
    assert.deepEqual([await o().sahip.sorgu('SELECT * FROM kisi_rolu'), await o().sahip.sorgu('SELECT * FROM rol ORDER BY id')], [kisiOnce, rolOnce]);
  });

  test('KR-17: beklenen rol yoksa göç hangi rol olduğunu söyleyerek durur ve hiçbir satır yazmaz', async () => {
    await o().sahip.sorgu("UPDATE rol SET kod = 'cam_eski' WHERE kod = 'cam'");
    const once = await satirlar();
    await assert.rejects(gocuUygula(), /Beklenen rol bulunamadı: cam/);
    assert.deepEqual(await satirlar(), once);
  });
});
