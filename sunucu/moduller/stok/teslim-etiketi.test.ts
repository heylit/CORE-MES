import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { teslimEtiketleri } from './disari.ts';

// 4404 (Risk k2): malzeme etiketinin lotu teslimin partisinden; parti boşsa emrin tek açık refakat partisinden, birden çoksa boş.
// Emir kimlikleri uydurmadır (stok emri yabancı anahtarsız tutar); rota okunamayınca adım no boş kalır. Veriler ORN-.
describe('4404 teslim etiketi değerleri (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let kisi = 0;
  let malzeme = 0;
  let kaynak = 0;
  let hedef = 0;
  let sira = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const id = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const parti = (lot: string): Promise<number> => id('INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3) RETURNING id', [malzeme, kisi, lot]);
  const refakat = async (emir: number, lot: string, durum: 'acik' | 'iptal' = 'acik'): Promise<void> => {
    sira += 1;
    await o().sahip.sorgu(
      `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id, durum, iptal_eden_kisi_id, iptal_zamani)
       VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $6 = 'iptal' THEN $5::int END, CASE WHEN $6 = 'iptal' THEN now() END)`,
      [emir, sira, malzeme, await parti(lot), kisi, durum]);
  };
  const teslim = async (p: { partiId?: number | null; emir?: number | null }): Promise<number> => {
    sira += 1;
    return id(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, parti_id, kaynak_konum_id, hedef_konum_id, uretim_emri_id, gonderen_kisi_id)
       VALUES ($1, $2, $3, 40, $4, $5, $6, $7, $8) RETURNING id`,
      [`TS-${String(900000 + sira)}`, `orn-ts-${String(sira)}`, malzeme, p.partiId ?? null, kaynak, hedef, p.emir ?? null, kisi]);
  };
  const lotu = async (teslimId: number): Promise<string | null> => (await o().vt.tx((db) => teslimEtiketleri(db, [teslimId])))[0]!.lotNo;

  before(async () => {
    ortam = await testVeritabaniKur('stok_teslim_etiketi');
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Örnek Yönetici', kullaniciAdi: 'tsetiket', parola: 'dogru-parola-1' }));
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TSE-', 0)");
    malzeme = await id(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('tse-1', 'hammadde', 'TSE-', 1, 'aktif', $1, $2, $2) RETURNING no AS id`, [JSON.stringify({ id: 'tse-1', com: { ad: 'Örnek çubuk' } }), kisi]);
    const depo = await id("INSERT INTO stok_depo (kod, ad) VALUES ('TSE', 'Örnek depo') RETURNING id", []);
    kaynak = await id("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, 'TSE-01', 'depo_zemini', 'Örnek zemin 1') RETURNING id", [depo]);
    hedef = await id("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, 'TSE-02', 'depo_zemini', 'Örnek zemin 2') RETURNING id", [depo]);
  });
  after(async () => { await ortam?.kaldir(); });

  test('k2: lot teslimin partisinden; parti boşsa emrin tek açık refakat partisinden, iki açık partide boş', async () => {
    assert.equal(await lotu(await teslim({ partiId: await parti('ORN-LT-1') })), 'ORN-LT-1');
    await refakat(2147000101, 'ORN-LT-2');
    await refakat(2147000101, 'ORN-LT-9', 'iptal');
    assert.equal(await lotu(await teslim({ emir: 2147000101 })), 'ORN-LT-2', 'iptal parti sayılmaz');
    await refakat(2147000102, 'ORN-LT-3');
    await refakat(2147000102, 'ORN-LT-4');
    assert.equal(await lotu(await teslim({ emir: 2147000102 })), null, 'iki lotlu emirde lot uydurulmaz');
    assert.equal(await lotu(await teslim({})), null);
  });

  test('değerler teslim kaydından; rota okunamayınca adım no boş, olmayan kimlik sonuçta yok', async () => {
    const t = await teslim({ emir: 2147000103 });
    const [e, ...kalan] = await o().vt.tx((db) => teslimEtiketleri(db, [t, t, 2147000000]));
    assert.equal(kalan.length, 0);
    assert.equal(e!.no.startsWith('TS-'), true);
    assert.equal(Number(e!.miktar), 40);
    assert.equal(e!.malzemeAd, 'Örnek çubuk');
    assert.equal(e!.gonderenAd, 'Örnek Yönetici');
    assert.deepEqual([e!.kaynak, e!.hedef], [{ ad: 'Örnek zemin 1', opNo: null }, { ad: 'Örnek zemin 2', opNo: null }]);
    assert.equal(e!.statuAd, null);
  });
});
