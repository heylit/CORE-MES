import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { emirNolari, smartesHareketi, uretimEmriAc } from '../../uretim-emirleri/disari.ts';
import { VARSAYILAN_AD_ALANI } from '../ayar.ts';
import { smartesIstemcisiKur } from '../istemci.ts';
import { gonderimOnizle, gonderimIste } from '../elle-gonderim/servis.ts';
import { acikIstekler } from '../elle-gonderim/sorgular.ts';
import { listeKayitlari } from '../kurallar.ts';
import { acanAlanlari, sahteKullaniciListesi, sahteSmartesAc, type SahteSmartes } from '../sahte-smartes.ts';
import { alimTuru, aynaTuru, eksikGrubuKarari, emirDurumlari, gonderimTuru, kaliteAmbarTuru, okumaTuru, sayimlariYaz, type TurOrtami, yeniBekleyenBellegi, yeniOkumaBellegi } from '../servis.ts';
import { smartesTarihi } from '../soap.ts';
import { listeYaz, sonEksikKararlari } from '../sorgular.ts';
import { sayilariAl, sayilariGoster } from '../elle-sayim/servis.ts';
import { bagGuncellemeTuru } from './guncelleme.ts';
import { adayEngeli, adayUyarilari, bagOncesiMi, bagOzeti, IKINCI_KAYIT, KOPAN_ACIK, ozetAdedi } from './kurallar.ts';
import { bagiKopar, bagOku, esle, eslemeAdaylari } from './servis.ts';

// 5099: iş emri SmartES'te var olan kayda eşlenir ve bağı koparılır. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const [DK, SAAT, GUN] = [60_000, 3_600_000, 86_400_000];
type Satir = Record<string, string>;
const tablo = (satirlar: Satir[]) => ({ tur: 'tablo' as const, satirlar });


describe('5099 SmartES eşleme: kurallar', () => {
  const satir = { smartesId: 5, no: 'ORN-1', takipNo: null, stok: 'ORN-A', operasyon: 'FRZ10 - Freze', istasyon: null, makine: null, adet: 80, uretilen: 5, isEmriTarihi: null, termin: null, pasif: false, bitti: false,
    guncelleme: null, erpId: null, ham: {}, proje: null, projeBilinmiyor: false };
  test('kapalı, alınmış, başka adıma bağlı ya da tek olmayan kayıt eşlenemez', () => {
    const e = (x: object, a: object = {}) => adayEngeli({ satir: { ...satir, ...x }, ayni: 1, bagliAdim: null, emirOldu: false, ...a });
    assert.equal(e({}), null);
    assert.match(e({ bitti: true }) ?? '', /bitmiş/);
    assert.match(e({ pasif: true }) ?? '', /pasif/);
    assert.match(e({ operasyon: null }) ?? '', /Operasyonu/);
    assert.match(e({}, { ayni: 2 }) ?? '', /birden çok kayıt/);
    assert.match(e({}, { emirOldu: true }) ?? '', /emir olarak alınmış/);
    assert.match(e({}, { bagliAdim: 'ORN-UE OP 10' }) ?? '', /ORN-UE OP 10/);
  });
  test('stok, operasyon ve adet farkı uyarı verir, eşlemeyi kapatmaz', () => {
    assert.deepEqual(adayUyarilari({ stokNo: 'orn-a', operasyonKodu: 'FRZ10', adet: 80 }, satir), []);
    assert.equal(adayUyarilari({ stokNo: 'ORN-B', operasyonKodu: 'TRN10', adet: 100 }, satir).length, 3);
  });
  test('eşlemeden önce üretilmiş olabilecek adet önce sayılır; bağ yoksa hiçbiri', () => {
    const an = new Date('2026-11-02T08:00:00Z');
    assert.deepEqual([null, new Date(an.getTime() - 1), an].map((b) => bagOncesiMi(an, b)), [true, true, false]);
    assert.equal(bagOncesiMi(null, null), false);
    assert.deepEqual([ozetAdedi(bagOzeti(80)), ozetAdedi('[["Quantity",5],["StockNo","A"]]'), ozetAdedi(null)], [80, null, null]);
  });
});

describe('5099 SmartES kaydına eşleme ve bağı koparma (gerçek PostgreSQL, sahte SmartES)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  let [yonetici, okuyucu] = ['', ''];
  let [yoneticiId, operatorId, projeId, tipId, merkezId, sayac] = [0, 0, 0, 0, 0, 0];
  let simdi = Date.parse('2026-11-02T08:00:00Z');
  interface IsEmri { id: number; no: string; op: string; stok: string; adet: number; uretilen: number; pasif: boolean; bitti: boolean; erp: string }
  let isler: IsEmri[] = [];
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
  const goster = (emirId: number, istemci = ortamKur().istemci) => sayilariGoster(o().vt, emirId, istemci, new Date(simdi));
  const al = (emirId: number, devam: string | null = null) =>
    o().vt.tx((db) => sayilariAl(db, { emirId, devam: devam === null ? null : new Date(devam) }, ortamKur().istemci, () => new Date(simdi)));
  const an = (fark: number) => smartesTarihi(new Date(simdi + fark));
  const kayit = (k: Kurulum, id: number, ok: number, once = SAAT / 2, kisi = 'ORN-ESL-OP') =>
    ({ WORKORDER_STATUS_ID: String(id), WORKORDER_NO: k.no, OPERATION_CODE: 'OREFR10', MACHINE_CODE: k.makineKodu, OK: String(ok), START_DATETIME: an(-once), ...acanAlanlari(kisi) });
  const sayimlar = async (k: Kurulum) => (await o().vt.sorgu<{ adet: number }>("SELECT adet FROM uretim_sayimi WHERE emir_id = $1 AND tur IN ('saglam', 'karar_bekliyor') ORDER BY id", [k.emirId])).map((x) => x.adet);

  interface Kurulum { emirId: number; adimId: number; no: string; makineKodu: string; istasyonId: number; stok: string; sayac: number; emirNo: string }
  // Tek adımlı, SmartES'e gitmemiş emir; `no` SmartES'te başkasının açtığı kaydın numarasıdır.
  async function kur(): Promise<Kurulum> {
    sayac += 1;
    const istasyonId = (await tamam<{ id: number }>('POST', '/istasyonlar', { kod: `OREI${String(sayac)}`, ad: 'ORN istasyon', isMerkeziId: merkezId, tip: 'talasli' })).id;
    const makineKodu = `OREM${String(sayac)}`;
    const makineId = (await kimlik('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $1, $2) RETURNING id', [makineKodu, istasyonId])).id;
    await tamam('POST', '/smartes/eslemeler/ata', { tur: 'istasyon', tmiId: istasyonId, smartesKod: `ORES${String(sayac)}`, surum: null });
    await tamam('POST', '/smartes/eslemeler/ata', { tur: 'makine', tmiId: makineId, smartesKod: makineKodu, surum: null });
    const kart = (await kimlik<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'ORE-', $2, 'aktif', $3, $4, $4) RETURNING no`, [`ore-${String(sayac)}`, sayac, JSON.stringify({ id: `ore-${String(sayac)}`, com: { ad: 'ORN mil' } }), yoneticiId])).no;
    const revizyon = (await kimlik("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [kart, yoneticiId])).id;
    const { uretimEmriId, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      projeId, malzemeNo: kart, adet: 100, teslim: '2026-12-20', kaynakRotaRevizyonId: revizyon,
      isEmirleri: [{ sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak: { tur: 'makine' as const, id: makineId }, ayarSuresiDk: '5', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [] }],
    }));
    const adimId = isEmriIdleri[0]!;
    await o().sahip.sorgu("UPDATE istasyon SET sayim_kaynagi = 'smartes', sayim_kaynagi_gecerlilik = '2026-01-01' WHERE id = $1", [istasyonId]);
    await o().vt.tx((db) => smartesHareketi(db, operatorId, uretimEmriId, adimId, { tur: 'baslat', an: new Date(simdi - 2 * GUN).toISOString() }, sayac));
    const emirNo = (await emirNolari(o().vt, [uretimEmriId])).get(uretimEmriId)!;
    return { emirId: uretimEmriId, adimId, no: `ORN-SF-${String(sayac)}`, makineKodu, istasyonId, stok: `ORE-${String(sayac).padStart(5, '0')}`, sayac, emirNo };
  }
  // SmartES'teki iş emirleri: sahte liste iş emri no ve stok süzgecini uygular, güncelleme kaydı değiştirir, bilinmeyen numara yeni kayıt açar.
  const kaydet = (k: Kurulum, id: number, ek: Partial<IsEmri> = {}): IsEmri => {
    const x: IsEmri = { id, no: k.no, op: 'OREFR10', stok: k.stok, adet: 100, uretilen: 0, pasif: false, bitti: false, erp: '', ...ek };
    isler.push(x);
    return x;
  };
  // Canlı DataSet gibi boş sütun satırda yazılmaz, şemada durur.
  const SUTUNLAR = ['ID', 'WORKORDER_NO', 'ERP_ID'];
  const satirlastir = (x: IsEmri): Satir => ({
    ID: String(x.id), WORKORDER_NO: x.no, TRACKING_NO: 'ORN-TAKIP', STOCK_ID: String(x.id), STOCK_INFORMATION: `${x.stok} - ORN mil`, WORKSTATION_INFORMATION: 'ORNS - ORN istasyon', OPERATION_INFORMATION: `${x.op} - ORN op`,
    MACHINE_INFORMATION: 'ORNM1 - ORN tezgah', WORKORDER_DATE: smartesTarihi(new Date(simdi - 5 * GUN)), DELIVERY_DATETIME: '2026-12-20T00:00:00+03:00', TOTAL_QUANTITY: String(x.adet), PRODUCED_QUANTITY: String(x.uretilen),
    MULTIPLIER: '2', DESCRIPTION: 'ORN açıklama', PRIORITY: '3', PRIORITY2: '1', ISQUALITYCONTROL: 'true', ERP_ID: x.erp, ROUTE_CODE: 'ORN-R', ESTIMATED_PREPARATION_TIME: '60', ESTIMATED_RUN_TIME: '30', ESTIMATED_RESET_TIME: '5',
    ISDONE: String(x.bitti), ISPASSIVE: String(x.pasif),
  });
  const esle_ = (k: Kurulum, id: number, kisi = yoneticiId) => o().vt.tx((db) => esle(db, kisi, { isEmriId: k.adimId, smartesId: id, no: k.no }, ortamKur().istemci, () => new Date(simdi)));
  const adaylar = (k: Kurulum, ara?: string) => eslemeAdaylari(o().vt, k.adimId, ara, ortamKur().istemci, new Date(simdi));
  const kopar = (k: Kurulum, no = k.no) => o().vt.tx((db) => bagiKopar(db, yoneticiId, { isEmriId: k.adimId, no, gerekce: 'ORN yanlış kayıt' }, () => new Date(simdi)));
  // Olağan okuma: durum satırları okunur, kuyruk yazılır.
  const oku = async () => { simdi += 5 * DK; assert.equal((await okumaTuru(o().vt, 'is-emri-durumu', ortamKur())).tur, 'okundu'); await o().vt.tx((db) => sayimlariYaz(db, new Date(simdi))); };
  const rozet = async (k: Kurulum): Promise<SmartesEmirDurumlariCevabi['emirler'][number]> => (await o().vt.tx((db) => emirDurumlari(db, [k.emirId], ortamKur().istemci))).emirler[0]!;
  const hal = async (k: Kurulum) => (await o().vt.tx((db) => gonderimOnizle(db, k.emirId, ortamKur().istemci, new Date(simdi)))).adimlar[0]!;
  const yazmalar = () => sahte.cagrilar.filter((c) => /Create|Update|Insert|Delete|Close|Set/i.test(c.metot));
  const emirSayisi = async () => (await kimlik<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emri')).n;
  const onaylar = (id: number) => o().sahip.sorgu<{ adet: number; durum: string; bekleme: string | null; kapanma: string | null }>('SELECT adet, durum, bekleme, kapanma FROM smartes_adet_onayi WHERE smartes_id = $1 ORDER BY id', [id]);

  before(async () => {
    ortam = await testVeritabaniKur('smartes_esleme');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'ee-yonetici', parola: PAROLA }));
    operatorId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN operatör', kullaniciAdi: 'ee-operator', parola: PAROLA }));
    const okuyucuId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN okuyucu', kullaniciAdi: 'ee-okuyucu', parola: PAROLA }));
    const rol = (await kimlik("INSERT INTO rol (kod, ad) VALUES ('ee_okuyucu', 'ORN') RETURNING id")).id;
    await ortam.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.uretim-emirleri')", [rol]);
    await ortam.sahip.sorgu('UPDATE kisi_rolu SET rol_id = $2 WHERE kisi_id = $1', [okuyucuId, rol]);
    [yonetici, okuyucu] = [await giris('ee-yonetici'), await giris('ee-okuyucu')];
    projeId = (await kimlik("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORNEE.1', 'ORN proje', $1) RETURNING id", [yoneticiId])).id;
    merkezId = (await tamam<{ id: number }>('POST', '/is-merkezleri', { kod: 'ORNEE', ad: 'ORN merkez' })).id;
    tipId = (await kimlik("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('OREFR', 'ORN frezeleme', 'TAL') RETURNING id")).id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORE-', 0) ON CONFLICT (onek) DO NOTHING");
    await ayar('smartes.baglanti', true);
    await ayar('smartes.sayim-aktarimi', true);
    await ortam.vt.sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
    await tamam('POST', '/smartes/eslemeler/ata', { tur: 'kullanici', tmiId: operatorId, smartesKod: 'ORN-ESL-OP', surum: null });
    acanAlanlari('ORN-ESL-OP');
    await ortam.vt.tx((db) => listeYaz(db, 'kullanici', listeKayitlari('kullanici', sahteKullaniciListesi()).kayitlar, new Date(simdi)));
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });
  beforeEach(async () => {
    sahte = await sahteSmartesAc();
    [kayitlar, isler] = [[], []];
    sahte.isleyiciler.set('StocksList', () => tablo([{ ID: '1', STOCK_NO: 'ORN-SK', STOCK_DESCRIPTION: 'ORN mil' }, ...isler.map((x) => ({ ID: String(x.id), STOCK_NO: x.stok, STOCK_DESCRIPTION: 'ORN mil' }))]));
    sahte.isleyiciler.set('WorkordersList', (p) => ({ sutunlar: SUTUNLAR, ...tablo(isler.filter((x) => (p['WorkOrderNo'] ?? '') === '' || x.no.includes(p['WorkOrderNo']!)).filter((x) => x.stok.includes(p['StockInformation'] ?? '')).map(satirlastir)) }));
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', (p) => {
      const x = isler.find((y) => y.no === p['WorkOrdersNo']);
      if (x === undefined) isler.push({ id: 90_000 + isler.length, no: p['WorkOrdersNo']!, op: p['OperationCode']!, stok: p['StockNo']!, adet: Number(p['Quantity']), uretilen: 0, pasif: false, bitti: false, erp: p['ErpID'] ?? '' });
      else Object.assign(x, { adet: Number(p['Quantity']), bitti: p['IsDone'] === 'true', pasif: p['IsPassive'] === 'true' });
      return { tur: 'skaler', etkilenen: 1 };
    });
    sahte.isleyiciler.set('OperationList', () => tablo([{ CODE: 'OREFR10', NAME: 'ORN' }]));
    sahte.isleyiciler.set('WorkOrdersStatusList', (p) => tablo(kayitlar.filter((x) => (x['END_DATETIME'] === undefined || x.START_DATETIME >= p['StartDatetime']!.slice(0, 19)) && x.START_DATETIME < p['EndDatetime']!.slice(0, 19))));
    simdi += 2 * SAAT;
  });
  afterEach(async () => {
    await sahte.kapat();
    await ayar('smartes.baglanti', true);
    await ayar('smartes.sayim-yazimi', 'dogrudan');
  });

  test('adaylar: stokla aranır, bulunmazsa numarayla; engel ve uyarı yazılır, hiçbir şey yazılmaz', async () => {
    const k = await kur();
    kaydet(k, 3001, { adet: 80, uretilen: 5 });
    kaydet(k, 3002, { no: 'ORN-SF-KAPALI', pasif: true });
    kaydet(k, 3003, { no: 'ORN-BASKA-NO', stok: 'ORN-BASKA' });
    const c = await adaylar(k);
    assert.deepEqual([c.ara, c.stokNo, c.adet, c.adaylar.map((x) => x.smartesId)], [k.stok, k.stok, 100, [3001, 3002]]);
    assert.deepEqual([c.adaylar[0]!.engel, c.adaylar[0]!.uretilen, c.adaylar[0]!.uyarilar], [null, 5, ['Adet farklı: SmartES 80, CORE 100']]);
    assert.match(c.adaylar[1]!.engel ?? '', /pasif/);
    const n = await adaylar(k, 'ORN-BASKA-NO');
    assert.deepEqual(n.adaylar.map((x) => x.smartesId), [3003]);
    assert.match(n.adaylar[0]!.uyarilar.join(), /Stok farklı/);
    assert.deepEqual(yazmalar(), []);
    sahte.isleyiciler.set('WorkordersList', () => ({ tur: 'fault', ileti: 'ORN servis hatası' }));
    await assert.rejects(adaylar(k), /ORN servis hatası/);
  });

  test('R4: 5 varken eşlenir, 8 olunca yalnız 3 yazılır; Al önceki 5 adedi bir kez yazar', async () => {
    const k = await kur();
    kaydet(k, 3101, { uretilen: 5 });
    kayitlar = [kayit(k, 8101, 5)];
    const r = await esle_(k, 3101);
    assert.deepEqual([r.smartesNo, r.bekleyen, yazmalar().length], [k.no, 5, 0]);
    assert.deepEqual(await sayimlar(k), []);
    assert.equal((await rozet(k)).toplam.durum, 'gonderildi');
    await oku();
    assert.deepEqual(await sayimlar(k), [], 'önceki adet kendiliğinden yazılmaz');
    kayitlar[0]!.OK = '8';
    await oku();
    assert.deepEqual(await sayimlar(k), [3]);
    const g = await goster(k.emirId);
    assert.deepEqual([g.adimlar[0]!.bekleyen, g.adimlar[0]!.smartes?.saglam], [5, 5]);
    simdi += DK;
    assert.equal((await al(k.emirId)).yazilan, 5);
    assert.deepEqual((await sayimlar(k)).sort(), [3, 5]);
    simdi += DK;
    assert.equal((await al(k.emirId)).yazilan, 0);
  });

  test('eşlemeden önce okunmuş eşleşmemiş sayım ve hiç okunmamış eski çalışma da kendiliğinden yazılmaz, Al ile gelir', async () => {
    const k = await kur();
    kaydet(k, 3111, { uretilen: 9 });
    // İstasyonu bilinen eşleşmemiş sayım kuyruğa önceden girer; eşleme onu da bekletir.
    kayitlar = [{ ...kayit(k, 8111, 4), WORKSTATION_CODE: `ORES${String(k.sayac)}` }];
    await oku();
    assert.deepEqual((await onaylar(8111)).map((x) => [x.adet, x.durum]), [[4, 'hata']]);
    // Üç gün önce bitmiş çalışma eşleme okumasının dışındadır.
    kayitlar.push({ ...kayit(k, 8112, 5, 3 * GUN), END_DATETIME: an(-2.9 * GUN) });
    assert.equal((await esle_(k, 3111)).bekleyen, 4);
    await oku();
    assert.deepEqual(await sayimlar(k), []);
    simdi += DK;
    let c = await al(k.emirId);
    let toplam = c.yazilan;
    while (c.devam !== null) { c = await al(k.emirId, c.devam); toplam += c.yazilan; }
    assert.equal(toplam, 9);
  });

  test('R1: aynı numara ve operasyonla iki kayıt varsa eşlenmez; sonradan ikincisi açılırsa sayım yazılmaz ve rozet nedenini yazar', async () => {
    const k = await kur();
    kaydet(k, 3201);
    const fazla = kaydet(k, 3202);
    await assert.rejects(esle_(k, 3201), /birden çok kayıt/);
    fazla.op = 'ORNTRN10';
    await esle_(k, 3201);
    kayitlar = [kayit(k, 8201, 2, -DK)];
    await ayar('smartes.is-emri-senkronu', true);
    simdi += 6 * DK;
    assert.equal((await aynaTuru(o().vt, ortamKur())).tur, 'islendi');
    await oku();
    assert.deepEqual(await sayimlar(k), [2], 'öteki operasyonun kaydı eşleşmeyi bozmaz');
    fazla.op = 'OREFR10';
    simdi += 6 * DK;
    await aynaTuru(o().vt, ortamKur());
    kayitlar[0]!.OK = '7';
    await oku();
    assert.deepEqual(await sayimlar(k), [2]);
    const a = (await rozet(k)).adimlar[0]!;
    assert.equal(a.durum, 'durdu');
    assert.match(a.neden ?? '', /ikinci kayıt/);
    assert.equal((await goster(k.emirId)).adimlar[0]!.neden, IKINCI_KAYIT);
    await ayar('smartes.is-emri-senkronu', false);
  });

  test('iki kişi aynı kaydı iki adıma eşleyince biri reddedilir; bağlı adım ikinci kez eşlenmez', async () => {
    const [k, l] = [await kur(), await kur()];
    kaydet(k, 3301);
    const r = await Promise.allSettled([esle_(k, 3301), o().vt.tx((db) => esle(db, yoneticiId, { isEmriId: l.adimId, smartesId: 3301, no: k.no }, ortamKur().istemci, () => new Date(simdi)))]);
    assert.deepEqual(r.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
    assert.match(String((r.find((x) => x.status === 'rejected') as PromiseRejectedResult).reason), /adımına bağlı/);
    const bagli = r[0].status === 'fulfilled' ? k : l;
    kaydet(k, 3302, { no: 'ORN-SF-IKINCI' });
    await assert.rejects(o().vt.tx((db) => esle(db, yoneticiId, { isEmriId: bagli.adimId, smartesId: 3302, no: 'ORN-SF-IKINCI' }, ortamKur().istemci, () => new Date(simdi))), /zaten SmartES/);
  });

  test('T11: eşlenen kayıtta Gönder yalnız adedi değiştirir; SmartES numarası ve öteki alanları kalır, orada değişen adet ezilmez', async () => {
    const k = await kur();
    const is = kaydet(k, 3401, { adet: 80 });
    await esle_(k, 3401);
    const h = await hal(k);
    assert.deepEqual([h.hal, h.smartesNo, h.farklar], ['degisti', k.no, [{ alan: 'Adet', eski: '80', yeni: '100' }]]);
    assert.equal((await gonderimTuru(o().vt, ortamKur())).tur, 'islendi');
    assert.equal((await bagGuncellemeTuru(o().vt, ortamKur())).tur, 'islendi');
    assert.deepEqual(yazmalar(), [], 'istek yokken gitmez');
    assert.equal((await rozet(k)).toplam.durum, 'degisti');
    const gonder = async () => {
      await o().vt.tx((db) => gonderimIste(db, yoneticiId, [k.adimId], ortamKur().istemci, new Date(simdi)));
      await gonderimTuru(o().vt, ortamKur());
      return bagGuncellemeTuru(o().vt, ortamKur());
    };
    await gonder();
    assert.equal(yazmalar().length, 1);
    const p = yazmalar()[0]!.parametreler;
    assert.deepEqual([p['WorkOrdersNo'], p['Quantity'], p['WorkstationCode'], p['OperationCode'], p['StockNo'], p['Priority'], p['Multiplier'], p['IsPassive']], [k.no, '100', 'ORNS', 'OREFR10', k.stok, '3', '2', 'false']);
    assert.deepEqual([is.adet, isler.length, (await rozet(k)).toplam.durum, (await hal(k)).hal], [100, 1, 'gonderildi', 'guncel']);

    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 120 WHERE id = $1', [k.emirId]);
    is.adet = 95;
    await gonder();
    assert.equal(is.adet, 95);
    const durdu = await rozet(k);
    assert.equal(durdu.toplam.durum, 'durdu');
    assert.match(durdu.toplam.neden ?? '', /adet 95/);
  });

  test('K1: elle eşlenen kayıt emir bitince SmartES\'te kapatılmaz, rozet açık kaldığını yazar', async () => {
    const k = await kur();
    kaydet(k, 3501);
    await ayar('smartes.is-emri-senkronu', true);
    await esle_(k, 3501);
    simdi += 6 * DK;
    await aynaTuru(o().vt, ortamKur());
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [k.emirId]);
    await gonderimTuru(o().vt, ortamKur());
    await bagGuncellemeTuru(o().vt, ortamKur());
    assert.deepEqual(yazmalar(), []);
    assert.equal((await rozet(k)).toplam.durum, 'acik-kaldi');
    await ayar('smartes.is-emri-senkronu', false);
  });

  test('kopar: yazılmış sayım kalır, bekleyen kapanır, sonraki yazılmaz; aynı iş ikinci emir olarak açılmaz ve geri alınamaz', async () => {
    const k = await kur();
    kaydet(k, 3601, { uretilen: 5, erp: String(k.adimId) });
    kayitlar = [kayit(k, 8601, 5)];
    await esle_(k, 3601);
    kayitlar[0]!.OK = '8';
    await oku();
    const b = await o().vt.tx((db) => bagOku(db, k.adimId));
    assert.deepEqual([b.smartesNo, b.elle, b.bekleyen], [k.no, true, 5]);
    await assert.rejects(kopar(k, 'ORN-ESKI-NO'), /artık SmartES/);
    const r = await kopar(k);
    assert.deepEqual([r.smartesNo, r.kapananSayim], [k.no, 5]);
    assert.deepEqual((await onaylar(8601)).map((x) => [x.adet, x.durum, x.kapanma]), [[5, 'kapandi', 'bag-koptu'], [3, 'yazildi', null]]);
    assert.equal((await rozet(k)).toplam.durum, 'kopuk');
    assert.equal((await o().vt.tx((db) => sonEksikKararlari(db, [k.no]))).get(k.no)?.tur, 'yok-say', 'alım turu yok sayılan grubu emir olarak açmaz (is-emri-alimi.test.ts)');
    const once = await emirSayisi();
    await ayar('smartes.is-emri-senkronu', true);
    for (let i = 0; i < 12; i++) { simdi += 6 * DK; await aynaTuru(o().vt, ortamKur()); }
    await alimTuru(o().vt, ortamKur());
    assert.deepEqual(await kimlik('SELECT durum, is_emri_id AS "isEmriId" FROM smartes_is_emri WHERE smartes_id = 3601'), { durum: 'bekliyor', isEmriId: null }, 'ERP numarası eski adımı taşısa da geri bağlanmaz');
    assert.equal(await emirSayisi(), once);
    kayitlar[0]!.OK = '11';
    await oku();
    assert.deepEqual(await sayimlar(k), [3]);
    assert.deepEqual(yazmalar(), []);
    await assert.rejects(o().vt.tx((db) => eksikGrubuKarari(db, yoneticiId, k.no, 'geri-al', null)), /yeniden eşleyin/);
    assert.equal((await esle_(k, 3601)).smartesNo, k.no, 'yeniden eşlenebilir');
    assert.equal((await rozet(k)).toplam.durum, 'gonderildi');
    await ayar('smartes.is-emri-senkronu', false);
  });

  test('eşlenen kaydın aynası hemen CORE\'un olur, koparılınca çözülür (ayna turu beklenmez)', async () => {
    const k = await kur();
    kaydet(k, 3990);
    await ayar('smartes.is-emri-senkronu', true);
    simdi += 6 * DK;
    await aynaTuru(o().vt, ortamKur());
    const ayna = () => kimlik<{ durum: string; id: number | null }>('SELECT durum, is_emri_id AS id FROM smartes_is_emri WHERE smartes_id = 3990');
    assert.deepEqual(await ayna(), { durum: 'bekliyor', id: null });
    await esle_(k, 3990);
    assert.deepEqual(await ayna(), { durum: 'core', id: k.adimId });
    await kopar(k);
    assert.deepEqual(await ayna(), { durum: 'bekliyor', id: null });
    await ayar('smartes.is-emri-senkronu', false);
  });
  test('terminal işiyle çakışan ve eksi adet koparıp yeniden eşleyince yine kendi kararını bekler, "Al" yazmaz', async () => {
    const t = await kur();
    for (const [i, bekleme, adet, terminal] of [[1, 'terminal-isi', 5, t.adimId], [2, 'eksi-fark', -2, null]] as const) {
      const k = await kur();
      const [is, satir] = [3990 + i, 8990 + i];
      kaydet(k, is);
      kayitlar = [kayit(k, satir, 5)];
      await esle_(k, is);
      await o().sahip.sorgu('UPDATE smartes_adet_onayi SET bekleme = $2, adet = $3, terminal_is_emri_id = $4 WHERE smartes_id = $1', [satir, bekleme, adet, terminal]);
      kayitlar[0]!.OK = String(adet);
      await kopar(k);
      simdi += DK;
      await esle_(k, is);
      await al(k.emirId);
      assert.deepEqual([(await onaylar(satir)).map((x) => [x.adet, x.durum, x.bekleme]), await sayimlar(k)], [[[adet, 'bekliyor', bekleme]], []]);
    }
  });
  test('gönderim sırasındaki adım eşlenmez', async () => {
    const k = await kur();
    kaydet(k, 3994);
    await o().vt.tx((db) => gonderimIste(db, yoneticiId, [k.adimId], ortamKur().istemci, new Date(simdi)));
    await assert.rejects(esle_(k, 3994), /sırada/);
    await gonderimTuru(o().vt, ortamKur());
  });
  test('koparmada bekleyen hareket de kapanır', async () => {
    const k = await kur();
    kaydet(k, 3995);
    kayitlar = [kayit(k, 8995, 2)];
    await esle_(k, 3995);
    await o().sahip.sorgu("INSERT INTO smartes_hareket (smartes_id, sira, tur, an, durum, olusma, smartes_kullanici) VALUES (8995, 91, 'bitir', $1, 'bekliyor', $1, 'ORN-OP1')", [new Date(simdi)]);
    assert.equal((await kopar(k)).kapananHareket, 1);
    assert.deepEqual(await kimlik('SELECT durum, kapanma FROM smartes_hareket WHERE smartes_id = 8995 AND sira = 91'), { durum: 'kapandi', kapanma: 'bag-koptu' });
  });
  test('SmartES\'ten alınmış emrin adımı eşlenmez; eski biçim özetli kaydın bağı koparılmaz', async () => {
    const [alinan, eski] = [await kur(), await kur()];
    kaydet(alinan, 3996);
    // Alım turunun açtığı emir gibi görünsün; kaynağı yalnız senkron yazabildiği için tetik bu yazımda kapalıdır.
    await o().sahip.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE uretim_emri SET smartes_no = $2, acilis_kaynagi = 'smartes' WHERE id = $1", [alinan.emirId, alinan.no]);
    await o().sahip.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    await assert.rejects(esle_(alinan, 3996), /zaten SmartES kaydına bağlıdır/);
    await o().sahip.sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, ozet, durum, son_deneme) VALUES ($1, $2, $3, 'gonderildi', $4)",
      [eski.adimId, eski.no, JSON.stringify([['WorkOrderNo', eski.no]]), new Date(simdi)]);
    await assert.rejects(kopar(eski), /eşleşmedi/);
  });
  test('SmartES okunurken başlayan çalışma eşlemeden sonra sayılır: bağın anı okumanın başıdır', async () => {
    const k = await kur();
    kaydet(k, 3997);
    let sira = 0;
    await o().vt.tx((db) => esle(db, yoneticiId, { isEmriId: k.adimId, smartesId: 3997, no: k.no }, ortamKur().istemci, () => new Date(simdi + sira++ * DK)));
    assert.deepEqual((await kimlik<{ an: Date }>('SELECT bag_zamani AS an FROM smartes_giden WHERE is_emri_id = $1', [k.adimId])).an, new Date(simdi));
  });
  test('koparılan kayıt yeniden eşlenince yazılmamış adet yine bekler ve "Al" ile bir kez gelir; yazılmış adet ikinci kez gelmez', async () => {
    const [a, b, c] = [await kur(), await kur(), await kur()];
    const bagla = (k: Kurulum, no: string, id: number) => o().vt.tx((db) => esle(db, yoneticiId, { isEmriId: k.adimId, smartesId: id, no }, ortamKur().istemci, () => new Date(simdi)));
    kaydet(a, 3651, { uretilen: 5 });
    const satir = kayit(a, 8651, 5);
    kayitlar = [satir];
    assert.equal((await esle_(a, 3651)).bekleyen, 5);
    satir.OK = '8';
    await oku();
    assert.deepEqual(await sayimlar(a), [3]);
    simdi += DK;
    assert.equal((await kopar(a)).kapananSayim, 5);
    // Sayım ancak adımın tezgâhından yazılır.
    satir.MACHINE_CODE = b.makineKodu;
    simdi += DK;
    assert.equal((await bagla(b, a.no, 3651)).bekleyen, 5);
    assert.deepEqual((await onaylar(8651)).map((x) => [x.adet, x.durum, x.bekleme, x.kapanma]), [[5, 'bekliyor', 'bag-oncesi', null], [3, 'yazildi', null, null]]);
    await oku();
    assert.deepEqual(await sayimlar(b), [], 'kişi almadan yazılmaz');
    await al(b.emirId);
    await al(b.emirId);
    assert.deepEqual([await sayimlar(a), await sayimlar(b)], [[3], [5]]);

    kaydet(c, 3652);
    kayitlar = [kayit(c, 8652, 4)];
    await esle_(c, 3652);
    simdi += DK;
    await kopar(c);
    kayitlar[0]!.OK = '6';
    await oku();
    simdi += DK;
    assert.equal((await esle_(c, 3652)).bekleyen, 6, 'koparıkken üretilen de eşlemeden öncedir');
    await al(c.emirId);
    assert.equal((await sayimlar(c)).reduce((x, y) => x + y, 0), 6);
  });

  test('CORE\'un açtığı kaydın bağı koparılıp yeniden gönderilince yazılmamış adet yine bekler', async () => {
    const k = await kur();
    await o().vt.tx((db) => gonderimIste(db, yoneticiId, [k.adimId], ortamKur().istemci, new Date(simdi)));
    await gonderimTuru(o().vt, ortamKur());
    const is = isler[0]!;
    await ayar('smartes.sayim-yazimi', 'onayla');
    kayitlar = [{ ...kayit(k, 8661, 4), WORKORDER_NO: is.no }];
    await oku();
    await ayar('smartes.is-emri-senkronu', true);
    assert.equal((await kopar(k, is.no)).kapananSayim, 4);
    is.pasif = true;
    simdi += 6 * DK;
    await aynaTuru(o().vt, ortamKur());
    await ayar('smartes.is-emri-senkronu', false);
    await o().vt.tx((db) => gonderimIste(db, yoneticiId, [k.adimId], ortamKur().istemci, new Date(simdi)));
    await gonderimTuru(o().vt, ortamKur());
    assert.equal(is.pasif, false);
    assert.deepEqual((await onaylar(8661)).map((x) => [x.adet, x.durum, x.bekleme]), [[4, 'bekliyor', 'bag-oncesi']]);
  });

  test('R2, R7: CORE\'un açtığı kaydın bağı koparılınca aynı numara açıkken Gönder kapalı, otomatik kipte de gitmez; kayıt kapanınca açılır', async () => {
    const k = await kur();
    await o().vt.tx((db) => gonderimIste(db, yoneticiId, [k.adimId], ortamKur().istemci, new Date(simdi)));
    await gonderimTuru(o().vt, ortamKur());
    const no = isler[0]!.no;
    await ayar('smartes.is-emri-senkronu', true);
    simdi += 6 * DK;
    await aynaTuru(o().vt, ortamKur());
    sahte.cagrilar.length = 0;
    await kopar(k, no);
    assert.deepEqual([(await hal(k)).hal, (await hal(k)).neden], ['gitmez', KOPAN_ACIK]);
    await assert.rejects(o().vt.tx((db) => gonderimIste(db, yoneticiId, [k.adimId], ortamKur().istemci, new Date(simdi))), /Bağı koparılan/);
    await ayar('smartes.gonderim-kipi', 'otomatik');
    await gonderimTuru(o().vt, ortamKur());
    assert.deepEqual(yazmalar().filter((c) => c.parametreler['WorkOrdersNo'] === no), []);
    assert.equal((await rozet(k)).toplam.durum, 'kopuk');
    await ayar('smartes.gonderim-kipi', 'elle');
    isler[0]!.pasif = true;
    simdi += 6 * DK;
    await aynaTuru(o().vt, ortamKur());
    assert.equal((await hal(k)).hal, 'yeni');
    await ayar('smartes.is-emri-senkronu', false);
  });

  test('T12: gönderim cevabı beklenirken bağ koparılırsa cevap bağı geri getirmez', async () => {
    const k = await kur();
    kaydet(k, 3701, { adet: 80 });
    await esle_(k, 3701);
    const iste = () => o().vt.tx((db) => gonderimIste(db, yoneticiId, [k.adimId], ortamKur().istemci, new Date(simdi)));
    await iste();
    await kopar(k);
    assert.equal((await o().vt.tx((db) => acikIstekler(db, [k.adimId]))).size, 0, 'sırada bekleyen istek bağla kapanır');
    await esle_(k, 3701);
    await iste();
    sahte.cagriOncesi = async (c) => { if (c.metot === 'WorkOrdersCreateUpdate') { sahte.cagriOncesi = null; await kopar(k); } };
    await bagGuncellemeTuru(o().vt, ortamKur());
    assert.equal(sahte.cagriOncesi, null);
    assert.equal((await kimlik<{ n: number }>('SELECT count(*)::int AS n FROM smartes_giden WHERE is_emri_id = $1', [k.adimId])).n, 0);
    assert.equal((await rozet(k)).toplam.durum, 'kopuk');
  });

  test('T12: CORE\'un açtığı kaydın güncellemesi giderken bağ koparılırsa cevap bağı geri getirmez', async () => {
    const k = await kur();
    const iste = () => o().vt.tx((db) => gonderimIste(db, yoneticiId, [k.adimId], ortamKur().istemci, new Date(simdi)));
    await iste();
    await gonderimTuru(o().vt, ortamKur());
    const no = isler[0]!.no;
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 120 WHERE id = $1', [k.emirId]);
    await iste();
    sahte.cagriOncesi = async (c) => { if (c.metot === 'WorkOrdersCreateUpdate') { sahte.cagriOncesi = null; await kopar(k, no); } };
    await gonderimTuru(o().vt, ortamKur());
    assert.equal(sahte.cagriOncesi, null);
    assert.equal((await kimlik<{ n: number }>('SELECT count(*)::int AS n FROM smartes_giden WHERE is_emri_id = $1', [k.adimId])).n, 0);
    assert.equal((await rozet(k)).toplam.durum, 'kopuk');
  });

  test('T12: okuma turu sürerken koparılan bağın sayımı yazılmaz', async () => {
    const k = await kur();
    kaydet(k, 3711);
    await esle_(k, 3711);
    kayitlar = [kayit(k, 8711, 6, -DK)];
    const tur = ortamKur();
    const asil = tur.istemci!;
    let araya = true;
    tur.istemci = { ...asil, liste: async (metot, p) => {
      const r = await asil.liste(metot, p);
      if (araya && metot === 'WorkOrdersStatusList') { araya = false; await kopar(k); }
      return r;
    } };
    simdi += 5 * DK;
    assert.equal((await okumaTuru(o().vt, 'is-emri-durumu', tur)).tur, 'okundu');
    await o().vt.tx((db) => sayimlariYaz(db, new Date(simdi)));
    assert.deepEqual([araya, await sayimlar(k)], [false, []]);
  });

  test('N1: başka adıma eşlenmiş kaydın numarası, o numarayı üretecek adımdan gönderilmez', async () => {
    const [k, l] = [await kur(), await kur()];
    const coreNo = (await hal(l), `${l.emirNo}-10`);
    kaydet(k, 3801, { no: coreNo });
    await o().vt.tx((db) => esle(db, yoneticiId, { isEmriId: k.adimId, smartesId: 3801, no: coreNo }, ortamKur().istemci, () => new Date(simdi)));
    const h = await hal(l);
    assert.deepEqual([h.hal, /başka bir adıma eşlenmiş/.test(h.neden ?? '')], ['gitmez', true]);
    await ayar('smartes.gonderim-kipi', 'otomatik');
    await gonderimTuru(o().vt, ortamKur());
    await ayar('smartes.gonderim-kipi', 'elle');
    assert.equal(yazmalar().filter((c) => c.parametreler['WorkOrdersNo'] === coreNo).length, 0);
  });

  test('eşlemeden önceki hatalı kendiliğinden yazılmaz, sonraki yazılır', async () => {
    const k = await kur();
    kaydet(k, 3901);
    const nedenId = (await kimlik("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-ESLN', 'ORN-ESLN', 993) RETURNING id")).id;
    await o().sahip.sorgu("INSERT INTO smartes_ad_esleme (tur, anahtar, ad, neden_id, sonuc, guncelleyen_kisi_id) VALUES ('fire', 'ad:ORN Catlak', 'ORN Catlak', $1, 'hurda', $2)", [nedenId, yoneticiId]);
    kayitlar = [kayit(k, 8901, 10)];
    const redler: Satir[] = [{ ID: '8951', WORKORDER_NO: k.no, MACHINE_CODE: k.makineKodu, REJECT_QUANTITY: '2', REJECT_NAME: 'ORN Catlak', LOG_DATETIME: an(-10 * DK) }];
    sahte.isleyiciler.set('WsWorkordersRejectStatusList', () => tablo(redler));
    await esle_(k, 3901);
    await ayar('smartes.kalite-ambar-okumasi', true);
    simdi += 5 * DK;
    redler.push({ ...redler[0]!, ID: '8952', REJECT_QUANTITY: '1', LOG_DATETIME: an(-DK) });
    assert.equal((await kaliteAmbarTuru(o().vt, 'red', ortamKur())).tur, 'okundu');
    assert.deepEqual(await o().sahip.sorgu('SELECT red_id::int AS id, bekleme FROM smartes_adet_onayi WHERE red_id IN (8951, 8952) ORDER BY id'), [{ id: 8951, bekleme: 'bag-oncesi' }, { id: 8952, bekleme: null }]);
    await ayar('smartes.kalite-ambar-okumasi', false);
    simdi += DK;
    await kopar(k);
    simdi += DK;
    await esle_(k, 3901);
    assert.deepEqual(await o().sahip.sorgu('SELECT red_id::int AS id, durum, bekleme FROM smartes_adet_onayi WHERE red_id IN (8951, 8952) ORDER BY id'),
      [{ id: 8951, durum: 'bekliyor', bekleme: 'bag-oncesi' }, { id: 8952, durum: 'yazildi', bekleme: null }], 'koparmada kapanan hatalı yeniden eşlenince bekler, yazılmış olan gelmez');
  });

  test('yetki ve uçlar: emri açabilen eşler, yönetici koparır; okuyan ikisini de yapamaz', async () => {
    const k = await kur();
    for (const [yontem, yol, govde] of [['GET', `/smartes/esleme-adaylari/${String(k.adimId)}`], ['POST', '/smartes/esle', { isEmriId: k.adimId, smartesId: 1, no: 'ORN' }],
      ['GET', `/smartes/bag/${String(k.adimId)}`], ['POST', '/smartes/bag-kopar', { isEmriId: k.adimId, no: 'ORN', gerekce: 'ORN gerekçe' }]] as const) {
      assert.equal((await istek(yontem, yol, govde, okuyucu)).statusCode, 403, yol);
    }
    const okuyucuRolu = (await kimlik("SELECT id FROM rol WHERE kod = 'ee_okuyucu'")).id;
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'uretim-emirleri.emir-ac')", [okuyucuRolu]);
    const planci = await giris('ee-okuyucu');
    assert.equal((await istek('POST', '/smartes/bag-kopar', { isEmriId: k.adimId, no: 'ORN', gerekce: 'ORN gerekçe' }, planci)).statusCode, 403, 'emri açabilen koparamaz');
    assert.equal((await istek('POST', '/smartes/esle', { isEmriId: k.adimId, smartesId: 1, no: 'ORN' }, planci)).statusCode, 409, 'emri açabilen eşler; bağlantı kapalı');
    assert.equal((await istek('POST', '/smartes/bag-kopar', { isEmriId: k.adimId, no: 'ORN', gerekce: ' ' })).statusCode, 400, 'gerekçesiz koparılmaz');
    assert.equal((await istek('POST', '/smartes/bag-kopar', { isEmriId: k.adimId, no: 'ORN', gerekce: 'ORN gerekçe' })).statusCode, 409);
    assert.equal((await istek('GET', `/smartes/bag/999999`)).statusCode, 404);
  });
});
