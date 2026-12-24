import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC = '_kalite_merkezi_proses_operasyon_kimligi.sql';

describe('kalite merkezi - proses satırı operasyon kimliği göçü dolu tabloda (4999, gerçek PostgreSQL)', () => {
  test('numarayı ilk resimden beri tek operasyon taşıdıysa kimlik dolar; numara el değiştirdiyse ya da rotada yoksa boş kalır; satır silinmez', async () => {
    const ortam = await testSemasiAc('kmprosesgoc');
    const klasor = await mkdtemp(join(tmpdir(), 'tmiv2-kmproses-'));
    try {
      const { ayar, sema, sahip } = ortam;
      const hepsi = (await readdir(GOC_KLASORU)).filter((x) => x.endsWith('.sql')).sort();
      const goc = hepsi.find((x) => x.endsWith(GOC));
      assert.ok(goc, 'göç bulunamadı');
      for (const x of hepsi.filter((y) => y < goc)) await copyFile(join(GOC_KLASORU, x), join(klasor, x));
      await gocleriUygula(ayar, klasor, { sema });

      const kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'kp-kisi', kullaniciAdi: 'kp-kisi', parola: 'dogru-parola-1' }));
      await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('KP-', 0)");
      const kart = (await sahip.tek<{ no: number }>(
        `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
         VALUES ('kp-1', 'mamul', 'KP-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'kp-1', com: { ad: 'Deneme mamul' } }), kisi]))!.no;
      const op = new Map<string, number>();
      // Adımlar [OP numarası, operasyon]; defterdeki kayıtlı numara operasyonun ilk aldığı numaradır.
      const revizyon = async (harf: string, gun: string | null, adimlar: readonly (readonly [number, string])[], rota: number | null = null): Promise<void> => {
        const id = (await sahip.tek<{ id: number }>(
          "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id, rota_id) VALUES ($1, 'mamul', $2, $3, $4) RETURNING id", [kart, harf, kisi, rota]))!.id;
        for (const [i, [no, ad]] of adimlar.entries()) {
          if (!op.has(ad)) {
            op.set(ad, (await sahip.tek<{ id: number }>(
              'INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, $2, $3) RETURNING id', [kart, 100 + op.size, id]))!.id);
          }
          await sahip.sorgu(
            `INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad, ayar_suresi_dk, birim_sure_dk, operasyon_id)
             VALUES ($1, $2, $3, $4, 1, $5, NULL, 1, $6)`, [id, kart, no, i + 1, ad, op.get(ad)]);
        }
        if (gun === null) return;
        await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onay_bekliyor', gonderen_kisi_id = $2, gonderme = now() WHERE id = $1", [id, kisi]);
        await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onayli', onaylayan_kisi_id = $2, onaylama = now(), dort_gozsuz_onay = true WHERE id = $1", [id, kisi]);
        await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onayli' WHERE malzeme_id = $1 AND durum = 'yururlukte' AND rota_id = (SELECT rota_id FROM rota_revizyonu WHERE id = $2)", [kart, id]);
        await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'yururlukte', yururluge_alan_kisi_id = $2, yururluge_alma = $3 WHERE id = $1", [id, kisi, gun]);
      };
      // A ilk resimden önce yürürlükten kalktı: OP 30'un o günkü sahibi aday değildir.
      await revizyon('A', '2026-01-01T08:00:00Z', [[10, 'torna'], [20, 'freze'], [30, 'kaplama']]);
      await revizyon('B', '2026-02-01T08:00:00Z', [[10, 'torna'], [20, 'freze']]);
      // Ürünün ikinci rotası standart rotanın revizyonunu yürürlükten kaldırmaz: OP 20'nin o günkü sahibi freze adaydır.
      const ikinci = (await sahip.tek<{ id: number }>("INSERT INTO rota_tanimi (malzeme_id, ad, acan_kisi_id) VALUES ($1, 'ORN ikinci', $2) RETURNING id", [kart, kisi]))!.id;
      await revizyon('A', '2026-02-15T08:00:00Z', [[50, 'ikinci']], ikinci);
      const belge = (await sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('Deneme resmi', 'teknik-resim', $1) RETURNING id", [kisi]))!.id;
      await sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES (repeat('a', 64), 10, 'pdf', $1)", [kisi]);
      const resim = (await sahip.tek<{ id: number }>(
        `INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id, eklendi)
         VALUES ($1, 'resim', $2, repeat('a', 64), 'Deneme resmi', $3, $3, '2026-03-01T08:00:00Z') RETURNING id`, [kart, belge, kisi]))!.id;
      // C'de taşlama başa girdi: OP 20 freze iken torna oldu, OP 10 torna iken taşlama oldu, OP 30 yalnız freze.
      await revizyon('C', '2026-04-01T08:00:00Z', [[10, 'taslama'], [20, 'torna'], [30, 'freze']]);
      // Yürürlüğe hiç alınmamış taslağın numaraları aday değildir.
      await revizyon('D', null, [[10, 'torna'], [20, 'freze'], [30, 'taslama']]);
      for (const [i, no] of [10, 20, 30, 90].entries()) {
        await sahip.sorgu("INSERT INTO kalite_merkezi_proses_karakteristigi (resim_id, sira, op_no, karakteristik, guncelleyen_id) VALUES ($1, $2, $3, 'ORN- k', $4)", [resim, i + 1, no, kisi]);
      }

      await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
      assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [goc]);
      assert.deepEqual(
        await sahip.sorgu('SELECT op_no AS op, operasyon_id AS k FROM kalite_merkezi_proses_karakteristigi WHERE resim_id = $1 ORDER BY sira', [resim]),
        [{ op: 10, k: null }, { op: 20, k: null }, { op: 30, k: op.get('freze') }, { op: 90, k: null }]);
    } finally {
      await rm(klasor, { recursive: true, force: true });
      await ortam.kaldir();
    }
  });
});
