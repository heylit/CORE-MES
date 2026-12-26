import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, mock, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { KademeKaynagi } from '#paylasilan/sozlesme/kademe-sabitleri.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { butunOlaylariVeEskiKademeleriAc, kademeleriIlerlet, kademeTatilCozucusuKaydet } from '../bildirim/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { bekletmeKademeOkuyucusu, degisiklikKarariCozucusuKaydet, type DegisiklikKarariCozucusu } from './disari.ts';
import type { DegisiklikKarari } from './karar-bekleyen-kurallar.ts';
import { emirAyrintisi, izlemeListesi } from './servis.ts';

// 5041: değişiklik emri kararı bekleyen emir "Emir kalite kararı bekliyor" uyarısına girer. Kararlar burada çözücüden verilir (yayın anı geçmişe
// kurulabilsin); gerçek yayın ve karar karar-bekleyen.test.ts'tedir.
describe('uretim-emirleri karar bekleyen emrin kademeli uyarısı (5041; gerçek PostgreSQL)', () => {
  const KALITE = 'uretim-emirleri.bekleme-kalite' satisfies KademeKaynagi;
  const TUR = 'uretim-emirleri.kademe-bekleme-kalite-%';
  let ortam: TestVeritabani | undefined;
  let onceki: DegisiklikKarariCozucusu | null = null;
  let kararlar: DegisiklikKarari[] = [];
  let yonetici = 0;
  let yayinlayan = 0;
  let karari = 0;
  let sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);
  // Çarşamba. Gecikti kademesi bir iş günündedir (salı) ve yapana gider; ikinci iş gününde Yöneticide'ye çıkar.
  const SIMDI = Date.parse('2026-11-18T09:00:00Z');
  const BIR_IS_GUNU = 1;
  const gunOnce = (g: number): string => new Date(SIMDI - g * 86_400_000).toISOString();

  async function emir(ek: { ust?: number; ustKayit?: boolean; malzeme?: number } = {}): Promise<{ id: number; no: string; malzeme: number }> {
    sayac += 1;
    const malzeme = ek.malzeme ?? (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'KBK-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`kbk-dnm-${sayac}`, sayac, JSON.stringify({ id: `kbk-dnm-${sayac}`, com: { ad: 'Deneme mamul' } }), yonetici]))!.no;
    const no = `ORN-KBK-${sayac}`;
    const { id } = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, emir_turu, ust_emir_id, bolunme_sira, ust_kayit) VALUES ($1, 'ORN-1', 'Deneme', 5, $2, $3, 'seri', $4, $5, $6) RETURNING id`,
      [no, yonetici, malzeme, ek.ust ?? null, ek.ust === undefined ? null : sayac, ek.ustKayit ?? false]))!;
    return { id, no, malzeme };
  }
  const elleBeklet = async (emirId: number, neden: string, gun: number): Promise<number> => (await o().sahip.tek<{ id: number }>(
    "INSERT INTO uretim_emirleri_bekletme (uretim_emri_id, olay, neden, kisi_id, zaman) VALUES ($1, 'beklet', $2, $3, $4::timestamptz) RETURNING id", [emirId, neden, yonetici, gunOnce(gun)]))!.id;
  const karar = (emirId: number, no: string, gun: number, etki: DegisiklikKarari['etki'] = 'bekliyor'): DegisiklikKarari => ({ uretimEmriId: emirId, no, yayin: gunOnce(gun), kisiId: yayinlayan, etki });
  const oku = async (id: number, kaynak: KademeKaynagi = KALITE) =>
    (await tx((db) => bekletmeKademeOkuyucusu(kaynak)(db))).filter((r) => r.yol === `/uretim-emirleri/${String(id)}`);
  const kayitlar = async (id: number) => (await oku(id)).map((r) => [r.kayit, r.baslangic]);
  const gun = (g: number): string => tesisGunu(new Date(gunOnce(g)));
  const bildirimler = async (kisi: number, id: number) => (await o().sahip.tek<{ n: number }>(
    'SELECT count(*)::int AS n FROM bildirim_kaydi WHERE kisi_id = $1 AND tur LIKE $2 AND yol = $3', [kisi, TUR, `/uretim-emirleri/${String(id)}`]))!.n;

  before(async () => {
    ortam = await testVeritabaniKur('uekararkademe');
    await o().vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    const kisi = async (ad: string, rol: string | null) => {
      const id = await tx((db) => yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: 'dogru-parola-1' }));
      if (rol !== null) await o().sahip.sorgu('UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = $2) WHERE kisi_id = $1', [id, rol]);
      return id;
    };
    yonetici = await kisi('yonetici', null);
    yayinlayan = await kisi('yayinlayan', 'planlama_proje');
    karari = await kisi('karar', 'planlama_muduru');
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('KBK-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    kademeTatilCozucusuKaydet(null);
    onceki = degisiklikKarariCozucusuKaydet((_db, idler) => Promise.resolve(kararlar.filter((k) => idler.includes(k.uretimEmriId))));
    mock.timers.enable({ apis: ['Date'], now: SIMDI });
    // İlk koşu yalnız başlangıç yazar, bildirim göndermez.
    await tx((db) => kademeleriIlerlet(db));
  });
  beforeEach(() => { kararlar = []; });
  after(async () => { mock.timers.reset(); degisiklikKarariCozucusuKaydet(onceki); await ortam?.kaldir(); });

  test('T1, T10: eşik dolunca kararı verebilene uyarı gider, metinde neden ve değişiklik emri yazar; aynı gün ikinci tur yeniden göndermez', async () => {
    const e = await emir();
    kararlar = [karar(e.id, 'ORN-ECO-1', BIR_IS_GUNU)];
    const [r] = await oku(e.id);
    assert.deepEqual(r, {
      kayit: `${String(e.id)}:degisiklik:ORN-ECO-1`, no: e.no, baslik: `${e.no} beklemede: Değişiklik emri kararı bekleniyor (ORN-ECO-1)`, yol: `/uretim-emirleri/${String(e.id)}`,
      baslangic: gun(BIR_IS_GUNU), baslangicAni: kararlar[0]!.yayin, yapanlar: [karari], yoneticiler: [],
    });
    await tx((db) => kademeleriIlerlet(db));
    assert.deepEqual([await bildirimler(karari, e.id), await bildirimler(yayinlayan, e.id)], [1, 0]);
    const metin = (await o().sahip.tek<{ metin: string }>('SELECT metin FROM bildirim_kaydi WHERE kisi_id = $1 AND yol = $2', [karari, `/uretim-emirleri/${String(e.id)}`]))!.metin;
    assert.match(metin, /Değişiklik emri kararı bekleniyor \(ORN-ECO-1\)/);
    await tx((db) => kademeleriIlerlet(db));
    assert.equal(await bildirimler(karari, e.id), 1);
  });

  test('T2: yayın bugünse uyarı gitmez', async () => {
    const e = await emir();
    kararlar = [karar(e.id, 'ORN-ECO-2', 0)];
    await tx((db) => kademeleriIlerlet(db));
    assert.equal(await bildirimler(karari, e.id), 0);
  });

  test('T3, T13: elle bekletme de varsa tek kayıt, karar nedeniyle; karar verilince elle bekletme kendi başlangıcıyla sürer, elle bekletme kalkınca karar uyarısı sürer', async () => {
    const e = await emir();
    const b = await elleBeklet(e.id, 'malzeme', 9);
    kararlar = [karar(e.id, 'ORN-ECO-3', 5)];
    assert.deepEqual(await kayitlar(e.id), [[`${String(e.id)}:degisiklik:ORN-ECO-3`, gun(5)]]);
    for (const k of ['uretim-emirleri.bekleme-malzeme', 'uretim-emirleri.bekleme-suruyor'] as const) assert.deepEqual(await oku(e.id, k), []);
    kararlar = [karar(e.id, 'ORN-ECO-3', 5, 'serbest')];
    assert.deepEqual(await kayitlar(e.id), []);
    for (const k of ['uretim-emirleri.bekleme-malzeme', 'uretim-emirleri.bekleme-suruyor'] as const) {
      assert.deepEqual((await oku(e.id, k)).map((r) => [r.kayit, r.baslangic]), [[`${String(e.id)}:malzeme:${String(b)}`, gun(9)]]);
    }
    kararlar = [karar(e.id, 'ORN-ECO-3', 5)];
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_bekletme (uretim_emri_id, olay, kisi_id) VALUES ($1, 'devam', $2)", [e.id, yonetici]);
    assert.deepEqual(await kayitlar(e.id), [[`${String(e.id)}:degisiklik:ORN-ECO-3`, gun(5)]]);
  });

  test('T4, T6, T14: karar verilince, hurda ya da yeniden oluştur kararında ve değişiklik emri geri çekilince uyarı yoktur; hurda varken ikinci emrin kararı beklense de', async () => {
    const e = await emir();
    for (const l of [
      [karar(e.id, 'ORN-ECO-4', 5, 'serbest')], [karar(e.id, 'ORN-ECO-4', 5, 'hurda')], [karar(e.id, 'ORN-ECO-4', 5, 'yeniden')],
      [karar(e.id, 'ORN-ECO-4', 5), karar(e.id, 'ORN-ECO-5', 3, 'hurda')], [karar(e.id, 'ORN-ECO-4', 5, 'hurda'), karar(e.id, 'ORN-ECO-5', 3)], [],
    ]) {
      kararlar = l;
      assert.deepEqual(await kayitlar(e.id), [], JSON.stringify(l.map((k) => k.etki)));
    }
  });

  test('T7: iki değişiklik emri bekliyorsa tek uyarı, en eski yayından; eskisinin kararı verilince başlangıç yenisine geçer; biri iki emri durduruyorsa iki uyarı', async () => {
    const [e, f] = [await emir(), await emir()];
    kararlar = [karar(e.id, 'ORN-ECO-7', 3), karar(e.id, 'ORN-ECO-6', 8)];
    assert.deepEqual(await kayitlar(e.id), [[`${String(e.id)}:degisiklik:ORN-ECO-6`, gun(8)]]);
    kararlar = [karar(e.id, 'ORN-ECO-7', BIR_IS_GUNU), karar(e.id, 'ORN-ECO-6', 8, 'serbest'), karar(f.id, 'ORN-ECO-7', BIR_IS_GUNU)];
    assert.deepEqual([await kayitlar(e.id), await kayitlar(f.id)], [[[`${String(e.id)}:degisiklik:ORN-ECO-7`, gun(BIR_IS_GUNU)]], [[`${String(f.id)}:degisiklik:ORN-ECO-7`, gun(BIR_IS_GUNU)]]]);
    await tx((db) => kademeleriIlerlet(db));
    assert.deepEqual([await bildirimler(karari, e.id), await bildirimler(karari, f.id)], [1, 1]);
  });

  test('T1: başlamış emir de uyarır', async () => {
    const e = await emir();
    const im = (await o().sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('KBKM', 'Deneme Merkezi') RETURNING id"))!.id;
    const ist = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('KBKI', 'Deneme İstasyonu', $1) RETURNING id", [im]))!.id;
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'basladi', baslama = now(), istasyon_id = $2 WHERE id = $1", [e.id, ist]);
    kararlar = [karar(e.id, 'ORN-ECO-33', 5)];
    assert.deepEqual(await kayitlar(e.id), [[`${String(e.id)}:degisiklik:ORN-ECO-33`, gun(5)]]);
  });
  test('T6: hurda ya da yeniden oluştur kararı durdururken elle bekletmenin uyarısı kendi başlangıcıyla sürer', async () => {
    const e = await emir();
    const b = await elleBeklet(e.id, 'malzeme', 9);
    for (const etki of ['hurda', 'yeniden'] as const) {
      kararlar = [karar(e.id, 'ORN-ECO-31', 5, etki)];
      assert.deepEqual(await kayitlar(e.id), []);
      for (const k of ['uretim-emirleri.bekleme-malzeme', 'uretim-emirleri.bekleme-suruyor'] as const) {
        assert.deepEqual((await oku(e.id, k)).map((r) => [r.kayit, r.baslangic]), [[`${String(e.id)}:malzeme:${String(b)}`, gun(9)]]);
      }
    }
  });
  test('T8: üst kayıt, bitmiş ve iptal emir uyarmaz', async () => {
    const [ust, biten, iptal] = [await emir({ ustKayit: true }), await emir(), await emir()];
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 5 WHERE id = $1", [biten.id]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [iptal.id]);
    kararlar = [ust, biten, iptal].map((x) => karar(x.id, 'ORN-ECO-8', 5));
    for (const x of [ust, biten, iptal]) assert.deepEqual(await kayitlar(x.id), []);
    assert.equal((await tx((db) => emirAyrintisi(db, ust.id))).emir.bekletme?.isGunu, null);
  });

  test('T9, T16: listede ve emir sayfasında uyarıyla aynı iş günü yazar, resmî tatil sayılmaz; kararı verilmiş emirde boştur', async () => {
    const e = await emir();
    kararlar = [karar(e.id, 'ORN-ECO-9', 10)];
    await o().sahip.sorgu("INSERT INTO ik_genel_ayar (anahtar, guncelleyen_kisi_id) VALUES ('genel', $1) ON CONFLICT DO NOTHING", [yonetici]);
    await o().sahip.sorgu("INSERT INTO ik_resmi_tatil (sira, yil, ay, gun, ad) VALUES (902, 2026, 11, 12, 'Deneme tatili')");
    try {
      // 8 Kasım pazardan 18 Kasıma sekiz iş günü, biri tatil.
      const beklenen = 7;
      const ayrinti = (await tx((db) => emirAyrintisi(db, e.id))).emir.bekletme;
      const liste = (await tx((db) => izlemeListesi(db, undefined, true))).emirler.find((x) => x.id === e.id)?.bekletme;
      assert.deepEqual([ayrinti?.neden, ayrinti?.isGunu, liste?.isGunu], ['degisiklik', beklenen, beklenen]);
      kararlar = [karar(e.id, 'ORN-ECO-9', 10, 'hurda')];
      assert.deepEqual((({ neden, isGunu: g }) => [neden, g])((await tx((db) => emirAyrintisi(db, e.id))).emir.bekletme!), ['degisiklik', null]);
    } finally { await o().sahip.sorgu('DELETE FROM ik_resmi_tatil WHERE sira = 902'); }
  });

  test('T9: listede iki emir varken yalnız eskisinin aralığındaki tatil de düşer', async () => {
    const [a, b] = [await emir(), await emir()];
    kararlar = [karar(a.id, 'ORN-ECO-37', 2), karar(b.id, 'ORN-ECO-38', 10)];
    await o().sahip.sorgu("INSERT INTO ik_genel_ayar (anahtar, guncelleyen_kisi_id) VALUES ('genel', $1) ON CONFLICT DO NOTHING", [yonetici]);
    await o().sahip.sorgu("INSERT INTO ik_resmi_tatil (sira, yil, ay, gun, ad) VALUES (903, 2026, 11, 12, 'Deneme tatili')");
    try {
      const { emirler } = await tx((db) => izlemeListesi(db, undefined, true));
      assert.deepEqual([a, b].map((e) => emirler.find((x) => x.id === e.id)?.bekletme?.isGunu), [2, 7]);
    } finally { await o().sahip.sorgu('DELETE FROM ik_resmi_tatil WHERE sira = 903'); }
  });
  test('T11: aynı sayıyı taşıyan elle bekletme ile değişiklik emri ayrı kayıttır, ikisi de gider', async () => {
    const e = await emir();
    const b = await elleBeklet(e.id, 'kalite', 6);
    await tx((db) => kademeleriIlerlet(db));
    const once = await bildirimler(yonetici, e.id);
    assert.ok(once > 0);
    kararlar = [karar(e.id, String(b), BIR_IS_GUNU)];
    await tx((db) => kademeleriIlerlet(db));
    assert.equal(await bildirimler(karari, e.id), 1);
  });

  test('T12: bölünen emrin kolları üst emrin yayın anından sayılır; üst kaydın uyarısı kesilir, kol başına bir uyarı gider', async () => {
    const ust = await emir();
    kararlar = [karar(ust.id, 'ORN-ECO-12', BIR_IS_GUNU)];
    await tx((db) => kademeleriIlerlet(db));
    assert.equal(await bildirimler(karari, ust.id), 1);
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_kayit = true WHERE id = $1', [ust.id]);
    const kollar = [await emir({ ust: ust.id, malzeme: ust.malzeme }), await emir({ ust: ust.id, malzeme: ust.malzeme })];
    assert.deepEqual(await kayitlar(ust.id), []);
    for (const k of kollar) {
      assert.deepEqual(await kayitlar(k.id), [[`${String(k.id)}:degisiklik:ORN-ECO-12`, gun(BIR_IS_GUNU)]]);
      assert.equal((await tx((db) => emirAyrintisi(db, k.id))).emir.bekletme?.isGunu, 1);
    }
    await tx((db) => kademeleriIlerlet(db));
    assert.deepEqual([await bildirimler(karari, ust.id), await bildirimler(karari, kollar[0]!.id), await bildirimler(karari, kollar[1]!.id)], [1, 1, 1]);
  });

  test('T15: kararı verebilecek kişi yoksa değişiklik emrini yayınlayana, o da pasifse kademe yöneticisine gider', async () => {
    const [e, f] = [await emir(), await emir()];
    await o().sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [karari]);
    try {
      kararlar = [karar(e.id, 'ORN-ECO-15', BIR_IS_GUNU)];
      assert.deepEqual((await oku(e.id))[0]?.yapanlar, [yayinlayan]);
      await tx((db) => kademeleriIlerlet(db));
      assert.equal(await bildirimler(yayinlayan, e.id), 1);
      await o().sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [yayinlayan]);
      kararlar = [karar(f.id, 'ORN-ECO-15', BIR_IS_GUNU)];
      await tx((db) => kademeleriIlerlet(db));
      assert.deepEqual([await bildirimler(yayinlayan, f.id), await bildirimler(yonetici, f.id)], [0, 1]);
    } finally { await o().sahip.sorgu('UPDATE kisi SET aktif = true WHERE id = ANY($1::int[])', [[karari, yayinlayan]]); }
  });
});
