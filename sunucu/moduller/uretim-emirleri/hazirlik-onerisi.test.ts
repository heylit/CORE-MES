import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { OPERASYONA_OZGU_MADDELER, OPERASYONA_OZGU_MADDE_ADI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { hazirlikOneriUygula, hazirlikSablonu, hazirlikSablonuYaz, sablonGerekmezMaddeleri } from './hazirlik-sablonu.ts';
import { uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { isEmriHazirliklari } from './hazirlik.ts';
import { hazirlikMaddeTanimlari } from './hazirlik-maddeleri.ts';
import { ONERI_HEPSI_DOLU, ONERI_YOK, grupIcindeMi, hazirlikOnerisi, oneriSatirlari } from './hazirlik-sablonu-kurallari.ts';

// 3948: operasyon türüne göre önerilen hazırlık listesi. Öneri kendiliğinden yazılmaz; kişi yükler ya da aynı öneriyi alan şablonsuz türlere yazar.
describe('3948 hazırlık önerisi (saf kural)', () => {
  test('tür kodu grubu geçer; varsayılan türde öneri yok', () => {
    assert.equal(hazirlikOnerisi({ kod: 'TRN', grup: 'TAL' })?.anahtar, 'talasli-cnc');
    assert.equal(hazirlikOnerisi({ kod: 'KTR', grup: 'TAL' })?.anahtar, 'talasli-konvansiyonel');
    assert.equal(hazirlikOnerisi({ kod: 'KMM', grup: 'KAL' })?.anahtar, 'kalite-cmm');
    assert.equal(hazirlikOnerisi({ kod: 'GKK', grup: 'KAL' })?.anahtar, 'kalite');
    assert.equal(hazirlikOnerisi({ kod: 'ORN-YENI', grup: 'FAS' })?.anahtar, 'fason');
    assert.equal(hazirlikOnerisi(null), null);
    assert.deepEqual(hazirlikOnerisi({ kod: 'TRN', grup: 'TAL' })?.gerekmez, []);
  });

  test('öneri satırları: gerekmez madde kapanır; durduran madde yalnız müdürde kapanır; öneride olmayan madde gerekli', () => {
    const oneri = hazirlikOnerisi({ kod: 'FSN', grup: 'FAS' })!;
    const durduran = new Set(['cnc', 'cizim', 'yayin']);
    const acik = [...['cnc', 'cizim', 'yayin', 'makine', 'ozel-a'].map((kod) => ({ kod, operasyonGruplari: null })), { kod: 'irsaliye', operasyonGruplari: ['FAS'] }, { kod: 'wps', operasyonGruplari: ['KYN'] }];
    const hal = (mudur: boolean) => Object.fromEntries(oneriSatirlari(oneri, acik, 'FAS', durduran, mudur).map((s) => [s.madde, s.gerekli]));
    assert.deepEqual(hal(true), { cnc: false, cizim: true, yayin: false, makine: false, 'ozel-a': true, irsaliye: true, wps: false });
    assert.deepEqual(hal(false), { cnc: true, cizim: true, yayin: true, makine: false, 'ozel-a': true, irsaliye: true, wps: false });
  });

  test('operasyona özgü madde yalnız kendi grubunda; grup listesi yoksa her türde; türü olmayan adım grup dışıdır', () => {
    assert.equal(grupIcindeMi(['TAL'], 'TAL'), true);
    assert.equal(grupIcindeMi(['TAL'], 'KAL'), false);
    assert.equal(grupIcindeMi(['TAL'], null), false);
    assert.equal(grupIcindeMi(null, null), true);
  });
});

describe('3948 hazırlık önerisi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let mudur: Kullanici;
  let yazan: Kullanici;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const oku = () => o().vt.okumaTx((db) => hazirlikSablonu(db, mudur));
  const tipId = async (kod: string) => (await o().sahip.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = $1', [kod]))!.id;

  before(async () => {
    ortam = await testVeritabaniKur('uretim_hazirlik_onerisi');
    const id = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    const k = await ortam.vt.tx((db) => kullaniciYukle(db, id));
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    mudur = k;
    yazan = { id: k.id, ad: 'Yazan', islemler: ['projeler.sablon-yaz'] };
  });
  after(async () => { await ortam?.kaldir(); });

  test('her etkin türün önerisi var, varsayılanın yok; öneri yazılmadan şablon boş kalır', async () => {
    const c = await oku();
    assert.equal(c.turler[0]?.operasyonTipiId, null);
    assert.equal(c.turler[0]?.oneri, null);
    const bos = c.turler.slice(1).filter((t) => t.oneri === null).map((t) => t.ad);
    assert.deepEqual(bos, [], 'önerisiz tür');
    assert.ok(c.turler.every((t) => t.surum === null));
    assert.equal(c.turler.find((t) => t.operasyonTipiId === null)?.satirlar.length, 0);
  });

  test('müdür: aynı öneriyi alan şablonsuz türlere v1 yazar, şablonu olana dokunmaz; ikinci kez yazacak tür kalmaz', async () => {
    const gkk = await tipId('GKK');
    await o().vt.tx((db) => hazirlikSablonuYaz(db, mudur, String(gkk), { satirlar: [{ madde: 'aparat', gerekli: true, rolId: null, gun: 0 }], beklenenSurum: null, gerekce: 'elle' }));
    const kaliteTurleri = (await oku()).turler.filter((t) => t.oneri?.anahtar === 'kalite');
    assert.ok(kaliteTurleri.length > 2);
    const c = await o().vt.tx((db) => hazirlikOneriUygula(db, mudur, { anahtar: 'kalite', gerekce: 'Önerilen liste (Kalite)' }));
    assert.deepEqual(c, { yazilan: kaliteTurleri.length - 1, atlanan: 1, durduranKaldi: false });
    const sonra = await oku();
    const g = sonra.turler.find((t) => t.operasyonTipiId === gkk)!;
    assert.equal(g.surum, 1);
    assert.equal(g.gerekce, 'elle');
    const sko = sonra.turler.find((t) => t.operasyonTipiId !== gkk && t.oneri?.anahtar === 'kalite')!;
    assert.equal(sko.surum, 1);
    assert.equal(sko.gerekce, 'Önerilen liste (Kalite)');
    assert.equal(sko.kisiAdi, 'Deneme Yönetici');
    const hal = Object.fromEntries(sko.satirlar.map((s) => [s.madde, s.gerekli]));
    assert.equal(hal['cnc'], false);
    assert.equal(hal['aparat'], false);
    assert.equal(hal['olcu-aleti'], true);
    assert.equal(hal['cizim'], true);
    assert.equal(sonra.turler.find((t) => t.oneri?.anahtar === 'kalite-cmm')?.surum, null, 'başka öneri değişmez');
    await assert.rejects(o().vt.tx((db) => hazirlikOneriUygula(db, mudur, { anahtar: 'kalite', gerekce: 'yine' })), (e: Error) => e.message === ONERI_HEPSI_DOLU);
  });

  test('göç: operasyona özgü maddeler grubuyla ve sözleşmedeki adla gelir; grup kısıtı bilinmeyen grubu ve boş listeyi reddeder', async () => {
    const m = new Map((await o().vt.okumaTx((db) => hazirlikMaddeTanimlari(db))).map((x) => [x.kod, x]));
    assert.deepEqual(m.get('ayna')?.operasyonGruplari, ['TAL']);
    assert.deepEqual(m.get('banyo')?.operasyonGruplari, ['KAP', 'BOY']);
    assert.equal(m.get('kontrol-plani')?.sistem, true);
    assert.equal(m.get('kontrol-plani')?.durduran, false);
    assert.equal(m.get('cnc')?.operasyonGruplari, null);
    for (const k of OPERASYONA_OZGU_MADDELER) assert.deepEqual([m.get(k)?.ad, m.get(k)?.kisa, m.get(k)?.sistem], [OPERASYONA_OZGU_MADDE_ADI[k].ad, OPERASYONA_OZGU_MADDE_ADI[k].kisa, true], `${k} adı sözleşmeyle aynı`);
    assert.deepEqual(m.get('irsaliye')?.operasyonGruplari, ['FAS', 'PAK']);
    await assert.rejects(o().sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET operasyon_gruplari = ARRAY['XYZ'] WHERE kod = 'ayna'"), /operasyon_gruplari/);
    await assert.rejects(o().sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET operasyon_gruplari = '{}' WHERE kod = 'ayna'"), /operasyon_gruplari/);
  });

  test('adımda: operasyona özgü madde grubu dışında gerekmez, grubunda elle işaretlenene kadar eksik; şablon satırı grubu geçer', { timeout: 60000 }, async () => {
    const v = o().vt;
    const sahip = o().sahip;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ONR-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    const urunNo = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('onr-dnm-1', 'mamul', 'ONR-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'onr-dnm-1', com: { ad: 'Deneme mamul' } }), mudur.id]))!.no;
    const rev = (await sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id", [urunNo, mudur.id]))!.id;
    const im = await sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ONRM', 'Deneme Merkezi') RETURNING id");
    const ist = (await sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ONRI', 'Deneme İstasyonu', $1) RETURNING id", [im?.id]))!.id;
    const makineId = (await sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('ONR1', 'Tezgah', $1) RETURNING id", [ist]))!.id;
    const projeId = (await sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.ONR', 'Deneme proje', $1) RETURNING id", [mudur.id]))!.id;
    const adim = (sira: number, tip: number): IsEmriGirdisi => ({
      sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makineId },
      ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    });
    const trn = await tipId('TRN');
    const bm = await tipId('BM');
    const emir = await v.tx((db) => uretimEmriAc(db, mudur, { malzemeNo: urunNo, adet: 2, teslim: null, kaynakRotaRevizyonId: rev, projeId, isEmirleri: [adim(1, trn), adim(2, bm)] }));
    const idler = (await sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [emir.uretimEmriId])).map((x) => x.id);
    const [torna, kontrol] = [idler[0]!, idler[1]!];
    const h = await v.okumaTx((db) => sablonGerekmezMaddeleri(db, idler));
    assert.equal(h.get(torna)?.has('ayna'), false, 'tornada ayna gerekli');
    assert.equal(h.get(torna)?.has('kontrol-plani'), true, 'tornada kontrol planı gerekmez');
    assert.equal(h.get(kontrol)?.has('ayna'), true, 'kontrolde ayna gerekmez');
    assert.equal(h.get(kontrol)?.has('kontrol-plani'), false);
    assert.equal(h.get(torna)?.has('aparat'), false, 'grupsuz madde değişmez');
    const haller = await v.okumaTx((db) => isEmriHazirliklari(db, emir.uretimEmriId, idler));
    assert.equal(haller.get(torna)?.get('ayna')?.hal, 'eksik', 'elle işaretlenene kadar eksik (yalnız uyarır)');
    assert.equal(haller.get(kontrol)?.get('ayna')?.hal, 'gerekmez');
    // Şablonda açık satır grubu geçer: BM şablonu aynayı gerekli derse kontrol adımında da aranır.
    const bmSurum = (await oku()).turler.find((t) => t.operasyonTipiId === bm)?.surum ?? null;
    await v.tx((db) => hazirlikSablonuYaz(db, mudur, String(bm), { satirlar: [{ madde: 'ayna', gerekli: true, rolId: null, gun: 0 }], beklenenSurum: bmSurum, gerekce: 'deneme' }));
    assert.equal((await v.okumaTx((db) => sablonGerekmezMaddeleri(db, idler))).get(kontrol)?.has('ayna'), false);
    const c = await oku();
    assert.equal(c.turler.find((t) => t.operasyonTipiId === trn)?.grup, 'TAL');
    assert.equal(c.turler[0]?.grup, null);
  });

  test('müdür olmayan: durduran madde gerekli kalır ve cevap bunu söyler; bilinmeyen öneri reddedilir', async () => {
    const c = await o().vt.tx((db) => hazirlikOneriUygula(db, yazan, { anahtar: 'fason', gerekce: 'Önerilen liste (Fason)' }));
    assert.equal(c.durduranKaldi, true);
    const fsn = (await oku()).turler.find((t) => t.operasyonTipiId !== null && t.oneri?.anahtar === 'fason' && t.surum === 1)!;
    const hal = Object.fromEntries(fsn.satirlar.map((s) => [s.madde, s.gerekli]));
    assert.deepEqual([hal['cnc'], hal['yayin'], hal['makine'], hal['malzeme']], [true, true, false, true]);
    await assert.rejects(o().vt.tx((db) => hazirlikOneriUygula(db, mudur, { anahtar: 'yok-boyle', gerekce: 'x' })), (e: Error) => e.message === ONERI_YOK);
  });
});
