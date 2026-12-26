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

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));

describe('5124 onayı kaldırma göçü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  let goc = '';
  before(async () => {
    ortam = await testSemasiAc('saokg');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-saokg-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    goc = hepsi.find((ad) => ad.endsWith('_satin_alma_onayi_kaldir.sql')) ?? '';
    assert.ok(goc, 'Göç bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
  });
  after(async () => { if (klasor) await rm(klasor, { recursive: true, force: true }); await ortam?.kaldir(); });

  test('T11: var olan defter ve teklif satırları aynı kalır, iki sütun boş gelir; işaret yalnız ret satırında ve vekaletsiz', async () => {
    const vt = ortam!.vt;
    const kisi = await vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'deneme-yonetici', parola: 'dogru-parola-1' }));
    const [talep, teklif, kalem] = [randomUUID(), randomUUID(), randomUUID()];
    await vt.sorgu(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2026, 1, 'ORN talep', $2, $2, 'degerlendirme')`, [talep, kisi]);
    await vt.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, birim) VALUES ($1, $2, 1, 'ORN kalem', 2, 'adet')", [talep, kalem]);
    await vt.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, tedarikci_adi, teklif_tarihi, para_birimi, kur) VALUES ($1, $2, 'ORN Tedarik', '2026-11-05', 'TRY', 1)", [talep, teklif]);
    await vt.sorgu('INSERT INTO satin_alma_teklif_satiri (talep_id, teklif_id, kalem_id, birim_fiyat) VALUES ($1, $2, $3, 10)', [talep, teklif, kalem]);
    for (const [tur, notu] of [['gonder', ''], ['ret', 'ORN eksik'], ['gonder', ''], ['onay', '']]) await vt.sorgu('INSERT INTO satin_alma_talep_onayi (talep_id, tur, kisi_id, notlar) VALUES ($1, $2, $3, $4)', [talep, tur, kisi, notu]);
    const satirlar = async () => [await vt.sorgu('SELECT * FROM satin_alma_talep_onayi ORDER BY id'), await vt.sorgu('SELECT * FROM satin_alma_teklif_satiri')] as Record<string, unknown>[][];
    const once = await satirlar();
    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(ortam!.ayar, klasor, { sema: ortam!.sema }), [goc]);
    const sonra = await satirlar();
    assert.deepEqual(sonra, [once[0]!.map((x) => ({ ...x, onay_kaldirma: null })), once[1]!.map((x) => ({ ...x, talep_degisimi: null }))]);
    const ekle = (tur: string, isaret: string, vekalet: number | null = null) =>
      vt.sorgu("INSERT INTO satin_alma_talep_onayi (talep_id, tur, kisi_id, notlar, onay_kaldirma, vekalet_id) VALUES ($1, $2, $3, 'ORN gerekçe', $4, $5)", [talep, tur, kisi, isaret, vekalet]);
    await assert.rejects(ekle('onay', 'kaldirma'), /satin_alma_talep_onayi_kaldirma/);
    await assert.rejects(ekle('ret', 'baska'), /satin_alma_talep_onayi_kaldirma/);
    await assert.rejects(ekle('ret', 'kaldirma', 1), /satin_alma_talep_onayi_kaldirma_vekaletsiz/);
    await ekle('ret', 'kaldirma');
    await ekle('ret', 'duzenleme');
    await assert.rejects(vt.sorgu("UPDATE satin_alma_teklif_satiri SET talep_degisimi = 'baska'"), /satin_alma_teklif_satiri_talep_degisimi/);
    await vt.sorgu("UPDATE satin_alma_teklif_satiri SET talep_degisimi = 'fiyat'");
    assert.deepEqual(await gocleriUygula(ortam!.ayar, klasor, { sema: ortam!.sema }), [], 'ikinci koşu göç uygulamaz');
  });
});
