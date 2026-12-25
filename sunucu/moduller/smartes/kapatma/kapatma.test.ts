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
import { bagiKopar, esle } from '../elle-esleme/servis.ts';
import { bagGuncellemeTuru } from '../elle-esleme/guncelleme.ts';
import { gonderimIste, gonderimOnizle } from '../elle-gonderim/servis.ts';
import { smartesIstemcisiKur } from '../istemci.ts';
import { listeKayitlari } from '../kurallar.ts';
import { acanAlanlari, sahteKullaniciListesi, sahteSmartesAc, type SahteCagri, type SahteSmartes } from '../sahte-smartes.ts';
import { aynaTuru, emirDurumlari, gonderimTuru, type TurOrtami, yeniBekleyenBellegi, yeniOkumaBellegi } from '../servis.ts';
import { istekKapat } from '../elle-gonderim/sorgular.ts';
import { smartesTarihi } from '../soap.ts';
import { listeYaz } from '../sorgular.ts';
import { BASKASINDA, silmeEngeli, silmePencereleri } from './kurallar.ts';
import { kapatmaDurumu, kapatmaIste, kapatmaOnizle } from './servis.ts';
import { KAPATMA_TUR_SINIRI, kapatmaTuru } from './tur.ts';

// 5099: gönderilmiş iş SmartES'te pasife alınır ya da silinir. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const [DK, SAAT, GUN] = [60_000, 3_600_000, 86_400_000];
type Satir = Record<string, string>;
const tablo = (satirlar: Satir[]) => ({ tur: 'tablo' as const, satirlar });

describe('5099 SmartES kapatma: kurallar', () => {
  const kayit = { smartesId: 5, pasif: false, bitti: false, erpId: '7', uretilen: 0 };
  const engel = (ek: object = {}, h: object = {}) => silmeEngeli({ kayitlar: [{ ...kayit, ...ek }], smartesId: null, isEmriId: 7, elle: false, hareket: false, pencere: true, baskasinda: false, silmeAtilmis: false, ...h });
  test('silme yalnız CORE\'un açtığı, tek, üretimsiz ve ömrü okunabilen kayıtta açıktır', () => {
    assert.equal(engel(), null);
    const durumlar: [object, object, RegExp][] = [
      [{}, { elle: true }, /CORE silmez/], [{}, { kayitlar: null }, /okunamadı/], [{}, { kayitlar: [] }, /bulunamadı/], [{}, { kayitlar: [kayit, kayit] }, /birden çok/], [{}, { smartesId: 6 }, /değişmiş/],
      [{ erpId: '8' }, {}, /ERP/], [{ erpId: null }, {}, /ERP/], [{ uretilen: null }, {}, /okunamadı/], [{ uretilen: 1 }, {}, /üretim kaydı/], [{}, { hareket: true }, /çalışma/], [{}, { pencere: false }, /60 günden/], [{}, { baskasinda: true }, /başka bir adıma/],
      [{}, { baskasinda: true, silmeAtilmis: true, kayitlar: [] }, /başka bir adıma/], [{ uretilen: 1 }, { silmeAtilmis: true }, /üretim kaydı/],
    ];
    for (const [ek, h, neden] of durumlar) assert.match(engel(ek, h) ?? '', neden);
    assert.equal(engel({}, { silmeAtilmis: true, kayitlar: [] }), null, 'çağrısı atılmış ve artık olmayan kayıt silinmiştir');
  });
  test('pencereler ilk andan bir gün önce başlar, boşluksuz 24 saatliktir; ilk an bilinmiyor, gelecekte ya da çok eskiyse yoktur', () => {
    const simdi = new Date('2026-11-10T08:00:00Z');
    const once = (gun: number) => new Date(simdi.getTime() - gun * GUN);
    const l = silmePencereleri(once(1.5), simdi)!;
    assert.deepEqual([l.length, l[0]!.bas, l.at(-1)!.son], [3, once(2.5), simdi]);
    for (const [n, p] of l.entries()) if (n > 0) assert.deepEqual(p.bas, l[n - 1]!.son);
    assert.deepEqual([silmePencereleri(null, simdi), silmePencereleri(once(-2), simdi), silmePencereleri(once(60), simdi)], [null, null, null]);
    assert.equal(silmePencereleri(once(59), simdi)?.length, 60);
  });
});

describe('5099 SmartES\'te pasife alma ve silme (gerçek PostgreSQL, sahte SmartES)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  let [yonetici, okuyucu, planci] = ['', '', ''];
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
  const an = (fark: number) => smartesTarihi(new Date(simdi + fark));
  const kayit = (k: Kurulum, id: number, ok: number, once = SAAT / 2, kisi = 'ORN-KAP-OP') =>
    ({ WORKORDER_STATUS_ID: String(id), WORKORDER_NO: k.no, OPERATION_CODE: 'OREFR10', MACHINE_CODE: k.makineKodu, OK: String(ok), START_DATETIME: an(-once), ...acanAlanlari(kisi) });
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
  const esleNo = (k: Kurulum, id: number, no: string) => o().vt.tx((db) => esle(db, yoneticiId, { isEmriId: k.adimId, smartesId: id, no }, ortamKur().istemci, () => new Date(simdi)));
  const kopar = (k: Kurulum, no = k.no) => o().vt.tx((db) => bagiKopar(db, yoneticiId, { isEmriId: k.adimId, no, gerekce: 'ORN yanlış kayıt' }, () => new Date(simdi)));
  const rozet = async (k: Kurulum): Promise<SmartesEmirDurumlariCevabi['emirler'][number]> => (await o().vt.tx((db) => emirDurumlari(db, [k.emirId], ortamKur().istemci))).emirler[0]!;
  const hal = async (k: Kurulum) => (await o().vt.tx((db) => gonderimOnizle(db, k.emirId, ortamKur().istemci, new Date(simdi)))).adimlar[0]!;
  const yazmalar = () => sahte.cagrilar.filter((c) => /Create|Update|Insert|Delete|Close|Set/i.test(c.metot));
  before(async () => {
    ortam = await testVeritabaniKur('smartes_kapatma');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'ek-yonetici', parola: PAROLA }));
    operatorId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN operatör', kullaniciAdi: 'ek-operator', parola: PAROLA }));
    const okuyucuId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN okuyucu', kullaniciAdi: 'ek-okuyucu', parola: PAROLA }));
    const rol = (await kimlik("INSERT INTO rol (kod, ad) VALUES ('ek_okuyucu', 'ORN') RETURNING id")).id;
    await ortam.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.uretim-emirleri')", [rol]);
    await ortam.sahip.sorgu('UPDATE kisi_rolu SET rol_id = $2 WHERE kisi_id = $1', [okuyucuId, rol]);
    const planciId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN plancı', kullaniciAdi: 'ek-planci', parola: PAROLA }));
    const planciRolu = (await kimlik("INSERT INTO rol (kod, ad) VALUES ('ek_planci', 'ORN plancı') RETURNING id")).id;
    await ortam.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.uretim-emirleri'), ($1, 'uretim-emirleri.emir-ac')", [planciRolu]);
    await ortam.sahip.sorgu('UPDATE kisi_rolu SET rol_id = $2 WHERE kisi_id = $1', [planciId, planciRolu]);
    [yonetici, okuyucu, planci] = [await giris('ek-yonetici'), await giris('ek-okuyucu'), await giris('ek-planci')];
    projeId = (await kimlik("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORNEK.1', 'ORN proje', $1) RETURNING id", [yoneticiId])).id;
    merkezId = (await tamam<{ id: number }>('POST', '/is-merkezleri', { kod: 'ORNEK', ad: 'ORN merkez' })).id;
    tipId = (await kimlik("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('OREFR', 'ORN frezeleme', 'TAL') RETURNING id")).id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORE-', 0) ON CONFLICT (onek) DO NOTHING");
    await ayar('smartes.baglanti', true);
    await ayar('smartes.sayim-aktarimi', true);
    await ortam.vt.sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
    await tamam('POST', '/smartes/eslemeler/ata', { tur: 'kullanici', tmiId: operatorId, smartesKod: 'ORN-KAP-OP', surum: null });
    acanAlanlari('ORN-KAP-OP');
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
    sahte.wsdlMetotlari!.push('WorkOrdersDelete');
    sahte.wsdlParametreleri['WorkOrdersDelete'] = ['ID'];
    sahte.isleyiciler.set('WorkOrdersDelete', (p) => { isler = isler.filter((x) => String(x.id) !== p['ID']); return { tur: 'skaler', etkilenen: 1 }; });
    sahte.isleyiciler.set('OperationList', () => tablo([{ CODE: 'OREFR10', NAME: 'ORN' }]));
    sahte.isleyiciler.set('WorkOrdersStatusList', (p) => tablo(kayitlar.filter((x) => (x['END_DATETIME'] === undefined || x.START_DATETIME >= p['StartDatetime']!.slice(0, 19)) && x.START_DATETIME < p['EndDatetime']!.slice(0, 19))));
    simdi += 2 * SAAT;
  });
  afterEach(async () => {
    await sahte.kapat();
    await ayar('smartes.baglanti', true);
    await ayar('smartes.gonderim-kipi', 'elle');
  });
  const tur = () => kapatmaTuru(o().vt, ortamKur());
  const gonderTuru = () => gonderimTuru(o().vt, ortamKur());
  const gonder = (k: Kurulum) => o().vt.tx((db) => gonderimIste(db, yoneticiId, [k.adimId], ortamKur().istemci, new Date(simdi)));
  const kapat = (islem: 'pasif' | 'sil', ...l: Kurulum[]) =>
    o().vt.tx((db) => kapatmaIste(db, yoneticiId, { islem, adimlar: l.map((k) => ({ isEmriId: k.adimId, no: k.no })), gerekce: islem === 'sil' ? 'ORN yanlış gönderildi' : null }, ortamKur().istemci));
  const onizle = async (k: Kurulum) => (await kapatmaOnizle(o().vt, k.emirId, ortamKur().istemci, new Date(simdi))).adimlar[0]!;
  const sonuc = async (k: Kurulum) => { const [x] = (await o().vt.tx((db) => kapatmaDurumu(db, k.emirId))).adimlar; return [x?.islem, x?.durum, x?.ileti]; };
  const olaylar = (k: Kurulum) => o().sahip.sorgu<{ tur: string; gerekce: string | null; kisi_id: number }>('SELECT tur, gerekce, kisi_id FROM smartes_bag_olayi WHERE is_emri_id = $1 ORDER BY id', [k.adimId]);
  const say = (metot: string) => sahte.cagrilar.filter((c) => c.metot === metot).length;
  const kayitli = (k: Kurulum): IsEmri | undefined => isler.find((x) => x.no === k.no);
  const acilis = async (k: Kurulum, gun: number) => {
    const an2 = new Date(simdi - gun * GUN);
    await o().sahip.sorgu('UPDATE smartes_giden SET olusma = $2 WHERE is_emri_id = $1', [k.adimId, an2]);
    await o().sahip.sorgu('UPDATE uretim_emri SET acilma = $2 WHERE id = $1', [k.emirId, an2]);
  };
  // CORE'un gönderdiği iş, iki gün önce açılmış.
  async function gonderilmis(): Promise<Kurulum> {
    const k = await kur();
    await gonder(k);
    assert.equal((await gonderTuru() as { gonderilen: number }).gonderilen, 1);
    const g = { ...k, no: isler.find((x) => x.erp === String(k.adimId))!.no };
    await acilis(g, 2);
    sahte.cagrilar.length = 0;
    return g;
  }

  test('T13: pasife alma SmartES\'in o anki değerleriyle gider, okunup doğrulanır; Gönder aynı kaydı açar', async () => {
    const k = await gonderilmis();
    Object.assign(kayitli(k)!, { op: 'ORNTRN20', stok: 'ORN-DEGISEN', adet: 73, uretilen: 24 });
    const p = await onizle(k);
    assert.deepEqual([p.smartesNo, p.uretilen, p.pasifEngeli, p.silmeEngeli, p.kopuk], [k.no, 24, null, 'üretim kaydı var', false]);
    await kapat('pasif', k);
    assert.deepEqual((await rozet(k)).adimlar.map((a) => [a.durum, a.neden]), [['sirada', 'SmartES\'te pasife alınıyor']]);
    assert.deepEqual([(await hal(k)).hal, (await hal(k)).neden], ['gitmez', 'SmartES\'te pasife alınıyor']);
    await assert.rejects(gonder(k), /pasife alınıyor/);
    await assert.rejects(kapat('pasif', k), /sırada/);
    await assert.rejects(kopar(k), /pasife alınıyor/);
    assert.deepEqual(yazmalar(), [], 'istek SmartES\'e yazmaz');
    assert.deepEqual(await tur(), { tur: 'islendi', gonderilen: 0, kapanan: 1, hatali: 0 });
    const [y] = yazmalar();
    assert.deepEqual(['WorkOrdersNo', 'OperationCode', 'StockNo', 'Quantity', 'WorkstationCode', 'IsPassive', 'IsDone'].map((a) => y!.parametreler[a]), [k.no, 'ORNTRN20', 'ORN-DEGISEN', '73', 'ORNS', 'true', 'false']);
    assert.deepEqual([yazmalar().length, kayitli(k)!.pasif, await sonuc(k), (await rozet(k)).toplam.durum, (await hal(k)).hal], [1, true, ['pasif', 'tamam', null], 'pasif', 'pasif']);
    assert.deepEqual(await olaylar(k), [{ tur: 'pasif', gerekce: null, kisi_id: yoneticiId }]);
    assert.equal((await onizle(k)).pasifEngeli, 'SmartES\'te zaten pasif');
    simdi += DK;
    await gonder(k);
    await gonderTuru();
    assert.deepEqual([kayitli(k)!.pasif, isler.length, (await rozet(k)).toplam.durum], [false, 1, 'gonderildi']);
  });

  test('T13: SmartES başarılı der ama iş açık kalırsa, reddederse ya da bağlantı düşerse pasif yazılmaz; yeniden denenir', async () => {
    const k = await gonderilmis();
    const durumlar: [() => ReturnType<NonNullable<ReturnType<typeof sahte.isleyiciler.get>>>, RegExp][] = [
      [() => ({ tur: 'skaler', etkilenen: 1 }), /açık kaldı/], [() => ({ tur: 'skaler', etkilenen: 0, hata: 'ORN ret' }), /ORN ret/], [() => ({ tur: 'http', durum: 500, govde: 'x' }), /500/],
    ];
    const asil = sahte.isleyiciler.get('WorkOrdersCreateUpdate')!;
    for (const [cevap, neden] of durumlar) {
      sahte.isleyiciler.set('WorkOrdersCreateUpdate', cevap);
      await kapat('pasif', k);
      assert.deepEqual(await tur(), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 1 });
      const [, durum, ileti] = await sonuc(k);
      assert.equal(durum, 'hata');
      assert.match(ileti ?? '', neden);
      assert.deepEqual([(await rozet(k)).toplam.durum, (await olaylar(k)).length], ['gonderildi', 0]);
    }
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', asil);
    await kapat('pasif', k);
    await tur();
    assert.equal((await rozet(k)).toplam.durum, 'pasif');
  });

  test('R7: pasife alınan ve silinen adım otomatik kipte kendiliğinden gitmez; Gönder ile gider', async () => {
    const [p, s] = [await gonderilmis(), await gonderilmis()];
    await kapat('pasif', p);
    await kapat('sil', s);
    await tur();
    await ayar('smartes.gonderim-kipi', 'otomatik');
    sahte.cagrilar.length = 0;
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 120 WHERE id = ANY($1)', [[p.emirId, s.emirId]]);
    simdi += 6 * DK;
    await gonderTuru();
    await bagGuncellemeTuru(o().vt, ortamKur());
    assert.deepEqual(yazmalar().filter((c) => [p.no, s.no].includes(c.parametreler['WorkOrdersNo'] ?? '')), []);
    assert.deepEqual([(await rozet(p)).toplam.durum, (await rozet(s)).toplam.durum], ['pasif', 'gonderilmedi']);
    await gonder(p);
    await gonder(s);
    await gonderTuru();
    assert.deepEqual([kayitli(p)?.pasif, kayitli(s)?.pasif], [false, false]);
    // Yeniden gönderilince otomatik kip sürer.
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 130 WHERE id = $1', [p.emirId]);
    simdi += 6 * DK;
    await gonderTuru();
    assert.equal(kayitli(p)!.adet, 130);
  });

  test('sil: üretimsiz iş önce pasife alınır, sonra kimliğiyle bir kez silinir; Gönder yeni kayıt açar', async () => {
    const k = await gonderilmis();
    const id = kayitli(k)!.id;
    assert.equal((await onizle(k)).silmeEngeli, null);
    await kapat('sil', k);
    assert.equal((await rozet(k)).adimlar[0]!.neden, 'SmartES\'ten siliniyor');
    assert.deepEqual(await tur(), { tur: 'islendi', gonderilen: 0, kapanan: 1, hatali: 0 });
    assert.deepEqual(yazmalar().map((c) => [c.metot, c.parametreler['ID'] ?? c.parametreler['IsPassive']]), [['WorkOrdersCreateUpdate', 'true'], ['WorkOrdersDelete', String(id)]]);
    assert.deepEqual([kayitli(k), await sonuc(k), (await rozet(k)).toplam.durum], [undefined, ['sil', 'tamam', null], 'gonderilmedi']);
    assert.deepEqual((await olaylar(k)).map((x) => [x.tur, x.gerekce]), [['pasif', 'ORN yanlış gönderildi'], ['silindi', 'ORN yanlış gönderildi']]);
    assert.equal((await kapatmaOnizle(o().vt, k.emirId, ortamKur().istemci, new Date(simdi))).adimlar.length, 0);
    await gonder(k);
    await gonderTuru();
    assert.deepEqual([kayitli(k)?.erp, kayitli(k)?.pasif, (await rozet(k)).toplam.durum], [String(k.adimId), false, 'gonderildi']);
  });

  test('sil: her engelde silme çağrısı atılmaz ve iş açık kalır', async () => {
    const engeller: [string, (k: Kurulum) => unknown, RegExp][] = [
      ['üretim', (k) => { kayitli(k)!.uretilen = 1; }, /üretim kaydı/],
      ['yalnız hatalı üretim', (k) => { sahte.isleyiciler.set('WorkordersList', (p) => ({ sutunlar: SUTUNLAR, ...tablo(isler.map((x) => satirlastir({ ...x, uretilen: x.no === k.no && p['IncludeRejectInProducedQuantity'] === 'true' ? 2 : 0 }))) })); }, /üretim kaydı/],
      ['ERP no farkı', (k) => { kayitli(k)!.erp = '999999'; }, /ERP/],
      ['aynı numaralı ikinci kayıt', (k) => { kaydet(k, 7001); }, /birden çok/],
      ['adedi 0 olan hazırlık', (k) => { kayitlar = [{ ...kayit(k, 7101, 0), END_DATETIME: an(-60_000) }]; }, /çalışma/],
      ['açılış gününden kalma çalışma', (k) => { kayitlar = [{ ...kayit(k, 7102, 0, 2 * GUN - SAAT), END_DATETIME: an(-2 * GUN + 2 * SAAT) }]; }, /çalışma/],
      ['CORE\'un okuduğu duruş', (k) => o().sahip.sorgu("INSERT INTO smartes_durus (smartes_id, is_emri_no, ham, ilk_okuma, son_okuma) VALUES (7103, $1, '{}', now(), now())", [k.no]), /çalışma/],
      ['60 günden eski', (k) => acilis(k, 61), /60 günden/],
      ['iş listesi düşer', () => { sahte.isleyiciler.set('WorkordersList', () => ({ tur: 'fault', ileti: 'ORN liste' })); }, /ORN liste/],
      ['bir pencere düşer', () => { let n = 0; sahte.isleyiciler.set('WorkOrdersStatusList', () => (++n === 2 ? { tur: 'fault', ileti: 'ORN pencere' } : tablo([]))); }, /ORN pencere/],
      ['serviste metot yok', () => { sahte.wsdlMetotlari!.pop(); delete sahte.wsdlParametreleri['WorkOrdersDelete']; }, /metodu/],
    ];
    const asil = new Map(sahte.isleyiciler);
    for (const [ad, boz, neden] of engeller) {
      for (const [m, i] of asil) sahte.isleyiciler.set(m, i);
      [kayitlar, isler] = [[], []];
      const k = await gonderilmis();
      await kapat('sil', k);
      await boz(k);
      assert.equal((await tur() as { hatali: number }).hatali, 1, ad);
      const [, durum, ileti] = await sonuc(k);
      assert.equal(durum, 'hata', ad);
      assert.match(ileti ?? '', neden, ad);
      assert.deepEqual([yazmalar(), kayitli(k)!.pasif, (await rozet(k)).toplam.durum], [[], false, 'gonderildi'], ad);
    }
  });

  test('R6: pasife alma ile ikinci okuma arasında üretim ya da çalışma başlarsa silinmez, pasif kalır ve yazar', async () => {
    for (const basla of [(k: Kurulum) => { kayitli(k)!.uretilen = 1; }, (k: Kurulum) => { kayitlar = [kayit(k, 7201, 0, 0)]; }]) {
      [kayitlar, isler] = [[], []];
      const k = await gonderilmis();
      await kapat('sil', k);
      let pasifSonrasi = false;
      sahte.cagriOncesi = async (c: SahteCagri) => {
        if (pasifSonrasi) basla(k);
        if (c.metot === 'WorkOrdersCreateUpdate') { pasifSonrasi = true; simdi += DK; }
      };
      await tur();
      sahte.cagriOncesi = null;
      const [, durum, ileti] = await sonuc(k);
      assert.deepEqual([say('WorkOrdersDelete'), kayitli(k)!.pasif, durum, (await rozet(k)).toplam.durum], [0, true, 'hata', 'pasif']);
      assert.match(ileti ?? '', /pasif kaldı/);
    }
  });

  test('R6: silme cevapsız kalır ya da sunucu arada kapanırsa ikinci çağrı yapılmaz, önce liste okunur', async () => {
    const [silinen, kalan] = [await gonderilmis(), await gonderilmis()];
    let izVar = false;
    sahte.isleyiciler.set('WorkOrdersDelete', (p) => { if (String(kayitli(silinen)?.id) === p['ID']) isler = isler.filter((x) => String(x.id) !== p['ID']); return { tur: 'kopar' }; });
    sahte.cagriOncesi = async (c) => { if (c.metot === 'WorkOrdersDelete') izVar = (await kimlik<{ n: number }>('SELECT count(*)::int AS n FROM smartes_istek WHERE basladi IS NOT NULL AND durum = \'bekliyor\'')).n === 1; };
    await kapat('sil', silinen);
    await tur();
    assert.deepEqual([say('WorkOrdersDelete'), izVar, (await sonuc(silinen))[1], (await rozet(silinen)).toplam.durum], [1, true, 'tamam', 'gonderilmedi']);
    // Silme cevapsız, ardından liste de okunamıyor: istek açık kalır.
    const liste = sahte.isleyiciler.get('WorkordersList')!;
    sahte.isleyiciler.set('WorkOrdersDelete', () => { sahte.isleyiciler.set('WorkordersList', () => ({ tur: 'http', durum: 500, govde: 'x' })); return { tur: 'kopar' }; });
    await kapat('sil', kalan);
    await tur();
    assert.deepEqual([say('WorkOrdersDelete'), (await sonuc(kalan))[1], (await rozet(kalan)).adimlar[0]!.neden], [2, 'bekliyor', 'SmartES\'ten siliniyor']);
    sahte.isleyiciler.set('WorkordersList', liste);
    await tur();
    const [, durum, ileti] = await sonuc(kalan);
    assert.deepEqual([say('WorkOrdersDelete'), durum, ileti, (await rozet(kalan)).toplam.durum], [2, 'hata', 'SmartES silmedi; SmartES\'te pasif kaldı', 'pasif']);
  });

  test('elle eşlenen iş silinmez; pasife alınır ve Gönder aynı kaydı açar, SmartES\'te bitirilmişi açmaz', async () => {
    const k = await kur();
    const x = kaydet(k, 7301);
    await esle_(k, 7301);
    assert.match((await onizle(k)).silmeEngeli ?? '', /CORE silmez/);
    await assert.rejects(kapat('sil', k), /CORE silmez/);
    await kapat('pasif', k);
    await tur();
    assert.deepEqual([x.pasif, (await rozet(k)).toplam.durum], [true, 'pasif']);
    simdi += DK;
    await gonder(k);
    await gonderTuru();
    await bagGuncellemeTuru(o().vt, ortamKur());
    assert.deepEqual([x.pasif, isler.length, (await rozet(k)).toplam.durum], [false, 1, 'gonderildi']);
    await kapat('pasif', k);
    await tur();
    x.bitti = true;
    await gonder(k);
    await gonderTuru();
    await bagGuncellemeTuru(o().vt, ortamKur());
    assert.deepEqual([x.bitti, (await rozet(k)).adimlar[0]!.durum], [true, 'durdu']);
  });

  test('T12: bağı koparılmış iş de pasife alınır ve silinir; pasife alma bağı geri getirmez', async () => {
    const k = await gonderilmis();
    kaydet(k, 7401, { no: 'ORN-YANLIS' });
    await kopar(k);
    assert.deepEqual([(await rozet(k)).toplam.durum, (await onizle(k)).kopuk, (await onizle(k)).silmeEngeli], ['kopuk', true, null]);
    await kapat('pasif', k);
    await tur();
    assert.deepEqual([kayitli(k)!.pasif, (await rozet(k)).toplam.durum, (await onizle(k)).pasifEngeli], [true, 'kopuk', 'SmartES\'te zaten pasif']);
    await kapat('sil', k);
    await tur();
    assert.deepEqual([kayitli(k), isler.length, (await rozet(k)).toplam.durum, (await sonuc(k))[1]], [undefined, 1, 'gonderilmedi', 'tamam']);
  });

  test('bağı koparılıp başka adıma eşlenen kayda eski adım dokunamaz: pencere engeli yazar, istek reddedilir', async () => {
    const [a, b] = [await gonderilmis(), await kur()];
    await kopar(a);
    await esleNo(b, kayitli(a)!.id, a.no);
    const engeli = await onizle(a);
    assert.deepEqual([engeli.pasifEngeli, engeli.silmeEngeli], [BASKASINDA, BASKASINDA]);
    for (const islem of ['pasif', 'sil'] as const) await assert.rejects(kapat(islem, a), /başka bir adıma bağlı/);
    await tur();
    assert.deepEqual([kayitli(a)!.pasif, (await rozet(b)).toplam.durum], [false, 'gonderildi']);
  });
  test('kapatma beklerken kayıt başka adıma eşlenemez; tur okurken bağlanırsa pasife alınmaz ve silinmez', async () => {
    for (const islem of ['pasif', 'sil'] as const) {
      const [a, b] = [await gonderilmis(), await kur()];
      const id = kayitli(a)!.id;
      await kopar(a);
      await kapat(islem, a);
      await assert.rejects(esleNo(b, id, a.no), /sonucunu bekleyin/);
      // Eşleme kapısı aşılmış olsa da (eski sürüm, elle yazım) tur yazmadan önce yeniden bakar.
      await o().sahip.sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, ozet, durum, son_deneme) VALUES ($1, $2, 'x', 'gonderildi', $3)", [b.adimId, a.no, new Date(simdi)]);
      sahte.cagrilar.length = 0;
      await tur();
      assert.deepEqual([kayitli(a)?.pasif, say('WorkOrdersDelete'), say('WorkOrdersCreateUpdate'), (await sonuc(a))[1], (await sonuc(a))[2]], [false, 0, 0, 'hata', BASKASINDA]);
      await o().sahip.sorgu('DELETE FROM smartes_giden WHERE is_emri_id = $1', [b.adimId]);
    }
  });
  test('sil: pasife alındıktan sonra başka adıma bağlanan kayıt silinmez', async () => {
    const [a, b] = [await gonderilmis(), await kur()];
    await kapat('sil', a);
    sahte.cagriOncesi = async (c) => {
      if (c.metot !== 'WorkOrdersCreateUpdate') return;
      await o().sahip.sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, ozet, durum, son_deneme) VALUES ($1, $2, 'x', 'gonderildi', $3)", [b.adimId, a.no, new Date(simdi)]);
    };
    await tur();
    assert.deepEqual([say('WorkOrdersDelete'), (await sonuc(a))[1], (await sonuc(a))[2]], [0, 'hata', `${BASKASINDA}; SmartES'te pasif kaldı`]);
    await o().sahip.sorgu('DELETE FROM smartes_giden WHERE is_emri_id = $1', [b.adimId]);
  });
  test('sil: SmartES cevapsız kalan silmeyi sonradan işlerse yeniden istenince silindi sayılır ve Gönder yeni kayıt açar', async () => {
    const k = await gonderilmis();
    sahte.isleyiciler.set('WorkOrdersDelete', () => ({ tur: 'kopar' }));
    await kapat('sil', k);
    await tur();
    assert.equal((await sonuc(k))[1], 'hata');
    isler = isler.filter((x) => x.no !== k.no);
    simdi += DK;
    assert.equal((await onizle(k)).silmeEngeli, null);
    await kapat('sil', k);
    await tur();
    assert.deepEqual([say('WorkOrdersDelete'), (await sonuc(k))[1], (await rozet(k)).toplam.durum], [1, 'tamam', 'gonderilmedi']);
    await gonder(k);
    await gonderTuru();
    assert.deepEqual([kayitli(k)?.pasif, (await rozet(k)).toplam.durum], [false, 'gonderildi']);
  });
  test('istek beklerken bağ değişirse kapatılmaz; tur sınırı aşılınca kalan sonraki turda biter', async () => {
    const k = await gonderilmis();
    await kapat('pasif', k);
    await o().sahip.sorgu("UPDATE smartes_giden SET smartes_is_emri_no = 'ORN-BASKA' WHERE is_emri_id = $1", [k.adimId]);
    await tur();
    assert.deepEqual([yazmalar(), await sonuc(k)], [[], ['pasif', 'hata', 'Adımın SmartES bağı değişti']]);
    const l: Kurulum[] = [];
    for (let i = 0; i <= KAPATMA_TUR_SINIRI; i++) l.push(await gonderilmis());
    await kapat('pasif', ...l);
    assert.deepEqual(await tur(), { tur: 'islendi', gonderilen: 0, kapanan: KAPATMA_TUR_SINIRI, hatali: 0, devam: true });
    assert.deepEqual(await tur(), { tur: 'islendi', gonderilen: 0, kapanan: 1, hatali: 0 });
  });

  test('N2: silinip aynı OP ile yeniden eklenen adımda eskisinin kapanışı yeni işi pasif yapmaz, izi sayımı bölmez', async () => {
    // Silinmiş adım: kimliği yeni adımınkinden küçüktür ve CORE'da yoktur.
    const silinmis = (await kimlik("SELECT nextval(pg_get_serial_sequence('uretim_emirleri_is_emri', 'id'))::int AS id")).id;
    const yeni = await gonderilmis();
    await o().sahip.sorgu('INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, ozet, durum, son_deneme) SELECT $2, smartes_is_emri_no, ozet, durum, son_deneme FROM smartes_giden WHERE is_emri_id = $1', [yeni.adimId, silinmis]);
    const giden = async () => (await o().sahip.sorgu<{ id: number }>('SELECT is_emri_id AS id FROM smartes_giden WHERE smartes_is_emri_no = $1', [yeni.no])).map((x) => x.id);
    await gonderTuru();
    assert.deepEqual([kayitli(yeni)!.pasif, yazmalar(), await giden()], [false, [], [yeni.adimId]]);
    // Yerine yenisi gitmemişse silinen adımın işi kapanır.
    await o().sahip.sorgu('UPDATE smartes_giden SET is_emri_id = $2 WHERE is_emri_id = $1', [yeni.adimId, silinmis]);
    await gonderTuru();
    assert.equal(kayitli(yeni)!.pasif, true);
  });

  test('sil: numarası okunamayan liste ya da çalışma satırı silmeyi durdurur; eski çalışma, bağ kopup yeniden gidince de aranır', async () => {
    const durumlar: [string, (k: Kurulum) => unknown, RegExp][] = [
      ['listede kimliksiz satır', (k) => { sahte.isleyiciler.set('WorkordersList', (p) => ({ sutunlar: SUTUNLAR, ...tablo([...isler.filter((x) => x.no.includes(p['WorkOrderNo'] ?? '')).map(satirlastir), { ...satirlastir(kayitli(k)!), ID: '' }]) })); }, /okunamadı/],
      ['numarasız çalışma', (k) => { kayitlar = [{ ...kayit(k, 7501, 0), WORKORDER_NO: '' }]; }, /çalışma/],
      ['bağ kopup yeniden gitti, çalışma eski', async (k) => {
        await o().sahip.sorgu("INSERT INTO smartes_bag_olayi (is_emri_id, tur, smartes_is_emri_no, gerekce, kisi_id, zaman) VALUES ($1, 'koparildi', $2, 'ORN', $3, $4)", [k.adimId, k.no, yoneticiId, new Date(simdi - 5 * GUN)]);
        await o().sahip.sorgu('UPDATE uretim_emri SET acilma = $2 WHERE id = $1', [k.emirId, new Date(simdi - 10 * GUN)]);
        kayitlar = [{ ...kayit(k, 7502, 0, 8 * GUN), END_DATETIME: an(-8 * GUN + SAAT) }];
      }, /çalışma/],
    ];
    const asil = new Map(sahte.isleyiciler);
    for (const [ad, boz, neden] of durumlar) {
      for (const [m, i] of asil) sahte.isleyiciler.set(m, i);
      [kayitlar, isler] = [[], []];
      const k = await gonderilmis();
      await kapat('sil', k);
      await boz(k);
      await tur();
      const [, durum, ileti] = await sonuc(k);
      assert.deepEqual([durum, say('WorkOrdersDelete')], ['hata', 0], ad);
      assert.match(ileti ?? '', neden, ad);
    }
  });
  test('kapatma sırasındayken adım eşlenmez; koparılıp pasife alınan kayıt, adım başka kayda eşlenince ERP numarasıyla geri bağlanmaz', async () => {
    const k = await gonderilmis();
    // Sahte servisin 90000'den başlayan kimliği önceki testlerin silinen kaydıyla çakışır; gerçek SmartES kimliği yinelemez.
    const id = kayitli(k)!.id = 7600;
    const ayna = async () => { simdi += 6 * DK; await aynaTuru(o().vt, ortamKur()); };
    await ayar('smartes.is-emri-senkronu', true);
    await ayna();
    await kopar(k);
    kaydet(k, 7601, { no: 'ORN-DIGER' });
    await kapat('pasif', k);
    await assert.rejects(esle_({ ...k, no: 'ORN-DIGER' }, 7601), /pasife alınıyor/);
    await tur();
    simdi += DK;
    await esle_({ ...k, no: 'ORN-DIGER' }, 7601);
    await ayna();
    assert.equal((await kimlik<{ e: number | null }>('SELECT is_emri_id AS e FROM smartes_is_emri WHERE smartes_id = $1', [id])).e, null);
    await ayar('smartes.is-emri-senkronu', false);
  });
  test('pasif ve silinen iş aynaya hemen yazılır (ayna turu beklenmez)', async () => {
    const k = await gonderilmis();
    const id = kayitli(k)!.id = 7611;
    await ayar('smartes.is-emri-senkronu', true);
    simdi += 6 * DK;
    await aynaTuru(o().vt, ortamKur());
    const ayna = () => kimlik<{ pasif: boolean; silindi: boolean }>('SELECT pasif, silindi FROM smartes_is_emri WHERE smartes_id = $1', [id]);
    assert.deepEqual(await ayna(), { pasif: false, silindi: false });
    await kapat('pasif', k);
    await tur();
    assert.deepEqual(await ayna(), { pasif: true, silindi: false });
    await kapat('sil', k);
    await tur();
    assert.deepEqual(await ayna(), { pasif: true, silindi: true });
    await ayar('smartes.is-emri-senkronu', false);
  });
  test('gönderim isteğini kapatan işlem bekleyen kapatmaya dokunmaz', async () => {
    const k = await gonderilmis();
    await kapat('pasif', k);
    await o().vt.tx((db) => istekKapat(db, [k.adimId], { durum: 'dustu', ileti: 'ORN' }, new Date(simdi)));
    assert.equal((await sonuc(k))[1], 'bekliyor');
    await tur();
    assert.equal((await sonuc(k))[1], 'tamam');
  });
  test('sil: pasife alındıktan sonra aynı numarada başka kimlikli kayıt çıkarsa silinmez', async () => {
    const k = await gonderilmis();
    await kapat('sil', k);
    let pasifOkuma = 0;
    sahte.cagriOncesi = async (c) => {
      // İlki pasif olduğunu doğrulayan okumadır; kayıt ikinci denetim okumasından önce değişir.
      if (c.metot === 'WorkordersList' && kayitli(k)?.pasif === true && ++pasifOkuma === 2) kayitli(k)!.id = 7621;
    };
    await tur();
    assert.deepEqual([say('WorkOrdersDelete'), await sonuc(k)], [0, ['sil', 'hata', "SmartES'teki kayıt değişmiş; SmartES'te pasif kaldı"]]);
  });
  test('SmartES\'ten alınmış emrin işi ve eski biçim kayıt buradan kapatılmaz', async () => {
    const [alinan, eski] = [await gonderilmis(), await gonderilmis()];
    await o().sahip.sorgu('UPDATE smartes_giden SET ozet = $2 WHERE is_emri_id = $1', [eski.adimId, JSON.stringify([['WorkOrderNo', eski.no]])]);
    // Alım turunun açtığı emir gibi görünsün; kaynağı yalnız senkron yazabildiği için tetik bu yazımda kapalıdır.
    await o().sahip.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE uretim_emri SET smartes_no = $2, acilis_kaynagi = 'smartes' WHERE id = $1", [alinan.emirId, alinan.no]);
    await o().sahip.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    for (const islem of ['pasif', 'sil'] as const) {
      await assert.rejects(kapat(islem, alinan), /SmartES'ten alınan/);
      await assert.rejects(kapat(islem, eski), /eşleşmedi/);
    }
  });
  test('uçlar: pasif emir-ac, sil ayarlar.yaz ister; gerekçesiz silme 400; işlem denetim kaydına yazılır', async () => {
    const k = await gonderilmis();
    const adimlar = [{ isEmriId: k.adimId, no: k.no }];
    for (const [y, yol, g] of [['GET', `/smartes/kapatma/${String(k.emirId)}`], ['GET', `/smartes/kapatma-durumu/${String(k.emirId)}`], ['POST', '/smartes/pasife-al', { adimlar }], ['POST', '/smartes/sil', { adimlar, gerekce: 'ORN' }]] as const) {
      assert.equal((await istek(y, yol, g, okuyucu)).statusCode, 403, yol);
    }
    assert.equal((await istek('POST', '/smartes/sil', { adimlar, gerekce: 'ORN' }, planci)).statusCode, 403, 'emri açabilen silemez');
    // Yetki geçer; sunucunun kendi istemcisi testte olmadığından bağlantı kapalı sayılır.
    assert.equal((await istek('POST', '/smartes/pasife-al', { adimlar }, planci)).statusCode, 409);
    assert.equal((await istek('POST', '/smartes/sil', { adimlar })).statusCode, 400);
    assert.equal((await istek('POST', '/smartes/sil', { adimlar, gerekce: '  ' })).statusCode, 400);
    assert.equal((await istek('POST', '/smartes/pasife-al', { adimlar: [...adimlar, ...adimlar] })).statusCode, 400);
    assert.equal((await istek('POST', '/smartes/sil', { adimlar, gerekce: 'ORN yanlış' })).statusCode, 409);
    const kapali = await tamam<{ okunamadi: string | null; adimlar: unknown[] }>('GET', `/smartes/kapatma/${String(k.emirId)}`);
    assert.deepEqual([kapali.okunamadi, kapali.adimlar.length], ['SmartES bağlantısı kapalı', 1]);
    await ayar('smartes.baglanti', false);
    await assert.rejects(kapat('pasif', k), /kapalı/);
    await ayar('smartes.baglanti', true);
    await assert.rejects(kapat('pasif', { ...k, no: 'ORN-ESKI' }), /sayfayı yenileyin/);
    await assert.rejects(kapat('pasif', await kur()), /işi yok/);
  });
});
