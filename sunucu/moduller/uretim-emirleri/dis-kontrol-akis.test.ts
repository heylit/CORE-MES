import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { adimDurumu } from './adim-durumu.ts';
import { uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import {
  adimliAyrinti, adimUretimBilgileri, fasonBaglami, isEmirleriniYenile, planlanacakIsEmirleri, istasyondaParcaOkuyucusuKaydet, fasonDonusuAdimlari, fasonDonusuKaydet, fasonGidis, fasonIsEmirleri, fasonTamamla, muayeneBelgeKapisi, uretimYeriDegistir,
} from './is-emri-servis.ts';
import { disKontrolGorevleri, disKontrolSonucuGir, fasonGkkBaglamlari, fasonGkkKarariniIsle, kaynaktaMuayeneGorevleri, kaynaktaMuayeneOnayla } from './kontrol-adimi.ts';
import { DIS_KONTROL_FASON_YOLU, DIS_KONTROL_KAPANDI, DIS_KONTROL_ONCUL_SURER, FASON_DEGIL, KONTROL_ADIMI_KALITEDEN, MUAYENE_BELGESI_EKSIK, MUAYENE_BITMEDI, MUAYENE_SAGLAM_ASIMI, OTOMATIK_GKK, URETIM_YERI_DIS_KONTROL } from './kurallar.ts';
import { emirBaslat, emirBitir } from './servis.ts';
import { isEmirleriGetir } from './sorgular/is-emri/sorgular.ts';
import { testAcilisKontrolModeli } from './disari.ts';

// 4298: bu dosya geçiş öncesi (eski kontrol modelli) emrin davranışını sınar; yeni emir 'rota' açılır.
testAcilisKontrolModeli('eski');

// 4298 D2: rotadan gelen dış kontrol adımı (GKK ya da KYM tipli, kaynaksız) otomatik kontrol adımının yolundan yürür: terminalden
// başlamaz, Kalite kararıyla kapanır; fason akışlarına girmez. 'rota' emre fasonun arkasına kendiliğinden adım konmaz.
describe('uretim-emirleri dış kontrol adımı akışı (4298 D2; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yonetici: Kullanici;
  let tipId = 0;
  let gkkTipi = 0;
  let kymTipi = 0;
  let cmmTipi = 0;
  let urunNo = 0;
  let rev = 0;
  let firma = 0;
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
  const fason = (op: number, kontrolTuru: IsEmriGirdisi['kontrolTuru'] = 'kontrolsuz'): IsEmriGirdisi => ({
    ...ic(op), ad: `Fason ${op}`, kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 3, kontrolTuru,
  });
  const dis = (op: number, tip: number): IsEmriGirdisi => ({
    ...ic(op), ad: `Dış kontrol ${op}`, operasyonTipiId: tip, kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: 1, kontrolDisi: true,
  });
  const ac = async (isEmirleri: IsEmriGirdisi[]): Promise<{ id: number; adimlar: number[] }> => {
    const r = await tx((db) => uretimEmriAc(db, yonetici, { malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri, projeId }));
    return { id: r.uretimEmriId, adimlar: r.isEmriIdleri };
  };
  // Emir planlı, ilk iç adım bitti, fason 10 adet gitti.
  async function fasondaEmir(isEmirleri: IsEmriGirdisi[]): Promise<{ id: number; adimlar: number[] }> {
    const e = await ac(isEmirleri);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [e.id]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 10 WHERE id = $1", [e.adimlar[0]]);
    await tx((db) => fasonGidis(db, yonetici, e.id, e.adimlar[1]!, 10));
    return e;
  }
  const durum = async (id: number) => (await o().sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emirleri_is_emri WHERE id = $1', [id]))?.d;
  const otomatikSayisi = async (emirId: number) => (await tx((db) => isEmirleriGetir(db, [emirId]))).filter((i) => i.tur === 'ek').length;
  const kalitedenMi = (h: unknown) => h instanceof Error && h.message === KONTROL_ADIMI_KALITEDEN;

  before(async () => {
    ortam = await testVeritabaniKur('uretim_dis_kontrol_akis');
    await ortam.sahip.sorgu(`WITH k AS (INSERT INTO kisi (ad) VALUES ('Deneme ayar sahibi') RETURNING id)
      INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.terminal-muayene-belgesi', '"durdur"'::jsonb, id FROM k`);
    const yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'dis-kontrol', parola: 'dogru-parola-1' }));
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.DKA', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('DK-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    gkkTipi = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK' AND grup = 'KAL'"))!.id;
    kymTipi = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'KYM' AND grup = 'KAL'"))!.id;
    cmmTipi = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('DK-CMM', 'Deneme ölçüm', 'KAL') RETURNING id"))!.id;
    firma = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fasoncu', 'tedarikci', $1, true) RETURNING id", [yoneticiId]))!.id;
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('DKM1', 'Deneme Merkezi') RETURNING id");
    const ist = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ('DKI1', 'Deneme talaşlı', $1, 'talasli') RETURNING id", [im?.id]))!.id;
    makine = (await ortam.sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('DKMK1', 'Tezgah', $1) RETURNING id", [ist]))!.id;
    await ortam.sahip.sorgu("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ('DKI2', 'Deneme kalite', $1, 'kalite')", [im?.id]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('DK-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('dk-dnm-1', 'mamul', 'DK-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'dk-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  // Test satır 7: açılış 'rota'yı D4 yazar; burada ilk gidiş ve üretim yeri (fason) noktası, eski emirle yan yana.
  test("'rota' emirde ilk gidiş ve fasona çevirme otomatik kontrol adımı koymaz; 'eski' emirde bugünkü gibi koyar", async () => {
    const hazirla = async (model: 'eski' | 'rota') => {
      const e = await ac([ic(10), fason(20), ic(30), ic(40)]);
      assert.equal(await otomatikSayisi(e.id), 0, 'kontrolsüz fason açılışta adım almaz');
      await o().sahip.sorgu('UPDATE uretim_emri SET kontrol_modeli = $2, durum = $3 WHERE id = $1', [e.id, model, 'planli']);
      await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET kontrol_turu = 'gkk' WHERE uretim_emri_id = $1 AND fason_firma_id IS NOT NULL", [e.id]);
      await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 10 WHERE id = $1", [e.adimlar[0]]);
      return e;
    };
    for (const [model, beklenen] of [['eski', 1], ['rota', 0]] as const) {
      const gidis = await hazirla(model);
      await tx((db) => fasonGidis(db, yonetici, gidis.id, gidis.adimlar[1]!, 10));
      assert.equal(await otomatikSayisi(gidis.id), beklenen, `${model}: ilk gidiş`);
      const yer = await hazirla(model);
      const surum = (await o().sahip.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [yer.id]))!.s;
      await tx((db) => uretimYeriDegistir(db, yonetici, yer.id, { opNo: 30, yer: 'fason', firmaId: firma, terminGun: 2, surum }));
      assert.equal(await otomatikSayisi(yer.id), model === 'eski' ? 2 : 0, `${model}: fasona çevirme`);
    }
  });

  test('dış GKK: terminalden başlamaz ve bitmez; fason listelerinde yok; Kalite kararı fasonu bulur, adım kapanır, ardıl sıraya geçer', async () => {
    const e = await fasondaEmir([ic(10), fason(20), dis(30, gkkTipi), ic(40)]);
    const [, fasonId, gkkId, sonId] = e.adimlar as [number, number, number, number];
    assert.equal(await otomatikSayisi(e.id), 0, 'ardında dış kontrol olan fasona otomatik GKK konmaz');
    await assert.rejects(tx((db) => emirBaslat(db, yonetici.id, e.id, undefined, gkkId)), kalitedenMi);
    await assert.rejects(tx((db) => emirBitir(db, yonetici.id, e.id, 10, null, undefined, gkkId)), kalitedenMi);
    // Test satır 9: dış kontrol adımı fason değildir: gidişi yok, fason iş emri listesinde yok.
    await assert.rejects(tx((db) => fasonGidis(db, yonetici, e.id, gkkId, 1)), (h: Error) => h.message === FASON_DEGIL);
    await assert.rejects(tx((db) => fasonDonusuKaydet(db, yonetici.id, e.id, gkkId, 1, 0)), (h: Error) => h.message === FASON_DEGIL);
    const fasonlar = (await tx((db) => fasonIsEmirleri(db))).map((f) => f.isEmriId);
    assert.deepEqual([fasonlar.includes(fasonId), fasonlar.includes(gkkId)], [true, false]);
    const baglam = await tx((db) => fasonGkkBaglamlari(db, [{ uretimEmriId: e.id, opNo: 20 }]));
    assert.equal([...baglam.values()][0]?.gkkAdimId, gkkId);
    // Terminal mal kabul: dış kontrol atlanır, parça fasondan ardıldaki adıma döner.
    assert.deepEqual([...await tx((db) => fasonDonusuAdimlari(db, [{ id: sonId, uretimEmriId: e.id }, { id: gkkId, uretimEmriId: e.id }]))], [sonId, gkkId]);
    await tx((db) => fasonDonusuKaydet(db, yonetici.id, e.id, fasonId, 10, 0));
    const ilk = await tx((db) => fasonGkkKarariniIsle(db, yonetici.id, fasonId, { saglamToplam: 6, bekleyen: 4 }));
    assert.deepEqual([ilk, await durum(gkkId)], [{ adimId: gkkId, kapandi: false }, 'calisiyor']);
    // Fason tamamlanınca Kalite Merkezi dinleyicisi aynı karar yolunu çağırır (bekleyen 0): dış GKK adımı da kapanır.
    await tx((db) => fasonTamamla(db, yonetici, e.id, fasonId));
    assert.equal(await durum(gkkId), 'tamam');
    assert.deepEqual(await tx((db) => fasonGkkKarariniIsle(db, yonetici.id, fasonId, { saglamToplam: 9, bekleyen: 0 })), { adimId: null, kapandi: false }, 'kapanan adım yeniden aranmaz');
    await tx((db) => emirBaslat(db, yonetici.id, e.id, undefined, sonId));
    await tx((db) => emirBitir(db, yonetici.id, e.id, undefined, null, undefined, sonId));
  });

  // 4354 (KURGU 3b, Test 7, Risk n1): KYM dışındaki kalite tipi dış kontrolde GKK yolundan kapanır; muayene listesine girmez; aynı tipte iç adım bu yola girmez.
  test('4354: fason arkasında dış CMM GKK kararıyla kapanır, muayene listesinde yok; iç CMM GKK adımı sayılmaz', async () => {
    const e = await fasondaEmir([ic(10), fason(20), dis(30, cmmTipi), ic(40)]);
    const [, fasonId, cmmId] = e.adimlar as [number, number, number, number];
    assert.equal(await otomatikSayisi(e.id), 0);
    assert.equal([...(await tx((db) => fasonGkkBaglamlari(db, [{ uretimEmriId: e.id, opNo: 20 }]))).values()][0]?.gkkAdimId, cmmId);
    assert.equal((await tx((db) => kaynaktaMuayeneGorevleri(db))).some((g) => g.muayeneIsEmriId === cmmId), false);
    await tx((db) => fasonDonusuKaydet(db, yonetici.id, e.id, fasonId, 10, 0));
    assert.deepEqual(await tx((db) => fasonGkkKarariniIsle(db, yonetici.id, fasonId, { saglamToplam: 6, bekleyen: 4 })), { adimId: cmmId, kapandi: false });
    await tx((db) => fasonTamamla(db, yonetici, e.id, fasonId));
    assert.equal(await durum(cmmId), 'tamam');
    const icCmm = await fasondaEmir([ic(10), fason(20), { ...ic(30), operasyonTipiId: cmmTipi }, ic(40)]);
    assert.equal([...(await tx((db) => fasonGkkBaglamlari(db, [{ uretimEmriId: icCmm.id, opNo: 20 }]))).values()][0]?.gkkAdimId, null, 'iç CMM GKK adımı değildir');
  });

  // Test bakışı (4354 D1): emir verisinin kapanış yolu servisten; fason arkası dış KYM muayenede kalır, dış GKK ve CMM mal kabul (GKK) yolundadır.
  test("4354: 'rota' emirde fasonun yolu ve adımın GKK fasonu dış kontrol tipine göre (KYM muayene, GKK ve CMM mal kabul)", async () => {
    for (const [tip, malKabul, gkkFasonlu] of [[gkkTipi, 'gkk', true], [cmmTipi, 'gkk', true], [kymTipi, 'adet-hasar', false]] as const) {
      const e = await fasondaEmir([ic(10), fason(20), dis(30, tip), ic(40)]);
      const [, fasonId, disId] = e.adimlar as [number, number, number, number];
      await o().sahip.sorgu("UPDATE uretim_emri SET kontrol_modeli = 'rota' WHERE id = $1", [e.id]);
      assert.equal((await tx((db) => fasonBaglami(db, e.id, fasonId))).yol.malKabul, malKabul, `tip ${String(tip)}`);
      const bilgi = (await tx((db) => adimUretimBilgileri(db, [disId]))).get(disId);
      assert.equal(bilgi?.gkkFasonIsEmriId, gkkFasonlu ? fasonId : null, `tip ${String(tip)}`);
    }
  });

  // 4354 (KURGU 3c, Risk r1, Test 2-5): öncülü fason olmayan dış kontrol Kalite Merkezi sonucuyla kapanır.
  const hata = (durum: number, ileti: string | RegExp) => (h: unknown) =>
    h instanceof UygulamaHatasi && h.durum === durum && (typeof ileti === 'string' ? h.message === ileti : ileti.test(h.message));
  const icBitir = async (id: number, saglam = 10) =>
    o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = $2 WHERE id = $1", [id, saglam]);
  const planli = async (id: number) => o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [id]);
  const izSayisi = async () => (await o().sahip.tek<{ n: number }>(
    'SELECT (SELECT count(*) FROM stok_hareketi) + (SELECT count(*) FROM uretim_sayimi) + (SELECT count(*) FROM uretim_emirleri_fason_hareketi) AS n'))!.n;

  test('4354: iç adım ardındaki dış kontrol emirde açılır; öncül sürerken 409, eksik ya da fazla 400 ve hiçbir şey yazılmaz', async () => {
    const e = await ac([ic(10), dis(20, cmmTipi), ic(30)]);
    await planli(e.id);
    const [ilkId, disId] = e.adimlar as [number, number, number];
    const gorev = async () => (await tx((db) => disKontrolGorevleri(db))).find((g) => g.isEmriId === disId);
    assert.deepEqual([(await gorev())?.onculBitti, (await gorev())?.ad], [false, 'Dış kontrol 20']);
    const once = await izSayisi();
    await assert.rejects(tx((db) => disKontrolSonucuGir(db, yonetici, disId, { saglam: 0, red: 0 })), hata(409, DIS_KONTROL_ONCUL_SURER));
    await icBitir(ilkId);
    assert.deepEqual([(await gorev())?.onculBitti, (await gorev())?.gelen], [true, 10]);
    await assert.rejects(tx((db) => disKontrolSonucuGir(db, yonetici, disId, { saglam: 8, red: 1 })), hata(400, /eşit olmalı \(10\)/));
    await assert.rejects(tx((db) => disKontrolSonucuGir(db, yonetici, disId, { saglam: 9, red: 2 })), hata(400, /eşit olmalı \(10\)/));
    assert.deepEqual([await durum(disId), await izSayisi()], ['bekliyor', once]);
  });

  test('4354: sağlam 8 red 2 ile adım biter, sonraki adıma 8 gelir, stok ve sayım yazılmaz; ikinci giriş 409; yetkisiz 403', async () => {
    const e = await ac([ic(10), dis(20, kymTipi), ic(30)]);
    await planli(e.id);
    const [ilkId, disId, sonId] = e.adimlar as [number, number, number];
    await icBitir(ilkId);
    const yetkisiz = { ...yonetici, islemler: yonetici.islemler.filter((x) => x !== 'kalite-merkezi.onayla') };
    await assert.rejects(tx((db) => disKontrolSonucuGir(db, yetkisiz, disId, { saglam: 8, red: 2 })), (h: unknown) => h instanceof UygulamaHatasi && h.durum === 403);
    const once = await izSayisi();
    await tx((db) => disKontrolSonucuGir(db, yonetici, disId, { saglam: 8, red: 2 }));
    const adimlar = await tx((db) => isEmirleriGetir(db, [e.id]));
    assert.deepEqual([adimlar.find((i) => i.id === disId)?.durum, adimlar.find((i) => i.id === disId)?.saglamAdet], ['tamam', 8]);
    assert.equal(await izSayisi(), once, 'stok hareketi, sayım ya da fason hareketi yazılmaz');
    assert.equal((await tx((db) => adimliAyrinti(db, e.id))).isEmirleri.find((i) => i.id === sonId)?.durum, 'bekliyor');
    assert.equal((await tx((db) => disKontrolGorevleri(db))).some((g) => g.isEmriId === disId), false);
    await assert.rejects(tx((db) => disKontrolSonucuGir(db, yonetici, disId, { saglam: 8, red: 2 })), hata(409, DIS_KONTROL_KAPANDI));
    const { adimaGiren } = await import('./is-emri-servis.ts');
    assert.equal(await tx(async (db) => adimaGiren(db, e.id, await isEmirleriGetir(db, [e.id]), (await isEmirleriGetir(db, [e.id])).find((i) => i.id === sonId)!)), 8);
  });

  test('4354: eşzamanlı iki sonuçtan biri yazılır, öteki 409; adım bir kez kapanır', async () => {
    const e = await ac([ic(10), dis(20, cmmTipi), ic(30)]);
    await planli(e.id);
    const [ilkId, disId] = e.adimlar as [number, number, number];
    await icBitir(ilkId);
    const sonuclar = await Promise.allSettled([1, 2].map(() => tx((db) => disKontrolSonucuGir(db, yonetici, disId, { saglam: 10, red: 0 }))));
    assert.deepEqual(sonuclar.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
    const red = sonuclar.find((x) => x.status === 'rejected');
    assert.ok(red?.status === 'rejected' && hata(409, DIS_KONTROL_KAPANDI)(red.reason), String(red?.status === 'rejected' ? red.reason : ''));
    assert.equal(await durum(disId), 'tamam');
  });

  test('4354: fason öncüllü dış kontrol bu yoldan kapanmaz (409) ve listede yok; dalda iki öncüllü dış kontrol listede, gelen en küçük kol', async () => {
    const f = await fasondaEmir([ic(10), fason(20), dis(30, cmmTipi), ic(40)]);
    const fDis = f.adimlar[2]!;
    await assert.rejects(tx((db) => disKontrolSonucuGir(db, yonetici, fDis, { saglam: 10, red: 0 })), hata(409, DIS_KONTROL_FASON_YOLU));
    assert.equal((await tx((db) => disKontrolGorevleri(db))).some((g) => g.isEmriId === fDis), false);
    const e = await ac([ic(10), { ...ic(20), bagimlilik: 'bagimsiz' }, { ...dis(30, cmmTipi), onculler: [{ opNo: 10, tur: 'bekleyen', devirAdedi: null }, { opNo: 20, tur: 'bekleyen', devirAdedi: null }] }]);
    await planli(e.id);
    await icBitir(e.adimlar[0]!, 10);
    await icBitir(e.adimlar[1]!, 7);
    const g = (await tx((db) => disKontrolGorevleri(db))).find((x) => x.isEmriId === e.adimlar[2]);
    assert.deepEqual([g?.onculBitti, g?.gelen], [true, 7]);
  });

  test('dış muayene: görev listesinde, adım durumu muayene der; belgesiz onay ve yetkisiz onay ret; dönüş onaydan önce ve onaylanandan fazla girmez', async () => {
    const e = await fasondaEmir([ic(10), fason(20, 'gkk'), dis(30, kymTipi), ic(40)]);
    const [, fasonId, kymId, sonId] = e.adimlar as [number, number, number, number];
    assert.equal(await otomatikSayisi(e.id), 0);
    const gorev = (await tx((db) => kaynaktaMuayeneGorevleri(db))).find((g) => g.muayeneIsEmriId === kymId);
    assert.deepEqual([gorev?.fasonIsEmriId, gorev?.gonderilen], [fasonId, 10]);
    const ad = await tx((db) => adimDurumu(db, e.id));
    assert.deepEqual(ad.adimlar.filter((a) => a.muayene).map((a) => a.isEmriId), [kymId]);
    await assert.rejects(tx((db) => emirBaslat(db, yonetici.id, e.id, undefined, kymId)), kalitedenMi);
    await assert.rejects(tx((db) => fasonDonusuKaydet(db, yonetici.id, e.id, fasonId, 8, 0)), (h: Error) => h.message === MUAYENE_BITMEDI);
    // Test satır 10: yetkisiz onay 403.
    await assert.rejects(tx((db) => kaynaktaMuayeneOnayla(db, { ...yonetici, islemler: [] }, kymId, { saglam: 8, red: 2 })),
      (h: unknown) => h instanceof UygulamaHatasi && h.durum === 403);
    // 3708 belge kapısı aynen: zorunlu belge tanımlıyken belgesiz onay geçmez.
    await o().sahip.sorgu("UPDATE istasyonlar_operasyon_tipi SET zorunlu_belgeler = ARRAY['Test raporu'] WHERE id = $1", [kymTipi]);
    await assert.rejects(tx((db) => kaynaktaMuayeneOnayla(db, yonetici, kymId, { saglam: 8, red: 2 })), (h: Error) => h.message.includes(MUAYENE_BELGESI_EKSIK));
    const adim = (await tx((db) => isEmirleriGetir(db, [e.id]))).find((i) => i.id === kymId)!;
    await assert.rejects(tx((db) => muayeneBelgeKapisi(db, adim, { kisiId: yonetici.id, eylem: 'onay' })), (h: Error) => h.message.includes('Test raporu'));
    await o().sahip.sorgu("UPDATE istasyonlar_operasyon_tipi SET zorunlu_belgeler = '{}' WHERE id = $1", [kymTipi]);
    await tx((db) => kaynaktaMuayeneOnayla(db, yonetici, kymId, { saglam: 8, red: 2 }));
    assert.equal(await durum(kymId), 'tamam');
    // Muayeneden sonraki iç adım parça firmadayken bitmez (Risk R1 kuralı dış muayeneye de uyar).
    await tx((db) => emirBaslat(db, yonetici.id, e.id, undefined, sonId));
    await assert.rejects(tx((db) => emirBitir(db, yonetici.id, e.id, undefined, null, undefined, sonId)), /OP 20 bitmeden OP 40 bitirilemez/);
    await assert.rejects(tx((db) => fasonDonusuKaydet(db, yonetici.id, e.id, fasonId, 9, 0)), (h: Error) => h.message === MUAYENE_SAGLAM_ASIMI);
    await tx((db) => fasonDonusuKaydet(db, yonetici.id, e.id, fasonId, 8, 2));
    await tx((db) => fasonTamamla(db, yonetici, e.id, fasonId));
    await tx((db) => emirBitir(db, yonetici.id, e.id, undefined, null, undefined, sonId));
  });

  // Dallı emirde muayenenin fasonu öncül listesinden gelir (sıradaki son fason başka dalın fasonu olabilir).
  test('dallı emirde dış muayenenin fasonu kendi öncülüdür, başka dalın sonraki fasonu değil', async () => {
    const b = (op: number) => ({ opNo: op, tur: 'bekleyen' as const, devirAdedi: null });
    const e = await fasondaEmir([
      { ...ic(10), onculler: [] }, { ...fason(20), onculler: [b(10)] }, { ...fason(30), onculler: [] },
      { ...dis(40, kymTipi), onculler: [b(20)] }, { ...ic(50), onculler: [b(40), b(30)] },
    ]);
    const [, fason20, , kymId] = e.adimlar as [number, number, number, number];
    const gorev = (await tx((db) => kaynaktaMuayeneGorevleri(db))).find((g) => g.muayeneIsEmriId === kymId);
    assert.equal(gorev?.fasonIsEmriId, fason20);
    assert.deepEqual(await tx((db) => kaynaktaMuayeneOnayla(db, yonetici, kymId, { saglam: 10, red: 0 })), { uretimEmriId: e.id, fasonIsEmriId: fason20 });
  });

  test('eski emirde otomatik GKK bugünkü gibi Kalite kararıyla kapanır (dış kontrol yolu eskiyi bozmaz)', async () => {
    const e = await fasondaEmir([ic(10), fason(20, 'gkk'), ic(30)]);
    const gkk = (await tx((db) => isEmirleriGetir(db, [e.id]))).find((i) => i.ekAciklama === OTOMATIK_GKK)!;
    await tx((db) => fasonDonusuKaydet(db, yonetici.id, e.id, e.adimlar[1]!, 10, 0));
    assert.deepEqual(await tx((db) => fasonGkkKarariniIsle(db, yonetici.id, e.adimlar[1]!, { saglamToplam: 10, bekleyen: 0 })), { adimId: gkk.id, kapandi: false });
    await tx((db) => fasonTamamla(db, yonetici, e.id, e.adimlar[1]!));
    assert.equal(await durum(gkk.id), 'tamam');
  });

  // D2b: ekran adımı bayrağıyla okur; yeri emirde değişmez (kaynaksız kısıt satırı reddederdi, 500 yerine 409).
  test('dış kontrol adımı ayrıntıda bayrağıyla gelir; emirde içeriye ya da fasona alınmaz', async () => {
    const e = await ac([ic(10), fason(20, 'gkk'), dis(30, gkkTipi), ic(40)]);
    const a = await tx((db) => adimliAyrinti(db, e.id));
    assert.deepEqual(a.isEmirleri.map((i) => i.kontrolDisi), [false, false, true, false]);
    for (const yer of ['fason', 'ic'] as const) {
      await assert.rejects(tx((db) => uretimYeriDegistir(db, yonetici, e.id, { opNo: 30, yer, firmaId: yer === 'fason' ? firma : null, terminGun: null, surum: a.surum })),
        (h: unknown) => h instanceof UygulamaHatasi && h.durum === 409 && h.message === URETIM_YERI_DIS_KONTROL);
    }
    // 4354: dış kontrolün fason öncülü başka firmaya da içeri de alınır; içeride dış kontrol Kalite Merkezi sonucuyla kapanır.
    await tx((db) => uretimYeriDegistir(db, yonetici, e.id, { opNo: 20, yer: 'fason', firmaId: firma, terminGun: 4, surum: a.surum }));
    const s1 = (await tx((db) => adimliAyrinti(db, e.id))).surum;
    await tx((db) => uretimYeriDegistir(db, yonetici, e.id, { opNo: 20, yer: 'ic', firmaId: null, terminGun: null, surum: s1 }));
    const sade = await ac([ic(10), fason(20, 'gkk'), ic(30)]);
    const s2 = (await tx((db) => adimliAyrinti(db, sade.id))).surum;
    await tx((db) => uretimYeriDegistir(db, yonetici, sade.id, { opNo: 20, yer: 'ic', firmaId: null, terminGun: null, surum: s2 }));
  });

  // 4354 (4298 Risk n4'ün yerine; Test 6): korunan (başlamış) öncül fason olmasa da dış kontrol yazılır ya da eklenir.
  test('4354: rota uygulamada öncülü fason olmayan dış kontrol de yazılır ve eklenir', async () => {
    // OP 10 bitti, OP 20 (rotada fason, emirde iç) başladı: ikisi de korunur, sıra değişmez.
    const baslat = async (id: number) => {
      await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 10 WHERE uretim_emri_id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1) AND op_no = 10", [id]);
      await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [id]);
    };
    const yeni = [ic(10), fason(20), dis(30, gkkTipi), ic(40)];
    const op30 = async (id: number) => (await tx((db) => isEmirleriGetir(db, [id]))).find((i) => i.opNo === 30);
    const g = await ac([ic(10), ic(20), ic(30), ic(40)]);
    await baslat(g.adimlar[1]!);
    const r = await tx((db) => isEmirleriniYenile(db, yonetici, g.id, { kaynakRotaRevizyonId: rev, isEmirleri: yeni }));
    assert.ok(!r.degisenler.some((d) => d.includes('öncülü fason değil')), JSON.stringify(r.degisenler));
    assert.deepEqual([(await op30(g.id))?.kontrolDisi, (await op30(g.id))?.operasyonTipiId], [true, gkkTipi]);
    const e = await ac([ic(10), ic(20), ic(40)]);
    await baslat(e.adimlar[1]!);
    const r2 = await tx((db) => isEmirleriniYenile(db, yonetici, e.id, { kaynakRotaRevizyonId: rev, isEmirleri: yeni }));
    assert.ok(r2.degisenler.includes('OP 30 eklendi'), JSON.stringify(r2.degisenler));
    assert.equal((await op30(e.id))?.kontrolDisi, true);
    // Öncül başlamamışsa rota bütünüyle uygulanır: fason ve ardındaki dış kontrol.
    const t = await ac([ic(10), ic(20), ic(30), ic(40)]);
    const r3 = await tx((db) => isEmirleriniYenile(db, yonetici, t.id, { kaynakRotaRevizyonId: rev, isEmirleri: yeni }));
    assert.ok(!r3.degisenler.some((d) => d.includes('öncülü fason değil')), JSON.stringify(r3.degisenler));
    assert.equal((await op30(t.id))?.kontrolDisi, true);
  });

  // Risk n2: rota yeniden uygulanırken istasyonunda parça olan bekleyen adım dış kontrole (kaynaksız) çevrilmez; parça sahipsiz kalırdı.
  test('rota uygulamada istasyonunda parça olan bekleyen adım dış kontrole çevrilmez ve söylenir; parçasız adım çevrilir', async () => {
    const yeni = [ic(10), fason(20), dis(30, gkkTipi), ic(40)];
    const op30 = async (id: number) => (await tx((db) => isEmirleriGetir(db, [id]))).find((i) => i.opNo === 30)!;
    const parcali = await ac([ic(10), fason(20), ic(30), ic(40)]);
    const onceki = istasyondaParcaOkuyucusuKaydet(async (_db, a) => new Set(a.map((x) => x.isEmriId)));
    try {
      const r = await tx((db) => isEmirleriniYenile(db, yonetici, parcali.id, { kaynakRotaRevizyonId: rev, isEmirleri: yeni }));
      assert.ok(r.degisenler.includes('OP 30: parça istasyonda, dış kontrole çevrilmedi'), JSON.stringify(r.degisenler));
    } finally { istasyondaParcaOkuyucusuKaydet(onceki); }
    const kalan = await op30(parcali.id);
    assert.deepEqual([kalan.kontrolDisi, kalan.operasyonTipiId, kalan.makineId !== null, kalan.sira], [false, tipId, true, 3]);
    // Kablolu stok okuyucusu: istasyonda parça yok, adım çevrilir.
    const bos = await ac([ic(10), fason(20), ic(30), ic(40)]);
    const r2 = await tx((db) => isEmirleriniYenile(db, yonetici, bos.id, { kaynakRotaRevizyonId: rev, isEmirleri: yeni }));
    assert.ok(!r2.degisenler.some((d) => d.includes('parça istasyonda')));
    const donen = await op30(bos.id);
    assert.deepEqual([donen.kontrolDisi, donen.operasyonTipiId, donen.makineId, donen.istasyonId, donen.terminGun], [true, gkkTipi, null, null, 1]);
  });

  // Test bakışı (D2b): okuyucu kablolamayla bağlıdır; gerçek stokta istasyonunda serbest girdisi olan adım korunur (sahte okuyucu yok).
  test('kablolu stok: istasyonunda girdisi serbest duran bekleyen adım dış kontrole çevrilmez', async () => {
    const hm = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('dk-dnm-hm', 'hammadde', 'DK-DNM-', 2, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'dk-dnm-hm', com: { ad: 'Deneme çubuk' } }), yonetici.id]))!.no;
    const girdili = { ...ic(30), bilesenler: [{ malzemeNo: hm, miktar: '1' }] };
    const e = await ac([ic(10), fason(20), girdili, ic(40)]);
    const ist = (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [makine]))!.id;
    const konum = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT depo_id, 'DK-IST-1', 'istasyon', 'Deneme istasyon', $1::int FROM stok_konum WHERE kod = 'KABUL' RETURNING id", [ist]))!.id;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', '3', now())", [hm, konum]);
    const r = await tx((db) => isEmirleriniYenile(db, yonetici, e.id, { kaynakRotaRevizyonId: rev, isEmirleri: [ic(10), fason(20), dis(30, gkkTipi), ic(40)] }));
    assert.ok(r.degisenler.includes('OP 30: parça istasyonda, dış kontrole çevrilmedi'), JSON.stringify(r.degisenler));
    const kalan = (await tx((db) => isEmirleriGetir(db, [e.id]))).find((i) => i.opNo === 30)!;
    assert.deepEqual([kalan.kontrolDisi, kalan.makineId], [false, makine]);
  });

  // 4298 D3 (Test satır 11): dış kontrol plana iş olarak girmez; ardılı fason termini + dış günü bekler, motora giden pay dış günüdür.
  test('plan girdisi: dış kontrol adımı yok; ardılın beklemesi fason + dış kontrol günü, payı dış kontrol günü', async () => {
    const e = await ac([ic(10), fason(20), dis(30, gkkTipi), ic(40)]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [e.id]);
    const satirlar = (await tx((db) => planlanacakIsEmirleri(db, { fasonGun: 6 }))).filter((x) => x.uretimEmriId === e.id);
    assert.deepEqual(satirlar.map((x) => [x.opNo, x.fasonBekleGun, x.muayeneBekleGun]), [[10, 0, 0], [40, 3 + 1, 1]]);
    assert.deepEqual(satirlar.find((x) => x.opNo === 40)?.onculler?.map((x) => x.isEmriId), [e.adimlar[0]], 'öncül plandaki iç adım');
    // Gün boşsa planın fason süresi (motor ayarı), iki yolda da.
    const bos = await ac([ic(10), fason(20), { ...dis(30, kymTipi), terminGun: null }, ic(40)]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [bos.id]);
    const ardil = (await tx((db) => planlanacakIsEmirleri(db, { fasonGun: 6 }))).find((x) => x.uretimEmriId === bos.id && x.opNo === 40);
    assert.deepEqual([ardil?.fasonBekleGun, ardil?.muayeneBekleGun], [3 + 6, 6]);
  });

  // Test notu (D1a): istasyonlu dış kontrol adımı emre girmez; doğrulama hatası uçta 400 olur.
  test('istasyonlu dış kontrol adımıyla emir açılmaz (400, alan isEmirleri)', async () => {
    const ist = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyon WHERE kod = 'DKI2'"))!.id;
    await assert.rejects(ac([ic(10), fason(20), { ...dis(30, gkkTipi), istasyonId: ist }]),
      (h: unknown) => h instanceof UygulamaHatasi && h.durum === 400 && h.alan === 'isEmirleri');
  });
});
