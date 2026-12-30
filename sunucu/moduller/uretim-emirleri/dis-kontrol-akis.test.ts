import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { adimDurumu } from './adim-durumu.ts';
import { adimBittiDinle, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import {
  adimliAyrinti, isEmirleriniYenile, planlanacakIsEmirleri, istasyondaParcaOkuyucusuKaydet, adimOnculBilgileri, fasonDonusuKaydet, fasonGidis, fasonIsEmirleri, fasonTamamla, muayeneBelgeKapisi, uretimYeriDegistir,
} from './is-emri-servis.ts';
import { fasonGkkBaglamlari, fasonGkkKarariniIsle, kaynaktaMuayeneGorevleri, kaynaktaMuayeneOnayla } from './kontrol-adimi.ts';
import { FASON_DEGIL, KONTROL_ADIMI_KALITEDEN, MUAYENE_BELGESI_EKSIK, MUAYENE_BITMEDI, MUAYENE_SAGLAM_ASIMI, OTOMATIK_GKK, URETIM_YERI_DIS_KONTROL, URETIM_YERI_DIS_KONTROL_ONCULU } from './kurallar.ts';
import { emirBaslat, emirBitir } from './servis.ts';
import { isEmirleriGetir } from './sorgular/is-emri/sorgular.ts';
import { adimUretimBilgileri, adimUretimBilgisi } from './disari.ts';
import { adimUretimSatiriGetir, adimUretimSatirlariGetir } from './sorgular.ts';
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
    assert.deepEqual([...(await tx((db) => adimOnculBilgileri(db, [{ id: sonId, uretimEmriId: e.id }, { id: gkkId, uretimEmriId: e.id }]))).fasonDonusu], [sonId, gkkId]);
    await tx((db) => fasonDonusuKaydet(db, yonetici.id, e.id, fasonId, 10, 0));
    const ilk = await tx((db) => fasonGkkKarariniIsle(db, yonetici.id, fasonId, { saglamToplam: 6, bekleyen: 4 }));
    assert.deepEqual([ilk, await durum(gkkId)], [{ adimId: gkkId, kapandi: false, acikKaldi: null }, 'calisiyor']);
    // Fason tamamlanınca Kalite Merkezi dinleyicisi aynı karar yolunu çağırır (bekleyen 0): dış GKK adımı da kapanır.
    // Kalitenin kapattığı adım da bittiğini bildirir: bölünen işin lotu buna bakar.
    const biten: number[] = [];
    const birak = adimBittiDinle(async (_db, olay) => { biten.push(olay.isEmriId); });
    try { await tx((db) => fasonTamamla(db, yonetici, e.id, fasonId)); } finally { birak(); }
    assert.equal(biten.filter((id) => id === gkkId).length, 1, JSON.stringify(biten));
    assert.equal(await durum(gkkId), 'tamam');
    assert.deepEqual(await tx((db) => fasonGkkKarariniIsle(db, yonetici.id, fasonId, { saglamToplam: 9, bekleyen: 0 })), { adimId: null, kapandi: false, acikKaldi: null }, 'kapanan adım yeniden aranmaz');
    await tx((db) => emirBaslat(db, yonetici.id, e.id, undefined, sonId));
    await tx((db) => emirBitir(db, yonetici.id, e.id, undefined, null, undefined, sonId));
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

  // 4357: eşzamanlı iki onayda emir satırı kilidi ikinciyi sıraya alır; karar ve red bir kez yazılır (çift sayım yok).
  test('4357: aynı muayeneye eşzamanlı iki onaydan biri geçer, öteki 409 alır; adım tek kez kapanır', async () => {
    const e = await fasondaEmir([ic(10), fason(20, 'gkk'), dis(30, kymTipi), ic(40)]);
    const kymId = e.adimlar[2]!;
    const sonuclar = await Promise.allSettled([1, 2].map(() => tx((db) => kaynaktaMuayeneOnayla(db, yonetici, kymId, { saglam: 8, red: 2 }))));
    assert.deepEqual(sonuclar.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
    const red = sonuclar.find((x) => x.status === 'rejected');
    assert.ok(red?.status === 'rejected' && red.reason instanceof UygulamaHatasi && red.reason.durum === 409 && red.reason.message === 'Bu muayene onaylanmış.',
      String(red?.status === 'rejected' ? red.reason : ''));
    assert.equal(await durum(kymId), 'tamam');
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
    assert.deepEqual(await tx((db) => fasonGkkKarariniIsle(db, yonetici.id, e.adimlar[1]!, { saglamToplam: 10, bekleyen: 0 })), { adimId: gkk.id, kapandi: false, acikKaldi: null });
    await tx((db) => fasonTamamla(db, yonetici, e.id, e.adimlar[1]!));
    assert.equal(await durum(gkk.id), 'tamam');
  });

  // D2b: ekran adımı bayrağıyla okur; yeri emirde değişmez (kaynaksız kısıt satırı reddederdi, 500 yerine 409).
  test('dış kontrol adımı ayrıntıda bayrağıyla gelir; emirde içeriye ya da fasona alınmaz', async () => {
    const e = await ac([ic(10), fason(20), dis(30, gkkTipi), ic(40)]);
    const a = await tx((db) => adimliAyrinti(db, e.id));
    assert.deepEqual(a.isEmirleri.map((i) => i.kontrolDisi), [false, false, true, false]);
    for (const yer of ['fason', 'ic'] as const) {
      await assert.rejects(tx((db) => uretimYeriDegistir(db, yonetici, e.id, { opNo: 30, yer, firmaId: yer === 'fason' ? firma : null, terminGun: null, surum: a.surum })),
        (h: unknown) => h instanceof UygulamaHatasi && h.durum === 409 && h.message === URETIM_YERI_DIS_KONTROL);
    }
    // Risk n3: dış kontrolün fason öncülü içeri alınmaz (r1 çıkmazı); başka firmaya alınabilir.
    await assert.rejects(tx((db) => uretimYeriDegistir(db, yonetici, e.id, { opNo: 20, yer: 'ic', firmaId: null, terminGun: null, surum: a.surum })),
      (h: unknown) => h instanceof UygulamaHatasi && h.durum === 409 && h.message === URETIM_YERI_DIS_KONTROL_ONCULU);
    await tx((db) => uretimYeriDegistir(db, yonetici, e.id, { opNo: 20, yer: 'fason', firmaId: firma, terminGun: 4, surum: a.surum }));
    const sade = await ac([ic(10), fason(20, 'gkk'), ic(30)]);
    const s2 = (await tx((db) => adimliAyrinti(db, sade.id))).surum;
    await tx((db) => uretimYeriDegistir(db, yonetici, sade.id, { opNo: 20, yer: 'ic', firmaId: null, terminGun: null, surum: s2 }));
  });

  // Risk n4: rota uygulanırken korunan (başlamış) adım rotadaki fasondan farklı kalırsa ardındaki dış kontrol yazılmaz ya da eklenmez.
  test('rota uygulamada öncülü fason olmayacak dış kontrol güncellenmez ya da eklenmez ve söylenir', async () => {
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
    assert.ok(r.degisenler.includes('OP 30: öncülü fason değil, dış kontrol olarak yazılmadı'), JSON.stringify(r.degisenler));
    assert.deepEqual([(await op30(g.id))?.kontrolDisi, (await op30(g.id))?.operasyonTipiId], [false, tipId]);
    const e = await ac([ic(10), ic(20), ic(40)]);
    await baslat(e.adimlar[1]!);
    const r2 = await tx((db) => isEmirleriniYenile(db, yonetici, e.id, { kaynakRotaRevizyonId: rev, isEmirleri: yeni }));
    assert.ok(r2.degisenler.includes('OP 30: öncülü fason değil, dış kontrol eklenmedi'), JSON.stringify(r2.degisenler));
    assert.equal(await op30(e.id), undefined);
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
  test('plan girdisi: dış kontrol adımı yok; ardılın beklemesi fason + dış kontrol günü; motora giden payda dış kontrol yok (4362)', async () => {
    const e = await ac([ic(10), fason(20), dis(30, gkkTipi), ic(40)]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [e.id]);
    const satirlar = (await tx((db) => planlanacakIsEmirleri(db, { fasonGun: 6 }))).filter((x) => x.uretimEmriId === e.id);
    assert.deepEqual(satirlar.map((x) => [x.opNo, x.fasonBekleGun, x.muayeneBekleGun]), [[10, 0, 0], [40, 3 + 1, 0]]);
    assert.deepEqual(satirlar.find((x) => x.opNo === 40)?.onculler?.map((x) => x.isEmriId), [e.adimlar[0]], 'öncül plandaki iç adım');
    // Gün boşsa planın fason süresi (motor ayarı), iki yolda da.
    const bos = await ac([ic(10), fason(20), { ...dis(30, kymTipi), terminGun: null }, ic(40)]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [bos.id]);
    const ardil = (await tx((db) => planlanacakIsEmirleri(db, { fasonGun: 6 }))).find((x) => x.uretimEmriId === bos.id && x.opNo === 40);
    assert.deepEqual([ardil?.fasonBekleGun, ardil?.muayeneBekleGun], [3 + 6, 0]);
  });

  // 4368: dış kontrol parça üretmez, statü çevirmez; stok ardılın parçasını kontrolün öncülünde (fason) arar. Tekil ve toplu sorgu ayrı
  // ölçülür: yalnız birinde kural olursa Teslim al ile sayım ayrı statü okur.
  test('önceki ve öncül adımlarda dış kontrol yok: tekil ve toplu sorgu aynı; dallı emirde öncül kontrolün fasonudur', async () => {
    const e = await ac([ic(10), fason(20), dis(30, gkkTipi), fason(40), dis(50, kymTipi), ic(60)]);
    const tekil = await tx((db) => adimUretimSatiriGetir(db, e.adimlar[5]!));
    const toplu = (await tx((db) => adimUretimSatirlariGetir(db, [e.adimlar[5]!])))[0];
    assert.deepEqual([tekil?.oncekiOpNolari, toplu?.oncekiOpNolari], [[10, 20, 40], [10, 20, 40]]);
    assert.deepEqual((await tx((db) => adimUretimSatiriGetir(db, e.adimlar[2]!)))?.oncekiOpNolari, [10, 20], 'kontrolün kendi öncekileri değişmez');
    const b = (op: number) => ({ opNo: op, tur: 'bekleyen' as const, devirAdedi: null });
    const d = await ac([
      { ...ic(10), onculler: [] }, { ...fason(20), onculler: [b(10)] }, { ...dis(30, gkkTipi), onculler: [b(20)] },
      { ...ic(40), onculler: [] }, { ...ic(50), onculler: [b(30), b(40)] },
    ]);
    const birlesme = d.adimlar[4]!;
    const okunan = [await tx((db) => adimUretimBilgisi(db, birlesme)), (await tx((db) => adimUretimBilgileri(db, [birlesme]))).get(birlesme)];
    for (const x of okunan) {
      const oncul = (op: number) => x?.emirAdimlari.find((a) => a.opNo === op)?.onculOpNolari;
      assert.deepEqual([x?.onculOpNolari, oncul(50)], [[20, 40], [20, 40]]);
      assert.deepEqual(oncul(30), [20], 'kontrolün kendi öncülü fason');
    }
  });

  // Test notu (D1a): istasyonlu dış kontrol adımı emre girmez; doğrulama hatası uçta 400 olur.
  test('istasyonlu dış kontrol adımıyla emir açılmaz (400, alan isEmirleri)', async () => {
    const ist = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyon WHERE kod = 'DKI2'"))!.id;
    await assert.rejects(ac([ic(10), fason(20), { ...dis(30, gkkTipi), istasyonId: ist }]),
      (h: unknown) => h instanceof UygulamaHatasi && h.durum === 400 && h.alan === 'isEmirleri');
  });
});
