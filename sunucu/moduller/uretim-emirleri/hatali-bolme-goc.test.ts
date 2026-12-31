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
const BOLME_GOCU = '_uretim_emirleri_hatali_kaydi_bolme.sql';

describe('hatalı kaydı bölme göçü dolu tabloda (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  before(async () => {
    ortam = await testSemasiAc('hatalibolmegoc');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-hatali-bolme-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('kararsız, kararlı ve iptal edilmiş kayıt göçte değişmez; eski kararsız kayıt göçten sonra karar ve iptal alır', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, vt, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(BOLME_GOCU));
    assert.ok(goc, 'bölme göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });

    const kisi = await vt.tx((db) => yoneticiOlustur(db, { ad: 'hb-kisi', kullaniciAdi: 'hb-kisi', parola: 'dogru-parola-1' }));
    const merkez = (await sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('HBM', 'Deneme') RETURNING id"))!.id;
    const ist = (await sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('HBI', 'Deneme', $1) RETURNING id", [merkez]))!.id;
    const tip = (await sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('HB-TIP', 'ORN tipi', 'TAL') RETURNING id"))!.id;
    const neden = (await sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('HB-HN', 'ORN neden', 991) RETURNING id"))!.id;
    const e = (await sahip.tek<{ id: number }>("INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, istasyon_id) VALUES ('ORN-HB', 'Deneme', 9, $1, $2) RETURNING id", [kisi, ist]))!.id;
    const adim = async (sira: number) => (await sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, kisi_id) VALUES ($1, $2, $3, $4, 'ORN-OP', $5) RETURNING id", [e, sira, sira * 10, tip, kisi]))!.id;
    const ilk = await adim(1);
    const kayit = async (sira: number, adet: number) => (await sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, rework_is_emri_id, hurda_nedeni_id, adet, kisi_id)
       VALUES ($1, $2, $1, $3, $4, $5, $6, $7) RETURNING id`, [e, ilk, await adim(sira), await adim(sira + 1), neden, adet, kisi]))!.id;
    const [bekleyen, kararli, iptalli, sonra] = [await kayit(2, 4), await kayit(4, 1), await kayit(6, 2), await kayit(8, 1)];
    const HURDA = `UPDATE uretim_emirleri_hatali_kaydi SET karar = 'hurda', karar_kisi_id = $2, karar_zamani = now(), rework_is_emri_id = NULL WHERE id = $1`;
    const IPTAL = 'UPDATE uretim_emirleri_hatali_kaydi SET iptal_kisi_id = $2, iptal_zamani = now() WHERE id = $1';
    await sahip.sorgu(HURDA, [kararli, kisi]);
    await sahip.sorgu(IPTAL, [iptalli, kisi]);
    const oku = () => sahip.sorgu<{ satir: Record<string, unknown> }>(
      "SELECT to_jsonb(k) - 'ilk_adet' - 'bolunen_kayit_id' - 'kontrol_lotu_no' AS satir FROM uretim_emirleri_hatali_kaydi k ORDER BY id");
    const once = await oku();
    assert.equal(once.length, 4);

    await gocleriUygula(ayar, GOC_KLASORU, { sema });
    assert.deepEqual(await oku(), once);
    assert.deepEqual(await sahip.sorgu('SELECT DISTINCT ilk_adet, bolunen_kayit_id FROM uretim_emirleri_hatali_kaydi'), [{ ilk_adet: null, bolunen_kayit_id: null }]);
    await sahip.sorgu(HURDA, [bekleyen, kisi]);
    await sahip.sorgu(IPTAL, [sonra, kisi]);
    for (const id of [bekleyen, kararli, iptalli, sonra]) await assert.rejects(sahip.sorgu(HURDA, [id, kisi]), /yalnız kararsız|iptal edilen/);
  });
});
