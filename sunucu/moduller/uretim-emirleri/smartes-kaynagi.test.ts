import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { kayitNoktasi } from '#cekirdek/db.ts';
import { gecersiz } from '#cekirdek/hata.ts';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { emirBaslat, emirOnceligiYaz, emirPlanBilgisiYaz, emirSayim } from './disari.ts';
import { elleHareketGir } from './elle-hareket.ts';
import { gecmisGir } from './gecmis-giris.ts';
import { SMARTES_EMRI_ILETISI, smartesYazariyla } from './smartes-kaynagi.ts';

const KILIT = /uretim_emri_smartes_salt_okunur|SmartES/;

// 4531 D3a: SmartES kaynaklı emir ve adımları yalnız senkron işaretiyle yazılır; CORE emri etkilenmez. Veriler uydurmadır (ORN-).
describe('uretim-emirleri SmartES kaynağı kilidi (4531 D3a, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let kisi = 0;
  let ist = 0;
  let tip = 0;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  let kart = 0;
  const emirEkle = (db: Db, kaynak: string | null, smartesNo: string | null = null) => db.tek<{ id: number }>(
    `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, acilis_kaynagi, smartes_no, malzeme_no)
     VALUES ('ORN-P', 'ORN parça', 5, $1, $2, $3, $4, $5) RETURNING id`, [ist, kisi, kaynak, smartesNo, kart]).then((r) => r!.id);
  const adimEkle = (db: Db, emirId: number, sira: number, smartesId: number | null = null) => db.tek<{ id: number }>(
    `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, ad, istasyon_id, operasyon_tipi_id, smartes_id)
     VALUES ($1, $2, $3, 'ORN adım', $4, $5, $6) RETURNING id`, [emirId, sira, sira * 10, ist, tip, smartesId]).then((r) => r!.id);
  const smartesEmri = () => vt().tx((db) => smartesYazariyla(db, async () => {
    const id = await emirEkle(db, 'smartes', 'ORN-TMI-1');
    const adim = await adimEkle(db, id, 1, Math.floor(Math.random() * 1e12));
    return { id, adim };
  }));

  before(async () => {
    ortam = await testVeritabaniKur('smartes_kaynagi');
    kisi = await vt().tx((db) => yoneticiOlustur(db, { ad: 'ORN kişi', kullaniciAdi: 'sk-kisi', parola: 'dogru-parola-1' }));
    const merkez = (await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ORNSK', 'ORN') RETURNING id"))!.id;
    ist = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ORNSK1', 'ORN', $1) RETURNING id", [merkez]))!.id;
    tip = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORNSK', 'ORN', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SKY-', 0) ON CONFLICT (onek) DO NOTHING");
    kart = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sky-1', 'mamul', 'SKY-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'sky-1', com: { ad: 'ORN' } }), kisi],
    ))!.no;
  });
  after(async () => { await ortam?.kaldir(); });

  test('SmartES kaynaklı emir yalnız senkron işaretiyle açılır; SmartES numarası yalnız bu emirde', async () => {
    await assert.rejects(vt().tx((db) => emirEkle(db, 'smartes', 'ORN-TMI-1')), KILIT);
    await assert.rejects(vt().tx((db) => emirEkle(db, null, 'ORN-TMI-1')), /uretim_emri_smartes_no_kaynakla/);
    await assert.rejects(vt().tx((db) => smartesYazariyla(db, () => emirEkle(db, 'smartes', null))), /uretim_emri_smartes_no_kaynakla/);
    const { id } = await smartesEmri();
    assert.equal((await vt().tek<{ smartes_no: string }>('SELECT smartes_no FROM uretim_emri WHERE id = $1', [id]))?.smartes_no, 'ORN-TMI-1');
  });

  test('işaretsiz yazma: emrin her alanı (açıklama dahil), durum ve silme reddedilir; yalnız sürüm ve arşiv serbest; bölme ve birleştirme SmartES emrini gösteremez; senkron yazar', async () => {
    const { id } = await smartesEmri();
    for (const sql of [
      'UPDATE uretim_emri SET adet = 9 WHERE id = $1',
      "UPDATE uretim_emri SET teslim = '2026-12-31' WHERE id = $1",
      'UPDATE uretim_emri SET oncelik = oncelik + 1 WHERE id = $1',
      "UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1",
      "UPDATE uretim_emri SET smartes_no = 'ORN-X' WHERE id = $1",
      "UPDATE uretim_emri SET parca_ad = 'ORN başka' WHERE id = $1",
      "UPDATE uretim_emri SET aciklama = 'ORN not' WHERE id = $1",
      'DELETE FROM uretim_emri WHERE id = $1',
    ]) await assert.rejects(vt().sorgu(sql, [id]), KILIT, sql);
    await vt().sorgu('UPDATE uretim_emri SET surum = surum + 1 WHERE id = $1', [id]);
    // Bölme, birleştirme ve telafi SmartES emrini gösteremez.
    await assert.rejects(vt().sorgu(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, ust_emir_id) VALUES ('ORN-P', 'ORN', 1, $1, $2, $3)`, [ist, kisi, id]), KILIT);
    const core = await vt().tx((db) => emirEkle(db, null));
    await assert.rejects(vt().sorgu('UPDATE uretim_emri SET birlestigi_emir_id = $2 WHERE id = $1', [core, id]), KILIT);
    await assert.rejects(vt().sorgu('UPDATE uretim_emri SET telafi_kaynak_emir_id = $2 WHERE id = $1', [core, id]), KILIT, 'telafi');
    await assert.rejects(vt().sorgu('UPDATE uretim_emri SET besledigi_emir_id = $2 WHERE id = $1', [core, id]), KILIT, 'besleme');
    await vt().tx((db) => smartesYazariyla(db, () => db.sorgu('UPDATE uretim_emri SET adet = 9 WHERE id = $1', [id])));
    assert.equal((await vt().tek<{ adet: number }>('SELECT adet FROM uretim_emri WHERE id = $1', [id]))?.adet, 9);
  });

  test('kaynak hiç değişmez: SmartES emri CORE olamaz, CORE emri SmartES olamaz (senkronda da)', async () => {
    const { id } = await smartesEmri();
    await assert.rejects(vt().tx((db) => smartesYazariyla(db, () => db.sorgu('UPDATE uretim_emri SET acilis_kaynagi = NULL, smartes_no = NULL WHERE id = $1', [id]))), KILIT);
    const core = await vt().tx((db) => emirEkle(db, null));
    await assert.rejects(vt().tx((db) => smartesYazariyla(db, () => db.sorgu("UPDATE uretim_emri SET acilis_kaynagi = 'smartes' WHERE id = $1", [core]))), KILIT);
  });

  test('adım: SmartES emrine adım eklenmez, silinmez, iş alanı değişmez; SmartES bağı yalnız senkronla; bir SmartES satırı tek adıma', async () => {
    const { id, adim } = await smartesEmri();
    await assert.rejects(vt().tx((db) => adimEkle(db, id, 2)), KILIT);
    for (const sql of [
      'UPDATE uretim_emirleri_is_emri SET birim_sure_dk = 3 WHERE id = $1',
      'UPDATE uretim_emirleri_is_emri SET istasyon_id = NULL WHERE id = $1',
      "UPDATE uretim_emirleri_is_emri SET durum = 'tamam' WHERE id = $1",
      'UPDATE uretim_emirleri_is_emri SET saglam_adet = 3 WHERE id = $1',
      'UPDATE uretim_emirleri_is_emri SET stoga_yansiyan = 3 WHERE id = $1',
      'UPDATE uretim_emirleri_is_emri SET op_no = 99 WHERE id = $1',
      'UPDATE uretim_emirleri_is_emri SET smartes_id = NULL WHERE id = $1',
      'DELETE FROM uretim_emirleri_is_emri WHERE id = $1',
    ]) await assert.rejects(vt().sorgu(sql, [adim]), KILIT, sql);
    const core = await vt().tx((db) => emirEkle(db, null));
    const coreAdim = await vt().tx((db) => adimEkle(db, core, 1));
    await vt().sorgu('UPDATE uretim_emirleri_is_emri SET birim_sure_dk = 3 WHERE id = $1', [coreAdim]);
    await assert.rejects(vt().sorgu('UPDATE uretim_emirleri_is_emri SET smartes_id = 77 WHERE id = $1', [coreAdim]), KILIT);
    await assert.rejects(vt().sorgu('UPDATE uretim_emirleri_is_emri SET uretim_emri_id = $2 WHERE id = $1', [coreAdim, id]), KILIT, 'adım SmartES emrine taşınamaz');
    const bag = (await vt().tek<{ smartes_id: string }>('SELECT smartes_id FROM uretim_emirleri_is_emri WHERE id = $1', [adim]))!.smartes_id;
    await assert.rejects(vt().tx((db) => smartesYazariyla(db, () => adimEkle(db, id, 3, Number(bag)))), /uretim_emirleri_is_emri_smartes_id_tek/);
  });

  test('üretim kaydı kapısı: SmartES emrine terminal, sayım, duruş, katılım, makine, sıra dışı başlatma, adet, kapanış, elle, geçmiş, hatalı parça ve fason kaydı yalnız senkronla; ret kaydı açık', async () => {
    const { id, adim } = await smartesEmri();
    for (const [sql, p] of [
      ["INSERT INTO uretim_kaydi (emir_id, kisi_id, istasyon_id, olay, is_emri_id) VALUES ($1, $2, $3, 'basla', $4)", [id, kisi, ist, adim]],
      ["INSERT INTO uretim_emirleri_elle_hareket (uretim_emri_id, is_emri_id, tur, saglam_adet, giren_id) VALUES ($1, $2, 'sayim', 1, $3)", [id, adim, kisi]],
      ['INSERT INTO uretim_emirleri_gecmis_giris (uretim_emri_id, is_emri_id, saglam_adet, giren_id) VALUES ($1, $2, 1, $3)', [id, adim, kisi]],
      ['INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, adet, kisi_id) VALUES ($1, $2, 1, $3)', [id, adim, kisi]],
      ["INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id) VALUES ($1)", [adim]],
      ["INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, is_emri_id) VALUES ($1, $2, $3, 'saglam', 1, $4)", [id, kisi, ist, adim]],
      ["INSERT INTO uretim_olayi (emir_id, kisi_id, istasyon_id, olay) VALUES ($1, $2, $3, 'ayar')", [id, kisi, ist]],
      ['INSERT INTO uretim_emirleri_katilim (emir_id, kisi_id, istasyon_id, giris) VALUES ($1, $2, $3, now())', [id, kisi, ist]],
      ['INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, istasyon_id, kisi_id, baslama) VALUES ($1, $2, $3, now())', [id, ist, kisi]],
      [`INSERT INTO uretim_emirleri_sira_disi_baslatma
          (uretim_emri_id, is_emri_id, oncul_is_emri_id, oncul_turu, hazir_adet, oncul_sayilan, kisi_id, istasyon_id, zaman)
        VALUES ($1, $2, $3, 'bekleyen', 0, 0, $4, $5, now())`, [id, adim, adim + 1, kisi, ist]],
      ["INSERT INTO uretim_emirleri_adet_degisimi (uretim_emri_id, eski_adet, yeni_adet, neden, kisi_id, zaman) VALUES ($1, 5, 6, 'ORN', $2, now())", [id, kisi]],
      ['INSERT INTO uretim_emirleri_kapanis (uretim_emri_id) VALUES ($1)', [id]],
    ] as const) await assert.rejects(vt().sorgu(sql, [...p]), KILIT, sql);
    // Ret kaydı kapıda değil: SmartES emrine gelen 409'un kendisi deftere yazılır.
    await vt().sorgu(
      `INSERT INTO uretim_emirleri_ret_kaydi (kisi_id, modul, yontem, yol, kod, neden, kaynak, emir_id)
       VALUES ($1, 'uretim-emirleri', 'POST', '/ornek', 'CAKISMA', 'ORN', 'terminal', $2)`, [kisi, id]);
    await vt().tx((db) => smartesYazariyla(db, async () => {
      await db.sorgu('INSERT INTO uretim_emirleri_katilim (emir_id, kisi_id, istasyon_id, giris) VALUES ($1, $2, $3, now())', [id, kisi, ist]);
      await db.sorgu('INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, istasyon_id, kisi_id, baslama) VALUES ($1, $2, $3, now())', [id, ist, kisi]);
      await db.sorgu("INSERT INTO uretim_emirleri_adet_degisimi (uretim_emri_id, eski_adet, yeni_adet, neden, kisi_id, zaman) VALUES ($1, 5, 6, 'ORN', $2, now())", [id, kisi]);
      await db.sorgu('INSERT INTO uretim_emirleri_kapanis (uretim_emri_id) VALUES ($1)', [id]);
    }));
    await vt().tx((db) => smartesYazariyla(db, () => db.sorgu(
      "INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, is_emri_id) VALUES ($1, $2, $3, 'saglam', 1, $4)", [id, kisi, ist, adim])));
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_sayimi WHERE emir_id = $1', [id]))?.n, 1, 'senkron sayım yazar');
  });

  test('terminal komutları (başlat, sayım) SmartES emrinde nedeniyle 409 döner; hiçbir kayıt yazılmaz', async () => {
    const { id, adim } = await smartesEmri();
    const ret = (e: { kod?: string; message?: string }) => e.kod === 'CAKISMA' && e.message === SMARTES_EMRI_ILETISI;
    await assert.rejects(vt().tx(async (db) => emirBaslat(db, (await kullaniciYukle(db, kisi))!, id, undefined, undefined, adim)), ret);
    await assert.rejects(vt().tx(async (db) => emirSayim(db, (await kullaniciYukle(db, kisi))!, id, { tur: 'saglam', adet: 1 }, { isEmriId: adim })), ret);
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_kaydi WHERE emir_id = $1', [id]))?.n, 0);
  });

  test('elle hareket ve geçmiş giriş SmartES emrinde nedeniyle 409 döner; hareket ve sayım yazılmaz', async () => {
    const { id, adim } = await smartesEmri();
    const ret = (e: { kod?: string; message?: string }) => e.kod === 'CAKISMA' && e.message === SMARTES_EMRI_ILETISI;
    await assert.rejects(vt().tx(async (db) => elleHareketGir(db, (await kullaniciYukle(db, kisi))!, id, { isEmriId: adim } as never)), ret, 'elle');
    await assert.rejects(vt().tx(async (db) => gecmisGir(db, (await kullaniciYukle(db, kisi))!, id, { surum: 0, adimlar: [] } as never)), ret, 'geçmiş');
    for (const t of ['uretim_emirleri_elle_hareket', 'uretim_emirleri_gecmis_giris'])
      assert.equal((await vt().tek<{ n: number }>(`SELECT count(*)::int AS n FROM ${t} WHERE uretim_emri_id = $1`, [id]))?.n, 0, t);
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_sayimi WHERE emir_id = $1', [id]))?.n, 0);
  });

  test('emri değiştiren komutlar (plan bilgisi, öncelik) SmartES emrinde 409; senkron işaretiyle geçer', async () => {
    const { id } = await smartesEmri();
    const ret = (e: { kod?: string; message?: string }) => e.kod === 'CAKISMA' && e.message === SMARTES_EMRI_ILETISI;
    await assert.rejects(vt().tx(async (db) => emirPlanBilgisiYaz(db, (await kullaniciYukle(db, kisi))!, id, { teslim: '2026-12-31' })), ret);
    await assert.rejects(vt().tx(async (db) => emirOnceligiYaz(db, (await kullaniciYukle(db, kisi))!, id, 1)), ret);
    await vt().tx(async (db) => smartesYazariyla(db, async () => emirPlanBilgisiYaz(db, (await kullaniciYukle(db, kisi))!, id, { teslim: '2026-12-31' })));
    assert.equal((await vt().tek<{ teslim: string }>("SELECT teslim::text FROM uretim_emri WHERE id = $1", [id]))?.teslim, '2026-12-31');
  });

  test('işaret iş bitince kapanır: aynı transaction\'da sonraki yazma ve yakalanmış hatadan sonraki yazma reddedilir', async () => {
    const { id } = await smartesEmri();
    await assert.rejects(vt().tx(async (db) => {
      await smartesYazariyla(db, () => db.sorgu('UPDATE uretim_emri SET adet = 7 WHERE id = $1', [id]));
      await db.sorgu('UPDATE uretim_emri SET adet = 8 WHERE id = $1', [id]);
    }), KILIT);
    await assert.rejects(vt().tx(async (db) => {
      const r = await kayitNoktasi(db, () => smartesYazariyla(db, async () => { throw gecersiz('ORN ara ret'); }));
      assert.equal(r.tamam, false);
      await db.sorgu('UPDATE uretim_emri SET adet = 8 WHERE id = $1', [id]);
    }), KILIT, 'yakalanan retten sonra işaret kapalı');
    assert.equal((await vt().tek<{ adet: number }>('SELECT adet FROM uretim_emri WHERE id = $1', [id]))?.adet, 5);
  });
});
