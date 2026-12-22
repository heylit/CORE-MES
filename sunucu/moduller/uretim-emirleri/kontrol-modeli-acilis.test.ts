import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { eskiKontrolAyariIletisi } from '#paylasilan/fason-kontrol.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { testAcilisKontrolModeli, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import {
  adimliAyrinti, fasonAktarimiKaydet, fasonBaglami, fasonDonusuKaydet, fasonGidis, fasonGonderimleri, fasonYoluOku, kilitliEmriBol, partilereDagit,
} from './is-emri-servis.ts';
import { AKTARIM_YOLU_DEGIL, FASON_GIDIS_ASIMI, FASON_SIRASI_DEGIL } from './kurallar.ts';
import { ustEmirBul } from './sorgular/ust-emir/sorgular.ts';

// 4298 D4a: yeni emir 'rota' kontrol modelinde açılır, türetilen emir kaynağınınkini taşır (madde 6); eski kontrol türü seçimi kalan
// fason açılışta uyarılır (madde 7); 'rota' emirde fason dönüşü her zaman TMI girişidir, aktarım yoktur, girişin kalitesi dış kontrol
// ardılından (Test 13, 23); sonraki fasona giren önceki fasonun giriş sağlamıdır, fason bitmeden de (Test 15).
describe('uretim-emirleri kontrol modeli açılışı ve dönüş yolu (4298 D4a; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yonetici: Kullanici;
  let tipId = 0;
  let gkkTipi = 0;
  let kymTipi = 0;
  let urunNo = 0;
  let rev = 0;
  let firma = 0;
  let firma2 = 0;
  let projeId = 0;
  let makine = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);
  const ic = (op: number): IsEmriGirdisi => ({
    sira: op / 10, opNo: op, ad: `Adım ${op}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine },
    ayarSuresiDk: '10', birimSureDk: '1', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const fason = (op: number, kontrolTuru: IsEmriGirdisi['kontrolTuru'] = 'kontrolsuz', f = firma): IsEmriGirdisi => ({
    ...ic(op), ad: `Fason ${op}`, kaynak: { tur: 'fason', id: f }, ayarSuresiDk: null, birimSureDk: null, terminGun: 3, kontrolTuru,
  });
  const dis = (op: number, tip: number): IsEmriGirdisi => ({
    ...ic(op), ad: `Dış kontrol ${op}`, operasyonTipiId: tip, kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: 1, kontrolDisi: true,
  });
  const ac = async (isEmirleri: IsEmriGirdisi[]) => {
    const r = await tx((db) => uretimEmriAc(db, yonetici, { malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri, projeId }));
    return { id: r.uretimEmriId, adimlar: r.isEmriIdleri, uyarilar: r.uyarilar };
  };
  const eskiAc = async (isEmirleri: IsEmriGirdisi[]) => {
    testAcilisKontrolModeli('eski');
    try { return await ac(isEmirleri); } finally { testAcilisKontrolModeli('rota'); }
  };
  const modeli = async (id: number) => (await o().sahip.tek<{ m: string }>('SELECT kontrol_modeli AS m FROM uretim_emri WHERE id = $1', [id]))?.m;
  const surumu = async (id: number) => (await o().sahip.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [id]))!.s;
  // Emir planlı, ilk iç adım bitti, ilk fasona 10 adet gitti.
  async function fasonda(e: { id: number; adimlar: number[] }): Promise<void> {
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [e.id]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 10 WHERE id = $1", [e.adimlar[0]]);
    await tx((db) => fasonGidis(db, yonetici, e.id, e.adimlar[1]!, 10));
  }
  const ret = async (is: Promise<unknown>, ileti: string) => assert.rejects(is, (h: unknown) => h instanceof Error && h.message === ileti);

  // 4477: dosya 4298 'rota' açılışını sınar; yeni emir varsayılanı 'karantina' (fason-firmasiz.test.ts, stok/fason-karantina.test.ts).
  before(() => { testAcilisKontrolModeli('rota'); });
  before(async () => {
    ortam = await testVeritabaniKur('uretim_kontrol_modeli_acilis');
    const yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'kontrol-modeli', parola: 'dogru-parola-1' }));
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.KMA', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KM-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    gkkTipi = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK' AND grup = 'KAL'"))!.id;
    kymTipi = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'KYM' AND grup = 'KAL'"))!.id;
    const firmaAc = async (ad: string) => (await ortam!.sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [ad, yoneticiId]))!.id;
    firma = await firmaAc('Deneme Fasoncu A');
    firma2 = await firmaAc('Deneme Fasoncu B');
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('KMM1', 'Deneme Merkezi') RETURNING id");
    const ist = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ('KMI1', 'Deneme talaşlı', $1, 'talasli') RETURNING id", [im?.id]))!.id;
    makine = (await ortam.sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('KMMK1', 'Tezgah', $1) RETURNING id", [ist]))!.id;
    await ortam.sahip.sorgu("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ('KMI2', 'Deneme kalite', $1, 'kalite')", [im?.id]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('KM-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('km-dnm-1', 'mamul', 'KM-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'km-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  // Test satır 20: yeni emir 'rota'; bölme (kol) ve 4282 partileri kaynağın modelini taşır, 'eski' kaynak 'eski' kalır.
  test("madde 6: yeni emir 'rota' açılır; kol ve partiler kaynak emrin modelini taşır", async () => {
    for (const kaynak of ['rota', 'eski'] as const) {
      const e = kaynak === 'rota' ? await ac([ic(10), ic(20), ic(30)]) : await eskiAc([ic(10), ic(20), ic(30)]);
      assert.equal(await modeli(e.id), kaynak, `${kaynak}: açılış`);
      await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [e.id]);
      const kol = await tx(async (db) => kilitliEmriBol(db, yonetici.id, (await ustEmirBul(db, e.id, true))!, { adimSira: 2, adet: 3, birlesmeOpNo: 30 }));
      assert.equal(await modeli(kol), kaynak, `${kaynak}: kol`);
      const d = await ac([ic(10), ic(20)]);
      if (kaynak === 'eski') await o().sahip.sorgu("UPDATE uretim_emri SET kontrol_modeli = 'eski' WHERE id = $1", [d.id]);
      await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [d.id]);
      const r = await tx(async (db) => partilereDagit(db, yonetici, d.id, { surum: await surumu(d.id), partiler: [{ adet: 4 }, { adet: 6 }] }));
      assert.equal(r.altEmirIdleri.length, 2);
      for (const p of r.altEmirIdleri) assert.equal(await modeli(p), kaynak, `${kaynak}: parti`);
    }
  });

  // 4477 D2a (Test T8, T10): 'karantina' değeri eklenir, var olan değerler kalır; dönüş kontrolü ve bekleme yalnız fasonda, girdiden iş satırına.
  test("4477: kontrol modeli 'karantina' kabul edilir; dönüş kontrolü, bekleme ve kabul adedi yalnız fasonda; açılışta iş satırına kopya", async () => {
    const e = await ac([ic(10), { ...fason(20), donusKontrolu: 'gkk', kontrolBeklemeGun: 2 }, { ...fason(30, 'kontrolsuz', firma2), donusKontrolu: 'adet_hasar', kontrolBeklemeGun: 5 },
      { ...ic(40), donusKontrolu: 'gkk', kontrolBeklemeGun: 3 }, fason(50)]);
    assert.equal(await modeli(e.id), 'rota', 'bu dosyada açılış rota modelinde');
    const satirlar = await o().sahip.sorgu<{ d: string | null; g: number | null; k: number | null }>(
      'SELECT donus_kontrolu AS d, kontrol_bekleme_gun AS g, gkk_kabul_adet AS k FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e.id]);
    assert.deepEqual(satirlar.map((x) => [x.d, x.g, x.k]), [[null, null, null], ['gkk', 2, null], ['adet_hasar', null, null], [null, null, null], [null, null, null]]);
    const a = await tx((db) => adimliAyrinti(db, e.id));
    assert.deepEqual(a.isEmirleri.map((x) => [x.donusKontrolu ?? null, x.kontrolBeklemeGun ?? null]), [[null, null], ['gkk', 2], ['adet_hasar', null], [null, null], [null, null]]);
    const yaz = (sql: string, id: number) => o().sahip.sorgu(`UPDATE uretim_emirleri_is_emri SET ${sql} WHERE id = $1`, [id]);
    await assert.rejects(yaz("donus_kontrolu = 'kaynakta'", e.adimlar[1]!), /uretim_emirleri_is_emri_donus_kontrolu_degeri/);
    await assert.rejects(yaz('kontrol_bekleme_gun = 0', e.adimlar[1]!), /uretim_emirleri_is_emri_kontrol_bekleme_gun_araligi/);
    await assert.rejects(yaz('kontrol_bekleme_gun = 61', e.adimlar[1]!), /uretim_emirleri_is_emri_kontrol_bekleme_gun_araligi/);
    await assert.rejects(yaz('gkk_kabul_adet = -1', e.adimlar[1]!), /uretim_emirleri_is_emri_gkk_kabul_adet_negatif_degil/);
    for (const sql of ["donus_kontrolu = 'gkk'", 'kontrol_bekleme_gun = 1', 'gkk_kabul_adet = 0']) {
      await assert.rejects(yaz(sql, e.adimlar[0]!), /uretim_emirleri_is_emri_donus_kontrolu_fasonda/, sql);
    }
    await yaz('kontrol_bekleme_gun = 60, gkk_kabul_adet = 0', e.adimlar[1]!);
    // Model kümesi yalnız genişler: üç değer yazılır, başkası reddedilir.
    for (const m of ['karantina', 'eski', 'rota']) await o().sahip.sorgu('UPDATE uretim_emri SET kontrol_modeli = $2 WHERE id = $1', [e.id, m]);
    await assert.rejects(o().sahip.sorgu("UPDATE uretim_emri SET kontrol_modeli = 'gkk' WHERE id = $1", [e.id]), /uretim_emri_kontrol_modeli_degeri/);
  });

  // Test satır 21: emir açılır, uyarı açılış cevabında ve emir ayrıntısında kalır; dış kontrol ardılı ya da kontrolsüz seçim uyarmaz.
  test("madde 7: eski kontrol türü kalan, ardında dış kontrol olmayan fason uyarılır; emir açılır, kendiliğinden adım konmaz", async () => {
    const e = await ac([ic(10), fason(20, 'gkk'), ic(30), fason(40, 'kaynakta', firma2), dis(50, kymTipi), fason(60, 'gkk'), dis(70, gkkTipi), fason(80, 'kaynakta'), ic(90)]);
    const beklenen = [eskiKontrolAyariIletisi('gkk', 20), eskiKontrolAyariIletisi('kaynakta', 80)];
    assert.deepEqual(e.uyarilar, beklenen);
    const a = await tx((db) => adimliAyrinti(db, e.id));
    assert.deepEqual(a.kontrolUyarilari, beklenen);
    assert.equal(a.isEmirleri.length, 9, 'kendiliğinden adım yok');
    const temiz = await ac([ic(10), fason(20), ic(30)]);
    assert.deepEqual(temiz.uyarilar, []);
    const eski = await eskiAc([ic(10), fason(20, 'gkk'), ic(30)]);
    assert.ok(!eski.uyarilar.some((u) => u.includes('eski ayar')), 'eski emirde madde 7 uyarısı yok (otomatik GKK konur)');
  });

  // Test satır 13 ve 23 (uretim-emirleri tarafı): 'rota' emirde dönüş mal kabulden girer; kalite ardıldan; aktarım yok. Eski emir değişmez.
  test("'rota' emirde dönüş her zaman giriştir: GKK ardılı karar bekler, KYM ya da kontrolsüz serbest; aktarım 409; eski emirde aktarım sürer", async () => {
    const e = await ac([ic(10), fason(20, 'kontrolsuz'), dis(30, gkkTipi), fason(40, 'kaynakta', firma2), dis(50, kymTipi), fason(60), fason(70, 'kontrolsuz', firma2), ic(80)]);
    const yol = (i: number) => tx((db) => fasonYoluOku(db, e.id, e.adimlar[i]!));
    assert.deepEqual(await yol(1), { konanAdim: null, dogrudanSonrakiFirmaya: false, kapanis: 'donus', malKabul: 'gkk', donusPayi: true, sonrakiFirmaId: null });
    assert.deepEqual({ ...(await yol(3)), sonrakiFirmaId: null }, { konanAdim: null, dogrudanSonrakiFirmaya: false, kapanis: 'donus', malKabul: 'adet-hasar', donusPayi: true, sonrakiFirmaId: null });
    assert.equal((await yol(5)).malKabul, 'adet-hasar', 'kontrolsüz fasondan fasona: serbest giriş');
    assert.equal((await yol(5)).kapanis, 'donus', 'sonraki adım fason olsa da aktarım yok');
    await fasonda(e);
    await ret(tx((db) => fasonAktarimiKaydet(db, yonetici.id, e.id, e.adimlar[1]!, { saglamAdet: 5, hurdaAdet: 0, hedefFirmaId: firma2 })), AKTARIM_YOLU_DEGIL);

    const eski = await eskiAc([ic(10), fason(20, 'kontrolsuz'), fason(30, 'kontrolsuz', firma2), ic(40)]);
    assert.equal((await tx((db) => fasonYoluOku(db, eski.id, eski.adimlar[1]!))).kapanis, 'aktarim', 'eski emir bugünkü gibi (kabul 4)');
  });

  // Test satır 15 (uretim-emirleri tarafı): fire düşülmüş giriş sağlamı; fason bitmeden kısmi gönderim; fazlası 409. Eski emirde sıra kuralı.
  test("'rota' emirde sonraki fasona giren önceki fasonun giriş sağlamıdır; fason bitmeden kısmi gider, fazlası reddedilir", async () => {
    const e = await ac([ic(10), fason(20), dis(30, kymTipi), fason(40, 'kontrolsuz', firma2), ic(50)]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 10 WHERE id = $1", [e.adimlar[2]]);
    await fasonda(e);
    const [f1, , f2] = [e.adimlar[1]!, e.adimlar[2]!, e.adimlar[3]!];
    await tx((db) => fasonDonusuKaydet(db, yonetici.id, e.id, f1, 6, 1));
    const b = await tx((db) => fasonBaglami(db, e.id, f2));
    assert.deepEqual([b.durum.siradaki, b.durum.gonderilebilir], [true, 6]);
    assert.deepEqual((await tx((db) => fasonGonderimleri(db, [{ isEmriId: f2, uretimEmriId: e.id, adet: 10 }]))).get(f2), { siradaki: true, gonderilebilir: 6, gonderilen: 0, donen: 0, hurda: 0 });
    await ret(tx((db) => fasonGidis(db, yonetici, e.id, f2, 7)), FASON_GIDIS_ASIMI);
    await tx((db) => fasonGidis(db, yonetici, e.id, f2, 6));
    await tx((db) => fasonDonusuKaydet(db, yonetici.id, e.id, f1, 3, 0));
    assert.equal((await tx((db) => fasonBaglami(db, e.id, f2))).durum.gonderilebilir, 9, 'sonraki giriş eklenir');

    const gkk = await ac([ic(10), fason(20), dis(30, gkkTipi), fason(40, 'kontrolsuz', firma2), ic(50)]);
    await fasonda(gkk);
    await tx((db) => fasonDonusuKaydet(db, yonetici.id, gkk.id, gkk.adimlar[1]!, 6, 0));
    assert.equal((await tx((db) => fasonBaglami(db, gkk.id, gkk.adimlar[3]!))).durum.siradaki, false, 'GKK arada: karar yolu, giriş doğrudan gönderilmez');

    const eski = await eskiAc([ic(10), fason(20), fason(30, 'gkk', firma2), ic(40)]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET kontrol_turu = 'gkk' WHERE id = $1", [eski.adimlar[1]]);
    await fasonda(eski);
    await tx((db) => fasonDonusuKaydet(db, yonetici.id, eski.id, eski.adimlar[1]!, 6, 0));
    const sonraki = (await tx((db) => adimliAyrinti(db, eski.id))).isEmirleri.find((i) => i.opNo === 30)!;
    await ret(tx((db) => fasonGidis(db, yonetici, eski.id, sonraki.id, 1)), FASON_SIRASI_DEGIL);
  });
});
