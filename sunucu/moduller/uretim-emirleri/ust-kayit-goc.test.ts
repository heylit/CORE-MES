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
const UST_KAYIT_GOCU = '_uretim_emirleri_ust_kayit.sql';

// 4282: üst kayıt sütunu dolu tabloda eski emirleri değiştirmez; adet 0 yalnız üst kayıtta, eksi adet hiç olmaz.
describe('4282 üst kayıt göçü dolu tabloda (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';

  before(async () => {
    ortam = await testSemasiAc('ustkayitgoc');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-ustkayit-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('eski emirler üst kayıt değil; adet 0 yalnız üst kayıtta', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, vt, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(UST_KAYIT_GOCU));
    assert.ok(goc, 'üst kayıt göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });

    const kisi = await vt.tx((db) => yoneticiOlustur(db, { ad: 'uk-kisi', kullaniciAdi: 'uk-kisi', parola: 'dogru-parola-1' }));
    const merkez = (await sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('UKM', 'Deneme') RETURNING id"))!.id;
    const ist = (await sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('UKM1', 'Deneme', $1) RETURNING id", [merkez]))!.id;
    const ekle = async (adet: number, ustKayit?: boolean): Promise<{ id: number }> => (await sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id${ustKayit === undefined ? '' : ', ust_kayit'})
       VALUES ('ORN-UK', 'Deneme', $1, $2, $3${ustKayit === undefined ? '' : ', $4'}) RETURNING id`, ustKayit === undefined ? [adet, ist, kisi] : [adet, ist, kisi, ustKayit]))!;
    await ekle(5);
    await assert.rejects(ekle(0), /uretim_emri_adet_pozitif/, 'göçten önce adet 0 yok');
    const once = await sahip.sorgu<{ id: number; adet: number }>('SELECT id, adet FROM uretim_emri ORDER BY id');

    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [goc]);

    assert.deepEqual(await sahip.sorgu('SELECT id, adet FROM uretim_emri ORDER BY id'), once, 'eski emirlerin adedi değişmez');
    assert.deepEqual(await sahip.sorgu('SELECT DISTINCT ust_kayit AS "ustKayit" FROM uretim_emri'), [{ ustKayit: false }], 'eski emirler üst kayıt değil');
    await assert.rejects(ekle(0), /uretim_emri_adet_pozitif/, 'üst kayıt olmayan emirde adet 0 olmaz');
    await assert.rejects(ekle(0, false), /uretim_emri_adet_pozitif/);
    await assert.rejects(ekle(-1, true), /uretim_emri_adet_pozitif/, 'üst kayıtta da eksi adet olmaz');
    const ust = await ekle(0, true);
    assert.equal((await sahip.tek<{ ust_kayit: boolean }>('SELECT ust_kayit FROM uretim_emri WHERE id = $1', [ust.id]))!.ust_kayit, true);
    await ekle(3, true);
  });
});
