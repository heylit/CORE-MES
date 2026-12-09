import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const BESLEME_GOCU = '_uretim_emirleri_besleme_bagi.sql';

// 4309 D2 (T8, r2): var olan emirlerde bağ boş; bağ düğümsüz, kendine ya da yok emre yazılmaz; ana emir silinince bağ düşer, düğüm kalır.
describe('4309 besleme bağı göçü dolu tabloda (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';

  before(async () => {
    ortam = await testSemasiAc('beslemegoc');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-besleme-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('eski emirler bağsız; kısıtlar bozuk bağı reddeder, geçerliyi alır; ana emir silinince bağ NULL, düğüm kalır', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, vt, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(BESLEME_GOCU));
    assert.ok(goc, 'besleme bağı göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });

    const kisi = await vt.tx((db) => yoneticiOlustur(db, { ad: 'bb-kisi', kullaniciAdi: 'bb-kisi', parola: 'dogru-parola-1' }));
    const merkez = (await sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('BBM', 'Deneme') RETURNING id"))!.id;
    const ist = (await sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('BBM1', 'Deneme', $1) RETURNING id", [merkez]))!.id;
    const ekle = async (): Promise<number> => (await sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ORN-BB', 'Deneme', 4, $1, $2) RETURNING id", [ist, kisi]))!.id;
    const eski = await ekle();

    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [goc]);
    assert.deepEqual(await sahip.sorgu('SELECT besledigi_emir_id, besledigi_dugum FROM uretim_emri WHERE id = $1', [eski]),
      [{ besledigi_emir_id: null, besledigi_dugum: null }]);

    const ana = await ekle();
    const alt = await ekle();
    const bagla = (id: number, emir: number | null, dugum: string | null) =>
      sahip.sorgu('UPDATE uretim_emri SET besledigi_emir_id = $2, besledigi_dugum = $3 WHERE id = $1', [id, emir, dugum]);
    await assert.rejects(bagla(alt, ana, null), /uretim_emri_besleme_tutarli/);
    await assert.rejects(bagla(alt, alt, '0.1'), /uretim_emri_besleme_kendine_degil/);
    await assert.rejects(bagla(alt, ana, '0'), /uretim_emri_besleme_dugum_bicimi/);
    await assert.rejects(bagla(alt, ana, '1.2'), /uretim_emri_besleme_dugum_bicimi/);
    await assert.rejects(bagla(alt, 2_000_000_000, '0.1'), /uretim_emri_besledigi_emir/);
    await bagla(alt, ana, '0.1.2');
    // Bağı düşmüş emir düğümünü iz olarak taşıyabilir.
    await bagla(eski, null, '0.3');

    await sahip.sorgu('DELETE FROM uretim_emri WHERE id = $1', [ana]);
    assert.deepEqual(await sahip.sorgu('SELECT besledigi_emir_id, besledigi_dugum FROM uretim_emri WHERE id = $1', [alt]),
      [{ besledigi_emir_id: null, besledigi_dugum: '0.1.2' }]);
    const dizin = await sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname = $1 AND indexname = 'uretim_emri_besledigi_emir_idx'", [sema]);
    assert.equal(dizin?.n, 1);
  });
});
