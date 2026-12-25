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
import { logoTeklifSatirlari, teklifSurumleri } from './sorgular.ts';

const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC_SONU = '_siparisler_teklif_kalem_kumesi.sql';
const TABLOLAR = ['siparisler_teklif_satiri', 'siparisler_teklif_surumu', 'siparisler_teklif_fiyati'] as const;

// 4687 D2 (T1-T3): dolu tabloda göç; her teklif tek kümede kalır, içerik değişmez, kümeleri karıştıran kayıt yazılamaz.
describe('Teklif kalem kümesi göçü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  let goc = '';
  let kisi = 0;
  let firma = 0;
  let malzeme = 0;
  let sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const id = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const teklif = (): Promise<number> => {
    sayac += 1;
    return id("INSERT INTO siparisler_teklif (no, firma_id, baslik, olusturan_id) VALUES ($1, $2, 'ORN teklif', $3) RETURNING id", [`TK-2026-${String(900 + sayac)}`, firma, kisi]);
  };
  const satir = (teklifId: number, sira: number, miktar: string): Promise<number> =>
    id("INSERT INTO siparisler_teklif_satiri (teklif_id, sira, malzeme_no, tanim, miktar) VALUES ($1, $2, $3, 'ORN kalem', $4) RETURNING id", [teklifId, sira, malzeme, miktar]);
  const surum = async (teklifId: number, no: number, fiyatlar: readonly (readonly [number, string])[]): Promise<number> => {
    const v = await id('INSERT INTO siparisler_teklif_surumu (teklif_id, surum_no, iskonto_orani, olusturan_id) VALUES ($1, $2, 5, $3) RETURNING id', [teklifId, no, kisi]);
    for (const [s, f] of fiyatlar) await o().sahip.sorgu('INSERT INTO siparisler_teklif_fiyati (surum_id, satir_id, birim_fiyat) VALUES ($1, $2, $3)', [v, s, f]);
    return v;
  };
  // Göçün eklediği sütun dışında satırlar birebir aynı kalmalıdır.
  const dokum = async (): Promise<unknown[]> => {
    const sonuc: unknown[] = [];
    for (const t of TABLOLAR) sonuc.push(await o().sahip.sorgu(`SELECT to_jsonb(x) - 'kalem_kumesi' AS s FROM ${t} x ORDER BY to_jsonb(x)::text COLLATE "C"`));
    return sonuc;
  };
  const kisitAdi = (ad: string) => (h: unknown): boolean => {
    assert.equal((h as { constraint?: string }).constraint, ad);
    return true;
  };

  before(async () => {
    ortam = await testSemasiAc('tkkume');
    klasor = await mkdtemp(join(tmpdir(), 'tk-kume-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    goc = hepsi.find((ad) => ad.endsWith(GOC_SONU)) ?? '';
    assert.ok(goc, 'göç bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'tkkume', parola: 'dogru-parola-1' }));
    firma = await id("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, kisaltma) VALUES ('Deneme Müşteri', 'musteri', $1, 'DNM') RETURNING id", [kisi]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    malzeme = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-tkkume', 'mamul', 'ORN-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'orn-tkkume', com: { ad: 'Deneme' } }), kisi]))!.no;
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('sürümsüz, iki sürümlü ve siparişe dönmüş teklif tek kümede kalır; satırlar, fiyatlar ve toplamlar aynı; küme karıştıran kayıt reddedilir', async () => {
    const surumsuz = await teklif();
    await satir(surumsuz, 1, '3');
    const surumlu = await teklif();
    const [a, b] = [await satir(surumlu, 1, '40'), await satir(surumlu, 2, '7.5')];
    const v1 = await surum(surumlu, 1, [[a, '10'], [b, '20.25']]);
    await surum(surumlu, 2, [[a, '9'], [b, '18']]);
    const donmus = await teklif();
    const c = await satir(donmus, 1, '5');
    await surum(donmus, 1, [[c, '100']]);
    const siparis = await id(`INSERT INTO siparisler_siparis (no, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
      VALUES ('ORN-TK-1', $1, current_date, current_date, 20, $2) RETURNING id`, [firma, kisi]);
    await o().sahip.sorgu("UPDATE siparisler_teklif SET durum = 'siparis', kabul_surumu = 1, siparis_id = $2 WHERE id = $1", [donmus, siparis]);

    const once = await dokum();
    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(o().ayar, klasor, { sema: o().sema }), [goc]);
    assert.deepEqual(await dokum(), once);
    // Bugünkü sorgular sonradan eklenen onay nedeni tablosunu da okur.
    for (const ad of (await readdir(GOC_KLASORU)).filter((a) => a.endsWith('_siparisler_teklif_onay_nedeni.sql'))) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(o().ayar, klasor, { sema: o().sema });
    // %5 iskontoyla elle hesaplanan toplamlar: göçten önceki kayıt bugünkü sorgularla aynı tutarı ve Logo satırlarını verir.
    const [ikiSurumlu, tekSurumlu, logo] = await o().vt.tx(async (db) => [await teklifSurumleri(db, surumlu), await teklifSurumleri(db, donmus), await logoTeklifSatirlari(db, surumlu, 2)]);
    assert.deepEqual([...ikiSurumlu, ...tekSurumlu].map((v) => [v.surum_no, v.toplam]), [[1, '524.28'], [2, '470.25'], [1, '475.00']]);
    assert.deepEqual(logo.map((l) => [l.satir_id, l.miktar, l.birim_fiyat]), [[a, '40.000', '9.0000'], [b, '7.500', '18.0000']]);
    for (const t of TABLOLAR) {
      assert.deepEqual(await o().sahip.sorgu(`SELECT DISTINCT kalem_kumesi FROM ${t}`), [{ kalem_kumesi: 1 }], t);
    }

    // T3: sıra küme içinde tektir, kümeler arasında yinelenebilir.
    await assert.rejects(satir(surumlu, 1, '1'), kisitAdi('siparisler_teklif_satiri_kume_sira_tek'));
    const yeni = await id(`INSERT INTO siparisler_teklif_satiri (teklif_id, sira, malzeme_no, tanim, miktar, kalem_kumesi)
      VALUES ($1, 1, $2, 'ORN kalem', 60, 2) RETURNING id`, [surumlu, malzeme]);
    // T2: sürüm kendi kümesinin dışındaki kaleme fiyat veremez; fiyatın kümesi sürümünkünden ve kaleminkinden ayrılamaz.
    const fiyatYaz = (kume: number) => o().sahip.sorgu(
      'INSERT INTO siparisler_teklif_fiyati (surum_id, satir_id, birim_fiyat, kalem_kumesi) VALUES ($1, $2, 1, $3)', [v1, yeni, kume]);
    await assert.rejects(fiyatYaz(1), kisitAdi('siparisler_teklif_fiyati_satir_kumesi'));
    await assert.rejects(fiyatYaz(2), kisitAdi('siparisler_teklif_fiyati_surum_kumesi'));
    await assert.rejects(o().sahip.sorgu(`INSERT INTO siparisler_teklif_satiri (teklif_id, sira, tanim, miktar, kalem_kumesi) VALUES ($1, 9, 'ORN', 1, 0)`, [surumlu]),
      kisitAdi('siparisler_teklif_satiri_kalem_kumesi'));
  });
});
