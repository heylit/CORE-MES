import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SmartesSayilarCevabi } from '#paylasilan/sozlesme/smartes-elle-sayim.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { smartesHareketi, uretimEmriAc } from '../../uretim-emirleri/disari.ts';
import { VARSAYILAN_AD_ALANI } from '../ayar.ts';
import { smartesIstemcisiKur } from '../istemci.ts';
import { listeKayitlari } from '../kurallar.ts';
import { acanAlanlari, sahteKullaniciListesi, sahteSmartesAc, type SahteSmartes } from '../sahte-smartes.ts';
import { gonderimTuru, kaliteAmbarTuru, okumaTuru, type TurOrtami, yeniBekleyenBellegi, yeniOkumaBellegi } from '../servis.ts';
import { smartesTarihi } from '../soap.ts';
import { listeYaz } from '../sorgular.ts';
import { AL_PENCERE_SINIRI, alBaslangici, AYNI_NUMARA, pencereSigar, SMARTESTE_YOK, uretilenAraligi, uretilenler } from './kurallar.ts';
import { sayilariAl, sayilariGoster } from './servis.ts';

// 5099: emrin SmartES üretim sayıları gösterilir ve kişi isteyince CORE'a alınır. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const [DK, SAAT, GUN] = [60_000, 3_600_000, 86_400_000];
type Satir = Record<string, string>;
const tablo = (satirlar: Satir[]) => ({ tur: 'tablo' as const, satirlar });

describe('5099 SmartES sayıları: kurallar', () => {
  const satir = (smartesId: number, no: string, uretilen: number | null) => ({ smartesId, no, uretilen });
  test('hatalı iki okumanın farkıdır; bilinmeyen adet null kalır, sıfır sayılmaz', () => {
    const bul = uretilenler([satir(1, 'ORN-10', 40), satir(2, 'ORN-20', null), satir(3, 'ORN-30', 0), satir(6, 'ORN-50', 9)],
      [satir(1, 'ORN-10', 43), satir(2, 'ORN-20', 5), satir(3, 'ORN-30', 0), satir(6, 'ORN-50', 8)]);
    assert.deepEqual(bul('ORN-10'), { adet: { saglam: 40, hatali: 3 }, neden: null });
    assert.deepEqual(bul('ORN-20'), { adet: { saglam: null, hatali: null }, neden: null });
    assert.deepEqual(bul('ORN-30'), { adet: { saglam: 0, hatali: 0 }, neden: null });
    assert.deepEqual(bul('ORN-40'), { adet: null, neden: SMARTESTE_YOK });
    assert.equal(bul('ORN-50').adet?.hatali, 0, 'iki okuma arasında üretim sürdü: hatalı eksi görünmez');
    assert.deepEqual(uretilenler([satir(4, 'ORN-10', 1), satir(5, 'ORN-10', 2)], [])('ORN-10'), { adet: null, neden: AYNI_NUMARA });
  });
  test('yeni pencereye yalnız iki yavaş okuması istek süresine sığıyorsa girilir', () => {
    assert.deepEqual([0, 10_000, 10_001, 12_000].map(pencereSigar), [true, true, false, false]);
  });
  test('sürdürme anı ilk gönderimden eski ya da gelecekte olamaz', () => {
    const [ilk, simdi] = [new Date('2026-11-01T00:00:00Z'), new Date('2026-11-05T00:00:00Z')];
    assert.deepEqual([null, new Date('2026-01-01T00:00:00Z'), new Date('2026-11-03T00:00:00Z'), new Date('2027-01-01T00:00:00Z')].map((d) => alBaslangici(ilk, d, simdi)),
      [ilk, ilk, new Date('2026-11-03T00:00:00Z'), simdi]);
  });
  test('okuma aralığı ileri ve geri tarihli planlanan başlangıcı kapsar', () => {
    const a = uretilenAraligi(['[["WorkOrdersDate","2026-10-01"]]', '[["WorkOrdersDate","2027-01-15T08:00:00"]]', null], new Date('2026-10-20T00:00:00Z'), new Date('2026-11-01T00:00:00Z'));
    assert.ok(a.bas < new Date('2026-10-01T00:00:00Z') && a.son > new Date('2027-01-15T08:00:00Z'));
  });
});

describe('5099 SmartES üretim sayılarını göster ve al (gerçek PostgreSQL, sahte SmartES)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  let [yonetici, okuyucu] = ['', ''];
  let [yoneticiId, operatorId, projeId, tipId, merkezId, sayac] = [0, 0, 0, 0, 0, 0];
  let simdi = Date.parse('2026-11-02T08:00:00Z');
  // SmartES'teki çalışma kayıtları: sahte servis başlangıcı pencereye düşeni ve süreni döner.
  let kayitlar: (Satir & { START_DATETIME: string })[] = [];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const kimlik = async <T extends object = { id: number }>(sql: string, deger: unknown[] = []): Promise<T> => (await o().sahip.tek<T>(sql, deger))!;
  const istek = (yontem: 'GET' | 'POST', yol: string, govde?: unknown, c = yonetici) => app.inject({
    method: yontem, url: `/api${yol}`, headers: { cookie: c, ...(yontem === 'POST' ? { 'istek-kimligi': randomUUID() } : {}) }, ...(govde === undefined ? {} : { payload: govde as object }),
  });
  async function tamam<T = unknown>(yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<T> {
    const c = await istek(yontem, yol, govde);
    assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
    return c.json();
  }
  const ayar = (anahtar: string, deger: unknown) => tamam('POST', `/ayarlar/${anahtar}/degistir`, { deger });
  const giris = async (kullaniciAdi: string): Promise<string> =>
    String((await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } })).headers['set-cookie']).split(';')[0] ?? '';
  const ortamKur = (): TurOrtami => ({
    istemci: smartesIstemcisiKur({ adres: sahte.adres, adAlani: VARSAYILAN_AD_ALANI }, { bekle: async () => {}, istekSuresiMs: 5000, listeSuresiMs: 5000, anlikSuresiMs: 5000 }),
    saat: () => new Date(simdi), okumalar: yeniOkumaBellegi(), bekleyenler: yeniBekleyenBellegi(),
  });
  const goster = (emirId: number, istemci = ortamKur().istemci): Promise<SmartesSayilarCevabi> => sayilariGoster(o().vt, emirId, istemci, new Date(simdi));
  const al = (emirId: number, devam: string | null = null) =>
    o().vt.tx((db) => sayilariAl(db, { emirId, devam: devam === null ? null : new Date(devam) }, ortamKur().istemci, () => new Date(simdi)));
  const an = (fark: number) => smartesTarihi(new Date(simdi + fark));
  const kayit = (k: Kurulum, id: number, ok: number, once = SAAT / 2, kisi = 'ORN-SAY-OP') =>
    ({ WORKORDER_STATUS_ID: String(id), WORKORDER_NO: k.no, MACHINE_CODE: k.makineKodu, OK: String(ok), START_DATETIME: an(-once), ...acanAlanlari(kisi) });
  const sayimlar = async (k: Kurulum) => (await o().vt.sorgu<{ adet: number }>("SELECT adet FROM uretim_sayimi WHERE emir_id = $1 AND tur IN ('saglam', 'karar_bekliyor') ORDER BY id", [k.emirId])).map((x) => x.adet);

  interface Kurulum { emirId: number; adimId: number; no: string; makineKodu: string; istasyonId: number }
  // Tek adımlı emir SmartES'e `gonderimdenGun` gün önce gönderilmiş ve adım SmartES'te başlamıştır.
  async function kur(gonderimdenGun = 0.5): Promise<Kurulum> {
    sayac += 1;
    const istasyonId = (await tamam<{ id: number }>('POST', '/istasyonlar', { kod: `ORSI${String(sayac)}`, ad: 'ORN istasyon', isMerkeziId: merkezId, tip: 'talasli' })).id;
    const makineKodu = `ORSM${String(sayac)}`;
    const makineId = (await kimlik('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $1, $2) RETURNING id', [makineKodu, istasyonId])).id;
    await tamam('POST', '/smartes/eslemeler/ata', { tur: 'istasyon', tmiId: istasyonId, smartesKod: `ORSS${String(sayac)}`, surum: null });
    await tamam('POST', '/smartes/eslemeler/ata', { tur: 'makine', tmiId: makineId, smartesKod: makineKodu, surum: null });
    const kart = (await kimlik<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'ORS-', $2, 'aktif', $3, $4, $4) RETURNING no`, [`ors-${String(sayac)}`, sayac, JSON.stringify({ id: `ors-${String(sayac)}`, com: { ad: 'ORN mil' } }), yoneticiId])).no;
    const revizyon = (await kimlik("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [kart, yoneticiId])).id;
    const { uretimEmriId, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      projeId, malzemeNo: kart, adet: 100, teslim: '2026-12-20', kaynakRotaRevizyonId: revizyon,
      isEmirleri: [{ sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak: { tur: 'makine' as const, id: makineId }, ayarSuresiDk: '5', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [] }],
    }));
    const adimId = isEmriIdleri[0]!;
    await gonderimTuru(o().vt, ortamKur());
    const { no } = await kimlik<{ no: string }>('SELECT smartes_is_emri_no AS no FROM smartes_giden WHERE is_emri_id = $1', [adimId]);
    await o().sahip.sorgu('UPDATE smartes_giden SET olusma = $2 WHERE is_emri_id = $1', [adimId, new Date(simdi - gonderimdenGun * GUN)]);
    await o().sahip.sorgu("UPDATE istasyon SET sayim_kaynagi = 'smartes', sayim_kaynagi_gecerlilik = '2026-01-01' WHERE id = $1", [istasyonId]);
    await o().vt.tx((db) => smartesHareketi(db, operatorId, uretimEmriId, adimId, { tur: 'baslat', an: new Date(simdi - (gonderimdenGun * GUN)).toISOString() }, sayac));
    return { emirId: uretimEmriId, adimId, no, makineKodu, istasyonId };
  }
  // WorkordersList: hatalı dahil istenirse toplam, değilse sağlam adet.
  const listele = (satirlar: { no: string; saglam: string; toplam: string }[]) => sahte.isleyiciler.set('WorkordersList', (p) => tablo(satirlar.map((x, i) => ({
    ID: String(100 + i), WORKORDER_NO: x.no, PRODUCED_QUANTITY: p['IncludeRejectInProducedQuantity'] === 'true' ? x.toplam : x.saglam }))));

  before(async () => {
    ortam = await testVeritabaniKur('smartes_sayilar');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'es-yonetici', parola: PAROLA }));
    operatorId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN operatör', kullaniciAdi: 'es-operator', parola: PAROLA }));
    const okuyucuId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN okuyucu', kullaniciAdi: 'es-okuyucu', parola: PAROLA }));
    const rol = (await kimlik("INSERT INTO rol (kod, ad) VALUES ('es_okuyucu', 'ORN') RETURNING id")).id;
    await ortam.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.uretim-emirleri')", [rol]);
    await ortam.sahip.sorgu('UPDATE kisi_rolu SET rol_id = $2 WHERE kisi_id = $1', [okuyucuId, rol]);
    [yonetici, okuyucu] = [await giris('es-yonetici'), await giris('es-okuyucu')];
    projeId = (await kimlik("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORNES.1', 'ORN proje', $1) RETURNING id", [yoneticiId])).id;
    merkezId = (await tamam<{ id: number }>('POST', '/is-merkezleri', { kod: 'ORNES', ad: 'ORN merkez' })).id;
    tipId = (await kimlik("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORSFR', 'ORN frezeleme', 'TAL') RETURNING id")).id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORS-', 0) ON CONFLICT (onek) DO NOTHING");
    await ayar('smartes.baglanti', true);
    await ayar('smartes.gonderim-kipi', 'otomatik');
    await ayar('smartes.sayim-aktarimi', true);
    await ortam.vt.sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
    await tamam('POST', '/smartes/eslemeler/ata', { tur: 'kullanici', tmiId: operatorId, smartesKod: 'ORN-SAY-OP', surum: null });
    acanAlanlari('ORN-SAY-OP');
    await ortam.vt.tx((db) => listeYaz(db, 'kullanici', listeKayitlari('kullanici', sahteKullaniciListesi()).kayitlar, new Date(simdi)));
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });
  beforeEach(async () => {
    sahte = await sahteSmartesAc();
    kayitlar = [];
    sahte.isleyiciler.set('OperationList', () => tablo([{ CODE: 'ORSFR10', NAME: 'ORN' }]));
    sahte.isleyiciler.set('WorkOrdersStatusList', (p) => tablo(kayitlar.filter((x) => (x['END_DATETIME'] === undefined || x.START_DATETIME >= p['StartDatetime']!.slice(0, 19)) && x.START_DATETIME < p['EndDatetime']!.slice(0, 19))));
    simdi += 2 * SAAT;
  });
  afterEach(async () => {
    await sahte.kapat();
    await ayar('smartes.baglanti', true);
    await ayar('smartes.sayim-yazimi', 'dogrudan');
  });

  test('göster: sağlam ve hatalı ayrı, CORE ile yan yana; okuyan görür ve hiçbir şey yazılmaz', async () => {
    const k = await kur();
    listele([{ no: k.no, saglam: '40', toplam: '43' }]);
    const izler = () => kimlik('SELECT (SELECT count(*) FROM smartes_is_emri_durumu)::int AS durum, (SELECT count(*) FROM smartes_adet_onayi)::int AS adet');
    const once = await izler();
    const c = await goster(k.emirId);
    assert.deepEqual([c.okunamadi, c.alinmaz], [null, null]);
    assert.deepEqual(c.adimlar.map(({ isEmriId: _i, ad: _a, ...x }) => x), [{
      opNo: 10, smartesNo: k.no, smartes: { saglam: 40, hatali: 3 }, core: { saglam: 0, hatali: 0 }, bekleyen: 0, bekleyenNedenleri: [], neden: null, alinir: true }]);
    assert.deepEqual(sahte.cagrilar.filter((x) => x.metot === 'WorkordersList').map((x) => x.parametreler['TrackingNo']), [c.emirNo, c.emirNo], 'yalnız bu emir istenir');
    assert.deepEqual(await izler(), once);
    listele([{ no: k.no, saglam: '', toplam: '' }]);
    assert.deepEqual((await goster(k.emirId)).adimlar[0]!.smartes, { saglam: null, hatali: null }, 'bilinmeyen adet sıfır yazılmaz');
  });

  test('göster: SmartES yanıt vermezse nedeni yazar, CORE sayısı yine görünür', async () => {
    const k = await kur();
    sahte.isleyiciler.set('WorkordersList', () => ({ tur: 'fault', ileti: 'ORN servis hatası' }));
    const c = await goster(k.emirId);
    assert.match(c.okunamadi ?? '', /ORN servis hatası/);
    assert.deepEqual([c.adimlar[0]!.smartes, c.adimlar[0]!.core], [null, { saglam: 0, hatali: 0 }]);
  });

  test('al: adet emre yazılır; ikinci kez alınca ve ardından olağan okuma koşunca çift sayılmaz', async () => {
    const k = await kur();
    kayitlar = [kayit(k, 7101, 12)];
    const c = await al(k.emirId);
    assert.deepEqual([c.yazilan, c.onayda, c.bekleyen, c.yazilamayan, c.devam, c.hata], [12, 0, 0, 0, null, null]);
    assert.deepEqual(await sayimlar(k), [12]);
    assert.equal((await al(k.emirId)).yazilan, 0);
    simdi += 5 * DK;
    assert.equal((await okumaTuru(o().vt, 'is-emri-durumu', ortamKur())).tur, 'okundu');
    assert.deepEqual(await sayimlar(k), [12]);
    kayitlar[0]!.OK = '15';
    assert.equal((await al(k.emirId)).yazilan, 3);
    assert.deepEqual(await sayimlar(k), [12, 3]);
  });

  test('al: aynı emir numarasız süzgeçle dönse de başka emrin kaydı alınmaz', async () => {
    const [k, baska] = [await kur(), await kur()];
    kayitlar = [kayit(k, 7201, 4), kayit(baska, 7202, 9)];
    assert.equal((await al(k.emirId)).yazilan, 4);
    assert.deepEqual([await sayimlar(k), await sayimlar(baska)], [[4], []]);
  });

  test('T7: uzun süren iş parça parça okunur, nereye kadar okunduğu söylenir ve kaldığı yerden sürer', async () => {
    const k = await kur(8);
    kayitlar = [{ ...kayit(k, 7301, 5, 7.5 * GUN), END_DATETIME: an(-7.2 * GUN) }, kayit(k, 7302, 6, SAAT)];
    const ilk = await al(k.emirId);
    assert.equal(sahte.cagrilar.filter((x) => x.metot === 'WorkOrdersStatusList').length, AL_PENCERE_SINIRI);
    assert.equal(ilk.yazilan, 5);
    assert.equal(ilk.devam, new Date(simdi - 2 * GUN).toISOString());
    const son = await al(k.emirId, ilk.devam);
    assert.deepEqual([son.yazilan, son.devam], [6, null]);
    assert.deepEqual(await sayimlar(k), [5, 6]);
  });

  test('T7: bir pencere düşerse önce okunanlar yazılır, hata ve okunan an söylenir', async () => {
    const k = await kur(3);
    kayitlar = [kayit(k, 7401, 5, 2.5 * GUN)];
    const eski = sahte.isleyiciler.get('WorkOrdersStatusList')!;
    let n = 0;
    sahte.isleyiciler.set('WorkOrdersStatusList', (p, c) => ((n += 1) === 1 ? eski(p, c) : { tur: 'fault', ileti: 'ORN düştü' }));
    const c = await al(k.emirId);
    assert.deepEqual([c.yazilan, c.devam, c.okunan], [5, null, new Date(simdi - 2 * GUN).toISOString()]);
    assert.match(c.hata ?? '', /ORN düştü/);
  });

  test('hatalı adet yalnız kendi okuma ayarı açıkken alınır, eşlenmiş nedeniyle bir kez yazılır', async () => {
    const k = await kur();
    kayitlar = [kayit(k, 7801, 10)];
    const nedenId = (await kimlik("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-SAYN', 'ORN-SAYN', 990) RETURNING id")).id;
    await o().sahip.sorgu("INSERT INTO smartes_ad_esleme (tur, anahtar, ad, neden_id, sonuc, guncelleyen_kisi_id) VALUES ('fire', 'ad:ORN Kirik', 'ORN Kirik', $1, 'hurda', $2)", [nedenId, yoneticiId]);
    sahte.isleyiciler.set('WsWorkordersRejectStatusList', () => tablo([k.no, 'BASKA-10'].map((no, i) => (
      { ID: String(7900 + i), WORKORDER_NO: no, MACHINE_CODE: k.makineKodu, REJECT_QUANTITY: '2', REJECT_NAME: 'ORN Kirik', LOG_DATETIME: an(-10 * DK) }))));
    const kapali = await al(k.emirId);
    assert.deepEqual([kapali.hataliOkundu, kapali.yazilan], [false, 10]);
    await ayar('smartes.kalite-ambar-okumasi', true);
    const acik = await al(k.emirId);
    assert.deepEqual([acik.hataliOkundu, acik.yazilan], [true, 2]);
    assert.equal((await al(k.emirId)).yazilan, 0);
    listele([{ no: k.no, saglam: '10', toplam: '12' }]);
    assert.deepEqual((await goster(k.emirId)).adimlar[0]!.core, { saglam: 10, hatali: 2 });
    assert.equal((await kimlik<{ n: number }>("SELECT count(*)::int AS n FROM smartes_red WHERE is_emri_no = 'BASKA-10'")).n, 0, 'başka işin hurdası alınmaz');
    await ayar('smartes.kalite-ambar-okumasi', false);
  });

  test('T8: onayla kipinde adet onaya düşer; eşlenmemiş kişi bekler; adım çalışmıyorsa yazılamaz: üçü ayrı sayılır', async () => {
    const k = await kur();
    await ayar('smartes.sayim-yazimi', 'onayla');
    kayitlar = [kayit(k, 7501, 3)];
    const onayda = await al(k.emirId);
    assert.deepEqual([onayda.yazilan, onayda.onayda, onayda.bekleyen, onayda.yazilamayan], [0, 3, 0, 0]);
    await ayar('smartes.sayim-yazimi', 'dogrudan');

    const kisisiz = await kur();
    kayitlar = [kayit(kisisiz, 7502, 4, SAAT / 2, 'ORN-SAY-YENI')];
    await o().vt.tx((db) => listeYaz(db, 'kullanici', listeKayitlari('kullanici', sahteKullaniciListesi()).kayitlar, new Date(simdi)));
    const bekleyen = await al(kisisiz.emirId);
    assert.deepEqual([bekleyen.yazilan, bekleyen.onayda, bekleyen.bekleyen, bekleyen.yazilamayan], [0, 0, 4, 0]);
    listele([{ no: kisisiz.no, saglam: '4', toplam: '4' }]);
    const g = (await goster(kisisiz.emirId)).adimlar[0]!;
    assert.equal(g.bekleyen, 4);
    assert.match(g.bekleyenNedenleri.join(), /ORN-SAY-YENI/);

    const durgun = await kur();
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL WHERE id = $1", [durgun.adimId]);
    kayitlar = [{ ...kayit(durgun, 7503, 5, SAAT), END_DATETIME: an(-SAAT / 2) }];
    const reddedilen = await al(durgun.emirId);
    assert.deepEqual([reddedilen.yazilan, reddedilen.onayda, reddedilen.bekleyen, reddedilen.yazilamayan], [0, 0, 0, 5]);
  });

  test('SmartES adedi azalınca olağan okumanın kuralı geçerlidir: küçük düşüş yazılır, sıfırlanma onaya düşer', async () => {
    const k = await kur();
    kayitlar = [kayit(k, 7511, 12)];
    assert.equal((await al(k.emirId)).yazilan, 12);
    simdi += DK;
    kayitlar[0]!.OK = '10';
    assert.equal((await al(k.emirId)).yazilan, -2);
    simdi += DK;
    kayitlar[0]!.OK = '0';
    const sifir = await al(k.emirId);
    assert.deepEqual([sifir.yazilan, sifir.onayda, sifir.bekleyen, sifir.yazilamayan], [0, 10, 0, 0]);
    listele([{ no: k.no, saglam: '0', toplam: '0' }]);
    assert.equal((await goster(k.emirId)).adimlar[0]!.core.saglam, 10);
  });

  test('K4: aktarım kapalıyken terminalden sayım girildiyse fark yazılmaz, onaya düşer', async () => {
    const k = await kur();
    kayitlar = [kayit(k, 7521, 10)];
    assert.equal((await al(k.emirId)).yazilan, 10);
    simdi += DK;
    await o().sahip.sorgu(
      `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, zaman, is_emri_id, kaynak)
       VALUES ($1, $2, $3, 'saglam', 5, $4, $5, 'terminal')`, [k.emirId, yoneticiId, k.istasyonId, new Date(simdi), k.adimId]);
    simdi += DK;
    await o().vt.sorgu('UPDATE smartes_sayim_aktarimi SET acilis = $1', [new Date(simdi)]);
    kayitlar[0]!.OK = '15';
    const c = await al(k.emirId);
    assert.deepEqual([c.yazilan, c.onayda, c.bekleyen, c.yazilamayan], [0, 5, 0, 0]);
    assert.deepEqual(await sayimlar(k), [10, 5], 'yalnız ilk alınan ve terminalin kendi sayımı');
    await o().vt.sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
  });

  test('yavaş SmartES: iki okuması istek süresine sığmayacak pencereye girilmez, kalanı sonraki istekte sürer', async () => {
    const k = await kur(4);
    kayitlar = [kayit(k, 7531, 5, 3.5 * GUN)];
    const istemci = ortamKur().istemci!;
    let n = 0;
    const yavas = { ...istemci, anlik: async (...x: Parameters<typeof istemci.anlik>) => { n += 1; simdi += 11_000; return istemci.anlik(...x); } };
    const bas = simdi;
    const c = await o().vt.tx((db) => sayilariAl(db, { emirId: k.emirId, devam: null }, yavas, () => new Date(simdi)));
    assert.deepEqual([n, c.yazilan, c.hata, c.devam], [1, 5, null, new Date(bas - 3 * GUN).toISOString()]);
  });

  test('kapılar: üretim terminalden sayılıyorsa, aktarım ya da bağlantı kapalıysa ve emir kapalıysa neden yazılır, Al yazmaz', async () => {
    const k = await kur();
    listele([{ no: k.no, saglam: '4', toplam: '4' }]);
    await o().sahip.sorgu("UPDATE istasyon SET sayim_kaynagi = 'terminal' WHERE id = $1", [k.istasyonId]);
    const terminal = await goster(k.emirId);
    assert.match(terminal.adimlar[0]!.neden ?? '', /terminalden sayılıyor/);
    assert.match(terminal.alinmaz ?? '', /alınan adım yok/);
    kayitlar = [kayit(k, 7601, 4)];
    assert.equal((await al(k.emirId)).yazilan, 0);
    assert.deepEqual(await sayimlar(k), [], 'terminal sayan istasyonda SmartES adedi ikinci kez yazılmaz');
    await o().sahip.sorgu("UPDATE istasyon SET sayim_kaynagi = 'smartes' WHERE id = $1", [k.istasyonId]);

    await ayar('smartes.sayim-aktarimi', false);
    assert.match((await goster(k.emirId)).alinmaz ?? '', /aktarımı kapalı/);
    await assert.rejects(al(k.emirId), /aktarımı kapalı/);
    await ayar('smartes.sayim-aktarimi', true);
    await o().vt.sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");

    await ayar('smartes.baglanti', false);
    const kapali = await goster(k.emirId);
    assert.deepEqual([kapali.okunamadi, kapali.alinmaz], ['SmartES bağlantısı kapalı', 'SmartES bağlantısı kapalı']);
    await assert.rejects(al(k.emirId), /bağlantısı kapalı/);
    await ayar('smartes.baglanti', true);

    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [k.emirId]);
    assert.match((await goster(k.emirId)).alinmaz ?? '', /Emir kapalı/);
    await assert.rejects(al(k.emirId), /Emir kapalı/);
  });

  test('olağan okuma sürerken alınan yeni hatalı adet de eski cevapla geri alınmaz', async () => {
    const k = await kur();
    kayitlar = [kayit(k, 7811, 10)];
    const nedenId = (await kimlik("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-SAYE', 'ORN-SAYE', 992) RETURNING id")).id;
    await o().sahip.sorgu("INSERT INTO smartes_ad_esleme (tur, anahtar, ad, neden_id, sonuc, guncelleyen_kisi_id) VALUES ('fire', 'ad:ORN Cizik', 'ORN Cizik', $1, 'hurda', $2)", [nedenId, yoneticiId]);
    let hatali = '2';
    sahte.isleyiciler.set('WsWorkordersRejectStatusList', () => tablo([{ ID: '7910', WORKORDER_NO: k.no, MACHINE_CODE: k.makineKodu, REJECT_QUANTITY: hatali, REJECT_NAME: 'ORN Cizik', LOG_DATETIME: an(-10 * DK) }]));
    await ayar('smartes.kalite-ambar-okumasi', true);
    const tur = ortamKur();
    const asil = tur.istemci!;
    let araya = true;
    tur.istemci = { ...asil, liste: async (metot, p) => {
      const r = await asil.liste(metot, p);
      if (araya && metot === 'WsWorkordersRejectStatusList') {
        araya = false;
        simdi += DK;
        hatali = '5';
        assert.equal((await al(k.emirId)).yazilan, 15);
        simdi += DK;
      }
      return r;
    } };
    const onaylar = () => o().sahip.sorgu('SELECT tur, adet, durum FROM smartes_adet_onayi WHERE red_id = 7910 ORDER BY id');
    assert.equal((await kaliteAmbarTuru(o().vt, 'red', tur)).tur, 'okundu');
    assert.equal(araya, false);
    const once = await onaylar();
    assert.deepEqual(once.map((x) => [(x as { adet: number }).adet, (x as { durum: string }).durum]), [[5, 'yazildi']]);
    simdi += 10 * DK;
    await kaliteAmbarTuru(o().vt, 'red', ortamKur());
    assert.deepEqual(await onaylar(), once, 'sonraki okuma da fark üretmez');
    await ayar('smartes.kalite-ambar-okumasi', false);
  });

  test('yavaş SmartES: cevap veritabanının boşta bekleme süresini aşsa da okunanlar yazılır', async () => {
    const k = await kur();
    kayitlar = [kayit(k, 7951, 10)];
    const istemci = ortamKur().istemci!;
    const yavas = { ...istemci, anlik: async (...x: Parameters<typeof istemci.anlik>) => { await new Promise((coz) => { setTimeout(coz, 900); }); return istemci.anlik(...x); } };
    const c = await o().vt.tx(async (db) => {
      await db.sorgu("SET LOCAL idle_in_transaction_session_timeout = '600ms'");
      return sayilariAl(db, { emirId: k.emirId, devam: null }, yavas, () => new Date(simdi), 100);
    });
    assert.deepEqual([c.yazilan, c.hata], [10, null]);
    assert.deepEqual(await sayimlar(k), [10]);
  });

  test('olağan okuma sürerken alınan yeni adet, elinde eski cevap olan okumayla geri alınmaz; tersi de', async () => {
    const k = await kur();
    kayitlar = [kayit(k, 7701, 10)];
    // Olağan okuma eski adedi okur, cevabı yazılmadan kişi yeni adedi alır.
    const tur = ortamKur();
    const asil = tur.istemci!;
    let araya = true;
    tur.istemci = { ...asil, liste: async (metot, p) => {
      const r = await asil.liste(metot, p);
      if (araya && metot === 'WorkOrdersStatusList') {
        araya = false;
        simdi += DK;
        kayitlar[0]!.OK = '14';
        assert.equal((await al(k.emirId)).yazilan, 14);
        simdi += DK;
      }
      return r;
    } };
    assert.equal((await okumaTuru(o().vt, 'is-emri-durumu', tur)).tur, 'okundu');
    assert.equal(araya, false);
    assert.deepEqual(await sayimlar(k), [14]);
    // Al eski adedi okur, cevabı yazılmadan olağan okuma yeni adedi yazar.
    let ilk = true;
    const istemci = ortamKur().istemci!;
    const c = await o().vt.tx((db) => sayilariAl(db, { emirId: k.emirId, devam: null }, { ...istemci, anlik: async (metot, p) => {
      const r = await istemci.anlik(metot, p);
      if (ilk && metot === 'WorkOrdersStatusList') {
        ilk = false;
        simdi += DK;
        kayitlar[0]!.OK = '20';
        await okumaTuru(o().vt, 'is-emri-durumu', ortamKur());
        simdi += DK;
      }
      return r;
    } }, () => new Date(simdi)));
    assert.deepEqual([ilk, c.yazilan], [false, 0]);
    assert.deepEqual(await sayimlar(k), [14, 6]);
  });

  test('uçlar: emri okuyan sayıları görür, adet onaylama yetkisi olmayan alamaz (403)', async () => {
    const k = await kur();
    const c = await istek('GET', `/smartes/sayilar/${String(k.emirId)}`, undefined, okuyucu);
    assert.equal(c.statusCode, 200, c.body);
    assert.equal((await istek('POST', '/smartes/sayilari-al', { emirId: k.emirId, devam: null }, okuyucu)).statusCode, 403);
    assert.equal((await istek('GET', '/smartes/sayilar/999999')).statusCode, 404);
  });
});
