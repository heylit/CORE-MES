import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

// 4280 dilim 1: koşullu alternatif göçü (yalnız ekleyen). Kısıtlar adıyla yakalanır; geçerli satır kabul, bozuk satır ret
// (gerçek PostgreSQL, ORN- örnek veri).
describe('Alternatif koşulu ve müşteri onayı göçü (4280-1)', () => {
  let ortam: TestVeritabani | undefined;
  let kisi = 0;
  let ana = 0;
  let mamul = 0;
  let firma = 0;
  const s = (): TestVeritabani['sahip'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.sahip;
  };
  async function kisitla(kisit: string, sql: string, p: unknown[] = []): Promise<void> {
    await assert.rejects(s().sorgu(sql, p), (e: { constraint?: string; message?: string }) => {
      assert.equal(e.constraint, kisit, e.message);
      return true;
    });
  }
  let sira = 0;
  const kartAc = async (tur: string): Promise<number> => {
    sira += 1;
    const kimlik = `akg-${String(sira)}`;
    return (await s().tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, onaylama)
       VALUES ($1, $2, 'ORN-AKG-', $3, 'aktif', $4, $5, $5, now()) RETURNING no`,
      [kimlik, tur, sira, JSON.stringify({ id: kimlik, com: { ad: `ORN ${kimlik}`, birim: 'kg' } }), kisi]))!.no;
  };
  const setAc = async (): Promise<number> => (await s().tek<{ id: number }>(
    `INSERT INTO malzeme_alternatif_seti (ana_no, ad, tur, sira, kullanim_yerleri, guncelleyen_kisi_id)
     VALUES ($1, 'ORN alternatif', 'sartli', 0, ARRAY['uretim'], $2) RETURNING id`, [ana, kisi]))!.id;
  const onayAc = async (setId: number, no: string): Promise<number> => (await s().tek<{ id: number }>(
    `INSERT INTO malzeme_alternatif_onayi (set_id, firma_id, mamul_no, onay_no, baslangic, bitis, miktar_siniri, ozet, guncelleyen_kisi_id)
     VALUES ($1, $2, $3, $4, DATE '2026-12-01', DATE '2027-01-31', 500, 'kalite C45 / 1045 · çap 50-55', $5) RETURNING id`,
    [setId, firma, mamul, no, kisi]))!.id;

  before(async () => {
    ortam = await testVeritabaniKur('altkosulgoc');
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yazar', kullaniciAdi: 'orn.akg', parola: 'dogru-parola-1' }));
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-AKG-', 99)");
    ana = await kartAc('hammadde');
    mamul = await kartAc('mamul');
    firma = (await s().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Musteri', 'musteri', $1) RETURNING id", [kisi]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('yeni standart ve belge nitelikleri liste olarak kabul edilir; bilinmeyen nitelik ve ölçü biçimli standart satırı reddedilir', async () => {
    const setId = await setAc();
    for (const n of ['kimstd', 'mekstd', 'olcustd', 'kaplamastd', 'ut', 'sertifika']) {
      await s().sorgu('INSERT INTO malzeme_alternatif_seti_niteligi (set_id, ana_no, nitelik, degerler) VALUES ($1, $2, $3, $4)', [setId, ana, n, ['ORN-STD-1', 'ORN-STD-2']]);
    }
    await s().sorgu("INSERT INTO malzeme_alternatif_seti_niteligi (set_id, ana_no, nitelik, kip) VALUES ($1, $2, 'standart', 'birebir')", [setId, ana]);
    await kisitla('malzeme_alternatif_seti_niteligi_nitelik', "INSERT INTO malzeme_alternatif_seti_niteligi (set_id, ana_no, nitelik, kip) VALUES ($1, $2, 'renk', 'birebir')", [setId, ana]);
    await kisitla('malzeme_alternatif_seti_niteligi_bicim', "INSERT INTO malzeme_alternatif_seti_niteligi (set_id, ana_no, nitelik, alt) VALUES ($1, $2, 'kimstd', 5)", [setId, ana]);
    await kisitla('malzeme_alternatif_seti_niteligi_nitelik', "UPDATE malzeme_alternatif_seti_niteligi SET nitelik = 'renk' WHERE set_id = $1 AND nitelik = 'standart'", [setId]);
    const kart = (await s().tek<{ id: number }>("INSERT INTO malzeme_ortak_alternatif_karti (ad, tur, kullanim_yerleri, guncelleyen_kisi_id) VALUES ('ORN ortak', 'tam', ARRAY['talep'], $1) RETURNING id", [kisi]))!.id;
    await s().sorgu("INSERT INTO malzeme_ortak_alternatif_karti_niteligi (kart_id, nitelik, kip) VALUES ($1, 'sertifika', 'birebir')", [kart]);
    await kisitla('malzeme_ortak_alternatif_karti_niteligi_bicim', "INSERT INTO malzeme_ortak_alternatif_karti_niteligi (kart_id, nitelik, alt) VALUES ($1, 'kimstd', 5)", [kart]);
  });

  test('sette ve ortak kartta koşul alanları boş başlar; ek işlem, miktar sınırı biçimi denetlenir', async () => {
    const setId = await setAc();
    const r = await s().tek<{ ek_islem: string | null; onay_gerekir: boolean; bitis: string | null; miktar_siniri: string | null }>(
      'SELECT ek_islem, onay_gerekir, bitis, miktar_siniri FROM malzeme_alternatif_seti WHERE id = $1', [setId]);
    assert.deepEqual(r, { ek_islem: null, onay_gerekir: false, bitis: null, miktar_siniri: null });
    await s().sorgu("UPDATE malzeme_alternatif_seti SET ek_islem = 'Ø52''den Ø50''ye kaba tornalama', onay_gerekir = true, bitis = DATE '2027-01-31', miktar_siniri = 500 WHERE id = $1", [setId]);
    await kisitla('malzeme_alternatif_seti_ek_islem', "UPDATE malzeme_alternatif_seti SET ek_islem = ' boşluklu' WHERE id = $1", [setId]);
    await kisitla('malzeme_alternatif_seti_miktar_siniri', 'UPDATE malzeme_alternatif_seti SET miktar_siniri = 0 WHERE id = $1', [setId]);
    const ortakSutun = await s().tek<{ n: number }>("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'malzeme_ortak_alternatif_karti' AND column_name = 'onay_gerekir'");
    assert.equal(ortakSutun?.n, 0, 'müşteri onayı yalnız sete bağlanır; ortak kartta onay şartı yok');
    await kisitla('malzeme_ortak_alternatif_karti_miktar_siniri', "INSERT INTO malzeme_ortak_alternatif_karti (ad, tur, kullanim_yerleri, guncelleyen_kisi_id, miktar_siniri) VALUES ('ORN ortak 2', 'tam', ARRAY['talep'], $1, -1)", [kisi]);
  });

  test('koşul satırı tek sahipli, tür başına yalnız kendi değeriyle; aynı koşul iki kez yazılmaz; set silinince koşulu da gider', async () => {
    const setId = await setAc();
    await s().sorgu("INSERT INTO malzeme_alternatif_kosulu (set_id, tur, mamul_no) VALUES ($1, 'mamul', $2)", [setId, mamul]);
    await s().sorgu("INSERT INTO malzeme_alternatif_kosulu (set_id, tur, firma_id) VALUES ($1, 'musteri', $2)", [setId, firma]);
    await s().sorgu("INSERT INTO malzeme_alternatif_kosulu (set_id, tur, operasyon) VALUES ($1, 'operasyon', 'Kaba tornalama')", [setId]);
    await kisitla('malzeme_alternatif_kosulu_deger', "INSERT INTO malzeme_alternatif_kosulu (set_id, tur, mamul_no, firma_id) VALUES ($1, 'mamul', $2, $3)", [setId, mamul, firma]);
    await kisitla('malzeme_alternatif_kosulu_deger', "INSERT INTO malzeme_alternatif_kosulu (set_id, tur) VALUES ($1, 'musteri')", [setId]);
    await kisitla('malzeme_alternatif_kosulu_deger', "INSERT INTO malzeme_alternatif_kosulu (set_id, tur, firma_id, mamul_no) VALUES ($1, 'musteri', $2, $3)", [setId, firma, mamul]);
    await kisitla('malzeme_alternatif_kosulu_deger', "INSERT INTO malzeme_alternatif_kosulu (set_id, tur, operasyon, firma_id) VALUES ($1, 'operasyon', 'ORN taşlama', $2)", [setId, firma]);
    await kisitla('malzeme_alternatif_kosulu_sahip', "INSERT INTO malzeme_alternatif_kosulu (tur, mamul_no) VALUES ('mamul', $1)", [mamul]);
    await kisitla('malzeme_alternatif_kosulu_operasyon', "INSERT INTO malzeme_alternatif_kosulu (set_id, tur, operasyon) VALUES ($1, 'operasyon', '')", [setId]);
    await assert.rejects(s().sorgu("INSERT INTO malzeme_alternatif_kosulu (set_id, tur, mamul_no) VALUES ($1, 'mamul', $2)", [setId, mamul]), /malzeme_alternatif_kosulu_tek/);
    await s().sorgu('DELETE FROM malzeme_alternatif_seti WHERE id = $1', [setId]);
    assert.equal((await s().tek<{ n: number }>('SELECT count(*)::int AS n FROM malzeme_alternatif_kosulu WHERE set_id = $1', [setId]))?.n, 0);
  });

  test('müşteri onayı silinmez, kapsamı değişmez, iptal edilince değişmez; onayı olan set silinemez; tarih ve miktar denetlenir', async () => {
    const setId = await setAc();
    const onay = await onayAc(setId, 'ORN-ONAY-0001');
    await kisitla('malzeme_alternatif_onayi_silinmez', 'DELETE FROM malzeme_alternatif_onayi WHERE id = $1', [onay]);
    await kisitla('malzeme_alternatif_onayi_set', 'DELETE FROM malzeme_alternatif_seti WHERE id = $1', [setId]);
    await kisitla('malzeme_alternatif_onayi_no_tek',
      "INSERT INTO malzeme_alternatif_onayi (set_id, firma_id, onay_no, baslangic, ozet, guncelleyen_kisi_id) VALUES ($1, $2, 'ORN-ONAY-0001', DATE '2026-12-01', 'ORN', $3)", [setId, firma, kisi]);
    await kisitla('malzeme_alternatif_onayi_tarih',
      "INSERT INTO malzeme_alternatif_onayi (set_id, firma_id, onay_no, baslangic, bitis, ozet, guncelleyen_kisi_id) VALUES ($1, $2, 'ORN-ONAY-0002', DATE '2026-12-02', DATE '2026-12-01', 'ORN', $3)", [setId, firma, kisi]);
    await kisitla('malzeme_alternatif_onayi_miktar',
      "INSERT INTO malzeme_alternatif_onayi (set_id, firma_id, onay_no, baslangic, miktar_siniri, ozet, guncelleyen_kisi_id) VALUES ($1, $2, 'ORN-ONAY-0003', DATE '2026-12-01', 0, 'ORN', $3)", [setId, firma, kisi]);
    const diger = await setAc();
    await kisitla('malzeme_alternatif_onayi_kapsam_sabit', "UPDATE malzeme_alternatif_onayi SET ozet = 'ORN başka kapsam' WHERE id = $1", [onay]);
    await kisitla('malzeme_alternatif_onayi_kapsam_sabit', 'UPDATE malzeme_alternatif_onayi SET set_id = $2 WHERE id = $1', [onay, diger]);
    await kisitla('malzeme_alternatif_onayi_kapsam_sabit', "UPDATE malzeme_alternatif_onayi SET bitis = DATE '2027-12-31' WHERE id = $1", [onay]);
    const firma2 = (await s().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Musteri 2', 'musteri', $1) RETURNING id", [kisi]))!.id;
    await kisitla('malzeme_alternatif_onayi_kapsam_sabit', 'UPDATE malzeme_alternatif_onayi SET firma_id = $2 WHERE id = $1', [onay, firma2]);
    await kisitla('malzeme_alternatif_onayi_kapsam_sabit', 'UPDATE malzeme_alternatif_onayi SET mamul_no = NULL WHERE id = $1', [onay]);
    await kisitla('malzeme_alternatif_onayi_kapsam_sabit', "UPDATE malzeme_alternatif_onayi SET onay_no = 'ORN-ONAY-0099' WHERE id = $1", [onay]);
    await kisitla('malzeme_alternatif_onayi_kapsam_sabit', "UPDATE malzeme_alternatif_onayi SET baslangic = DATE '2026-11-01' WHERE id = $1", [onay]);
    await kisitla('malzeme_alternatif_onayi_kapsam_sabit', 'UPDATE malzeme_alternatif_onayi SET miktar_siniri = 900 WHERE id = $1', [onay]);
    await kisitla('malzeme_alternatif_onayi_ozet',
      "INSERT INTO malzeme_alternatif_onayi (set_id, firma_id, onay_no, baslangic, ozet, guncelleyen_kisi_id) VALUES ($1, $2, 'ORN-ONAY-0004', DATE '2026-12-01', '  ', $3)", [setId, firma, kisi]);
    await kisitla('malzeme_alternatif_onayi_iptal', 'UPDATE malzeme_alternatif_onayi SET iptal_zamani = now() WHERE id = $1', [onay]);
    await s().sorgu('UPDATE malzeme_alternatif_onayi SET iptal_zamani = now(), iptal_kisi_id = $2, surum = surum + 1 WHERE id = $1', [onay, kisi]);
    await onayAc(setId, 'ORN-ONAY-0001');
    await kisitla('malzeme_alternatif_onayi_iptal_kalici', 'UPDATE malzeme_alternatif_onayi SET iptal_zamani = NULL, iptal_kisi_id = NULL WHERE id = $1', [onay]);
    const defter = await s().tek<{ n: number }>("SELECT count(*)::int AS n FROM denetim_degisiklik WHERE tablo = 'malzeme_alternatif_onayi'");
    assert.ok((defter?.n ?? 0) >= 2, 'onay ekleme ve iptali değişiklik defterine yazılır');
  });

  test('emir ikamesinde onay kimliği miktarsız yazılmaz; eski biçim (onaysız, miktarsız) geçer', async () => {
    const alternatif = await kartAc('hammadde');
    const im = (await s().tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ORNAKG', 'ORN Merkez') RETURNING id"))!.id;
    const ist = (await s().tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('ORNAKG', 'ORN torna', $1, true) RETURNING id", [im]))!.id;
    const emir = (await s().tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum) VALUES ('ORN-P-1', 'ORN mil', 5, $1, $2, 'planli') RETURNING id", [ist, kisi]))!.id;
    const ekle = (ana2: number, onayId: number | null, miktar: number | null) => s().sorgu(
      `INSERT INTO uretim_emirleri_bilesen_ikamesi (uretim_emri_id, ana_malzeme_no, alternatif_malzeme_no, kaynak, kisi_id, onay_id, miktar)
       VALUES ($1, $2, $3, 'ORN deneme', $4, $5, $6)`, [emir, ana2, alternatif, kisi, onayId, miktar]);
    await kisitla('uretim_emirleri_bilesen_ikamesi_onay_miktari', `INSERT INTO uretim_emirleri_bilesen_ikamesi (uretim_emri_id, ana_malzeme_no, alternatif_malzeme_no, kaynak, kisi_id, onay_id) VALUES ($1, $2, $3, 'ORN deneme', $4, 99)`, [emir, ana, alternatif, kisi]);
    await kisitla('uretim_emirleri_bilesen_ikamesi_miktar', `INSERT INTO uretim_emirleri_bilesen_ikamesi (uretim_emri_id, ana_malzeme_no, alternatif_malzeme_no, kaynak, kisi_id, onay_id, miktar) VALUES ($1, $2, $3, 'ORN deneme', $4, 99, 0)`, [emir, ana, alternatif, kisi]);
    await ekle(ana, null, null);
    await ekle(mamul, 99, 30.6);
    const r = await s().tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_bilesen_ikamesi WHERE uretim_emri_id = $1', [emir]);
    assert.equal(r?.n, 2);
  });
});
