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

// PFMEA operasyon kimliği göçü (4991) dolu tabloda: kimlik yalnız numarayı PFMEA'nın ömründe tek operasyon taşımışsa dolar, tahmin yoktur.
const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const KIMLIK_GOCU = '_proses_pfmea_operasyon_kimligi.sql';

describe('PFMEA operasyon kimliği göçü dolu tabloda (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  before(async () => {
    ortam = await testSemasiAc('prpfkim');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-prpfkim-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('PO-1 tek operasyonun taşıdığı numara dolar; el değiştiren, rotada hiç geçmeyen ve boş numara boş kalır; PFMEA öncesi revizyon ve açık taslak sayılmaz; sürüm ve yayın değişmez', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, vt, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(KIMLIK_GOCU));
    assert.ok(goc, 'kimlik göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });

    const kisi = await vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'prpfkim', parola: 'dogru-parola-1' }));
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('PFK-', 0) ON CONFLICT (onek) DO NOTHING");
    // Her revizyon adımlarını operasyonun defter numarasıyla sırayla sayar; ekrandaki numara 10, 20, 30 diye verilir.
    async function parca(sira: number, pfmeaAcilisi: string, revizyonlar: { harf: string; alma: string | null; sirali: number[] }[]) {
      const no = (await sahip.tek<{ no: number }>(
        `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
         VALUES ($1, 'mamul', 'PFK-', $2, 'aktif', $3, $4, $4) RETURNING no`,
        [`pfk-${String(sira)}`, sira, JSON.stringify({ id: `pfk-${String(sira)}`, com: { ad: 'ORN PFMEA deneme' } }), kisi]))!.no;
      const defter = new Map<number, number>();
      for (const r of revizyonlar) {
        const id = (await sahip.tek<{ id: number }>(
          "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', $2, $3) RETURNING id", [no, r.harf, kisi]))!.id;
        for (const op of r.sirali) {
          if (!defter.has(op)) defter.set(op, (await sahip.tek<{ id: number }>('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, $2, $3) RETURNING id', [no, op, id]))!.id);
        }
        for (const [i, op] of r.sirali.entries()) {
          await sahip.sorgu(
            `INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad, birim_sure_dk, operasyon_id) VALUES ($1, $2, $3, $4, 1, 'ORN adım', 1, $5)`,
            [id, no, (i + 1) * 10, i + 1, defter.get(op)]);
        }
        if (r.alma === null) continue;
        await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onay_bekliyor', gonderen_kisi_id = $2, gonderme = now() WHERE id = $1", [id, kisi]);
        await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onayli', onaylayan_kisi_id = $2, onaylama = now(), dort_gozsuz_onay = true WHERE id = $1", [id, kisi]);
        await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onayli' WHERE malzeme_id = $1 AND durum = 'yururlukte'", [no]);
        await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'yururlukte', yururluge_alan_kisi_id = $2, yururluge_alma = $3 WHERE id = $1", [id, kisi, r.alma]);
      }
      await sahip.sorgu('INSERT INTO proses_pfmea (malzeme_id, surum, olusturan_kisi_id, olusturma, guncelleyen_kisi_id) VALUES ($1, 4, $2, $3, $2)', [no, kisi, pfmeaAcilisi]);
      return { no, k: (op: number) => defter.get(op)! };
    }
    const A = { harf: 'A', alma: '2026-11-20T08:00:00Z', sirali: [10, 20, 40] };
    const B = { harf: 'B', alma: '2026-12-01T08:00:00Z', sirali: [10, 30, 20] };
    // Sonradan 10 ile 30 yer değişir; açık taslakta 20 başa alınmıştır ama kimse onu PFMEA ekranında görmemiştir.
    const gezen = await parca(1, '2026-12-05T08:00:00Z', [A, B, { harf: 'C', alma: '2026-12-10T08:00:00Z', sirali: [30, 10, 20] }, { harf: 'D', alma: null, sirali: [20, 30, 10] }]);
    const duran = await parca(2, '2026-12-05T08:00:00Z', [A, B]);
    for (const { no } of [gezen, duran]) {
      await sahip.sorgu(
        "INSERT INTO proses_pfmea_satiri (malzeme_id, sira, zincir_no, op_no, hata_turu) VALUES ($1, 1, 1, 10, 'ORN a'), ($1, 2, 2, 20, 'ORN b'), ($1, 3, 3, 30, 'ORN c'), ($1, 4, 4, NULL, 'ORN d')", [no]);
      await sahip.sorgu("INSERT INTO proses_pfmea_is_ogesi (malzeme_id, sira, op_no, tur, ad) VALUES ($1, 1, 10, 'makine', 'ORN-T01'), ($1, 2, 30, 'makine', 'ORN-T02'), ($1, 3, 40, 'insan', 'ORN')", [no]);
      await sahip.sorgu("INSERT INTO proses_pfmea_islev (malzeme_id, sira, op_no, is_ogesi_sira, metin) VALUES ($1, 1, 10, 1, 'ORN'), ($1, 2, 30, 2, 'ORN')", [no]);
    }
    await sahip.sorgu("INSERT INTO proses_pfmea_yayin (malzeme_id, revizyon, pfmea_surum, yayinlayan_kisi_id, icerik) VALUES ($1, 1, 4, $2, '{\"bicim\":1,\"pfmea\":{\"satirlar\":[{\"opNo\":10}]}}')", [gezen.no, kisi]);
    const yayin = () => sahip.sorgu('SELECT icerik::text AS icerik, xmin::text AS yazim FROM proses_pfmea_yayin');
    const once = await yayin();

    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [goc]);

    const oku = async (tablo: string, no: number) => (await sahip.sorgu<{ op: number | null; k: number | null }>(`SELECT op_no AS op, operasyon_id AS k FROM ${tablo} WHERE malzeme_id = $1 ORDER BY sira`, [no])).map((x) => [x.op, x.k]);
    assert.deepEqual(await oku('proses_pfmea_satiri', gezen.no), [[10, null], [20, null], [30, gezen.k(20)], [null, null]], 'yer değiştiren iki numara boş kalır');
    assert.deepEqual(await oku('proses_pfmea_is_ogesi', gezen.no), [[10, null], [30, gezen.k(20)], [40, null]]);
    assert.deepEqual(await oku('proses_pfmea_islev', gezen.no), [[10, null], [30, gezen.k(20)]]);
    assert.deepEqual(await oku('proses_pfmea_satiri', duran.no), [[10, duran.k(10)], [20, duran.k(30)], [30, duran.k(20)], [null, null]], 'numara, defterdeki değil ekrandaki operasyona bağlanır');
    assert.deepEqual(await sahip.sorgu('SELECT DISTINCT surum FROM proses_pfmea'), [{ surum: 4 }]);
    assert.deepEqual(await yayin(), once, 'yayın defteri yazılmaz');
    await assert.rejects(sahip.sorgu("UPDATE proses_pfmea_satiri SET op_no = NULL WHERE malzeme_id = $1 AND sira = 1", [duran.no]), (e: { constraint?: string }) => e.constraint === 'proses_pfmea_satiri_operasyon_butun');
  });
});
