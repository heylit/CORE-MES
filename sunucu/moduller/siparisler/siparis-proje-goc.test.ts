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

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC = '20261218150000_siparisler_siparis_proje.sql';

// 4612 a (D3, Risk plan 1): var olan siparişte başlık ana projeyi, kalem önce kendi emrinin projesini (en son emir), emirsizse başlığı alır;
// projesiz sipariş boş kalır; proje kodları ve bağlar değişmez.
describe('Sipariş projesi göçü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  let kisi = 0;
  let firma = 0;
  let malzeme = 0;
  let istasyon = 0;
  let sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const id = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const siparis = async (): Promise<number> => {
    sayac += 1;
    return id(`INSERT INTO siparisler_siparis (no, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
               VALUES ($1, $2, current_date, current_date, 20, $3) RETURNING id`, [`ORN-SG-${String(sayac)}`, firma, kisi]);
  };
  const kalem = (siparisId: number, sira: number): Promise<number> =>
    id('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar) VALUES ($1, $2, $3, 1) RETURNING id', [siparisId, sira, malzeme]);
  const proje = (siparisId: number | null): Promise<number> => {
    sayac += 1;
    return id("INSERT INTO projeler_proje (kod, ad, olusturan_id, kategori, firma_id, siparis_id) VALUES ($1, 'Deneme', $2, 'PRJ', $3, $4) RETURNING id",
      [`ORN-PG-${String(sayac)}`, kisi, firma, siparisId]);
  };
  const emir = (satirId: number, projeId: number): Promise<number> => {
    sayac += 1;
    return id(`INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, proje_id, siparis_satiri_id, istasyon_id)
               VALUES ($1, 'ORN-P', 'Deneme', 1, $2, $3, $4, $5) RETURNING id`, [`ORN-E-${String(sayac)}`, kisi, projeId, satirId, istasyon]);
  };

  before(async () => {
    ortam = await testSemasiAc('spgoc');
    klasor = await mkdtemp(join(tmpdir(), 'sp-goc-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    assert.ok(hepsi.includes(GOC), 'göç bulunamadı');
    const onune = `${String(BigInt(GOC.slice(0, 14)) - 1n)}_`;
    for (const ad of hepsi.filter((a) => a < GOC)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    for (const ad of hepsi.filter((a) => a > GOC)) await copyFile(join(GOC_KLASORU, ad), join(klasor, `${onune}${ad}`));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'spgoc', parola: 'dogru-parola-1' }));
    firma = await id("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, kisaltma) VALUES ('Deneme Müşteri', 'musteri', $1, 'DNM') RETURNING id", [kisi]);
    const im = await id("INSERT INTO is_merkezi (kod, ad) VALUES ('ORN-IM', 'Deneme merkezi') RETURNING id", []);
    istasyon = await id("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('ORNIST', 'Deneme tezgah', $1, true) RETURNING id", [im]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    malzeme = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-spgoc', 'mamul', 'ORN-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'orn-spgoc', com: { ad: 'Deneme' } }), kisi]))!.no;
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('başlık ana proje; kalem emrinin projesi (en son emir), emirsiz kalem başlığın; projesiz sipariş boş; bağlar ve kodlar aynen', async () => {
    const s1 = await siparis();
    const [k1, k2, k3] = [await kalem(s1, 1), await kalem(s1, 2), await kalem(s1, 3)];
    const ek = await proje(null);
    await o().sahip.sorgu('INSERT INTO projeler_proje_siparis (proje_id, siparis_id, ekleyen_id) VALUES ($1, $2, $3)', [ek, s1, kisi]);
    const ana = await proje(s1);
    const baska = await proje(null);
    await emir(k1, ek);
    await emir(k3, ana);
    await emir(k3, baska);
    const s2 = await siparis();
    const k4 = await kalem(s2, 1);
    // Test D3 bulgu 4: ana bağ ne en küçük ne en büyük proje numarası; başlık yine ana projedir.
    const s3 = await siparis();
    const onceEk = await proje(null);
    const ana3 = await proje(s3);
    const sonraEk = await proje(null);
    for (const p of [onceEk, sonraEk]) await o().sahip.sorgu('INSERT INTO projeler_proje_siparis (proje_id, siparis_id, ekleyen_id) VALUES ($1, $2, $3)', [p, s3, kisi]);
    const baglarOnce = await o().sahip.sorgu('SELECT proje_id, siparis_id, ana FROM projeler_proje_siparis ORDER BY proje_id, siparis_id');
    const kodlarOnce = await o().sahip.sorgu('SELECT id, kod, siparis_id FROM projeler_proje ORDER BY id');
    await copyFile(join(GOC_KLASORU, GOC), join(klasor, GOC));
    assert.deepEqual(await gocleriUygula(o().ayar, klasor, { sema: o().sema }), [GOC]);
    const baslik = await o().sahip.sorgu<{ id: number; proje_id: number | null }>('SELECT id, proje_id FROM siparisler_siparis WHERE id = ANY($1::int[]) ORDER BY id', [[s1, s2, s3]]);
    assert.deepEqual(baslik.map((r) => [r.id, r.proje_id]), [[s1, ana], [s2, null], [s3, ana3]], 'ana bağ önce gelir, sonra eklenen');
    const kalemler = await o().sahip.sorgu<{ id: number; proje_id: number | null }>('SELECT id, proje_id FROM siparisler_siparis_satiri WHERE id = ANY($1::int[]) ORDER BY id', [[k1, k2, k3, k4]]);
    assert.deepEqual(kalemler.map((r) => [r.id, r.proje_id]), [[k1, ek], [k2, ana], [k3, baska], [k4, null]]);
    assert.deepEqual(await o().sahip.sorgu('SELECT proje_id, siparis_id, ana FROM projeler_proje_siparis ORDER BY proje_id, siparis_id'), baglarOnce);
    assert.deepEqual(await o().sahip.sorgu('SELECT id, kod, siparis_id FROM projeler_proje ORDER BY id'), kodlarOnce);
  });
});
