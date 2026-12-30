import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../../kisiler/disari.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../../gocler/', import.meta.url));
const IZ_GOCU = '_kalite_merkezi_olcum_izi.sql';

describe('ölçüm izi göçü dolu tabloda (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  before(async () => {
    ortam = await testSemasiAc('olcumizigoc');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-olcum-izi-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('A2 eski ölçümün değeri değişmez, izi boş kalır; göçten sonra yazılan ölçüm izli sayılır', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, vt, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(IZ_GOCU));
    assert.ok(goc, 'ölçüm izi göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });

    const kisi = await vt.tx((db) => yoneticiOlustur(db, { ad: 'oi-kisi', kullaniciAdi: 'oi-kisi', parola: 'dogru-parola-1' }));
    const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await sahip.tek<{ id: number }>(sql, p))!.id;
    const merkez = await tek("INSERT INTO is_merkezi (kod, ad) VALUES ('OIM', 'Deneme') RETURNING id");
    const ist = await tek("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('OII', 'Deneme', $1) RETURNING id", [merkez]);
    const emir = await tek("INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, istasyon_id) VALUES ('ORN-OI', 'Deneme', 9, $1, $2) RETURNING id", [kisi, ist]);
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORNOI-', 1)");
    const kart = await tek(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-oi', 'mamul', 'ORNOI-', 1, 'aktif', '{"id":"orn-oi","com":{"ad":"ORN parça"}}', $1, $1) RETURNING no AS id`, [kisi]);
    const ozet = 'a'.repeat(64);
    await sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 10, 'pdf', $2)", [ozet, kisi]);
    const belge = await tek("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN resim', 'teknik-resim', $1) RETURNING id", [kisi]);
    const resim = await tek(
      "INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, 'ORN resim', $4, $4) RETURNING id", [kart, belge, ozet, kisi]);
    const balon = await tek("INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, 1, 'Ø10', 9.95, 10.05, $2) RETURNING id", [resim, kisi]);
    const olc = (deger: string) => sahip.sorgu(
      "INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, uygun, kaynak, kisi_id) VALUES ($1, $2, $3::numeric, true, 'operator', $4)", [balon, emir, deger, kisi]);
    await olc('10.01');
    const oku = () => sahip.sorgu<{ satir: Record<string, unknown> }>(
      "SELECT to_jsonb(o) - 'is_emri_id' - 'makine_id' - 'olcu_aleti_id' - 'iz_tutuldu' - 'parca_sirasi' - 'parti' AS satir FROM kalite_merkezi_olcum o ORDER BY id");
    const once = await oku();
    assert.equal(once.length, 1);

    await gocleriUygula(ayar, GOC_KLASORU, { sema });
    assert.deepEqual(await oku(), once);
    await olc('10.02');
    assert.deepEqual(await sahip.sorgu('SELECT deger::text, is_emri_id AS ie, makine_id AS m, olcu_aleti_id AS a, iz_tutuldu AS iz, parca_sirasi AS sira, parti FROM kalite_merkezi_olcum ORDER BY id'),
      [{ deger: '10.01', ie: null, m: null, a: null, iz: null, sira: null, parti: null }, { deger: '10.02', ie: null, m: null, a: null, iz: true, sira: null, parti: null }]);
  });
});
