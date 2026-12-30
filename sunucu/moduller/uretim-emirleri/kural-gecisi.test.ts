import { GONDERME_MADDELERI, gondermeAyari } from '#paylasilan/sozlesme/gonderme-kurallari.ts';
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kuralGecisiAyrintisi, type KuralGecisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import {
  emirBaslat, emirDevam, emirDuraklat, kuralGecisleri, makineDevral, planAyrimiCozucusu, planPaylariCozucusu, sahaAtamasiCozucusu, smartesHareketi, uretimEmriAc,
} from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { hazirlikCozucusuKaydet, type HazirlikCozucusu } from './hazirlik.ts';
import { ozelHazirlikMaddesiEkle } from './hazirlik-maddeleri.ts';
import { alismaIziVarMi } from './sorgular.ts';
import { MADDE_DEGISTI } from './kurallar.ts';
import {
  GEREKCE_ISTENMIYOR, KILITLI_MADDE, YALNIZ_YONETICI, alismaKisiKartiYaz, maddeEtkisiniDegistir, onAyarUygula, terminalGecisYaz, terminalKuraliniDegistir, terminalKurallari,
} from './terminal-kurallari.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { adimDurumu as adimDurumuOku, adimDurumuTerminal, terminalHalleriCozucusuKaydet } from './adim-durumu.ts';
import { acikEmir, adimliEmirAyrintisi } from './disari.ts';
import { elleEngelleriyle } from './kural-gecisi.ts';
import { malzemeYokGec, type MalzemeYokIzi } from './malzeme-yok.ts';
import { operatorTerminaliyle, sayimKanaliyla, smartesKaynagiyla } from './servis.ts';

// 4213-2 (karar 4213 madde 1): makine ayrımı (B3) ve atama dışı (B4) "Durdur / Sorarak geç". Durdur bugünkü 409; Sorarak geç'te
// gerekçesiz başlatma bütün geçilebilir engelleri tek 409 ayrıntısında döner; gerekçeyle geçer ve iz yazılır.
describe('uretim-emirleri kural geçişi (4213-2, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let revId = 0;
  let istasyonId = 0;
  let sayac = 0;
  let planlamaci: Kullanici;
  let operator: Kullanici;
  let canli: { makineId: number; isEmriId: number; baslangic: string }[] = [];
  let atamalar = new Map<number, { tur: 'makine' | 'kisi'; id: number; hedef: string; istasyonId: number | null }>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<Kullanici> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: 'dogru-parola-1' });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    return k;
  }
  async function makineKur(): Promise<number> {
    sayac += 1;
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KGM${sayac}`, 'Tezgah', istasyonId]))!.id;
  }
  const adim = (sira: number, makineId: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const ac = (...makineler: number[]) => o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
    malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: revId, projeId, isEmirleri: makineler.map((m, i) => adim(i + 1, m)),
  }));
  // saat-serbest: ayrım aralıkları şimdiye göre dakika; yalnız çakışma sınanır
  const dk = (n: number) => new Date(Date.now() + n * 60_000).toISOString();
  const CNC = 'hazirlik-maddesi:cnc';
  // 4273 (G1): CNC'nin etkisi hazırlık maddesi tablosundadır.
  const kip = async (anahtar: string, deger: 'durdur' | 'sor' | 'gec') => {
    if (anahtar === CNC) { await o().sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET etki = $1 WHERE kod = 'cnc'", [deger]); return; }
    await o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, to_jsonb($2::text), $3)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [anahtar, deger, yoneticiId]);
  };
  const AYRIM = 'uretim-emirleri.terminal-makine-ayrimi';
  const ATAMA = 'uretim-emirleri.terminal-atama-disi';
  const gecis = (...kurallar: KuralGecisi['kurallar']): KuralGecisi => ({ kurallar, gerekce: '  ORN-TEZGAH arızalı, bakım bekleniyor  ' });
  const izler = (emirId: number) => o().vt.tx((db) => kuralGecisleri(db, [emirId]));
  const duzCakisma = (h: unknown): boolean => h instanceof UygulamaHatasi && h.kod === 'CAKISMA' && h.ayrinti === undefined;
  const gecisReddi = (beklenen: string[]) => (h: unknown): boolean => {
    if (!(h instanceof UygulamaHatasi) || h.kod !== 'CAKISMA') return false;
    const a = kuralGecisiAyrintisi.safeParse(h.ayrinti);
    assert.ok(a.success, 'ayrıntı kuralGecisi listesi');
    assert.deepEqual(a.data.kuralGecisi.map((x) => x.kural).sort(), [...beklenen].sort());
    return true;
  };

  before(async () => {
    ortam = await testVeritabaniKur('uretim_kural_gecisi');
    // 4271/4273: alışmanın yedi satırı varsayılan Uyarır; bu dosya engellerin durdurduğunu sınar.
    await ortam.sahip.sorgu(`WITH k AS (INSERT INTO kisi (ad) VALUES ('Deneme ayar sahibi') RETURNING id)
      INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.terminal-' || a, '"durdur"'::jsonb, id
        FROM k, unnest(ARRAY['kapsam-disi', 'yetkinlik', 'makine-yetkinligi', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti']) a`);
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.KGEC', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    planlamaci = await kisiEkle('planlama_proje', 'planlama_proje');
    operator = await kisiEkle('operator', 'operator');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KGM-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('KGM-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('kgm-dnm-1', 'mamul', 'KGM-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'kgm-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    revId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('KGMM', 'Deneme Merkezi') RETURNING id");
    istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('KGMI', 'Deneme İstasyonu', $1) RETURNING id", [im?.id]))!.id;
    await ortam.sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [istasyonId]);
    planAyrimiCozucusu(async (_db, makineIdleri) => canli.filter((x) => makineIdleri.includes(x.makineId)));
    sahaAtamasiCozucusu(async (_db, isEmriId) => atamalar.get(isEmriId) ?? null);
  });
  beforeEach(async () => {
    canli = [];
    atamalar = new Map();
    await kip(AYRIM, 'durdur');
    await kip(ATAMA, 'durdur');
    await kip(CNC, 'durdur');
  });
  after(async () => {
    planAyrimiCozucusu(null);
    sahaAtamasiCozucusu(null);
    await ortam?.kaldir();
  });

  async function ayrimliEmir(): Promise<{ emir: number; i1: number; planlanan: number; ayrilmis: number }> {
    const planlanan = await makineKur(), ayrilmis = await makineKur();
    const { uretimEmriId: emir, isEmriIdleri: [i1] } = await ac(planlanan);
    const { isEmriIdleri: [j1] } = await ac(ayrilmis);
    canli = [{ makineId: ayrilmis, isEmriId: j1!, baslangic: dk(20) }];
    return { emir, i1: i1!, planlanan, ayrilmis };
  }

  test('B3 Durdur: bugünkü 409, gerekçe verilse de geçmez ve iz yazılmaz (ters sıra)', async () => {
    const { emir, ayrilmis } = await ayrimliEmir();
    await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir, [ayrilmis])), duzCakisma);
    await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir, [ayrilmis], undefined, undefined, undefined, gecis('makine-ayrimi'))), duzCakisma);
    assert.deepEqual(await izler(emir), []);
  });

  test('B3 Sorarak geç: gerekçesiz 409 + kuralGecisi; gerekçeyle başlar, iz emir, adım, makine ve metinle yazılır; devamda da', async () => {
    await kip(AYRIM, 'sor');
    const { emir, i1, planlanan, ayrilmis } = await ayrimliEmir();
    await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir, [ayrilmis])), gecisReddi(['makine-ayrimi']));
    assert.deepEqual(await izler(emir), [], 'red izi bırakmaz');
    await o().vt.tx((db) => emirBaslat(db, operator, emir, [ayrilmis], undefined, undefined, undefined, gecis('makine-ayrimi')));
    const [iz] = await izler(emir);
    assert.ok(iz);
    assert.equal(iz.uretimEmriId, emir);
    assert.equal(iz.isEmriId, i1);
    assert.equal(iz.kisiId, operator.id);
    assert.equal(iz.kural, 'makine-ayrimi');
    assert.equal(iz.eylem, 'baslat');
    assert.equal(iz.gerekce, 'ORN-TEZGAH arızalı, bakım bekleniyor', 'gerekçe kırpılır');
    assert.match(iz.ayrinti, /başka işe ayrılmış/);
    assert.deepEqual(iz.makineIdleri, [ayrilmis]);
    await o().vt.tx((db) => emirDuraklat(db, operator, emir));
    await assert.rejects(o().vt.tx((db) => emirDevam(db, operator, emir, [ayrilmis])), gecisReddi(['makine-ayrimi']));
    await o().vt.tx((db) => emirDevam(db, operator, emir, [ayrilmis], undefined, undefined, gecis('makine-ayrimi')));
    assert.deepEqual((await izler(emir)).map((x) => x.eylem), ['baslat', 'devam']);
    await o().vt.tx((db) => emirDuraklat(db, operator, emir));
    await o().vt.tx((db) => emirDevam(db, operator, emir, [planlanan]));
    assert.equal((await izler(emir)).length, 2, 'engel yoksa gerekçesiz geçer, iz yazılmaz');
  });

  test('B3 makine devral: Sorarak geç gerekçesiz 409 + kuralGecisi (öteki iş durmaz); gerekçeyle devralır, iz eylem devral', async () => {
    await kip(AYRIM, 'sor');
    const planlanan = await makineKur(), ayrilmis = await makineKur();
    const { uretimEmriId: emir } = await ac(planlanan);
    const { uretimEmriId: tutan } = await ac(ayrilmis);
    const { isEmriIdleri: [k1] } = await ac(ayrilmis);
    // Makineyi ayıran iş başlamamış üçüncü iştir; başlamış iş ayırmaz (makine-ayrimlari.test.ts).
    canli = [{ makineId: ayrilmis, isEmriId: k1!, baslangic: dk(20) }];
    await o().vt.tx((db) => emirBaslat(db, operator, tutan, [ayrilmis], undefined, undefined, undefined, gecis('makine-ayrimi')));
    const kullanim = (await o().sahip.tek<{ id: number }>(
      'SELECT id FROM uretim_emirleri_makine_kullanimi WHERE makine_id = $1 AND bitis IS NULL', [ayrilmis]))!.id;
    await assert.rejects(o().vt.tx((db) => makineDevral(db, operator, emir, kullanim)), gecisReddi(['makine-ayrimi']));
    assert.ok(await o().sahip.tek('SELECT 1 FROM uretim_emirleri_makine_kullanimi WHERE id = $1 AND bitis IS NULL', [kullanim]), 'red ötekinin kullanımını kapatmaz');
    await o().vt.tx((db) => makineDevral(db, operator, emir, kullanim, undefined, undefined, undefined, gecis('makine-ayrimi')));
    const iz = await izler(emir);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_makine_kullanimi WHERE id = $1 AND bitis IS NULL', [kullanim]))?.n, 0, 'devralınca ötekinin kullanımı kapanır');
    assert.deepEqual(iz.map((x) => [x.kural, x.eylem, x.gerekce, x.makineIdleri]), [['makine-ayrimi', 'devral', 'ORN-TEZGAH arızalı, bakım bekleniyor', [ayrilmis]]]);
  });

  test('B4 ve B3 birlikte: gerekçesiz tek 409 iki engeli taşır; yalnız biri listede ise yine 409; ikisiyle iki iz', async () => {
    await kip(AYRIM, 'sor');
    await kip(ATAMA, 'sor');
    const { emir, i1, planlanan, ayrilmis } = await ayrimliEmir();
    atamalar.set(i1, { tur: 'makine', id: planlanan, hedef: 'ORN-HEDEF', istasyonId });
    await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir, [ayrilmis])), gecisReddi(['atama-disi', 'makine-ayrimi']));
    await assert.rejects(
      o().vt.tx((db) => emirBaslat(db, operator, emir, [ayrilmis], undefined, undefined, undefined, gecis('atama-disi'))),
      gecisReddi(['atama-disi', 'makine-ayrimi']),
    );
    assert.deepEqual(await izler(emir), []);
    await o().vt.tx((db) => emirBaslat(db, operator, emir, [ayrilmis], undefined, undefined, undefined, gecis('atama-disi', 'makine-ayrimi')));
    assert.deepEqual((await izler(emir)).map((x) => x.kural).sort(), ['atama-disi', 'makine-ayrimi']);
  });

  test('B4 kişi ataması Durdur iken bugünkü 409; Sorarak geç gerekçeyle başkasına atanmış işi başlatır', async () => {
    const m = await makineKur();
    const { uretimEmriId: emir, isEmriIdleri: [i1] } = await ac(m);
    atamalar.set(i1!, { tur: 'kisi', id: planlamaci.id, hedef: 'ORN-KISI', istasyonId: null });
    await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir)), duzCakisma);
    await kip(ATAMA, 'sor');
    await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir)), gecisReddi(['atama-disi']));
    await o().vt.tx((db) => emirBaslat(db, operator, emir, undefined, undefined, undefined, undefined, gecis('atama-disi')));
    const [iz] = await izler(emir);
    assert.equal(iz?.kural, 'atama-disi');
    assert.match(iz?.ayrinti ?? '', /ORN-KISI/);
  });

  test('geçilebilir engelden sonra gelen geçilemez engel kendi hatasını döner (makine yetkinliği 403), kuralGecisi dönmez', async () => {
    await kip(ATAMA, 'sor');
    const planlanan = await makineKur(), oteki = await makineKur();
    const { uretimEmriId: emir, isEmriIdleri: [i1] } = await ac(planlanan);
    atamalar.set(i1!, { tur: 'makine', id: planlanan, hedef: 'ORN-HEDEF', istasyonId });
    await o().sahip.sorgu('INSERT INTO istasyonlar_makine_yetkinlik (kisi_id, makine_id, veren_kisi_id) VALUES ($1, $2, $3)', [planlamaci.id, oteki, yoneticiId]);
    const yetkisiz = (h: unknown): boolean => h instanceof UygulamaHatasi && h.kod === 'YETKI_YOK';
    await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir, [oteki])), yetkisiz);
    await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir, [oteki], undefined, undefined, undefined, gecis('atama-disi'))), yetkisiz);
    assert.deepEqual(await izler(emir), []);
  });

  test('varsayılan Direkt geç (ayar satırı yok): B3 ve B4 sorulmadan geçer, iz gerekçesiz yazılır; Sorarak geç ile karışıkta yalnız sorulan listelenir', async () => {
    await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = ANY($1::text[])', [[AYRIM, ATAMA]]);
    const { emir, i1, planlanan, ayrilmis } = await ayrimliEmir();
    atamalar.set(i1, { tur: 'makine', id: planlanan, hedef: 'ORN-HEDEF', istasyonId });
    await o().vt.tx((db) => emirBaslat(db, operator, emir, [ayrilmis]));
    const iz = await izler(emir);
    assert.deepEqual(iz.map((x) => [x.kural, x.kip, x.gerekce]).sort(), [['atama-disi', 'gec', null], ['makine-ayrimi', 'gec', null]]);
    await o().vt.tx((db) => emirDuraklat(db, operator, emir));
    await kip(AYRIM, 'sor');
    await assert.rejects(o().vt.tx((db) => emirDevam(db, operator, emir, [ayrilmis])), gecisReddi(['makine-ayrimi']));
    await o().vt.tx((db) => emirDevam(db, operator, emir, [ayrilmis], undefined, undefined, gecis('makine-ayrimi')));
    assert.deepEqual((await izler(emir)).slice(2).map((x) => [x.kural, x.kip, x.gerekce === null]).sort(),
      [['atama-disi', 'gec', true], ['makine-ayrimi', 'sor', false]]);
  });

  test('B5 CNC kurulumu: Durdur 409; Sorarak geç gerekçeyle geçer; çizim de eksikse hiçbir kipte geçilmez', async () => {
    const m = await makineKur();
    const { uretimEmriId: emir, isEmriIdleri: [i1] } = await ac(m);
    const eksik: HazirlikCozucusu = async (_db, idler) => new Map(idler.filter((x) => x === i1).map((x) => [x, { durum: 'suruyor' as const, secildi: true }]));
    const oncekiCnc = hazirlikCozucusuKaydet('cnc', eksik);
    const oncekiCizim = hazirlikCozucusuKaydet('cizim', null);
    try {
      await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir)), (h: unknown) => duzCakisma(h) && /Hazırlık eksik/.test((h as Error).message));
      await kip(CNC, 'sor');
      await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir)), gecisReddi(['cnc-kurulumu']));
      hazirlikCozucusuKaydet('cizim', eksik);
      await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir, undefined, undefined, undefined, undefined, gecis('cnc-kurulumu'))), duzCakisma);
      await kip(CNC, 'gec');
      await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir)), duzCakisma, 'çizim Direkt geç kipinde de kilitli');
      hazirlikCozucusuKaydet('cizim', null);
      await kip(CNC, 'sor');
      await o().vt.tx((db) => emirBaslat(db, operator, emir, undefined, undefined, undefined, undefined, gecis('cnc-kurulumu')));
      const [iz] = await izler(emir);
      assert.equal(iz?.kural, 'cnc-kurulumu');
      assert.equal(iz?.kip, 'sor');
      assert.match(iz?.ayrinti ?? '', /Hazırlık eksik/);
    } finally {
      hazirlikCozucusuKaydet('cnc', oncekiCnc);
      hazirlikCozucusuKaydet('cizim', oncekiCizim);
    }
  });

  test('SmartES hareketi gerekçe yazamaz: Sorarak geç Durdur gibi 409; Direkt geç geçer, iz hareketin kişisiyle yazılır', async () => {
    await kip(AYRIM, 'sor');
    const { emir, i1, ayrilmis } = await ayrimliEmir();
    const an = new Date().toISOString(); // saat-serbest: hareket anı yalnız ayrım aralığı (dk) içinde kalsın diye şimdi; gün ya da takvim sınanmaz
    await assert.rejects(o().vt.tx((db) => smartesHareketi(db, operator.id, emir, i1, { tur: 'baslat', an, makineIdleri: [ayrilmis] }, 1)), gecisReddi(['makine-ayrimi']));
    await kip(AYRIM, 'gec');
    await o().vt.tx((db) => smartesHareketi(db, operator.id, emir, i1, { tur: 'baslat', an, makineIdleri: [ayrilmis] }, 1));
    const [iz] = await izler(emir);
    assert.deepEqual([iz?.kural, iz?.kip, iz?.gerekce, iz?.kisiId], ['makine-ayrimi', 'gec', null, operator.id]);
  });

  // ---------------- 4693 D2 (kullanıcı kartı 22.12 madde 1 a): emirde seçili olmayan makine ----------------
  const EMIR_DISI = 'uretim-emirleri.terminal-emir-makinesi-disi';
  const terminalden = <T>(is: (db: Parameters<typeof emirBaslat>[0]) => Promise<T>) => o().vt.tx((db) => operatorTerminaliyle(db, () => is(db)));
  const baslat = (emir: number, makine: number, g?: KuralGecisi) => terminalden((db) => emirBaslat(db, operator, emir, [makine], undefined, undefined, undefined, g));
  const devam = (emir: number, makine?: number, g?: KuralGecisi) => terminalden((db) => emirDevam(db, operator, emir, makine === undefined ? undefined : [makine], undefined, undefined, g));
  const calistigi = (emir: number) => o().sahip.sorgu<{ makine_id: number }>('SELECT makine_id FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis IS NULL', [emir])
    .then((l) => l.map((x) => x.makine_id));

  test('4693 kurulum: emirde seçili olmayan makinede başlatma gerekçe ister, iz kalır; adımın makinesi ve adayı sorulmaz', async () => {
    const m1 = await makineKur(), aday = await makineKur(), disi = await makineKur();
    const kur = async () => {
      const { uretimEmriId: emir, isEmriIdleri: [i1] } = await ac(m1);
      await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_adayi (is_emri_id, makine_id, birim_sure_dk) VALUES ($1, $2, 3)', [i1, aday]);
      return emir;
    };
    const e1 = await kur();
    await assert.rejects(baslat(e1, disi), (h: unknown) => {
      const [x] = kuralGecisiAyrintisi.parse((h as UygulamaHatasi).ayrinti).kuralGecisi;
      assert.equal(x?.kural, 'emir-makinesi-disi');
      assert.match(x?.metin ?? '', /^KGM\d+ üretim emrinde bu adım için seçili değil; emirde seçili makineler: KGM\d+, KGM\d+\.$/);
      return true;
    });
    assert.deepEqual([await izler(e1), await calistigi(e1)], [[], []], 'red iz ve çalışma bırakmaz');
    await baslat(e1, disi, gecis('emir-makinesi-disi'));
    const [iz] = await izler(e1);
    assert.deepEqual([iz?.kural, iz?.kip, iz?.eylem, iz?.gerekce, iz?.kisiId, iz?.makineIdleri],
      ['emir-makinesi-disi', 'sor', 'baslat', 'ORN-TEZGAH arızalı, bakım bekleniyor', operator.id, [disi]]);
    assert.deepEqual(await calistigi(e1), [disi]);
    await terminalden((db) => emirDuraklat(db, operator, e1));
    for (const m of [m1, aday]) {
      const e = await kur();
      await baslat(e, m);
      assert.deepEqual([await izler(e), await calistigi(e)], [[], [m]]);
      await terminalden((db) => emirDuraklat(db, operator, e));
    }
  });

  test('4693 kipler: Durdurur gerekçeyle de geçmez; Uyarır sorulmadan geçer, iz gerekçesiz yazılır', async (t) => {
    t.after(() => o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [EMIR_DISI]));
    const m1 = await makineKur(), disi = await makineKur();
    const { uretimEmriId: emir } = await ac(m1);
    await kip(EMIR_DISI, 'durdur');
    await assert.rejects(baslat(emir, disi, gecis('emir-makinesi-disi')), duzCakisma);
    await kip(EMIR_DISI, 'gec');
    await baslat(emir, disi);
    assert.deepEqual((await izler(emir)).map((x) => [x.kural, x.kip, x.gerekce]), [['emir-makinesi-disi', 'gec', null]]);
  });

  test('4693 sürdürme: başka makine seçilirse gerekçe ister; son çalıştığı makinede, seçimsiz ve emrin makinesinde sorulmaz', async () => {
    const m1 = await makineKur(), disi = await makineKur();
    const { uretimEmriId: emir } = await ac(m1);
    const dur = () => terminalden((db) => emirDuraklat(db, operator, emir));
    await baslat(emir, m1);
    await dur();
    await assert.rejects(devam(emir, disi), gecisReddi(['emir-makinesi-disi']));
    await devam(emir, disi, gecis('emir-makinesi-disi'));
    await dur();
    await devam(emir, disi);
    await dur();
    await devam(emir);
    assert.deepEqual(await calistigi(emir), [disi]);
    await dur();
    await devam(emir, m1);
    assert.deepEqual((await izler(emir)).map((x) => x.eylem), ['devam']);
  });

  test('4693: makine ataması kendi kuralına bağlıdır, kişi atamasında yine sorulur; bölünmüş payın makinesi emirdedir', async (t) => {
    t.after(() => planPaylariCozucusu(null));
    await kip(ATAMA, 'sor');
    const m1 = await makineKur(), disi = await makineKur();
    const a = await ac(m1), b = await ac(m1), c = await ac(m1);
    atamalar.set(a.isEmriIdleri[0]!, { tur: 'makine', id: m1, hedef: 'ORN-HEDEF', istasyonId });
    atamalar.set(b.isEmriIdleri[0]!, { tur: 'kisi', id: operator.id, hedef: 'ORN-KISI', istasyonId: null });
    await assert.rejects(baslat(a.uretimEmriId, disi), gecisReddi(['atama-disi']));
    await assert.rejects(baslat(b.uretimEmriId, disi), gecisReddi(['emir-makinesi-disi']));
    planPaylariCozucusu(async () => new Map([[c.isEmriIdleri[0]!, [{ no: 1, adet: 5, makineId: m1, kisiId: null }, { no: 2, adet: 5, makineId: disi, kisiId: null }]]]));
    await baslat(c.uretimEmriId, disi);
    assert.deepEqual(await izler(c.uretimEmriId), []);
    // Payı Hazırlık başka makineye verdiyse planın pay makinesi de emirdedir: yalnız atama kuralı sorar, aynı seçim iki kez sorulmaz.
    const d = await ac(m1), planda = await makineKur();
    planPaylariCozucusu(async () => new Map([[d.isEmriIdleri[0]!, [
      { no: 1, adet: 5, makineId: m1, kisiId: null }, { no: 2, adet: 5, makineId: disi, kisiId: null, plan: { makineId: planda, kisiId: null, hedef: 'ORN-HEDEF' } },
    ]]]));
    await assert.rejects(baslat(d.uretimEmriId, planda), gecisReddi(['atama-disi']));
  });

  // Risk 4693 K3: SmartES ve elle giriş olmuş işi yazar; sorulursa kayıt kaybolur.
  test('4693: SmartES, elle ve terminal dışı kanalda sorulmaz, iz yazılmaz', async () => {
    const an = new Date().toISOString(); // saat-serbest: SmartES başlatmasının anı, yalnız kural sınanır
    const m1 = await makineKur();
    const kanallar: ((emir: number, i1: number, m: number) => Promise<unknown>)[] = [
      (emir, i1, m) => terminalden((db) => smartesHareketi(db, operator.id, emir, i1, { tur: 'baslat', an, makineIdleri: [m] }, 1)),
      (emir, _i, m) => o().vt.tx((db) => elleEngelleriyle(db, () => emirBaslat(db, operator, emir, [m]))),
      (emir, _i, m) => o().vt.tx((db) => emirBaslat(db, operator, emir, [m])),
    ];
    for (const kanal of kanallar) {
      const { uretimEmriId: emir, isEmriIdleri: [i1] } = await ac(m1);
      const m = await makineKur();
      await kanal(emir, i1!, m);
      assert.deepEqual([await izler(emir), await calistigi(emir)], [[], [m]]);
    }
  });

  test('4693 göç: iz tablosu yeni kuralı ve öncekileri kabul eder; elle kipinde ve uydurma kuralda reddeder', async () => {
    const { uretimEmriId: emir } = await ac(await makineKur());
    const ekle = (kural: string, kipi: string) => o().sahip.sorgu(
      `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, kisi_id, kural, kip, eylem, gerekce, ayrinti) VALUES ($1, $2, $3, $4, 'baslat', NULL, 'ORN')`, [emir, operator.id, kural, kipi]);
    for (const k of ['kartsiz-baslatma', 'emir-makinesi-disi', 'smartes-calisiyor', 'lotta-hurda']) await ekle(k, 'gec');
    await ekle('fason-sira', 'elle');
    await ekle('hammadde-once', 'elle');
    await assert.rejects(ekle('hammadde-once', 'gec'), /elle_kurali/);
    await assert.rejects(ekle('emir-makinesi-disi', 'elle'), /elle_kurali/);
    await assert.rejects(ekle('emir-makinesi-uydurma', 'gec'), /kural_degeri/);
  });

  test('iz tablosu yalnız eklenir; kısa gerekçe veritabanında da reddedilir', async () => {
    await kip(AYRIM, 'sor');
    const { emir, ayrilmis } = await ayrimliEmir();
    await o().vt.tx((db) => emirBaslat(db, operator, emir, [ayrilmis], undefined, undefined, undefined, gecis('makine-ayrimi')));
    await assert.rejects(o().sahip.sorgu('UPDATE emir_adimi_kural_gecisi SET gerekce = gerekce WHERE uretim_emri_id = $1', [emir]));
    await assert.rejects(o().sahip.sorgu('DELETE FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1', [emir]));
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, kisi_id, kural, kip, eylem, gerekce, ayrinti) VALUES ($1, $2, 'atama-disi', 'sor', 'baslat', '   kisa    ', 'x')`,
      [emir, operator.id]));
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, kisi_id, kural, kip, eylem, gerekce, ayrinti) VALUES ($1, $2, 'atama-disi', 'gec', 'baslat', 'yeterince uzun gerekçe', 'x')`,
      [emir, operator.id]), /gerekce_kipi/, 'Direkt geç gerekçe taşımaz');
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, kisi_id, kural, kip, eylem, gerekce, ayrinti) VALUES ($1, $2, 'atama-disi', 'sor', 'baslat', NULL, 'x')`,
      [emir, operator.id]), /gerekce_kipi/, 'Sorarak geç gerekçesiz olmaz');
  });

  // ---------------- 4273 (karar 07.12 madde 1-6): satır başına Durdurur / Gerekçeyle geç / Uyarır ----------------
  const etkiYaz = (kod: string, etki: 'durdur' | 'sor' | 'gec') => o().sahip.sorgu('UPDATE uretim_emirleri_hazirlik_maddesi SET etki = $2 WHERE kod = $1', [kod, etki]);
  const hamIzler = (emirId: number) => o().sahip.sorgu<{ kural: string; kip: string; hazirlikMaddesi: string | null; gerekce: string | null }>(
    'SELECT kural, kip, hazirlik_maddesi AS "hazirlikMaddesi", gerekce FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 ORDER BY id', [emirId]);
  const yonetici = async () => (await o().vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;

  test('4273 hazırlık maddesi: uyaran madde Gerekçeyle geç iken gerekçesiz 409 (hazirlik-maddesi), gerekçeyle başlar; iz kodu ayrı alanda', async () => {
    const { uretimEmriId: emir, isEmriIdleri: [i1] } = await ac(await makineKur());
    const eksik: HazirlikCozucusu = async (_db, idler) => new Map(idler.filter((x) => x === i1).map((x) => [x, { durum: 'yok' as const, secildi: true }]));
    const onceki = hazirlikCozucusuKaydet('takim-omru', eksik);
    try {
      await etkiYaz('takim-omru', 'sor');
      await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir)), gecisReddi(['hazirlik-maddesi']));
      await o().vt.tx((db) => emirBaslat(db, operator, emir, undefined, undefined, undefined, undefined, gecis('hazirlik-maddesi')));
      assert.deepEqual((await hamIzler(emir)).map((x) => [x.kural, x.kip, x.hazirlikMaddesi, x.gerekce]),
        [['hazirlik-maddesi', 'sor', 'takim-omru', 'ORN-TEZGAH arızalı, bakım bekleniyor']]);
    } finally { hazirlikCozucusuKaydet('takim-omru', onceki); await etkiYaz('takim-omru', 'gec'); }
  });

  test('4273 hazırlık maddesi: uyaran madde Durdurur iken düz 409; Uyarır iken bugünkü gibi uyarıyla başlar, iz yok', async () => {
    const { uretimEmriId: emir, isEmriIdleri: [i1] } = await ac(await makineKur());
    const eksik: HazirlikCozucusu = async (_db, idler) => new Map(idler.filter((x) => x === i1).map((x) => [x, { durum: 'yok' as const, secildi: true }]));
    const onceki = hazirlikCozucusuKaydet('takim-omru', eksik);
    try {
      await etkiYaz('takim-omru', 'durdur');
      await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir, undefined, undefined, undefined, undefined, gecis('hazirlik-maddesi'))), duzCakisma);
      await etkiYaz('takim-omru', 'gec');
      const r = await o().vt.tx((db) => emirBaslat(db, operator, emir));
      assert.match(r.uyari ?? '', /Takım ömrü/);
      assert.deepEqual(await hamIzler(emir), []);
    } finally { hazirlikCozucusuKaydet('takim-omru', onceki); }
  });

  test('4273 talimat okundu Uyarır iken iz gec ve madde kodu; çizim ve yayın hiçbir yoldan gevşemez', async () => {
    const { uretimEmriId: emir, isEmriIdleri: [i1] } = await ac(await makineKur());
    const eksik: HazirlikCozucusu = async (_db, idler) => new Map(idler.filter((x) => x === i1).map((x) => [x, { durum: 'yok' as const, secildi: true }]));
    const onceki = hazirlikCozucusuKaydet('talimat-okundu', eksik);
    await o().sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET acik = true WHERE kod = 'talimat-okundu'");
    try {
      await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir)), duzCakisma, 'kurulum varsayılanı Durdurur');
      await etkiYaz('talimat-okundu', 'gec');
      await o().vt.tx((db) => emirBaslat(db, operator, emir));
      assert.deepEqual((await hamIzler(emir)).map((x) => [x.kural, x.kip, x.hazirlikMaddesi]), [['hazirlik-maddesi', 'gec', 'talimat-okundu']]);
    } finally {
      hazirlikCozucusuKaydet('talimat-okundu', onceki); await etkiYaz('talimat-okundu', 'durdur');
      await o().sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET acik = false WHERE kod = 'talimat-okundu'");
    }
    await assert.rejects(etkiYaz('cizim', 'gec'), /uretim_emirleri_hazirlik_maddesi_etki_kilit/);
    await assert.rejects(etkiYaz('yayin', 'sor'), /uretim_emirleri_hazirlik_maddesi_etki_kilit/);
    const y = await yonetici();
    const surum = (await o().sahip.tek<{ surum: number }>("SELECT surum FROM uretim_emirleri_hazirlik_maddesi WHERE kod = 'cizim'"))!.surum;
    await assert.rejects(o().vt.tx((db) => maddeEtkisiniDegistir(db, y, 'cizim', 'gec', surum)), (h: unknown) => h instanceof UygulamaHatasi && h.message === KILITLI_MADDE);
  });

  test('4273 özel hazırlık maddesi (Risk u): Durdurur iken bitmemiş görevi 409, görev bitince başlar; Uyarır iken sorulmaz', async () => {
    const y = await yonetici();
    const ozel = (await o().vt.tx((db) => ozelHazirlikMaddesiEkle(db, y, { ad: 'ORN özel madde', kisa: 'ORN', sira: 900, acik: true }))).maddeler.find((m) => !m.sistem)!;
    const { uretimEmriId: emir, isEmriIdleri: [i1] } = await ac(await makineKur());
    const gorev = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO projeler_gorev (proje_id, ad, plan_baslangic, plan_bitis, olusturan_id, hazirlik_maddesi, hazirlik_emri_id, hazirlik_is_emri_id)
       VALUES ($1, 'ORN özel', current_date, current_date + 3, $2, $3, $4, $5) RETURNING id`, [projeId, yoneticiId, ozel.kod, emir, i1]))!.id;
    await o().vt.tx(async (db) => emirBaslat(db, operator, emir)).then(async () => {
      await o().vt.tx((db) => emirDuraklat(db, operator, emir));
    });
    const { uretimEmriId: emir2, isEmriIdleri: [j1] } = await ac(await makineKur());
    await o().sahip.sorgu(
      `INSERT INTO projeler_gorev (proje_id, ad, plan_baslangic, plan_bitis, olusturan_id, hazirlik_maddesi, hazirlik_emri_id, hazirlik_is_emri_id)
       VALUES ($1, 'ORN özel', current_date, current_date + 3, $2, $3, $4, $5)`, [projeId, yoneticiId, ozel.kod, emir2, j1]);
    await etkiYaz(ozel.kod, 'durdur');
    try {
      await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir2)), (h: unknown) => duzCakisma(h) && /ORN özel madde/.test((h as Error).message));
      await etkiYaz(ozel.kod, 'sor');
      await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir2)), gecisReddi(['hazirlik-maddesi']));
      // Görev kapanınca (burada iptal; bitti hâli görev akışının alanlarını ister) madde eksik sayılmaz.
      await o().sahip.sorgu("UPDATE projeler_gorev SET durum = 'iptal' WHERE hazirlik_emri_id = $1", [emir2]);
      await o().vt.tx((db) => emirBaslat(db, operator, emir2));
      assert.ok(gorev > 0);
    } finally { await etkiYaz(ozel.kod, 'gec'); }
  });

  test('4273 yetkinlik Gerekçeyle geç: yetkinliksiz kişi gerekçesiz 409 (yetkinlik-yok), gerekçeyle başlar ve sonraki komut izle geçer', async () => {
    const yetkinsiz = await kisiEkle('yetkinsiz4273', 'operator');
    const { uretimEmriId: emir } = await ac(await makineKur());
    await kip('uretim-emirleri.terminal-yetkinlik', 'sor');
    try {
      await assert.rejects(o().vt.tx((db) => emirBaslat(db, yetkinsiz, emir)), gecisReddi(['yetkinlik-yok']));
      await o().vt.tx((db) => emirBaslat(db, yetkinsiz, emir, undefined, undefined, undefined, undefined, gecis('yetkinlik-yok')));
      assert.deepEqual((await hamIzler(emir)).map((x) => [x.kural, x.kip]), [['yetkinlik-yok', 'sor']]);
      assert.equal(await o().vt.okumaTx((db) => alismaIziVarMi(db, yetkinsiz.id, emir, 'yetkinlik-yok')), true, 'sor izi sonraki komutta geçer (Risk s)');
      await kip('uretim-emirleri.terminal-yetkinlik', 'durdur');
      const emir2 = (await ac(await makineKur())).uretimEmriId;
      await assert.rejects(o().vt.tx((db) => emirBaslat(db, yetkinsiz, emir2, undefined, undefined, undefined, undefined, gecis('yetkinlik-yok'))),
        (h: unknown) => h instanceof UygulamaHatasi && h.kod === 'YETKI_YOK', 'Durdurur: bugünkü 403');
    } finally { await kip('uretim-emirleri.terminal-yetkinlik', 'durdur'); }
  });

  test('4273 Risk s: eski alisma izi de sonraki komutta geçer; alışma kipi yalnız yedi kuralı taşır', async () => {
    const { uretimEmriId: emir } = await ac(await makineKur());
    await o().sahip.sorgu(
      `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, kisi_id, kural, kip, eylem, ayrinti) VALUES ($1, $2, 'kapsam-disi', 'alisma', 'baslat', 'ORN')`, [emir, operator.id]);
    assert.equal(await o().vt.okumaTx((db) => alismaIziVarMi(db, operator.id, emir, 'kapsam-disi')), true);
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, kisi_id, kural, kip, eylem, ayrinti) VALUES ($1, $2, 'hedef-asimi', 'alisma', 'sayim', 'ORN')`, [emir, operator.id]),
    /emir_adimi_kural_gecisi_alisma_kurali/);
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, kisi_id, kural, kip, eylem, ayrinti) VALUES ($1, $2, 'hazirlik-maddesi', 'gec', 'baslat', 'ORN')`, [emir, operator.id]),
    /emir_adimi_kural_gecisi_hazirlik_maddesi/, 'madde kodu zorunlu');
  });

  test('4273 ön ayar ve özet: kurulum her satırı varsayılana, alışma yedi satırı Uyarır yapar; gevşek sayısı; yazma yalnız yönetici', async () => {
    const y = await yonetici();
    const kurulum = await o().vt.tx((db) => onAyarUygula(db, y, 'kurulum'));
    assert.ok(kurulum.degisen.includes('uretim-emirleri.terminal-makine-ayrimi') && kurulum.degisen.includes('cnc'), JSON.stringify(kurulum));
    const k1 = await o().vt.okumaTx((db) => terminalKurallari(db, y));
    assert.equal(k1.gevsek, 0);
    assert.equal(k1.yazabilir, true);
    assert.deepEqual(k1.maddeler.filter((m) => m.kilitli).map((m) => m.kod).sort(), ['cizim', 'yayin']);
    assert.equal(k1.maddeler.find((m) => m.kod === 'cnc')?.ad, 'NC program', 'G2');
    const alis = await o().vt.tx((db) => onAyarUygula(db, y, 'alisma'));
    assert.equal(alis.degisen.length, 7);
    assert.equal((await o().vt.okumaTx((db) => terminalKurallari(db, y))).gevsek, 7);
    assert.deepEqual((await o().vt.tx((db) => onAyarUygula(db, y, 'alisma'))).degisen, [], 'ikinci kez değişiklik yok');
    const mudur = await kisiEkle('mudur4273', 'uretim_muduru');
    assert.equal((await o().vt.okumaTx((db) => terminalKurallari(db, mudur))).yazabilir, false, 'üretim müdürü yalnız görür');
    await assert.rejects(o().vt.tx((db) => onAyarUygula(db, mudur, 'kurulum')), (h: unknown) => h instanceof UygulamaHatasi && h.kod === 'YETKI_YOK');
    await o().vt.tx((db) => onAyarUygula(db, y, 'kurulum'));
    await kip(AYRIM, 'durdur'); await kip(ATAMA, 'durdur'); await kip(CNC, 'durdur');
  });

  test('4273 madde 6 ve kişi kartı: terminal geçişi yalnız satırı Gerekçeyle geç iken yazılır; kişi kartı izi yalnız Uyarır iken', async () => {
    const { uretimEmriId: emir, isEmriIdleri: [i1] } = await ac(await makineKur());
    const { isEmriIdleri: [baska] } = await ac(await makineKur());
    const g = { isEmriId: i1!, kural: 'hedef-asimi' as const, eylem: 'sayim' as const, gerekce: 'ORN fazla parça çıktı, onaylı', ayrinti: 'Hedef 10, sayım 11' };
    await kip('uretim-emirleri.terminal-hedef-asimi', 'gec');
    await assert.rejects(o().vt.tx((db) => terminalGecisYaz(db, operator.id, emir, g)), (h: unknown) => h instanceof UygulamaHatasi && h.message === GEREKCE_ISTENMIYOR);
    await kip('uretim-emirleri.terminal-hedef-asimi', 'sor');
    try {
      await assert.rejects(o().vt.tx((db) => terminalGecisYaz(db, operator.id, emir, { ...g, isEmriId: baska! })), (h: unknown) => h instanceof UygulamaHatasi && h.kod === 'BULUNAMADI');
      await o().vt.tx((db) => terminalGecisYaz(db, operator.id, emir, g));
      assert.deepEqual((await hamIzler(emir)).map((x) => [x.kural, x.kip, x.gerekce]), [['hedef-asimi', 'sor', 'ORN fazla parça çıktı, onaylı']]);
      // 4695 D5: Durdurur hedefi durdurur; adıma gireni aşan sayım gerekçeyle geçer.
      await kip('uretim-emirleri.terminal-hedef-asimi', 'durdur');
      await assert.rejects(o().vt.tx((db) => terminalGecisYaz(db, operator.id, emir, g)), (h: unknown) => h instanceof UygulamaHatasi && h.message === GEREKCE_ISTENMIYOR);
      await o().vt.tx((db) => terminalGecisYaz(db, operator.id, emir, { ...g, girenAsimi: true, ayrinti: 'Adıma giren 11, sayılan 12 olur.' }));
      assert.equal((await hamIzler(emir)).length, 2);
    } finally { await kip('uretim-emirleri.terminal-hedef-asimi', 'gec'); }
    await assert.rejects(o().vt.tx((db) => alismaKisiKartiYaz(db, operator.id, emir, { isEmriId: i1!, eylem: 'baslat' })), (h: unknown) => h instanceof UygulamaHatasi && h.kod === 'CAKISMA');
    await kip('uretim-emirleri.terminal-kisi-karti', 'gec');
    try {
      await o().vt.tx((db) => alismaKisiKartiYaz(db, operator.id, emir, { isEmriId: i1!, eylem: 'baslat' }));
      assert.deepEqual((await hamIzler(emir)).slice(2).map((x) => [x.kural, x.kip]), [['kisi-karti', 'gec']]);
    } finally { await kip('uretim-emirleri.terminal-kisi-karti', 'durdur'); }
  });

  test('5479: eklemeden bitirmenin gerekçesi Uyarır iken de yazılır; işaretsiz istek, öteki kural ve Durdurur yine 409', async () => {
    const { uretimEmriId: emir, isEmriIdleri: [i1] } = await ac(await makineKur());
    const g = { isEmriId: i1!, kural: 'eksik-bitirme' as const, eylem: 'bitir' as const, gerekce: 'ORN parça ayrı yerde', ayrinti: 'Burada 8, OP 20 10', eklenmedi: true };
    const yaz = (x: Parameters<typeof terminalGecisYaz>[3]) => o().vt.tx((db) => terminalGecisYaz(db, operator.id, emir, x));
    const istenmiyor = (h: unknown): boolean => h instanceof UygulamaHatasi && h.message === GEREKCE_ISTENMIYOR;
    const AYAR = 'uretim-emirleri.terminal-eksik-bitirme';
    await kip(AYAR, 'gec');
    try {
      const { eklenmedi: _isaret, ...isaretsiz } = g;
      await assert.rejects(yaz(isaretsiz), istenmiyor);
      await assert.rejects(yaz({ ...g, kural: 'hedef-asimi', eylem: 'sayim' }), istenmiyor);
      await yaz(g);
      assert.deepEqual((await hamIzler(emir)).map((x) => [x.kural, x.gerekce]), [['eksik-bitirme', 'ORN parça ayrı yerde']]);
      await kip(AYAR, 'durdur');
      await assert.rejects(yaz(g), istenmiyor);
      assert.equal((await hamIzler(emir)).length, 1);
    } finally { await kip(AYAR, 'gec'); }
  });

  test('4273 G1: kurulum varsayılanları (çizim, yayın, talimat okundu Durdurur; öteki maddeler Uyarır)', async () => {
    const satirlar = await o().sahip.sorgu<{ kod: string; etki: string }>("SELECT kod, etki FROM uretim_emirleri_hazirlik_maddesi WHERE sistem AND kod <> 'cnc' ORDER BY kod");
    for (const x of satirlar) assert.equal(x.etki, ['cizim', 'yayin', 'talimat-okundu'].includes(x.kod) ? 'durdur' : 'gec', x.kod);
  });

  // ---------------- 4273 Test bakışı (tur 1) ----------------
  test('4273 S1: okunamayan etki değeri gevşemez; gerekçe verilse de başlamaz, iz yok', async () => {
    for (const ham of ['"xyz"', '5']) {
      await o().sahip.sorgu('UPDATE ayar SET deger = $2::jsonb WHERE anahtar = $1', [AYRIM, ham]);
      const { emir, ayrilmis } = await ayrimliEmir();
      // Tanıma uymayan değer ayarlar modülünde okunurken hata atar; hiçbir yoldan Uyarır ya da Gerekçeyle geç'e dönmez.
      await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir, [ayrilmis], undefined, undefined, undefined, gecis('makine-ayrimi'))), ham);
      assert.deepEqual(await hamIzler(emir), [], ham);
      assert.equal((await o().sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [emir]))?.durum, 'planli', ham);
    }
  });

  test('4273 T4 + T5: madde etkisi eski sürümle 409; madde etkisi ve satır ucu üretim müdüründe 403 (yalnız yönetici)', async () => {
    const y = await yonetici();
    const surum = (await o().sahip.tek<{ surum: number }>("SELECT surum FROM uretim_emirleri_hazirlik_maddesi WHERE kod = 'takim-omru'"))!.surum;
    await assert.rejects(o().vt.tx((db) => maddeEtkisiniDegistir(db, y, 'takim-omru', 'sor', surum - 1)),
      (h: unknown) => h instanceof UygulamaHatasi && h.kod === 'CAKISMA' && h.message === MADDE_DEGISTI);
    assert.equal((await o().sahip.tek<{ etki: string }>("SELECT etki FROM uretim_emirleri_hazirlik_maddesi WHERE kod = 'takim-omru'"))?.etki, 'gec');
    const mudur = await kisiEkle('mudur4273t5', 'uretim_muduru');
    const yalnizYonetici = (h: unknown): boolean => h instanceof UygulamaHatasi && h.kod === 'YETKI_YOK' && h.message === YALNIZ_YONETICI;
    await assert.rejects(o().vt.tx((db) => maddeEtkisiniDegistir(db, mudur, 'takim-omru', 'sor', surum)), yalnizYonetici);
    await assert.rejects(o().vt.tx((db) => terminalKuraliniDegistir(db, mudur, AYRIM, 'gec', 'durdur')), yalnizYonetici);
    assert.equal(await o().vt.okumaTx((db) => sistemAyariOku(db, AYRIM)), 'durdur');
  });

  // 4471 (T3): gönderirken eksik bilgi satırları kurulumda Uyarır, üç etkili; tek kartın ucundan okunur ve yalnız yönetici yazar.
  test('4471 T3: altı gönderme satırı kurulumda Uyarır, uçta görünür; üretim müdürü yazamaz, yönetici yazar', async () => {
    const y = await yonetici();
    const cevap = await o().vt.okumaTx((db) => terminalKurallari(db, y));
    for (const m of GONDERME_MADDELERI) {
      const satir = cevap.ayarlar.find((x) => x.ayar.anahtar === gondermeAyari(m));
      assert.equal(satir?.ayar.deger, 'gec', m);
      assert.deepEqual(satir?.ayar.tur === 'secim' ? satir.ayar.secenekler.map((x) => x.deger) : [], ['durdur', 'sor', 'gec'], m);
    }
    const mudur = await kisiEkle('mudur4471t3', 'uretim_muduru');
    const anahtar = gondermeAyari('gonderme-resim');
    await assert.rejects(o().vt.tx((db) => terminalKuraliniDegistir(db, mudur, anahtar, 'durdur', 'gec')),
      (h: unknown) => h instanceof UygulamaHatasi && h.kod === 'YETKI_YOK' && h.message === YALNIZ_YONETICI);
    assert.equal(await o().vt.okumaTx((db) => sistemAyariOku(db, anahtar)), 'gec');
    await o().vt.tx((db) => terminalKuraliniDegistir(db, y, anahtar, 'durdur', 'gec'));
    assert.equal(await o().vt.okumaTx((db) => sistemAyariOku(db, anahtar)), 'durdur');
    assert.equal(await o().vt.okumaTx((db) => sistemAyariOku(db, gondermeAyari('gonderme-adim'))), 'gec');
    await o().vt.tx((db) => terminalKuraliniDegistir(db, y, anahtar, 'gec', 'durdur'));
  });

  test('4471 T11: gönderme, başlatma ve elle giriş satırları ayrı anahtardadır; biri değişince ötekiler değişmez', async () => {
    const y = await yonetici();
    const oku = () => o().vt.okumaTx(async (db) => Promise.all([gondermeAyari('gonderme-adim'), 'uretim-emirleri.terminal-kartsiz-baslatma', 'uretim-emirleri.elle-engel-makine-dolu'].map((a) => sistemAyariOku(db, a as Parameters<typeof sistemAyariOku>[1]))));
    const once = await oku();
    await o().vt.tx((db) => terminalKuraliniDegistir(db, y, gondermeAyari('gonderme-adim'), 'durdur', 'gec'));
    try {
      const sonra = await oku();
      assert.equal(sonra[0], 'durdur');
      assert.deepEqual(sonra.slice(1), once.slice(1));
      const baslatma = once[1] === 'durdur' ? 'sor' : 'durdur';
      await o().vt.tx((db) => terminalKuraliniDegistir(db, y, 'uretim-emirleri.terminal-kartsiz-baslatma', baslatma, once[1] as 'durdur'));
      assert.equal((await oku())[0], 'durdur', 'başlatma satırı gönderme satırını değiştirmez');
      await o().vt.tx((db) => terminalKuraliniDegistir(db, y, 'uretim-emirleri.terminal-kartsiz-baslatma', once[1] as 'durdur', baslatma));
    } finally {
      await o().vt.tx((db) => terminalKuraliniDegistir(db, y, gondermeAyari('gonderme-adim'), 'gec', 'durdur'));
    }
  });

  // 4471 D1c: "Kurulum varsayılanları" tek kartın bütün satırlarını döndürür (gönderme dahil); alışma ön ayarı gönderme satırına dokunmaz.
  test('4471 D1c: kurulum ön ayarı gönderme satırlarını Uyarır yapar; alışma dokunmaz', async () => {
    const y = await yonetici();
    const anahtar = gondermeAyari('gonderme-seri');
    await o().vt.tx((db) => terminalKuraliniDegistir(db, y, anahtar, 'durdur', 'gec'));
    try {
      assert.ok(!(await o().vt.tx((db) => onAyarUygula(db, y, 'alisma'))).degisen.includes(anahtar));
      assert.equal(await o().vt.okumaTx((db) => sistemAyariOku(db, anahtar)), 'durdur');
      assert.ok((await o().vt.tx((db) => onAyarUygula(db, y, 'kurulum'))).degisen.includes(anahtar));
      assert.equal(await o().vt.okumaTx((db) => sistemAyariOku(db, anahtar)), 'gec');
    } finally {
      if (await o().vt.okumaTx((db) => sistemAyariOku(db, anahtar)) !== 'gec') await o().vt.tx((db) => terminalKuraliniDegistir(db, y, anahtar, 'gec', 'durdur'));
      await kip(AYRIM, 'durdur'); await kip(ATAMA, 'durdur'); await kip(CNC, 'durdur');
    }
  });

  test('4273 T7: gevşek sayısı açık maddeyi sayar (talimat okundu Uyarır +1), kapalı maddeyi saymaz', async () => {
    const y = await yonetici();
    const gevsek = async () => (await o().vt.okumaTx((db) => terminalKurallari(db, y))).gevsek;
    const once = await gevsek();
    await etkiYaz('talimat-okundu', 'gec');
    try {
      await o().sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET acik = false WHERE kod = 'talimat-okundu'");
      assert.equal(await gevsek(), once, 'kapalı madde sayılmaz');
      await o().sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET acik = true WHERE kod = 'talimat-okundu'");
      assert.equal(await gevsek(), once + 1, 'açık madde sayılır');
    } finally {
      await etkiYaz('talimat-okundu', 'durdur');
      await o().sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET acik = false WHERE kod = 'talimat-okundu'");
    }
  });

  test('4273 H10: elle "hazır değil" işaretli uyaran madde Durdurur ve Gerekçeyle geç iken başlatmayı durdurur; Uyarır iken durdurmaz', async () => {
    const eksikYaz = (isEmriId: number) => o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_hazirlik_onayi (is_emri_id, madde, olay, sistem_hali, gerekce, kisi_id) VALUES ($1, 'takim-omru', 'eksik', 'tamam', 'ORN takım kırık', $2)`,
      [isEmriId, yoneticiId]);
    try {
      for (const etki of ['durdur', 'sor'] as const) {
        const { uretimEmriId: emir, isEmriIdleri: [i1] } = await ac(await makineKur());
        await eksikYaz(i1!);
        await etkiYaz('takim-omru', etki);
        await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir, undefined, undefined, undefined, undefined, gecis('hazirlik-maddesi'))), duzCakisma, etki);
        assert.deepEqual(await hamIzler(emir), [], etki);
      }
      await etkiYaz('takim-omru', 'gec');
      const { uretimEmriId: emir, isEmriIdleri: [i1] } = await ac(await makineKur());
      await eksikYaz(i1!);
      await o().vt.tx((db) => emirBaslat(db, operator, emir));
    } finally { await etkiYaz('takim-omru', 'gec'); }
  });

  // Özel madde (Risk u): görev bu iş emrine düşmüyorsa, bitmişse ya da madde kapalıysa başlatma durmaz; Uyarır'da iz yazılmaz.
  const ozelMadde = async (ad: string, sira: number) => (await o().vt.tx(async (db) => ozelHazirlikMaddesiEkle(db, await yonetici(), { ad, kisa: 'ORN', sira, acik: true })))
    .maddeler.find((m) => m.ad === ad)!;
  const gorevYaz = async (madde: string, emir: number, isEmri: number | null) => (await o().sahip.tek<{ id: number }>(
    `INSERT INTO projeler_gorev (proje_id, ad, plan_baslangic, plan_bitis, olusturan_id, hazirlik_maddesi, hazirlik_emri_id, hazirlik_is_emri_id)
     VALUES ($1, 'ORN özel', current_date, current_date + 3, $2, $3, $4, $5) RETURNING id`, [projeId, yoneticiId, madde, emir, isEmri]))!.id;

  test('4273 H4 + H5: Uyarır özel madde bitmemiş görevle başlar ve iz yazmaz; Durdurur iken görev bitti olunca başlar', async () => {
    const m = await ozelMadde('ORN özel H45', 910);
    const { uretimEmriId: emir, isEmriIdleri: [i1] } = await ac(await makineKur());
    await gorevYaz(m.kod, emir, i1!);
    await o().vt.tx((db) => emirBaslat(db, operator, emir));
    assert.deepEqual(await hamIzler(emir), [], 'Uyarır: iz yok');
    const { uretimEmriId: emir2, isEmriIdleri: [j1] } = await ac(await makineKur());
    const gorev = await gorevYaz(m.kod, emir2, j1!);
    await etkiYaz(m.kod, 'durdur');
    try {
      await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir2)), duzCakisma);
      await o().sahip.sorgu("UPDATE projeler_gorev SET durum = 'bitti', gercek_baslangic = current_date, gercek_bitis = current_date, ilerleme = 100 WHERE id = $1", [gorev]);
      await o().vt.tx((db) => emirBaslat(db, operator, emir2));
    } finally { await etkiYaz(m.kod, 'gec'); }
  });

  test('4273 H6 + H7 + H8: başka iş emrinin görevi durdurmaz; iş emrisiz görevde bu adım yapıldıysa durdurmaz; kapalı madde durdurmaz', async () => {
    const m = await ozelMadde('ORN özel H678', 920);
    await etkiYaz(m.kod, 'durdur');
    try {
      const a = await ac(await makineKur(), await makineKur());
      await gorevYaz(m.kod, a.uretimEmriId, a.isEmriIdleri[1]!);
      await o().vt.tx((db) => emirBaslat(db, operator, a.uretimEmriId, undefined, undefined, a.isEmriIdleri[0]));

      const b = await ac(await makineKur(), await makineKur());
      const gorev = await gorevYaz(m.kod, b.uretimEmriId, null);
      await o().sahip.sorgu(`INSERT INTO projeler_gorev_adimi (gorev_id, sira, ad, hazirlik_is_emri_id) VALUES ($1, 1, 'ORN 1', $2), ($1, 2, 'ORN 2', $3)`,
        [gorev, b.isEmriIdleri[0], b.isEmriIdleri[1]]);
      await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, b.uretimEmriId, undefined, undefined, b.isEmriIdleri[0])), duzCakisma, 'adım yapılmadı');
      await o().sahip.sorgu('UPDATE projeler_gorev_adimi SET yapildi = true, yapan_id = $2, an = now() WHERE gorev_id = $1 AND sira = 1', [gorev, yoneticiId]);
      await o().vt.tx((db) => emirBaslat(db, operator, b.uretimEmriId, undefined, undefined, b.isEmriIdleri[0]));

      const c = await ac(await makineKur());
      await gorevYaz(m.kod, c.uretimEmriId, c.isEmriIdleri[0]!);
      await o().sahip.sorgu('UPDATE uretim_emirleri_hazirlik_maddesi SET acik = false WHERE kod = $1', [m.kod]);
      await o().vt.tx((db) => emirBaslat(db, operator, c.uretimEmriId));
      assert.deepEqual(await hamIzler(c.uretimEmriId), []);
    } finally { await etkiYaz(m.kod, 'gec'); }
  });

  test('4273 V1: makine devral yetkinlik Gerekçeyle geç iken gerekçesiz 409 (öteki iş durmaz), gerekçeyle devralır; Gerekçeyle geç ve Uyarır tek iz yazar', async () => {
    const yetkinsiz = await kisiEkle('yetkinsiz4273v1', 'operator');
    const makine = await makineKur();
    const { uretimEmriId: tutan } = await ac(makine);
    const { uretimEmriId: emir } = await ac(makine);
    await o().vt.tx((db) => emirBaslat(db, operator, tutan, [makine]));
    const kullanim = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_makine_kullanimi WHERE makine_id = $1 AND bitis IS NULL', [makine]))!.id;
    await kip('uretim-emirleri.terminal-yetkinlik', 'sor');
    try {
      await assert.rejects(o().vt.tx((db) => makineDevral(db, yetkinsiz, emir, kullanim)), gecisReddi(['yetkinlik-yok']));
      assert.ok(await o().sahip.tek('SELECT 1 FROM uretim_emirleri_makine_kullanimi WHERE id = $1 AND bitis IS NULL', [kullanim]), 'öteki iş sürer');
      await o().vt.tx((db) => makineDevral(db, yetkinsiz, emir, kullanim, undefined, undefined, undefined, gecis('yetkinlik-yok')));
      assert.deepEqual((await izler(emir)).map((x) => [x.kural, x.kip, x.eylem]), [['yetkinlik-yok', 'sor', 'devral']], 'ön denetim iz yazmaz, tek iz');
      // Uyarır'da da devralma tek iz yazar.
      const { uretimEmriId: ucuncu } = await ac(makine);
      const kullanim2 = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_makine_kullanimi WHERE makine_id = $1 AND bitis IS NULL', [makine]))!.id;
      await kip('uretim-emirleri.terminal-yetkinlik', 'gec');
      await o().vt.tx((db) => makineDevral(db, yetkinsiz, ucuncu, kullanim2));
      assert.deepEqual((await hamIzler(ucuncu)).map((x) => [x.kural, x.kip]), [['yetkinlik-yok', 'gec']]);
    } finally { await kip('uretim-emirleri.terminal-yetkinlik', 'durdur'); }
  });

  test('4273 V3 + V4: devamda yetkinlik (ve kapsam) Gerekçeyle geç iken gerekçesiz 409, gerekçeyle geçer, iz sor ve devam', async () => {
    const yetkinsiz = await kisiEkle('yetkinsiz4273v3', 'operator');
    // Yetkin olunan istasyonun merkezi kapsama girer (istasyonlar izinliIsMerkezleri): kapsam dışı kişi burada yetkinsiz de olur.
    const kapsamli = await kisiEkle('kapsamli4273v4', 'operator');
    const baskaMerkez = (await o().sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('KGMB', 'Başka merkez') RETURNING id"))!.id;
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kapsamli.id, baskaMerkez]);
    const durmus = async () => {
      const { uretimEmriId: emir } = await ac(await makineKur());
      await o().vt.tx((db) => emirBaslat(db, operator, emir));
      await o().vt.tx((db) => emirDuraklat(db, operator, emir));
      return emir;
    };
    const YETKINLIK = 'uretim-emirleri.terminal-yetkinlik', KAPSAM = 'uretim-emirleri.terminal-kapsam-disi';
    const durumlar: [Kullanici, KuralGecisi['kurallar']][] = [[yetkinsiz, ['yetkinlik-yok']], [kapsamli, ['kapsam-disi', 'yetkinlik-yok']]];
    for (const [kisi, kurallar] of durumlar) {
      const emir = await durmus();
      await kip(YETKINLIK, 'sor'); await kip(KAPSAM, 'sor');
      try {
        await assert.rejects(o().vt.tx((db) => emirDevam(db, kisi, emir)), gecisReddi(kurallar), kurallar.join());
        await o().vt.tx((db) => emirDevam(db, kisi, emir, undefined, undefined, undefined, gecis(...kurallar)));
        assert.deepEqual((await hamIzler(emir)).map((x) => [x.kural, x.kip]).sort(), kurallar.map((k) => [k, 'sor']).sort(), kurallar.join());
        assert.ok((await izler(emir)).every((x) => x.eylem === 'devam'), kurallar.join());
      } finally { await kip(YETKINLIK, 'durdur'); await kip(KAPSAM, 'durdur'); }
    }
    const emir = await durmus();
    await assert.rejects(o().vt.tx((db) => emirDevam(db, kapsamli, emir, undefined, undefined, undefined, gecis('kapsam-disi', 'yetkinlik-yok'))),
      (h: unknown) => h instanceof UygulamaHatasi && h.kod === 'YETKI_YOK', 'Durdurur: bugünkü 403');
  });

  // 4366 a (D3): öncülün adımdan sonraki beklemesi sürerken ardılı başlatma kural geçişidir (varsayılan Uyarır). Saat serbest: bekleme
  // veritabanı şimdisine göre saatlerce önde ya da geride kurulur.
  const BEKLEME = 'uretim-emirleri.terminal-bekleme-bitmedi';
  async function beklemedekiEmir(bitisOnceSaat: number): Promise<{ emir: number; i2: number; m2: number }> {
    const m1 = await makineKur(), m2 = await makineKur();
    const { uretimEmriId: emir, isEmriIdleri: [i1, i2] } = await ac(m1, m2);
    await o().sahip.sorgu(
      `UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now() - make_interval(hours => $2 + 1), bitis = now() - make_interval(hours => $2),
         saglam_adet = 10, bekleme_dk = 360 WHERE id = $1`, [i1, bitisOnceSaat]);
    return { emir, i2: i2!, m2 };
  }
  const adimDurumu = async (id: number) => (await o().sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [id]))!.durum;
  const kayitSayisi = async (emir: number) => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_kaydi WHERE emir_id = $1', [emir]))!.n;
  const BEKLEME_METNI = /^OP 10 sonrası bekleme bitmedi \(bitiş \d{4}-\d\d-\d\d \d\d:\d\d\); OP 20 erken başlatılıyor\.$/;

  test('4366 bekleme Uyarır (varsayılan): başlar, uyarı döner, iz kip gec ve gerekçesiz', async () => {
    await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [BEKLEME]);
    const { emir, i2, m2 } = await beklemedekiEmir(1);
    const r = await o().vt.tx((db) => emirBaslat(db, operator, emir, [m2], undefined, i2));
    assert.match(r.uyari ?? '', /OP 10 sonrası bekleme bitmedi/);
    assert.equal(await adimDurumu(i2), 'calisiyor');
    const iz = await izler(emir);
    assert.deepEqual(iz.map((x) => [x.kural, x.kip, x.gerekce, x.isEmriId, x.eylem]), [['bekleme-bitmedi', 'gec', null, i2, 'baslat']]);
    assert.match(iz[0]!.ayrinti, BEKLEME_METNI);
  });

  test('4366 bekleme Durdurur: 409 her yazımdan önce; gerekçe verilse de geçmez; adım bekliyor, kayıt ve iz yok (ters sıra)', async () => {
    await kip(BEKLEME, 'durdur');
    const { emir, i2, m2 } = await beklemedekiEmir(1);
    const once = await kayitSayisi(emir);
    await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir, [m2], undefined, i2)), (h: unknown) => duzCakisma(h) && BEKLEME_METNI.test((h as Error).message));
    await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir, [m2], undefined, i2, undefined, gecis('bekleme-bitmedi'))), duzCakisma);
    assert.equal(await adimDurumu(i2), 'bekliyor');
    assert.equal(await kayitSayisi(emir), once);
    assert.deepEqual(await izler(emir), []);
  });

  test('4366 bekleme Gerekçeyle geç: gerekçesiz 409 + kuralGecisi, iz yok; gerekçeyle başlar, iz kip sor ve kırpılmış gerekçe', async () => {
    await kip(BEKLEME, 'sor');
    const { emir, i2, m2 } = await beklemedekiEmir(1);
    await assert.rejects(o().vt.tx((db) => emirBaslat(db, operator, emir, [m2], undefined, i2)), gecisReddi(['bekleme-bitmedi']));
    assert.equal(await adimDurumu(i2), 'bekliyor');
    assert.deepEqual(await izler(emir), []);
    await o().vt.tx((db) => emirBaslat(db, operator, emir, [m2], undefined, i2, undefined, gecis('bekleme-bitmedi')));
    assert.equal(await adimDurumu(i2), 'calisiyor');
    assert.deepEqual((await izler(emir)).map((x) => [x.kural, x.kip, x.gerekce]), [['bekleme-bitmedi', 'sor', 'ORN-TEZGAH arızalı, bakım bekleniyor']]);
  });

  test('4366 bekleme bitmişse Durdurur da sormaz: başlar, uyarı ve iz yok', async () => {
    await kip(BEKLEME, 'durdur');
    const { emir, i2, m2 } = await beklemedekiEmir(7);
    const r = await o().vt.tx((db) => emirBaslat(db, operator, emir, [m2], undefined, i2));
    assert.doesNotMatch(r.uyari ?? '', /bekleme bitmedi/);
    assert.equal(await adimDurumu(i2), 'calisiyor');
    assert.deepEqual(await izler(emir), []);
  });

  test('4366 göç: iz kuralı bekleme-bitmedi kabul eder, uydurma kural reddedilir', async () => {
    const { emir } = await beklemedekiEmir(7);
    const ekle = (kural: string) => o().sahip.sorgu(
      `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, kisi_id, kural, kip, eylem, gerekce, ayrinti, makine_idleri)
       VALUES ($1, $2, $3, 'gec', 'baslat', NULL, 'deneme', '{}')`, [emir, operator.id, kural]);
    await ekle('bekleme-bitmedi');
    await assert.rejects(ekle('bekleme-uydurma'), /emir_adimi_kural_gecisi_kural_degeri/);
  });

  test('4366 ayrıntı ve terminal: bekleme bitişi yalnız süren beklemede ardıl adımda görünür (öncülün bitişi + bekleme)', async () => {
    const suren = await beklemedekiEmir(1);
    const bitis = Number((await o().sahip.tek<{ ms: string }>(
      "SELECT floor(extract(epoch FROM bitis + interval '360 minutes') * 1000)::bigint::text AS ms FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND sira = 1", [suren.emir]))!.ms);
    const ayrinti = await o().vt.tx((db) => adimliEmirAyrintisi(db, suren.emir));
    assert.deepEqual(ayrinti.isEmirleri.map((a) => a.beklemeBitisi === null ? null : Date.parse(a.beklemeBitisi!)), [null, bitis]);
    assert.deepEqual(ayrinti.isEmirleri.map((a) => a.beklemeDk === null || a.beklemeDk === undefined ? null : Number(a.beklemeDk)), [360, null]);
    const terminal = await o().vt.tx((db) => adimDurumuTerminal(db, suren.emir));
    assert.deepEqual(terminal.adimlar.map((a) => a.beklemeBitisi === null ? null : Date.parse(a.beklemeBitisi!)), [null, bitis]);
    const biten = await beklemedekiEmir(7);
    assert.deepEqual((await o().vt.tx((db) => adimliEmirAyrintisi(db, biten.emir))).isEmirleri.map((a) => a.beklemeBitisi ?? null), [null, null]);
    assert.deepEqual((await o().vt.tx((db) => adimDurumuTerminal(db, biten.emir))).adimlar.map((a) => a.beklemeBitisi ?? null), [null, null]);
  });

  test('4372 adım durumu: beklemesi süren ardıl "bekleme" statüsünde (sayfa ve terminal), bekleme bitince "baslayabilir"', async () => {
    const tamam: HazirlikCozucusu = async (_db, idler) => new Map(idler.map((x) => [x, { durum: 'tamam' as const, secildi: true }]));
    const onceki = hazirlikCozucusuKaydet('yayin', tamam);
    const oncekiTerminal = terminalHalleriCozucusuKaydet(async (_db, idler) => new Map(idler.map((x) => [x, true])));
    try {
      const suren = await beklemedekiEmir(1);
      const sayfa = await o().vt.tx((db) => adimDurumuOku(db, suren.emir));
      assert.deepEqual(sayfa.adimlar.map((a) => a.sistemStatusu), ['bitti', 'bekleme']);
      assert.match(sayfa.adimlar[1]!.nedenler.join(' | '), /Bekleme sürüyor \(bitiş \d{4}-\d\d-\d\d \d\d:\d\d\)/);
      assert.deepEqual((await o().vt.tx((db) => adimDurumuTerminal(db, suren.emir))).adimlar.map((a) => a.statu), ['bitti', 'bekleme']);
      const biten = await beklemedekiEmir(7);
      assert.deepEqual((await o().vt.tx((db) => adimDurumuOku(db, biten.emir))).adimlar.map((a) => a.sistemStatusu), ['bitti', 'baslayabilir']);
    } finally { hazirlikCozucusuKaydet('yayin', onceki); terminalHalleriCozucusuKaydet(oncekiTerminal); }
  });

  test('4366 SmartES hareketi Durdurur kipinde de sorulmaz: başlar, kayıt smartes kaynaklı yazılır (olmuş başlatma kaybolmaz)', async () => {
    await kip(BEKLEME, 'durdur');
    const { emir, i2, m2 } = await beklemedekiEmir(1);
    const an = new Date().toISOString(); // saat-serbest: hareket anı şimdi; bekleme 5 saat sonra biter
    await o().vt.tx((db) => smartesHareketi(db, operator.id, emir, i2, { tur: 'baslat', an, makineIdleri: [m2] }, 4366));
    assert.equal(await adimDurumu(i2), 'calisiyor');
    assert.equal((await o().sahip.tek<{ k: string }>("SELECT baslatan_kaynak AS k FROM uretim_kaydi WHERE is_emri_id = $1 AND olay = 'baslat'", [i2]))?.k, 'smartes');
    assert.deepEqual(await izler(emir), []);
  });

  test('4366 başlatılabilir adımlar (emir cevabı): beklemesi süren ardıl yok, bekleme bitince var', async () => {
    const suren = await beklemedekiEmir(1);
    const e1 = await o().vt.tx((db) => acikEmir(db, suren.emir));
    assert.ok(e1, 'açık emir');
    assert.deepEqual(e1.baslatilabilirAdimlar, []);
    const biten = await beklemedekiEmir(7);
    const e2 = await o().vt.tx((db) => acikEmir(db, biten.emir));
    assert.ok(e2, 'açık emir');
    assert.deepEqual(e2.baslatilabilirAdimlar, [biten.i2]);
  });

  // 4390 (kullanıcı 11.12; Risk k2; Test plan 2, 4): "Malzeme istasyonda yok" terminal satırı (kurulum Uyarır). Kapı yalnız Üretim Terminali'nin
  // operatör kaynağında ve satır Uyarır iken geçer, izi aynı işlemde 'gec' kipiyle yazar; SmartES, kaynaksız terminal kanalı (tezgâh) ve
  // kanalsız yol geçmez. Elle bağlamı yalnız elle satırını okur. Satırı yalnız yönetici değiştirir; kurulum Uyarır'a döndürür, alışma
  // ön ayarı dokunmaz.
  test('4390: malzeme yok kapısı yalnız operatör terminalinde ve Uyarır iken geçer, izi yazar; SmartES, tezgâh ve kanalsız yol geçmez; elle satırı ayrı', async () => {
    const SATIR = 'uretim-emirleri.terminal-malzeme-yok';
    const ELLE = 'uretim-emirleri.elle-engel-malzeme-yok';
    const { uretimEmriId: emir, isEmriIdleri: [i1] } = await ac(await makineKur());
    const iz: MalzemeYokIzi = { uretimEmriId: emir, isEmriId: i1!, kisiId: operator.id, eylem: 'sayim' };
    const ayar = (anahtar: string, deger: string) => o().sahip.sorgu(
      'INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2, $3) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger',
      [anahtar, JSON.stringify(deger), yoneticiId]);
    const izler = () => o().sahip.sorgu<{ kural: string; kip: string; eylem: string; kisi: number; ayrinti: string }>(
      'SELECT kural, kip, eylem, kisi_id AS kisi, ayrinti FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 ORDER BY id', [emir]);
    // 4719: eksik, istasyonda duran başka emrin parçasıysa makineden gelen yollar geçer.
    let baskaEmrin = false;
    const yollar = {
      operator: () => o().vt.tx((db) => operatorTerminaliyle(db, () => sayimKanaliyla(db, 'terminal', () => malzemeYokGec(db, 'ORN eksik', iz, { baskaEmrinParcasi: async () => baskaEmrin })))),
      kaynaksiz: () => o().vt.tx((db) => sayimKanaliyla(db, 'terminal', () => malzemeYokGec(db, 'ORN eksik', iz, { baskaEmrinParcasi: async () => baskaEmrin }))),
      // SmartES: operatör kaynağı ve terminal kanalı açıkken de geçmez (yalnız kaynak koşulu durdurur).
      smartes: () => o().vt.tx((db) => operatorTerminaliyle(db, () => sayimKanaliyla(db, 'terminal',
        () => smartesKaynagiyla(db, 1, () => malzemeYokGec(db, 'ORN eksik', iz, { baskaEmrinParcasi: async () => baskaEmrin }))))),
      // Operatör kaynağı var, terminal kanalı yok: geçmez (yalnız kanal koşulu durdurur).
      kanalsizOperator: () => o().vt.tx((db) => operatorTerminaliyle(db, () => malzemeYokGec(db, 'ORN eksik', iz, { baskaEmrinParcasi: async () => baskaEmrin }))),
      kanalsiz: () => o().vt.tx((db) => malzemeYokGec(db, 'ORN eksik', iz, { baskaEmrinParcasi: async () => baskaEmrin })),
      elle: () => o().vt.tx(async (db) => (await elleEngelleriyle(db, () => sayimKanaliyla(db, 'elle', () => malzemeYokGec(db, 'ORN eksik', iz, { baskaEmrinParcasi: async () => baskaEmrin })))).deger),
    };
    const sonuclar = async () => Object.fromEntries(await Promise.all(Object.entries(yollar).map(async ([ad, f]) => [ad, await f()] as const)));
    // Terminal satırı Durdurur (satırda seçilir); elle satırı Durdur.
    await ayar(SATIR, 'durdur');
    await ayar(ELLE, 'durdur');
    assert.deepEqual(await sonuclar(), { operator: null, kaynaksiz: null, smartes: null, kanalsizOperator: null, kanalsiz: null, elle: null });
    // Elle Uyarıyla geç terminali geçirmez; terminal Uyarır elle girişi geçirmez.
    await ayar(ELLE, 'uyar');
    assert.deepEqual(await sonuclar(), { operator: null, kaynaksiz: null, smartes: null, kanalsizOperator: null, kanalsiz: null, elle: 'elle' });
    await ayar(ELLE, 'durdur');
    await ayar(SATIR, 'gec');
    assert.deepEqual(await sonuclar(), { operator: 'terminal', kaynaksiz: null, smartes: null, kanalsizOperator: null, kanalsiz: null, elle: null });
    // Satır yok: kurulum varsayılanı Uyarır (kullanıcı 11.12); yalnız operatör yolu geçer, SmartES, tezgâh ve kaynaksız yol yine durur.
    await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [SATIR]);
    assert.deepEqual(await sonuclar(), { operator: 'terminal', kaynaksiz: null, smartes: null, kanalsizOperator: null, kanalsiz: null, elle: null });
    // Yalnız operatör yolu iz yazdı (elle iz giriş sonunda yazılır, burada yok); izsiz geçiş yok.
    assert.deepEqual((await izler()).map((x) => [x.kural, x.kip, x.eylem, x.kisi, x.ayrinti]),
      [['malzeme-yok', 'gec', 'sayim', operator.id, 'ORN eksik'], ['malzeme-yok', 'gec', 'sayim', operator.id, 'ORN eksik']]);
    // Başka emrin parçası makineden gelen sayımı geçirir ve iz yazar; operatör ve elle giriş yine yalnız kendi satırını okur.
    baskaEmrin = true;
    await ayar(SATIR, 'durdur');
    assert.deepEqual(await sonuclar(), { operator: null, kaynaksiz: 'makine', smartes: 'makine', kanalsizOperator: 'makine', kanalsiz: 'makine', elle: null });
    assert.equal((await izler()).length, 6);
    // Göç (4390): malzeme-yok terminalden yalnız 'gec' kipiyle yazılır; 'sor' kısıta takılır.
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, kisi_id, kural, kip, eylem, ayrinti) VALUES ($1, $2, 'malzeme-yok', 'sor', 'sayim', 'ORN')`, [emir, operator.id]),
    /emir_adimi_kural_gecisi_elle_kurali/);
    await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = ANY($1)', [[SATIR, ELLE]]);
  });

  test('4390: "Malzeme istasyonda yok" satırını yalnız yönetici değiştirir, Gerekçeyle geç yoktur; kurulum Uyarır\'a döndürür ve gevşek sayılmaz, alışma ön ayarı dokunmaz', async () => {
    const SATIR = 'uretim-emirleri.terminal-malzeme-yok';
    const y = await yonetici();
    const mudur = await kisiEkle('mudur4390', 'uretim_muduru');
    await assert.rejects(o().vt.tx((db) => terminalKuraliniDegistir(db, mudur, SATIR, 'durdur', 'gec')),
      (h: unknown) => h instanceof UygulamaHatasi && h.kod === 'YETKI_YOK' && h.message === YALNIZ_YONETICI);
    // Kullanıcı 11.12: "durdurmasın varsayılan ayar uyarsın".
    assert.equal(await o().vt.okumaTx((db) => sistemAyariOku(db, SATIR)), 'gec', 'kurulum varsayılanı Uyarır');
    const gevsek = async () => (await o().vt.okumaTx((db) => terminalKurallari(db, y))).gevsek;
    const ilkGevsek = await gevsek();
    await assert.rejects(o().vt.tx((db) => terminalKuraliniDegistir(db, y, SATIR, 'sor', 'gec')), 'Gerekçeyle geç seçeneği yok');
    await o().vt.tx((db) => terminalKuraliniDegistir(db, y, SATIR, 'durdur', 'gec'));
    assert.equal(await o().vt.okumaTx((db) => sistemAyariOku(db, SATIR)), 'durdur');
    assert.equal(await gevsek(), ilkGevsek, 'Durdurur kurulumdan sıkı: gevşek sayısı artmaz');
    const satir = (await o().vt.okumaTx((db) => terminalKurallari(db, y))).ayarlar.find((a) => a.ayar.anahtar === SATIR);
    assert.equal(satir?.ayar.baslik, 'Üretim Terminali: malzeme istasyonda yok');
    assert.deepEqual(satir?.ayar.tur === 'secim' ? satir.ayar.secenekler.map((x) => x.deger) : null, ['durdur', 'gec']);
    const alis = await o().vt.tx((db) => onAyarUygula(db, y, 'alisma'));
    assert.ok(!alis.degisen.includes(SATIR), 'alışma ön ayarı satıra dokunmaz');
    assert.equal(await o().vt.okumaTx((db) => sistemAyariOku(db, SATIR)), 'durdur');
    const kurulum = await o().vt.tx((db) => onAyarUygula(db, y, 'kurulum'));
    assert.ok(kurulum.degisen.includes(SATIR), JSON.stringify(kurulum));
    assert.equal(await o().vt.okumaTx((db) => sistemAyariOku(db, SATIR)), 'gec', 'kurulum Uyarır\'a döndürür');
    assert.equal((await o().vt.okumaTx((db) => terminalKurallari(db, y))).ayarlar.find((a) => a.ayar.anahtar === SATIR)?.ayar.deger, 'gec');
    await kip(AYRIM, 'durdur'); await kip(ATAMA, 'durdur'); await kip(CNC, 'durdur');
  });
});
