import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

// 4429: firma ve dönem sütunları yalnız eklenir. Eski satırlar boş damgayla kalır, sayıları ve Logo bağları değişmez; tekil dizin eski
// satırlar arasında eskisi gibi tekildir. Veriler uydurmadır (ORN-).
const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC = '20261213031500_satin_alma_logo_donem.sql';

describe('4429 göç: satın alma Logo bağına firma ve dönem (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';

  before(async () => {
    ortam = await testSemasiAc('salogodonem');
    klasor = await mkdtemp(join(tmpdir(), 'sa-logo-donem-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('eski satırlar boş damgayla kalır, sayılar ve bağlar değişmez; damgasız iki aynı bağ yine reddedilir, damgalı yenisi kabul edilir', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, vt, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    assert.ok(hepsi.includes(GOC), 'göç bulunamadı');
    for (const ad of hepsi.filter((a) => a < GOC)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });

    const kisi = await vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'salogodonem', parola: 'dogru-parola-1' }));
    const firma = (await sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN tedarik', 'tedarikci', $1) RETURNING id", [kisi]))!.id;
    await sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1)', [firma]);
    const talepler = [randomUUID(), randomUUID()];
    for (const [i, id] of talepler.entries()) {
      await sahip.sorgu(
        `INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, logo_kayit_no, logo_gonderim_durumu)
         VALUES ($1, 2026, $2, 'ORN talep', $3, $3, 'siparis_verildi', $4, $5)`, [id, i + 1, kisi, i === 0 ? '9' : null, i === 0 ? 'gonderildi' : null]);
    }
    const teklif = randomUUID();
    await sahip.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, firma_id, teklif_tarihi, para_birimi) VALUES ($1, $2, $3, '2026-01-01', 'TRY')", [talepler[0], teklif, firma]);
    await sahip.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, '2026-01-01')", [talepler[0], teklif]);
    await sahip.sorgu(
      "INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_no, logo_kayit_no, logo_gonderim_durumu, logo_gonderim_zamani) VALUES ($1, $2, 'ORN-SP-1', 'ORN-L-1', '9', 'gonderildi', now())",
      [talepler[0], teklif]);
    const durum = async () => ({
      talep: await sahip.sorgu('SELECT id, logo_kayit_no FROM satin_alma_talep ORDER BY sira'),
      siparis: await sahip.sorgu('SELECT talep_id, logo_kayit_no FROM satin_alma_siparis'),
    });
    const once = await durum();

    await copyFile(join(GOC_KLASORU, GOC), join(klasor, GOC));
    assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [GOC]);
    assert.deepEqual(await durum(), once, 'satır sayısı ve bağlar değişmez');
    const damgalar = await sahip.sorgu<{ f: number | null; d: number | null }>(
      `SELECT logo_firma AS f, logo_donem AS d FROM satin_alma_talep UNION ALL SELECT logo_firma, logo_donem FROM satin_alma_siparis
       UNION ALL SELECT logo_firma, logo_donem FROM satin_alma_siparis_grubu`);
    assert.ok(damgalar.length === 3 && damgalar.every((x) => x.f === null && x.d === null), JSON.stringify(damgalar));

    // Tekil dizin: damgasız ikinci '9' reddedilir (eskisi gibi), damgalı '9' kabul edilir; dönemsiz firma ya da firmasız dönem yazılmaz.
    const bagla = (id: string, f: number | null, d: number | null) =>
      sahip.sorgu("UPDATE satin_alma_talep SET logo_kayit_no = '9', logo_gonderim_durumu = 'gonderildi', logo_firma = $2, logo_donem = $3 WHERE id = $1", [id, f, d]);
    await assert.rejects(bagla(talepler[1]!, null, null), (e: { constraint?: string }) => e.constraint === 'satin_alma_talep_logo_kayit_no_tek');
    await assert.rejects(bagla(talepler[1]!, null, 2), (e: { constraint?: string }) => e.constraint === 'satin_alma_talep_logo_donem');
    await assert.rejects(bagla(talepler[1]!, 0, 2), (e: { constraint?: string }) => e.constraint === 'satin_alma_talep_logo_firma');
    await bagla(talepler[1]!, 1, 2);
    assert.equal((await sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM satin_alma_talep WHERE logo_kayit_no = '9'"))!.n, 2);
  });
});
