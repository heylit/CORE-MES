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

// 5164: parça kolu kısıtı dolu tabloda gevşer; açık kolların satırları değişmez, yarım yazılmış parça kolu yine reddedilir.
describe('5164 dal içi kol göçü dolu tabloda (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';

  before(async () => {
    ortam = await testSemasiAc('dalicikolgoc');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-dalicikol-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('var olan kollar aynen kalır; çarpanı 1 olan parça kolu yazılabilir', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, vt, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith('_uretim_emirleri_dal_ici_kol.sql'));
    assert.ok(goc, 'dal içi kol göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });

    const kisi = await vt.tx((db) => yoneticiOlustur(db, { ad: 'dk-kisi', kullaniciAdi: 'dk-kisi', parola: 'dogru-parola-1' }));
    const merkez = (await sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('DKM', 'Deneme') RETURNING id"))!.id;
    const ist = (await sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('DKM1', 'Deneme', $1) RETURNING id", [merkez]))!.id;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('DKG-', 1) ON CONFLICT (onek) DO NOTHING", []);
    const kart = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('dkg-1', 'mamul', 'DKG-', 1, 'aktif', '{"id":"dkg-1","com":{"ad":"Deneme"}}', $1, $1) RETURNING no`, [kisi]))!.no;
    const ekle = async (adet: number, ust: number | null = null, parca: number | null = null, carpan: number | null = null): Promise<number> => (await sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, malzeme_no, adet, istasyon_id, acan_id, ust_emir_id, bolunme_sira, parca_emir_id, parca_carpani)
       VALUES ('ORN-DK', 'Deneme', $7, $1, $2, $3, $4, CASE WHEN $4::int IS NOT NULL THEN 1 END, $5, $6) RETURNING id`, [adet, ist, kisi, ust, parca, carpan, kart]))!.id;
    const ana = await ekle(5);
    await ekle(2, ana);
    await ekle(3, ana, ana, 3);
    await assert.rejects(ekle(1, ana, ana, 1), /uretim_emri_parca_kolu/, 'göçten önce çarpan 1 yok');
    const oku = () => sahip.sorgu('SELECT * FROM uretim_emri ORDER BY id', []);
    const once = await oku();

    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [goc]);
    assert.equal(once.length, 3);
    assert.deepEqual(await oku(), once);
    await ekle(1, ana, ana, 1);
    for (const [ust, parca, carpan] of [[ana, ana, 0], [ana, ana, null], [ana, null, 1], [null, ana, 1]] as const) {
      await assert.rejects(ekle(1, ust, parca, carpan), /uretim_emri_parca_kolu/, JSON.stringify([ust, parca, carpan]));
    }
  });
});
