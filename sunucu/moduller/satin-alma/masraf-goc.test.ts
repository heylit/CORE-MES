import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));

test('5259 göçü: göçten önceki teklifte masraf satırı ve toplam değişmez, kime ödendiği boş kalır; yeni kutu toplama girer, eksi olamaz (gerçek PostgreSQL)', async () => {
  const ortam = await testSemasiAc('samasraf');
  const klasor = await mkdtemp(join(tmpdir(), 'tmiv2-samasraf-'));
  try {
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith('_satin_alma_baskasina_odenen_masraf.sql'));
    assert.ok(goc, 'masraf göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
    const talep = randomUUID(), kalemler = [randomUUID(), randomUUID()], teklifler = [randomUUID(), randomUUID()];
    await ortam.vt.tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'deneme-yonetici', parola: 'dogru-parola-1' });
      await db.sorgu("INSERT INTO satin_alma_talep (id, no, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id) VALUES ($1, 'ST-ORN-1', 2026, 7, 'Deneme talep', $2, $2)", [talep, k]);
      for (const [i, [id, miktar]] of ([[kalemler[0], 10], [kalemler[1], 4]] as const).entries()) await db.sorgu("INSERT INTO satin_alma_talep_kalemi (id, talep_id, sira, ad, miktar, birim) VALUES ($1, $2, $3, 'ORN kalem', $4, 'adet')", [id, talep, i + 1, miktar]);
      for (const [i, id] of teklifler.entries()) {
        await db.sorgu("INSERT INTO satin_alma_teklif (id, talep_id, sira, tedarikci_adi, teklif_tarihi, para_birimi, iskonto_yuzdesi, nakliye, nakliye_dahil, diger_masraf) VALUES ($1, $2, $3, 'ORN', '2026-12-01', 'TRY', 10, 15, $4, 170)", [id, talep, i + 1, i === 1]);
        for (const [k, fiyat] of [[kalemler[0], 10], [kalemler[1], 5]] as const) await db.sorgu('INSERT INTO satin_alma_teklif_satiri (talep_id, teklif_id, kalem_id, birim_fiyat) VALUES ($1, $2, $3, $4)', [talep, id, k, fiyat]);
      }
    });
    const oku = () => ortam.sahip.sorgu<{ satir: Record<string, unknown>; toplam: string }>(
      "SELECT to_jsonb(q) - 'baska_masraf' AS satir, satin_alma_teklif_toplami(talep_id, id)::text AS toplam FROM satin_alma_teklif q ORDER BY sira");
    const once = await oku();
    assert.deepEqual(once.map((x) => Number(x.toplam)), [293, 278]);
    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
    assert.deepEqual(await oku(), once);
    assert.deepEqual(await ortam.sahip.sorgu('SELECT DISTINCT baska_masraf AS b FROM satin_alma_teklif'), [{ b: null }]);
    await ortam.sahip.sorgu('UPDATE satin_alma_teklif SET diger_masraf = 50, baska_masraf = 120.5 WHERE id = $1', [teklifler[0]]);
    assert.deepEqual((await oku()).map((x) => Number(x.toplam)), [293.5, 278]);
    await assert.rejects(ortam.sahip.sorgu('UPDATE satin_alma_teklif SET baska_masraf = -0.01 WHERE id = $1', [teklifler[0]]), /satin_alma_teklif_baska_masraf/);
  } finally {
    await rm(klasor, { recursive: true, force: true });
    await ortam.kaldir();
  }
});
