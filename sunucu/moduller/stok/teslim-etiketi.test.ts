import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { etiketTeslimleri, teslimEtiketleri, uretimEtiketleri } from './disari.ts';

// 4404, 5703: malzeme etiketinin lotu yalnız teslimin partisinden; parti boşsa emrin açık kartı olsa da boş.
// Emirler rotasız açılır (rota okunamayınca adım no boş kalır). Basılacaklar'a yalnız istasyona yolda giden teslim düşer. Veriler ORN-.
describe('4404 teslim etiketi değerleri (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let kisi = 0;
  let malzeme = 0;
  let kaynak = 0;
  let hedef = 0;
  let istasyonKonumu = 0;
  let istasyon = 0;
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
  const emir = (): Promise<number> =>
    id("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ORN-P-1', 'Örnek parça', 5, $1, $2) RETURNING id", [istasyon, kisi]);
  // Gönderim sabit an: Basılacaklar penceresi saatten bağımsız sınanır.
  const teslim = async (p: { partiId?: number | null; emir?: number | null; hedef?: number; iptal?: boolean }): Promise<number> => {
    sira += 1;
    return id(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, parti_id, kaynak_konum_id, hedef_konum_id, uretim_emri_id, gonderen_kisi_id,
                                gonderim, durum, kapatan_kisi_id, kapanis)
       VALUES ($1, $2, $3, 40, $4, $5, $6, $7, $8, '2026-10-14T08:00:00Z', CASE WHEN $9 THEN 'iptal' ELSE 'yolda' END,
               CASE WHEN $9 THEN $8::int END, CASE WHEN $9 THEN '2026-10-14T09:00:00Z'::timestamptz END) RETURNING id`,
      [`TS-${String(900000 + sira)}`, `orn-ts-${String(sira)}`, malzeme, p.partiId ?? null, kaynak, p.hedef ?? hedef, p.emir ?? null, kisi, p.iptal === true]);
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
    const im = await id("INSERT INTO is_merkezi (kod, ad) VALUES ('TSEIM', 'Örnek merkez') RETURNING id", []);
    istasyon = await id("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('TSEIS', 'Örnek istasyon', $1, true) RETURNING id", [im]);
    // İstasyon konumu stok servisinde istasyondan doğar; burada doğrudan açılır.
    istasyonKonumu = await id("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) VALUES ($1, 'TSE-IST', 'istasyon', $2) RETURNING id", [depo, istasyon]);
  });
  after(async () => { await ortam?.kaldir(); });

  test('5703: lot teslimin partisinden; parti boşsa emrin kartı tek de olsa boş', async () => {
    assert.equal(await lotu(await teslim({ partiId: await parti('ORN-LT-1') })), 'ORN-LT-1');
    const tekLotlu = await emir();
    await refakat(tekLotlu, 'ORN-LT-2');
    await refakat(tekLotlu, 'ORN-LT-9', 'iptal');
    assert.equal(await lotu(await teslim({ emir: tekLotlu })), null, 'tek kartın lotu yazılmaz');
    const etiket = await id(
      `INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, uretim_emri_id, cikis_op_no, hedef_op_no, fason, miktar, kisi_id)
       VALUES ('ET-ORN-1', 'orn-et-1', $1, $2, $3, 10, 20, false, 4, $4) RETURNING id`, [istasyonKonumu, malzeme, tekLotlu, kisi]);
    assert.equal((await o().vt.tx((db) => uretimEtiketleri(db, [etiket])))[0]!.lotNo, null, 'teslimsiz üretim etiketinde de yazılmaz');
    const ikiLotlu = await emir();
    await refakat(ikiLotlu, 'ORN-LT-3');
    await refakat(ikiLotlu, 'ORN-LT-4');
    assert.equal(await lotu(await teslim({ emir: ikiLotlu })), null, 'iki lotlu emirde lot uydurulmaz');
    const yalnizIptal = await emir();
    await refakat(yalnizIptal, 'ORN-LT-5', 'iptal');
    assert.equal(await lotu(await teslim({ emir: yalnizIptal })), null, 'yalnız iptal partisi olan emirde lot boş');
    assert.equal(await lotu(await teslim({})), null);
  });

  test('4694: üretim lotunun işlenmiş parçası kendi parti numarasıyla durur; etikette lotun numarası yazar, eski (numarasız) kartta parti numarası kalır', async () => {
    const e = await emir();
    const islenmis = async (lot: string, uretimLotNo: string | null): Promise<number> => {
      sira += 1;
      const kart = await id(
        `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [e, sira, malzeme, await parti(`${lot}-HM`), kisi, uretimLotNo]);
      return id('INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no, refakat_partisi_id, uretim_emri_id) VALUES ($1, $2, $3, $4, $5) RETURNING id', [malzeme, kisi, lot, kart, e]);
    };
    assert.equal(await lotu(await teslim({ emir: e, partiId: await islenmis('ORN-LT-20', 'ORN-UL-20-A') })), 'ORN-UL-20-A');
    assert.equal(await lotu(await teslim({ emir: e, partiId: await islenmis('ORN-LT-21', null) })), 'ORN-LT-21');
  });

  test('değerler teslim kaydından; rota okunamayınca adım no boş, olmayan kimlik sonuçta yok', async () => {
    const t = await teslim({ emir: await emir() });
    const [e, ...kalan] = await o().vt.tx((db) => teslimEtiketleri(db, [t, t, 2147000000]));
    assert.equal(kalan.length, 0);
    assert.equal(e!.no.startsWith('TS-'), true);
    assert.equal(Number(e!.miktar), 40);
    assert.equal(e!.malzemeAd, 'Örnek çubuk');
    assert.equal(e!.gonderenAd, 'Örnek Yönetici');
    // 4475: zemin depo konumudur; ortak etikette "DEPO" yazar.
    assert.deepEqual([e!.kaynak, e!.hedef], [{ ad: 'Örnek zemin 1', opNo: null, depo: true }, { ad: 'Örnek zemin 2', opNo: null, depo: true, sevk: false }]);
    assert.equal(e!.statuAd, null);
    const istTeslim = await teslim({ hedef: istasyonKonumu });
    const [ist] = await o().vt.tx((db) => teslimEtiketleri(db, [istTeslim]));
    assert.equal(ist!.hedef.depo, false, 'istasyon konumu depo sayılmaz');
  });

  test("4871: istasyona ve depoya yolda giden teslim Basılacaklar'a düşer; iptal düşmez, pencereden eski düşmez", async () => {
    const yolda = await teslim({ hedef: istasyonKonumu });
    const iptal = await teslim({ hedef: istasyonKonumu, iptal: true });
    const depoya = await teslim({});
    const idler = async (baslangic: string): Promise<number[]> =>
      (await o().vt.tx((db) => etiketTeslimleri(db, baslangic))).map((t) => t.id).filter((i) => [yolda, iptal, depoya].includes(i));
    assert.deepEqual((await idler('2026-10-14T00:00:00Z')).sort((a, b) => a - b), [yolda, depoya]);
    assert.deepEqual(await idler('2026-10-15T00:00:00Z'), []);
  });
});
