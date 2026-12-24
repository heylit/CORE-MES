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

// NC programı operasyon kimliği göçü (4996) dolu tabloda: kimlik yalnız numarayı programın açılışı ile son kaydı arasında tek operasyon taşımış olabilirse dolar.
const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const KIMLIK_GOCU = '_proses_nc_operasyon_kimligi.sql';

interface Revizyon { harf: string; acilma: string; alma: string | null; sirali: number[] }

describe('NC programı operasyon kimliği göçü dolu tabloda (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  before(async () => {
    ortam = await testSemasiAc('prnckim');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-prnckim-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('NO-3 numarayı tek operasyon taşımışsa dolar; son kayda dek el değiştiren, revizyonu yeniden yürürlüğe alınan, adı aynı operasyonda çakışan ve rotada geçmeyen boş kalır; ikinci rota aday değildir; durum ve sürüm yazılmaz', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, vt, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(KIMLIK_GOCU));
    assert.ok(goc, 'kimlik göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });

    const kisi = await vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'prnckim', parola: 'dogru-parola-1' }));
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('NCK-', 0) ON CONFLICT (onek) DO NOTHING");
    async function yururlugeAl(id: number, alma: string): Promise<void> {
      await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onayli' WHERE durum = 'yururlukte' AND rota_id = (SELECT rota_id FROM rota_revizyonu WHERE id = $1)", [id]);
      await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'yururlukte', yururluge_alan_kisi_id = $2, yururluge_alma = $3 WHERE id = $1", [id, kisi, alma]);
    }
    async function revizyonYaz(no: number, defter: Map<number, number>, r: Revizyon, rotaId: number | null = null): Promise<void> {
      const id = (await sahip.tek<{ id: number }>(
        "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id, acilma, rota_id) VALUES ($1, 'mamul', $2, $3, $4, $5) RETURNING id", [no, r.harf, kisi, r.acilma, rotaId]))!.id;
      for (const op of r.sirali) {
        if (!defter.has(op)) defter.set(op, (await sahip.tek<{ id: number }>('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, $2, $3) RETURNING id', [no, op, id]))!.id);
      }
      for (const [i, op] of r.sirali.entries()) {
        await sahip.sorgu(
          `INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad, birim_sure_dk, operasyon_id) VALUES ($1, $2, $3, $4, 1, 'ORN adım', 1, $5)`,
          [id, no, (i + 1) * 10, i + 1, defter.get(op)]);
      }
      if (r.alma === null) return;
      await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onay_bekliyor', gonderen_kisi_id = $2, gonderme = now() WHERE id = $1", [id, kisi]);
      await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onayli', onaylayan_kisi_id = $2, onaylama = now(), dort_gozsuz_onay = true WHERE id = $1", [id, kisi]);
      await yururlugeAl(id, r.alma);
    }
    // Her revizyon adımlarını operasyonun defter numarasıyla sırayla sayar; ekrandaki numara 10, 20, 30 diye verilir.
    async function parca(sira: number, revizyonlar: Revizyon[]) {
      const no = (await sahip.tek<{ no: number }>(
        `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
         VALUES ($1, 'mamul', 'NCK-', $2, 'aktif', $3, $4, $4) RETURNING no`,
        [`nck-${String(sira)}`, sira, JSON.stringify({ id: `nck-${String(sira)}`, com: { ad: 'ORN NC deneme' } }), kisi]))!.no;
      const defter = new Map<number, number>();
      for (const r of revizyonlar) await revizyonYaz(no, defter, r);
      return { no, defter, k: (op: number) => defter.get(op)! };
    }
    const program = async (no: number, op: number | null, ad: string, acilis: string, kayit: string, durum = 'onayli') => (await sahip.tek<{ id: number }>(
      `INSERT INTO proses_nc_programi (malzeme_id, op_no, ad, durum, surum, olusturan_kisi_id, olusturma, guncelleyen_kisi_id, guncelleme, onaylayan_kisi_id, onay)
       VALUES ($1, $2, $3, $4, 3, $5, $6, $5, $7, CASE WHEN $4 = 'onayli' THEN $5::int END, CASE WHEN $4 = 'onayli' THEN $7::timestamptz END) RETURNING id`,
      [no, op, ad, durum, kisi, acilis, kayit]))!.id;
    const gun = (g: string) => `2026-${g}T08:00:00Z`;
    // B'de 10 ile 20 yer değişir.
    const A = { harf: 'A', acilma: gun('11-15'), alma: gun('11-20'), sirali: [10, 20] };
    const B = { harf: 'B', acilma: gun('11-30'), alma: gun('12-01'), sirali: [20, 10] };
    const p = await parca(1, [A, B, { harf: 'C', acilma: gun('12-08'), alma: null, sirali: [30, 20, 10] }]);
    const [once, sonra, arada, yok, bos] = [
      await program(p.no, 10, 'ORN-1.H', gun('11-25'), gun('11-26')), await program(p.no, 10, 'ORN-2.H', gun('12-05'), gun('12-20')),
      await program(p.no, 10, 'ORN-3.H', gun('11-25'), gun('12-05')), await program(p.no, 30, 'ORN-4.H', gun('12-05'), gun('12-20')),
      await program(p.no, null, 'ORN-5.H', gun('12-05'), gun('12-20')),
    ];
    // Aynı operasyona önce 10, dizilince 20 numarasıyla aynı adla yazılmış iki program; kullanımdan kalkmış olan öbürünü engellemez.
    const [cift1, cift2] = [await program(p.no, 10, 'ORN-ÇİFT.H', gun('11-25'), gun('11-26')), await program(p.no, 20, 'orn-çift.h', gun('12-05'), gun('12-06'))];
    const [eski, yeni] = [await program(p.no, 10, 'ORN-6.H', gun('11-25'), gun('11-26'), 'eski'), await program(p.no, 20, 'ORN-6.H', gun('12-05'), gun('12-06'))];
    // Program A yürürlükteyken yazıldı; A sonradan yeniden yürürlüğe alındığı için tarihi programdan sonradır, Z tek aday sanılmamalıdır.
    const g = await parca(2, [{ harf: 'Z', acilma: gun('10-20'), alma: gun('11-01'), sirali: [20, 10] }, A, { ...B, sirali: [10, 20, 30] }]);
    const geri = await program(g.no, 10, 'ORN-7.H', gun('11-22'), gun('11-24'));
    await yururlugeAl((await sahip.tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND harf = 'A'", [g.no]))!.id, gun('12-10'));
    // Ürünün ikinci rotasındaki 10 aday değildir: NC sayfası yalnız Standart rotayı gösterir.
    const i = await parca(3, [A]);
    const ikinciRota = (await sahip.tek<{ id: number }>("INSERT INTO rota_tanimi (malzeme_id, ad, acan_kisi_id) VALUES ($1, 'ORN ikinci', $2) RETURNING id", [i.no, kisi]))!.id;
    await revizyonYaz(i.no, i.defter, { ...A, sirali: [40] }, ikinciRota);
    const iki = await program(i.no, 10, 'ORN-8.H', gun('11-25'), gun('11-26'));
    // Aynı operasyonda aynı adla ama başka revizyona yazılmış iki program çakışmaz.
    const [revB, revC] = [await program(p.no, 10, 'ORN-9.H', gun('11-25'), gun('11-26')), await program(p.no, 20, 'ORN-9.H', gun('12-05'), gun('12-06'))];
    await sahip.sorgu("UPDATE proses_nc_programi SET cizim_revizyon_kodu = CASE id WHEN $1 THEN 'B' ELSE 'C' END WHERE id IN ($1, $2)", [revB, revC]);
    const disi = () => sahip.sorgu('SELECT id, op_no, durum, surum, guncelleme, onay FROM proses_nc_programi ORDER BY id');
    const oncesi = await disi();

    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [goc]);

    const kimlik = new Map((await sahip.sorgu<{ id: number; k: number | null }>('SELECT id, operasyon_id AS k FROM proses_nc_programi')).map((x) => [x.id, x.k]));
    assert.deepEqual([once, sonra, arada, yok, bos].map((id) => kimlik.get(id)), [p.k(10), p.k(20), null, null, null], 'numara, programın yazıldığı günkü operasyona bağlanır');
    assert.deepEqual([cift1, cift2, eski, yeni].map((id) => kimlik.get(id)), [null, null, p.k(10), p.k(10)]);
    assert.equal(kimlik.get(geri), null, 'yeniden yürürlüğe alınan revizyon adaydan düşmez');
    assert.equal(kimlik.get(iki), i.k(10), 'ikinci rota belirsizlik doğurmaz');
    assert.deepEqual(await disi(), oncesi);
    assert.deepEqual([revB, revC].map((id) => kimlik.get(id)), [p.k(10), p.k(10)], 'başka revizyonun programı engel değildir');
    // Belirsiz programın eski numarası bir operasyon kimliğine eşit olsa da aynı adlı program çakışma sayılmaz.
    await sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) SELECT malzeme_id, $2, ilk_revizyon_id FROM rota_op_numarasi WHERE id = $1', [p.k(10), p.k(10)]);
    assert.ok(await program(p.no, p.k(10), 'ORN-1.H', gun('12-05'), gun('12-06')) > 0);
    // Belirsiz iki program aynı eski numarada aynı adı taşıyamaz.
    await assert.rejects(program(p.no, p.k(10), 'orn-1.h', gun('12-05'), gun('12-06')), (e: { constraint?: string }) => e.constraint === 'proses_nc_programi_ad_tekil');
    await assert.rejects(sahip.sorgu('UPDATE proses_nc_programi SET op_no = NULL WHERE id = $1', [once]), (e: { constraint?: string }) => e.constraint === 'proses_nc_programi_operasyon_butun');
  });
});
