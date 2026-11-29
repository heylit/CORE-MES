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

// PFMEA aksiyon göçü (3923-3, karar 3923 a) dolu tabloda: eski satırdaki tek aksiyon yeni tabloya kopyalanır (tür önleme, kapandı ise
// tamam); aksiyonsuz satıra aksiyon eklenmez; eski sütunlar olduğu gibi kalır. Veriler uydurmadır.
const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const AKSIYON_GOCU = '_proses_pfmea_aksiyon.sql';

describe('PFMEA aksiyon göçü dolu tabloda (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';

  before(async () => {
    ortam = await testSemasiAc('prpfaks');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-prpfaks-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('PA-1 eski aksiyon kopyalanır, eski sütun kalır; aksiyonsuz satır aksiyonsuz kalır; tamamlanma yalnız tamamda', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, vt, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(AKSIYON_GOCU));
    assert.ok(goc, 'aksiyon göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });

    const kisi = await vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'prpfaks', parola: 'dogru-parola-1' }));
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('PFA-', 0) ON CONFLICT (onek) DO NOTHING");
    const mm = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('pfa-1', 'mamul', 'PFA-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'pfa-1', com: { ad: 'PFMEA deneme' } }), kisi]))!.no;
    await sahip.sorgu('INSERT INTO proses_pfmea (malzeme_id, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ($1, $2, $2)', [mm, kisi]);
    await sahip.sorgu(
      `INSERT INTO proses_pfmea_satiri (malzeme_id, sira, hata_turu, aksiyon, aksiyon_sorumlu, aksiyon_son_gun, aksiyon_kapandi) VALUES
         ($1, 1, 'ORN çap büyük', 'ORN takım ömrü', 'ORN Proses', '2026-12-15', false),
         ($1, 2, 'ORN çapak', 'ORN pah kontrolü', NULL, NULL, true),
         ($1, 3, 'ORN yüzey', NULL, NULL, NULL, false)`,
      [mm],
    );

    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [goc]);

    assert.deepEqual(await sahip.sorgu(
      `SELECT satir_sira AS s, sira, tur, metin, sorumlu, son_gun::text AS son, durum, tamamlanma, kanit FROM proses_pfmea_aksiyon ORDER BY 1, 2`,
    ), [
      { s: 1, sira: 1, tur: 'onleme', metin: 'ORN takım ömrü', sorumlu: 'ORN Proses', son: '2026-12-15', durum: 'acik', tamamlanma: null, kanit: null },
      { s: 2, sira: 1, tur: 'onleme', metin: 'ORN pah kontrolü', sorumlu: null, son: null, durum: 'tamam', tamamlanma: null, kanit: null },
    ]);
    assert.deepEqual(await sahip.sorgu('SELECT sira, aksiyon, aksiyon_kapandi AS k, sonra_siddet AS ss FROM proses_pfmea_satiri ORDER BY sira'), [
      { sira: 1, aksiyon: 'ORN takım ömrü', k: false, ss: null }, { sira: 2, aksiyon: 'ORN pah kontrolü', k: true, ss: null }, { sira: 3, aksiyon: null, k: false, ss: null },
    ], 'eski sütunlar silinmez');
    await assert.rejects(sahip.sorgu("UPDATE proses_pfmea_aksiyon SET tamamlanma = '2026-12-01' WHERE satir_sira = 1"),
      (e: { constraint?: string }) => e.constraint === 'proses_pfmea_aksiyon_tamamlanma');
    await sahip.sorgu('DELETE FROM proses_pfmea_satiri WHERE malzeme_id = $1', [mm]);
    assert.equal((await sahip.sorgu('SELECT 1 FROM proses_pfmea_aksiyon')).length, 0, 'zincir silinince aksiyonu da gider');
  });
});
