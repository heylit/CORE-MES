import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

// 4341 D2 (T7 göç C): ilk ödeme listesi yalnız boş tabloya yazılır. Göçten önce ekrandan doldurulmuş tablo (ya da ikinci koşu)
// satır kazanmaz, var olan satır değişmez. Boş tablo hali odeme.test.ts'te (bütün göçlerle kurulan veritabanı).
const GOC_KLASORU = fileURLToPath(new URL('../../../gocler/', import.meta.url));
const ILK_LISTE = '_siparisler_odeme_secenegi_ilk_liste.sql';

describe('4341 göç C: ilk ödeme listesi dolu tabloya yazmaz', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  let goc = '';
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  before(async () => {
    ortam = await testSemasiAc('odmilk');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-odmilk-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    goc = hepsi.find((ad) => ad.endsWith(ILK_LISTE)) ?? '';
    assert.ok(goc, 'ilk liste göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
  });
  after(async () => {
    await ortam?.kaldir();
    if (klasor) await rm(klasor, { recursive: true, force: true });
  });

  test('göçten önce eklenmiş tek satır kalır; ilk liste eklenmez, satır değişmez', async () => {
    await o().sahip.sorgu("INSERT INTO siparisler_odeme_secenegi (tur, ad, vadeli, aktif, sira) VALUES ('yontem', 'ORN Senet', false, false, 7)");
    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    const uygulanan = await gocleriUygula(o().ayar, klasor, { sema: o().sema });
    assert.deepEqual(uygulanan, [goc]);
    const satirlar = await o().sahip.sorgu<{ tur: string; ad: string; aktif: boolean; sira: number; surum: number }>(
      'SELECT tur, ad, aktif, sira, surum FROM siparisler_odeme_secenegi ORDER BY id',
    );
    assert.deepEqual(satirlar.map((s) => ({ ...s })), [{ tur: 'yontem', ad: 'ORN Senet', aktif: false, sira: 7, surum: 1 }]);
  });
});
