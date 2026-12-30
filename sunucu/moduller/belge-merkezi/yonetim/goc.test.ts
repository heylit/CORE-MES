import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../../gocler/', import.meta.url));
// Birleştirme göçü yeniden damgalar; dosya sonuyla bulunur.
const GOC_SONU = '_belge_merkezi_formlar_merkezi.sql';

describe('Formlar Merkezi göçü (5680, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  before(async () => {
    ortam = await testSemasiAc('formgoc');
    klasor = await mkdtemp(join(tmpdir(), 'form-goc-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('madde 13: dolu veritabanında önceki belgenin durumu, sürümleri ve okuyanı aynı kalır; yeni sütunlar PDF ve onaylı yolu gösterir', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(GOC_SONU));
    if (goc === undefined) throw new Error('göç bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });
    const id = async (sql: string, d: readonly unknown[] = []) => (await sahip.tek<{ id: number }>(`${sql} RETURNING id`, [...d]))!.id;
    const kisi = await id("INSERT INTO kisi (ad) VALUES ('ORN-Kişi')");
    const bolum = await id("INSERT INTO formlar_kategori (kod, ad) VALUES ('ORN', 'ORN-Bölüm')");
    const belge = (numara: string, tur: string, kisitli: boolean) => id(
      'INSERT INTO belge_merkezi_yonetim_belgesi (numara, ad, tur, bolum_id, kisitli, goren_roller, olusturan_id) VALUES ($1, $1, $2, $3, $4, $5, $6)', [numara, tur, bolum, kisitli, kisitli ? [3] : [], kisi]);
    const surum = async (belgeId: number, rev: string, son: 'taslak' | 'onay-bekliyor' | 'yayinda') => {
      const s = await id("INSERT INTO belge_merkezi_yonetim_surumu (belge_id, rev_no, rev_tarihi, ozet, hazirlayan_id) VALUES ($1, $2, '2026-01-02', md5(random()::text), $3)", [belgeId, rev, kisi]);
      if (son === 'taslak') return;
      await sahip.sorgu("UPDATE belge_merkezi_yonetim_surumu SET durum = 'onay-bekliyor', gonderen_id = $2, gonderildi = now() WHERE id = $1", [s, kisi]);
      if (son === 'onay-bekliyor') return;
      await sahip.sorgu("UPDATE belge_merkezi_yonetim_surumu SET durum = 'eski' WHERE belge_id = $1 AND durum = 'yayinda'", [belgeId]);
      await sahip.sorgu("UPDATE belge_merkezi_yonetim_surumu SET durum = 'yayinda', numara = 'x', ad = 'x', yayimlayan_id = $2, yayimlandi = now() WHERE id = $1", [s, kisi]);
    };
    const a = await belge('ORN-1', 'prosedur', true);
    await surum(a, '00', 'yayinda');
    await surum(a, '01', 'yayinda');
    await surum(a, '02', 'taslak');
    await surum(await belge('ORN-2', 'is-akisi', false), '00', 'onay-bekliyor');
    const [YENI_BELGE, YENI_SURUM] = [['sistem_formu'], ['dosya_turu', 'asil_ozet', 'asil_turu', 'kagittan', 'geri_cevrilmisti']];
    const belgeler = () => sahip.sorgu<{ s: object }>('SELECT to_jsonb(b) - $1::text[] AS s FROM belge_merkezi_yonetim_belgesi b ORDER BY id', [YENI_BELGE]);
    const surumler = () => sahip.sorgu<{ s: object }>('SELECT to_jsonb(s) - $1::text[] AS s FROM belge_merkezi_yonetim_surumu s ORDER BY id', [YENI_SURUM]);
    const once = [await belgeler(), await surumler()];
    assert.deepEqual(once.map((l) => l.length), [2, 4]);

    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [goc]);
    assert.deepEqual([await belgeler(), await surumler()], once);
    assert.deepEqual(await sahip.sorgu('SELECT DISTINCT dosya_turu, asil_ozet, asil_turu, kagittan, geri_cevrilmisti FROM belge_merkezi_yonetim_surumu'), [{ dosya_turu: 'pdf', asil_ozet: null, asil_turu: null, kagittan: false, geri_cevrilmisti: false }]);
    await belge('ORN-3', 'form', false);
    await assert.rejects(belge('ORN-4', 'baska', false), /belge_merkezi_yonetim_belgesi_tur/);
  });
});
