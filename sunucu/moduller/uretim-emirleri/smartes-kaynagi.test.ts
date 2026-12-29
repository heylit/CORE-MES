import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { kayitNoktasi } from '#cekirdek/db.ts';
import { gecersiz } from '#cekirdek/hata.ts';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { arsivOnizleme } from './arsiv.ts';
import { acikSmartesAdimlari, emirBaslat, emirOnceligiYaz, emirPlanBilgisiYaz, emirSayim, smartesKaynakliEmirler, smartesYonetilenEmirler } from './disari.ts';
import { isAcmaDurumu } from './is-acma/servis.ts';
import { elleHareketGir } from './elle-hareket.ts';
import { gecmisGir } from './gecmis-giris.ts';
import { adimliAyrinti, adimliIptal, bekleyeniSil, fasonBaglami, fasonFirmasiniSiparisIptalindeBosalt, fasonFirmasiniSiparistenYaz } from './is-emri-servis.ts';
import { ARSIV_BASLAMAMIS, IS_EMRI_SMARTESE_BAGLI, KILIT_SMARTES } from './kurallar.ts';
import { SMARTES_EMRI_ILETISI, smartesYazariyla } from './smartes-kaynagi.ts';
import { adimaSmartesBagla, acikSmartesEmriVarMi, smartesKilitliMi } from './sorgular.ts';
import { altlariylaIptal, iptalOnizleme as zincirIptalOnizleme } from './zincir-iptal.ts';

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

  test('5453: SmartES emrinde rework ve ek adım açılmaz, nedeni yazar', async () => {
    const { id } = await smartesEmri();
    const d = await vt().tx((db) => isAcmaDurumu(db, id, true));
    assert.deepEqual([d.rework.yol, d.rework.engel, d.ekAdim], ['yok', SMARTES_EMRI_ILETISI, { yol: 'yok', engel: SMARTES_EMRI_ILETISI }]);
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

  // 4607 a: kapı adım düzeyinde. SmartES satırına bağlı adım salt okunur; bağsız (SmartES'te olmayan) adım CORE'da sayılır.
  const karmaEmri = (sonCore: boolean) => vt().tx((db) => smartesYazariyla(db, async () => {
    const id = await emirEkle(db, 'smartes', 'ORN-TMI-4607');
    const smartes = await adimEkle(db, id, sonCore ? 1 : 2, Math.floor(Math.random() * 1e12));
    const core = await adimEkle(db, id, sonCore ? 2 : 1);
    return { id, smartes, core };
  }));
  const kayitlar = (id: number, adim: number): readonly (readonly [string, readonly unknown[]])[] => [
    ["INSERT INTO uretim_kaydi (emir_id, kisi_id, istasyon_id, olay, is_emri_id) VALUES ($1, $2, $3, 'baslat', $4)", [id, kisi, ist, adim]],
    ["INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, is_emri_id) VALUES ($1, $2, $3, 'saglam', 1, $4)", [id, kisi, ist, adim]],
    ["INSERT INTO uretim_olayi (emir_id, kisi_id, istasyon_id, olay, is_emri_id) VALUES ($1, $2, $3, 'ayar', $4)", [id, kisi, ist, adim]],
    ['INSERT INTO uretim_emirleri_katilim (emir_id, kisi_id, istasyon_id, giris, is_emri_id) VALUES ($1, $2, $3, now(), $4)', [id, kisi, ist, adim]],
  ];

  test('4607: SmartES emrinin bağsız adımına CORE kaydı girer; bağlı adıma, adımsız kayda ve başka emrin adımını gösteren kayda girmez', async () => {
    const { id, smartes, core } = await karmaEmri(true);
    for (const [sql, p] of kayitlar(id, smartes)) await assert.rejects(vt().sorgu(sql, [...p]), KILIT, `bağlı: ${sql}`);
    for (const [sql, p] of kayitlar(id, core)) await vt().sorgu(sql, [...p]);
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1', [core]))?.n, 1);
    await assert.rejects(vt().sorgu("INSERT INTO uretim_olayi (emir_id, kisi_id, istasyon_id, olay) VALUES ($1, $2, $3, 'ayar')", [id, kisi, ist]), KILIT, 'adımsız olay');
    await assert.rejects(vt().sorgu("INSERT INTO uretim_emirleri_adet_degisimi (uretim_emri_id, eski_adet, yeni_adet, neden, kisi_id, zaman) VALUES ($1, 5, 6, 'ORN', $2, now())", [id, kisi]), KILIT, 'adet');
    const baska = await vt().tx(async (db) => adimEkle(db, await emirEkle(db, null), 1));
    await assert.rejects(vt().sorgu("INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, is_emri_id) VALUES ($1, $2, $3, 'saglam', 1, $4)", [id, kisi, ist, baska]), KILIT, 'başka emrin adımı');
  });

  test('4607: kapanış kaydı yalnız son adım CORE adımıysa CORE\'dan açılır', async () => {
    const sonCore = await karmaEmri(true);
    await vt().sorgu('INSERT INTO uretim_emirleri_kapanis (uretim_emri_id) VALUES ($1)', [sonCore.id]);
    const sonSmartes = await karmaEmri(false);
    await assert.rejects(vt().sorgu('INSERT INTO uretim_emirleri_kapanis (uretim_emri_id) VALUES ($1)', [sonSmartes.id]), KILIT);
  });

  test('4607: bağsız adımın işi değişir, yeri değişmez; bağlı adım ve adım ekleme/silme kilitli; emirde yalnız ilerleme alanları', async () => {
    const { id, smartes, core } = await karmaEmri(true);
    for (const sql of ["UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1",
      "UPDATE uretim_emirleri_is_emri SET durum = 'tamam', bitis = now(), saglam_adet = 3 WHERE id = $1", 'UPDATE uretim_emirleri_is_emri SET birim_sure_dk = 3 WHERE id = $1']) await vt().sorgu(sql, [core]);
    for (const sql of ['UPDATE uretim_emirleri_is_emri SET op_no = 99 WHERE id = $1', 'UPDATE uretim_emirleri_is_emri SET sira = 9 WHERE id = $1',
      'UPDATE uretim_emirleri_is_emri SET operasyon_tipi_id = NULL WHERE id = $1', 'DELETE FROM uretim_emirleri_is_emri WHERE id = $1']) await assert.rejects(vt().sorgu(sql, [core]), KILIT, sql);
    await assert.rejects(vt().sorgu('UPDATE uretim_emirleri_is_emri SET birim_sure_dk = 4 WHERE id = $1', [smartes]), KILIT, 'bağlı adım');
    await assert.rejects(vt().tx((db) => adimEkle(db, id, 3)), KILIT, 'adım eklenmez');
    await vt().sorgu("UPDATE uretim_emri SET durum = 'basladi', calisma = 'calisiyor', baslama = now(), istasyon_id = $2 WHERE id = $1", [id, ist]);
    await vt().sorgu("UPDATE uretim_emri SET durum = 'bitti', bitis = now(), saglam_adet = 3 WHERE id = $1", [id]);
    for (const sql of ['UPDATE uretim_emri SET adet = 9 WHERE id = $1', "UPDATE uretim_emri SET durum = 'iptal', iptal = now(), bitis = NULL, saglam_adet = NULL WHERE id = $1",
      'DELETE FROM uretim_emri WHERE id = $1']) await assert.rejects(vt().sorgu(sql, [id]), KILIT, sql);
    const { id: tumSmartes } = await smartesEmri();
    await assert.rejects(vt().sorgu("UPDATE uretim_emri SET durum = 'basladi' WHERE id = $1", [tumSmartes]), KILIT, 'CORE adımı olmayan emirde ilerleme alanı da kilitli');
  });

  test('terminal komutları (başlat, sayım) SmartES emrinde nedeniyle 409 döner; hiçbir kayıt yazılmaz', async () => {
    const { id, adim } = await smartesEmri();
    const ret = (e: { kod?: string; message?: string }) => e.kod === 'CAKISMA' && e.message === SMARTES_EMRI_ILETISI;
    await assert.rejects(vt().tx(async (db) => emirBaslat(db, (await kullaniciYukle(db, kisi))!, id, undefined, undefined, adim)), ret);
    await assert.rejects(vt().tx(async (db) => emirSayim(db, (await kullaniciYukle(db, kisi))!, id, { tur: 'saglam', adet: 1 }, { isEmriId: adim })), ret);
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_kaydi WHERE emir_id = $1', [id]))?.n, 0);
  });

  test('4607: terminal SmartES emrinin bağsız adımını başlatır ve sayar; bağlı adımda ve adımsız komutta 409', async () => {
    // Önceki testlerin açık katılımı istasyonu tutar: bu emir boş istasyonda.
    const merkez = (await ortam!.sahip.tek<{ id: number }>('SELECT is_merkezi_id AS id FROM istasyon WHERE id = $1', [ist]))!.id;
    const onceki = ist;
    ist = (await ortam!.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ORNSK2', 'ORN 2', $1) RETURNING id", [merkez]))!.id;
    const { id, smartes, core } = await karmaEmri(false);
    ist = onceki;
    const ret = (e: { kod?: string; message?: string }) => e.kod === 'CAKISMA' && e.message === SMARTES_EMRI_ILETISI;
    await assert.rejects(vt().tx(async (db) => emirBaslat(db, (await kullaniciYukle(db, kisi))!, id, undefined, undefined, smartes)), ret, 'bağlı adım');
    await vt().tx(async (db) => emirBaslat(db, (await kullaniciYukle(db, kisi))!, id, undefined, undefined, core));
    await vt().tx(async (db) => emirSayim(db, (await kullaniciYukle(db, kisi))!, id, { tur: 'saglam', adet: 2 }, { isEmriId: core }));
    assert.deepEqual((await vt().sorgu<{ a: number; n: number }>('SELECT is_emri_id AS a, count(*)::int AS n FROM uretim_sayimi WHERE emir_id = $1 GROUP BY 1', [id])).map((r) => [r.a, r.n]), [[core, 1]]);
    assert.equal((await vt().tek<{ d: string }>('SELECT durum AS d FROM uretim_emirleri_is_emri WHERE id = $1', [core]))?.d, 'calisiyor');
    await assert.rejects(vt().tx(async (db) => emirSayim(db, (await kullaniciYukle(db, kisi))!, id, { tur: 'saglam', adet: 1 }, { isEmriId: smartes })), ret, 'bağlı adıma sayım');
  });

  // Test D2a tur 1: elle hareket adım kimliğiyle kapıdan geçer; uygulama kapısı adımın aynı emirde olmasını ister (tetikleyiciden önce 409).
  test('4607: elle hareket bağsız adımda SmartES kapısından geçer, bağlı adımda 409; başka emrin bağsız adımı kapıyı açmaz', async () => {
    const { id, smartes, core } = await karmaEmri(true);
    const ret = (e: { kod?: string; message?: string }) => e.kod === 'CAKISMA' && e.message === SMARTES_EMRI_ILETISI;
    const elle = (adim: number) => vt().tx(async (db) => elleHareketGir(db, (await kullaniciYukle(db, kisi))!, id, { isEmriId: adim } as never));
    await assert.rejects(elle(smartes), ret, 'bağlı adım');
    // Bağsız adımda kapı geçilir; eksik gövde sonraki doğrulamada durur (SmartES iletisi değil).
    await assert.rejects(elle(core), (e: { message?: string }) => e.message !== SMARTES_EMRI_ILETISI, 'bağsız adım');
    const baskaAdim = await vt().tx(async (db) => adimEkle(db, await emirEkle(db, null), 1));
    assert.equal(await vt().tx((db) => smartesKilitliMi(db, id, baskaAdim)), true, 'başka emrin adımı');
    assert.equal(await vt().tx((db) => smartesKilitliMi(db, id, core)), false);
  });

  // 4679: fasonun SmartES satırı yoktur; gidişi, dönüşü, kararı ve firması CORE'da yazılır. Kapı elle hareketle aynıdır.
  test('4679: fason komutları bağsız fason adımda SmartES kapısından geçer; bağlı adımda ve başka emrin adımıyla 409', async () => {
    const ret = (e: { kod?: string; message?: string }) => e.kod === 'CAKISMA' && e.message === SMARTES_EMRI_ILETISI;
    const firma = (await ortam!.sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN fasoncu', 'tedarikci', $1, true) RETURNING id", [kisi]))!.id;
    const { id, smartes, core } = await karmaEmri(true);
    const fasonYap = (adim: number) => vt().tx((db) => smartesYazariyla(db, () => db.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firmasiz = true, istasyon_id = NULL WHERE id = $1', [adim])));
    await fasonYap(core);
    assert.equal((await vt().tx((db) => fasonBaglami(db, id, core))).isEmri.id, core);
    await assert.rejects(vt().tx((db) => fasonBaglami(db, id, smartes)), ret, 'bağlı adım');
    const baska = await vt().tx(async (db) => adimEkle(db, await emirEkle(db, null), 1));
    await assert.rejects(vt().tx((db) => fasonBaglami(db, id, baska)), ret, 'başka emrin adımı');
    assert.equal(await vt().tx((db) => fasonFirmasiniSiparistenYaz(db, kisi, core, firma)), true, 'siparişin firması yazılır');
    assert.equal(await vt().tx((db) => fasonFirmasiniSiparisIptalindeBosalt(db, kisi, core, firma)), true, 'sipariş geri açılınca boşalır');
    await fasonYap(smartes);
    await assert.rejects(vt().tx((db) => fasonFirmasiniSiparistenYaz(db, kisi, smartes, firma)), ret, 'bağlı fason adım');
  });

  test('4607: CORE adımlı SmartES emri yalnız durum alanıyla da iptal edilemez; iptal edilmiş son adımdan önceki CORE adımı kapanışı açar', async () => {
    const { id } = await karmaEmri(true);
    await assert.rejects(vt().sorgu("UPDATE uretim_emri SET durum = 'iptal' WHERE id = $1", [id]), KILIT);
    const { id: emir, smartes } = await karmaEmri(false);
    await vt().tx((db) => smartesYazariyla(db, () => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE id = $1", [smartes])));
    await vt().sorgu('INSERT INTO uretim_emirleri_kapanis (uretim_emri_id) VALUES ($1)', [emir]);
  });

  test('4607: CORE\'da başlamış ya da sayım almış bağsız adım SmartES satırına bağlanmaz (çift sayım); dokunulmamış bağsız adım bağlanır', async () => {
    const { id, core } = await karmaEmri(true);
    const bagla = (adim: number) => vt().tx((db) => smartesYazariyla(db, () => adimaSmartesBagla(db, adim, Math.floor(Math.random() * 1e12))));
    await vt().sorgu("INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, is_emri_id) VALUES ($1, $2, $3, 'saglam', 1, $4)", [id, kisi, ist, core]);
    assert.equal(await bagla(core), false, 'sayım almış');
    const baslamis = await karmaEmri(true);
    await vt().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [baslamis.core]);
    assert.equal(await bagla(baslamis.core), false, 'başlamış');
    const kayitli = await karmaEmri(true);
    await vt().sorgu("INSERT INTO uretim_kaydi (emir_id, kisi_id, istasyon_id, olay, is_emri_id) VALUES ($1, $2, $3, 'baslat', $4)", [kayitli.id, kisi, ist, kayitli.core]);
    assert.equal(await bagla(kayitli.core), false, 'yalnız üretim kaydı almış (durum bekliyor)');
    const temiz = await karmaEmri(true);
    assert.equal(await bagla(temiz.core), true, 'dokunulmamış');
  });

  test('4607 D2c: adımlı emir ayrıntısı SmartES emrinde adımın SmartES satırına bağlı olup olmadığını taşır; CORE emrinde hepsi bağsız', async () => {
    const { id, smartes, core } = await karmaEmri(true);
    const bagli = async (emirId: number) => new Map((await vt().tx((db) => adimliAyrinti(db, emirId))).isEmirleri.map((i) => [i.id, i.smartesBagli]));
    assert.deepEqual(await bagli(id), new Map([[smartes, true], [core, false]]));
    const coreEmri = await vt().tx(async (db) => { const e = await emirEkle(db, null); await adimEkle(db, e, 1); return e; });
    assert.deepEqual([...(await bagli(coreEmri)).values()], [false]);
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

  // 4850: kilit emrin geldiği yere değil, onu yönetene bakar. Devralma komutunun yazdığı: işaret + yönetim + üretim girişi seçimi.
  const coreYonetir = (id: number) => vt().tx(async (db) => {
    await db.sorgu("SELECT set_config('tmiv2.smartes_devri', 'evet', true)");
    await db.sorgu("UPDATE uretim_emri SET smartes_yonetim = 'core', smartes_sayimi = 'durdur' WHERE id = $1", [id]);
  });

  test("4850: yönetim alanları yalnız devralma işaretiyle yazılır, CORE'dan SmartES'e dönmez; CORE emrine yazılmaz; seçimsiz CORE yönetimi olmaz", async () => {
    const { id } = await smartesEmri();
    const isaretle = (sql: string, emir = id) => vt().tx(async (db) => {
      await db.sorgu("SELECT set_config('tmiv2.smartes_devri', 'evet', true)");
      await db.sorgu(sql, [emir]);
    });
    const devral = "UPDATE uretim_emri SET smartes_yonetim = 'core', smartes_sayimi = 'durdur' WHERE id = $1";
    await assert.rejects(vt().sorgu(devral, [id]), KILIT, 'işaretsiz');
    await assert.rejects(vt().tx((db) => smartesYazariyla(db, () => db.sorgu(devral, [id]))), KILIT, 'senkron da devralamaz');
    await assert.rejects(isaretle("UPDATE uretim_emri SET smartes_yonetim = 'core' WHERE id = $1"), /uretim_emri_smartes_sayimi_yonetimle/);
    await assert.rejects(isaretle(devral, await vt().tx((db) => emirEkle(db, null))), /uretim_emri_smartes_yonetim_kaynakla/, 'CORE emri');
    await isaretle(devral);
    await assert.rejects(isaretle('UPDATE uretim_emri SET smartes_sayim_siniri = now() WHERE id = $1'), /uretim_emri_smartes_sinir_sayimla/);
    for (const geri of ["'smartes'", 'NULL']) await assert.rejects(isaretle(`UPDATE uretim_emri SET smartes_yonetim = ${geri}, smartes_sayimi = NULL WHERE id = $1`), /yönetimine dönmez/, geri);
    await assert.rejects(vt().sorgu("UPDATE uretim_emri SET smartes_sayimi = 'al' WHERE id = $1", [id]), KILIT, 'üretim girişi de işaretsiz değişmez');
    await isaretle("UPDATE uretim_emri SET smartes_sayimi = 'al', smartes_sayim_siniri = now() WHERE id = $1");
  });

  test("4850: CORE'un yönettiği SmartES emrinde bağlı adım, emir ve üretim kaydı CORE'dan yazılır; numarası, kaynağı, adım bağı ve silme kilitli kalır", async () => {
    const { id, smartes, core } = await karmaEmri(true);
    await assert.rejects(vt().sorgu(kayitlar(id, smartes)[1]![0], [...kayitlar(id, smartes)[1]![1]]), KILIT, 'devralmadan önce kilitli');
    await coreYonetir(id);
    for (const [sql, p] of kayitlar(id, smartes)) await vt().sorgu(sql, [...p]);
    await vt().sorgu("INSERT INTO uretim_emirleri_adet_degisimi (uretim_emri_id, eski_adet, yeni_adet, neden, kisi_id, zaman) VALUES ($1, 5, 6, 'ORN', $2, now())", [id, kisi]);
    for (const sql of ['UPDATE uretim_emirleri_is_emri SET birim_sure_dk = 3 WHERE id = $1', 'UPDATE uretim_emirleri_is_emri SET op_no = 99 WHERE id = $1',
      'UPDATE uretim_emirleri_is_emri SET istasyon_id = NULL WHERE id = $1']) await vt().sorgu(sql, [smartes]);
    await vt().tx((db) => adimEkle(db, id, 3));
    await vt().sorgu('DELETE FROM uretim_emirleri_is_emri WHERE id = $1', [core]);
    for (const sql of ['UPDATE uretim_emri SET adet = 9 WHERE id = $1', "UPDATE uretim_emri SET teslim = '2026-12-31' WHERE id = $1",
      "UPDATE uretim_emri SET durum = 'basladi', baslama = now() WHERE id = $1"]) await vt().sorgu(sql, [id]);
    // Başka emir ona bağlanabilir (bölme, telafi).
    await vt().sorgu("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, telafi_kaynak_emir_id) VALUES ('ORN-P', 'ORN', 1, $1, $2, $3)", [ist, kisi, id]);
    for (const sql of ["UPDATE uretim_emri SET smartes_no = 'ORN-X' WHERE id = $1", 'UPDATE uretim_emri SET acilis_kaynagi = NULL, smartes_no = NULL WHERE id = $1',
      'DELETE FROM uretim_emri WHERE id = $1']) await assert.rejects(vt().sorgu(sql, [id]), KILIT, sql);
    await assert.rejects(vt().sorgu('UPDATE uretim_emirleri_is_emri SET smartes_id = NULL WHERE id = $1', [smartes]), KILIT, 'adım bağı');
  });

  test("4850: komut kapıları yönetene bakar: devralınan emirde plan bilgisi, öncelik ve terminal geçer, ekran kilidi kalkar; devralınmayan komşu emir kilitli kalır", async () => {
    const merkez = (await ortam!.sahip.tek<{ id: number }>('SELECT is_merkezi_id AS id FROM istasyon WHERE id = $1', [ist]))!.id;
    const onceki = ist;
    ist = (await ortam!.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ORNSK3', 'ORN 3', $1) RETURNING id", [merkez]))!.id;
    const { id, adim } = await smartesEmri();
    const komsu = await smartesEmri();
    ist = onceki;
    await coreYonetir(id);
    const ret = (e: { kod?: string; message?: string }) => e.kod === 'CAKISMA' && e.message === SMARTES_EMRI_ILETISI;
    const biri = (db: Db) => kullaniciYukle(db, kisi).then((k) => k!);
    await vt().tx(async (db) => emirPlanBilgisiYaz(db, await biri(db), id, { teslim: '2026-12-31' }));
    await vt().tx(async (db) => emirOnceligiYaz(db, await biri(db), id, 1));
    await vt().tx(async (db) => emirBaslat(db, await biri(db), id, undefined, undefined, adim));
    await vt().tx(async (db) => emirSayim(db, await biri(db), id, { tur: 'saglam', adet: 2 }, { isEmriId: adim }));
    assert.equal((await vt().tek<{ n: number }>('SELECT sum(adet)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1', [adim]))?.n, 2);
    // Kapı geçilir; eksik gövde sonraki doğrulamada durur.
    for (const is of [(db: Db, k: Awaited<ReturnType<typeof biri>>) => elleHareketGir(db, k, id, { isEmriId: adim } as never),
      (db: Db, k: Awaited<ReturnType<typeof biri>>) => gecmisGir(db, k, id, { surum: 0, adimlar: [] } as never)])
      await assert.rejects(vt().tx(async (db) => is(db, await biri(db))), (e: { message?: string }) => !KILIT.test(e.message ?? ''));
    const ekran = async (emir: number) => {
      const a = await vt().tx((db) => adimliAyrinti(db, emir));
      return { kaynakli: a.smartesKaynakli, kilit: a.kilitler?.hepsi ?? null, bagli: a.isEmirleri.map((i) => i.smartesBagli) };
    };
    assert.deepEqual([await ekran(id), await ekran(komsu.id)],
      [{ kaynakli: false, kilit: null, bagli: [false] }, { kaynakli: true, kilit: KILIT_SMARTES, bagli: [true] }]);
    assert.deepEqual([await vt().tx((db) => smartesKilitliMi(db, id)), await vt().tx((db) => smartesKilitliMi(db, komsu.id))], [false, true]);
    await assert.rejects(vt().tx(async (db) => emirOnceligiYaz(db, await biri(db), komsu.id, 1)), ret, 'komşu');
  });

  test("4850: gelişe bakan sorular devralınca değişmez (SmartES'e yeniden açılmaz); yönetene bakanlar değişir (plan yazar, SmartES kapanışı kapatmaz)", async () => {
    const { id, adim } = await smartesEmri();
    const oku = () => vt().tx(async (db) => ({
      gelis: [...await smartesKaynakliEmirler(db, [id])], yonetim: [...await smartesYonetilenEmirler(db, [id])],
      kapanis: (await acikSmartesAdimlari(db, id)).map((a) => a.isEmriId),
    }));
    const once = await oku();
    assert.deepEqual(once, { gelis: [id], yonetim: [id], kapanis: [adim] });
    await coreYonetir(id);
    assert.deepEqual(await oku(), { gelis: [id], yonetim: [], kapanis: [adim] }, 'kimse devralmamış');
    await vt().sorgu(`INSERT INTO uretim_emirleri_smartes_yonetim_kaydi (uretim_emri_id, tur, sayim, adet, gerekce, kisi_id, zaman, kapanan_sayim, kapanan_hareket)
      VALUES ($1, 'devral', 'durdur', 'kalsin', 'ORN', $2, now(), 0, 0)`, [id, kisi]);
    assert.deepEqual(await oku(), { gelis: [id], yonetim: [], kapanis: [] });
  });

  test("4850: devralınan emirde SmartES satırına bağlı adım silinmez, bağsız adım silinir; ondan bölünen parti ve partinin kolu da SmartES'ten gelmiş sayılır", async () => {
    const { id, smartes, core } = await karmaEmri(true);
    await coreYonetir(id);
    await assert.rejects(vt().sorgu('DELETE FROM uretim_emirleri_is_emri WHERE id = $1', [smartes]), /SmartES satırına bağlı adım silinmez/);
    await assert.rejects(vt().tx((db) => bekleyeniSil(db, smartes)), (e: { message?: string }) => e.message === IS_EMRI_SMARTESE_BAGLI);
    await vt().sorgu('DELETE FROM uretim_emirleri_is_emri WHERE id = $1', [core]);
    const alt = async (ust: number) => (await vt().tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, ust_emir_id, bolunme_sira) VALUES ('ORN-P', 'ORN', 1, $1, $2, $3, $4, 1) RETURNING id`,
      [ist, kisi, kart, ust]))!.id;
    const parti = await alt(id);
    const kol = await alt(parti);
    const coreEmri = await vt().tx((db) => emirEkle(db, null));
    const coreParti = await alt(coreEmri);
    assert.deepEqual([...await vt().tx((db) => smartesKaynakliEmirler(db, [parti, kol, coreEmri, coreParti]))].sort((a, b) => a - b), [parti, kol]);
    assert.deepEqual([...await vt().tx((db) => smartesYonetilenEmirler(db, [parti, kol]))], [], 'parti ve kol CORE yönetimindedir');
  });

  test("4850: iptal ve arşiv önizlemesi SmartES kapanış kapısını yalnız SmartES'in yönettiği emirde sorar", async () => {
    const { id } = await smartesEmri();
    const engel = async (kapi: 'iptal' | 'arsiv') => vt().tx(async (db) => (kapi === 'iptal' ? (await zincirIptalOnizleme(db, id)).engel : (await arsivOnizleme(db, id)).engel));
    for (const k of ['iptal', 'arsiv'] as const) assert.match(String(await engel(k)), /SmartES/, k);
    await coreYonetir(id);
    assert.equal(await engel('iptal'), null);
    assert.equal(await engel('arsiv'), ARSIV_BASLAMAMIS);
    await vt().tx(async (db) => adimliIptal(db, (await kullaniciYukle(db, kisi))!, id, (await zincirIptalOnizleme(db, id)).surum));
    assert.equal((await vt().tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [id]))?.d, 'iptal');
  });

  test("4850: devralınan emir altlarıyla iptal edilir; açılış tabanından sayımı olan arşive düşer, olmayan düşmez; SmartES'in yönettiği emir bu yoldan da iptal edilmez", async () => {
    const iptalEt = (id: number) => vt().tx(async (db) => {
      const o = await zincirIptalOnizleme(db, id);
      await altlariylaIptal(db, (await kullaniciYukle(db, kisi))!, id, { surum: o.surum, altEmirIdleri: o.altEmirler.map((a) => a.id) });
    });
    const durumu = async (id: number) => vt().tek<{ d: string; k: number }>(
      'SELECT durum AS d, (SELECT count(*)::int FROM uretim_emirleri_kapanis WHERE uretim_emri_id = e.id) AS k FROM uretim_emri e WHERE id = $1', [id]);
    const kilitli = await smartesEmri();
    await assert.rejects(iptalEt(kilitli.id), KILIT);
    for (const tabanli of [true, false]) for (const altli of [true, false]) {
      const { id, adim } = await smartesEmri();
      if (tabanli) await vt().tx((db) => smartesYazariyla(db, () => db.sorgu(
        "INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, is_emri_id) VALUES ($1, $2, $3, 'saglam', 1, $4)", [id, kisi, ist, adim])));
      await coreYonetir(id);
      const alt = altli ? (await vt().tek<{ id: number }>(
        "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, ust_emir_id, bolunme_sira) VALUES ('ORN-P', 'ORN', 1, $1, $2, $3, $4, 1) RETURNING id", [ist, kisi, kart, id]))!.id : null;
      await iptalEt(id);
      const ad = `taban ${String(tabanli)}, alt ${String(altli)}`;
      assert.deepEqual(await durumu(id), { d: 'iptal', k: tabanli ? 1 : 0 }, ad);
      if (alt !== null) assert.deepEqual(await durumu(alt), { d: 'iptal', k: 0 }, ad);
    }
  });

  test("4850: 'üretim sayıları elle' uyarısı, SmartES'ten üretim girişi durdurulan emri saymaz; alınan emri sayar", async () => {
    await vt().tx(async (db) => {
      await smartesYazariyla(db, () => db.sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE acilis_kaynagi = 'smartes' AND durum = 'planli'"));
      await smartesYazariyla(db, () => db.sorgu("UPDATE uretim_emri SET durum = 'bitti', bitis = now(), saglam_adet = 0, calisma = 'durdu' WHERE acilis_kaynagi = 'smartes' AND durum = 'basladi'"));
      assert.equal(await acikSmartesEmriVarMi(db), false, 'hazırlık: açık emir kalmadı');
      const id = await smartesYazariyla(db, () => emirEkle(db, 'smartes', 'ORN-TMI-4850'));
      await smartesYazariyla(db, () => db.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [id]));
      assert.equal(await acikSmartesEmriVarMi(db), true, 'SmartES yönetir');
      await db.sorgu("SELECT set_config('tmiv2.smartes_devri', 'evet', true)");
      await db.sorgu("UPDATE uretim_emri SET smartes_yonetim = 'core', smartes_sayimi = 'durdur' WHERE id = $1", [id]);
      assert.equal(await acikSmartesEmriVarMi(db), false, 'durduruldu');
      await db.sorgu("UPDATE uretim_emri SET smartes_sayimi = 'al' WHERE id = $1", [id]);
      assert.equal(await acikSmartesEmriVarMi(db), true, 'alınıyor');
    });
  });
});
