import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db, Veritabani } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { isiBirKezCalistir, modulIsleriniKesfet } from '#cekirdek/zamanlayici.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { KAYNAK_BOS } from '../istasyonlar/disari.ts';
import { emirBaslat, emirBitir, emirDevam, emirDuraklat, emirIptalEt, emirSayim, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { VARSAYILAN_AD_ALANI } from './ayar.ts';
import { eskiAcikIste } from './eski-acik/sorgular.ts';
import { smartesEmirDurumlariCevabi, type SmartesGidenIzlemeCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { ESLESMEMIS_ILETISI, GONDERIM_TUR_SINIRI, IS_EMRI_PROJE_METODU, KALITE_AMBAR_KAYNAKLARI, ONAY_ILETILERI, SURE_PARAMETRELERI, TANIM_LISTE_METOTLARI, TANIM_METOTLARI, yasakMetotMu } from './kurallar.ts';
import type { IsEmriDurumuKaydi } from './kurallar.ts';
import { aynayiBastanOku } from './yonetim.ts';
import { kapiDurumu, gonderimTetigiDinleyicisi, gonderimTetiginiSifirla, gonderimTiki, isler } from './isler.ts';
import { tanimKaynagi } from './tanim-kaynagi.ts';
import { smartesKoduYaz } from '../malzemeler/disari.ts';
import { ayarlarBaglari } from '../../kablolama/ayarlar.ts';
import { uretimEmirleriBaglari } from '../../kablolama/uretim-emirleri.ts';
import { smartesIstemcisiKur } from './istemci.ts';
import { sahteSmartesAc, SERVIS_IS_EMRI_ADLARI, SERVIS_NUMARA_ADLARI, SERVIS_OKUMA_ADLARI, tabloCevapMetni } from './sahte-smartes.ts';
import type { SahteCevap, SahteSmartes } from './sahte-smartes.ts';
const SURE_ADLARI_SERVIS = SURE_PARAMETRELERI;
const MEVCUT_SURE_SUTUNLARI = ['ESTIMATED_PREPARATION_TIME', 'ESTIMATED_RUN_TIME', 'ESTIMATED_RESET_TIME'];
import { adetOnayinaAl, aynaTuru, hesapTuru, hesaplar, emirDurumlari, numaraOnizlemesi, rotaSureCozucusuKaydet, ESLENMEMIS_DURUS, gidenIzleme, gonderimTuru, hareketleriAl, hareketleriYaz, hurdaOnayinaAl, kaliteAmbarTuru, okumaTuru, sayimGecerliligi, tanimTuru, yeniBekleyenBellegi, yeniOkumaBellegi } from './servis.ts';
import type { TurOrtami } from './servis.ts';

const PAROLA = 'dogru-parola-1';
const tablo = (satirlar: Record<string, string>[]): SahteCevap => ({ tur: 'tablo', satirlar });

describe('SmartES bağlantısı, sahte SmartES ile uçtan uca (kart #778, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  let yonetici = '';
  let okuyucu = '';
  let yetkisiz = '';
  let yoneticiId = 0;
  let denemeProjeId = 0;
  let sayac = 0;
  // SmartES'in OperationList cevabı: emirKur adımların kodlarını (tip kodu + adım no) buraya ekler.
  let opKodlari: string[] = [];
  let simdi = Date.parse('2026-10-12T08:00:00Z');

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const istek = (yontem: 'GET' | 'POST', yol: string, govde?: unknown, c = yonetici) =>
    app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: c }, ...(govde === undefined ? {} : { payload: govde as object }) });
  const yenidenGonder = (isEmirleri: number[], c = yonetici) => app.inject({
    method: 'POST', url: '/api/smartes/giden/yeniden-gonder', headers: { cookie: c, 'istek-kimligi': randomUUID() }, payload: { isEmirleri },
  });
  const turOrtami = (): TurOrtami => ({
    istemci: smartesIstemcisiKur({ adres: sahte.adres, adAlani: VARSAYILAN_AD_ALANI }, { bekle: async () => {}, istekSuresiMs: 5000, listeSuresiMs: 5000 }),
    saat: () => new Date(simdi),
    okumalar: yeniOkumaBellegi(),
    bekleyenler: yeniBekleyenBellegi(),
  });
  const baglanti = async (acik: boolean) => {
    const c = await istek('POST', '/ayarlar/smartes.baglanti/degistir', { deger: acik });
    assert.equal(c.statusCode, 200, c.body);
  };
  async function giris(kullaniciAdi: string): Promise<string> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function rolluKisi(kullaniciAdi: string, islemler: string[]): Promise<string> {
    const id = await vt().tx((db) => yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA }));
    const rol = kullaniciAdi.replace(/-/g, '_');
    await vt().sorgu('INSERT INTO rol (kod, ad) VALUES ($1, $1)', [rol]);
    for (const islem of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT id, $2 FROM rol WHERE kod = $1', [rol, islem]);
    await vt().sorgu('UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = $2) WHERE kisi_id = $1', [id, rol]);
    return giris(kullaniciAdi);
  }
  const merkezeBagliMi = (istasyonId: number) => ortam!.sahip.tek<{ is_merkezi_id: number }>('SELECT is_merkezi_id FROM istasyon WHERE id = $1', [istasyonId]);
  // `merkezDeki`: verilen istasyonla aynı iş merkezinde yeni istasyon açılır.
  async function istasyonAc(merkezDeki?: number): Promise<number> {
    const merkezId = merkezDeki === undefined
      ? (await istek('POST', '/is-merkezleri', { kod: `SM${(sayac += 1)}`, ad: 'SmartES merkezi' }).then((c) => (c.json() as { id: number }).id))
      : (await merkezeBagliMi(merkezDeki))!.is_merkezi_id;
    const ist = await istek('POST', '/istasyonlar', { kod: `SI${(sayac += 1)}`, ad: 'SmartES istasyonu', isMerkeziId: merkezId, tip: 'talasli' });
    assert.equal(ist.statusCode, 200, ist.body);
    return (ist.json() as { id: number }).id;
  }
  // Anahtar açık ve çok önce açılmış sayılır: testin sahte saatiyle gerçek saat karışmasın.
  const aktarimAc = async (acik = true) => {
    assert.equal((await istek('POST', '/ayarlar/smartes.sayim-aktarimi/degistir', { deger: acik })).statusCode, 200);
    if (acik) await vt().sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
  };
  const gonderimKipi = async (deger: 'elle' | 'otomatik') => {
    assert.equal((await istek('POST', '/ayarlar/smartes.gonderim-kipi/degistir', { deger })).statusCode, 200);
  };
  const hepsiSmartes = () => vt().sorgu("UPDATE istasyon SET sayim_kaynagi = 'smartes', sayim_kaynagi_gecerlilik = '2026-01-01'");
  const isEmriDurumu = (id: number) => vt().tek<{ saglam: number | null; red: number | null }>(
    'SELECT saglam, red FROM smartes_is_emri_durumu WHERE smartes_id = $1', [id]);
  const okumaSatiri = (kaynak: string) => vt().tek<{ son_bitis: Date | null; son_sonuc: string; son_hata: string | null; okunan: number | null; kimliksiz: number | null }>(
    'SELECT son_bitis, son_sonuc, son_hata, okunan, kimliksiz FROM smartes_okuma WHERE kaynak = $1', [kaynak]);

  before(async () => {
    ortam = await testVeritabaniKur('smartes');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme SmartES', kullaniciAdi: 'sm-yonetici', parola: PAROLA }));
    denemeProjeId = (await ortam!.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('SMARTES.1', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    yonetici = await giris('sm-yonetici');
    okuyucu = await rolluKisi('sm-okuyucu', ['sayfa.smartes']);
    yetkisiz = await rolluKisi('sm-yetkisiz', ['sayfa.malzemeler']);
    // 4277: bu dosya onay yolunu (Onayla kipi) sınar; doğrudan yazım dogrudan-sayim.test.ts'tedir. Onayla kipinde davranış değişmez.
    assert.equal((await istek('POST', '/ayarlar/smartes.sayim-yazimi/degistir', { deger: 'onayla' })).statusCode, 200);
    // 5099: bu dosya kendiliğinden gönderimi (Otomatik kipi) sınar; elle gönderim elle-gonderim.test.ts'tedir.
    await gonderimKipi('otomatik');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });
  beforeEach(async () => {
    sahte = await sahteSmartesAc();
    sahte.isleyiciler.set('OperationList', () => tablo(opKodlari.map((CODE) => ({ CODE, NAME: 'ORN' }))));
    simdi += 24 * 3_600_000;
    await baglanti(true);
  });
  afterEach(async () => { await sahte.kapat(); });

  test('SME-16: bağlantı kapalıyken ya da adres yokken hiçbir istek atılmaz, hiçbir şey yazılmaz', async () => {
    await baglanti(false);
    assert.deepEqual(await okumaTuru(vt(), 'is-emri-durumu', turOrtami()), { tur: 'kapali' });
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'kapali' });
    await baglanti(true);
    const adressiz: TurOrtami = { ...turOrtami(), istemci: null };
    assert.deepEqual(await okumaTuru(vt(), 'durus', adressiz), { tur: 'ortam-degiskeni-yok' });
    assert.equal(sahte.cagrilar.length, 0);
    assert.equal(await okumaSatiri('durus'), null);
  });

  test('SME-16: işler kapalı bağlantıda "bekliyor" nedeniyle biter (sağlık ayrıntısı)', async () => {
    await baglanti(false);
    const kesfedilen = (await modulIsleriniKesfet()).map((i) => i.ad).filter((ad) => ad.startsWith('smartes-'));
    assert.deepEqual(kesfedilen.sort(), [
      'smartes-acik-is-okumasi', 'smartes-hesap-okumasi', 'smartes-ilerleme-okumasi', 'smartes-is-emri-alimi', 'smartes-is-emri-aynasi', 'smartes-is-emri-gonderimi', 'smartes-liste-okumasi', 'smartes-makine-okumasi', 'smartes-okuma-alarm',
      'smartes-okuma-ambar', 'smartes-okuma-durus', 'smartes-okuma-is-emri-durumu', 'smartes-okuma-kalite', 'smartes-okuma-red', 'smartes-tanim-gonderimi', 'smartes-yazilamayan-bildirimi',
    ]);
    // 4761: yazılamayan sayım bildirimi SmartES'e gitmez, bağlantı kapalıyken de koşar.
    for (const is of isler) assert.equal(await isiBirKezCalistir(vt(), is), is.ad === 'smartes-yazilamayan-bildirimi' ? 'tamam' : 'bekliyor', is.ad);
  });

  test('SME-11, SME-12: üretim sayıları pencereyle okunur, SmartES kimliğiyle bir kez yazılır; kimliksiz satır sayılır', async () => {
    sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo([
      { WORKORDER_STATUS_ID: '9001', WORKORDER_NO: 'IE-1', WORKSTATION_CODE: 'TST', OK: '10', RED: '1', START_DATETIME: '2026-10-12T08:00:00' },
      { WORKORDER_NO: 'kimliksiz' },
    ]));
    assert.deepEqual(await okumaTuru(vt(), 'is-emri-durumu', turOrtami()), { tur: 'okundu', okunan: 2, kimliksiz: 1 });
    const [c] = sahte.cagrilar;
    assert.equal(c?.parametreler['WorkorderStatusFilter'], 'All');
    assert.equal(c?.parametreler['IncludeActives'], 'true');
    assert.match(c?.parametreler['StartDatetime'] ?? '', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    assert.deepEqual(await isEmriDurumu(9001), { saglam: 10, red: 1 });
    const ilk = await okumaSatiri('is-emri-durumu');
    assert.equal(ilk?.son_bitis?.getTime(), simdi, 'ilk pencere son 24 saattir, bugüne kadar');
    assert.equal(ilk?.kimliksiz, 1);

    // Aynı kayıt sayısı artmış hâliyle yeniden gelir: tek satır, sayılar güncel; pencere 15 dk örtüşmeyle sürer.
    simdi += 5 * 60_000;
    sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo([{ WORKORDER_STATUS_ID: '9001', OK: '25', RED: '2' }]));
    await okumaTuru(vt(), 'is-emri-durumu', turOrtami());
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM smartes_is_emri_durumu WHERE smartes_id = 9001'))?.n, 1);
    assert.deepEqual(await isEmriDurumu(9001), { saglam: 25, red: 2 });
    const ikinciBas = sahte.cagrilar[1]?.parametreler['StartDatetime'];
    assert.ok(ikinciBas !== undefined && ikinciBas < (sahte.cagrilar[0]?.parametreler['EndDatetime'] ?? ''), 'pencere öncekinin sonundan geriden başlar');
  });

  test('SME-11 (ret): okuma hatasında pencere ilerlemez, satır yazılmaz, neden saklanır', async () => {
    sahte.isleyiciler.set('DownTimeStatusListWithoutWorkOrder', () => tablo([
      { ID: '501', MACHINE_CODE: 'M1', DOWNTIME_NAME: 'Malzeme bekleme', START_DATETIME: '2026-10-12T09:00:00' },
    ]));
    await okumaTuru(vt(), 'durus', turOrtami());
    // 4566: canlı WSDL'in adları (belgedeki büyük harfli adlar ve istasyon/makine süzgeci serviste yok); süren duruş da istenir.
    assert.deepEqual(Object.keys(sahte.cagrilar[0]?.parametreler ?? {}), [...(SERVIS_OKUMA_ADLARI['DownTimeStatusListWithoutWorkOrder'] ?? [])]);
    assert.equal(sahte.cagrilar[0]?.parametreler['IncludeActives'], 'true');
    assert.deepEqual(await vt().tek('SELECT makine_kodu, neden_kodu, is_emri_no FROM smartes_durus WHERE smartes_id = 501'),
      { makine_kodu: 'M1', neden_kodu: 'Malzeme bekleme', is_emri_no: null });
    const once = await okumaSatiri('durus');
    simdi += 15 * 60_000;
    sahte.isleyiciler.set('DownTimeStatusListWithoutWorkOrder', () => ({ tur: 'fault', ileti: 'Timeout expired' }));
    const r = await okumaTuru(vt(), 'durus', turOrtami());
    assert.deepEqual(r, { tur: 'hata', ileti: 'SmartES hatası: Timeout expired' });
    const sonra = await okumaSatiri('durus');
    assert.equal(sonra?.son_sonuc, 'hata');
    assert.equal(sonra?.son_bitis?.getTime(), once?.son_bitis?.getTime());
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM smartes_durus'))?.n, 1);
  });

  // ActiveMachinesList: iki makine; kimliği bozuk satır atlanır (AlarmsList'e MachineID olmadan gidilmez).
  const makineler = (): void => {
    sahte.isleyiciler.set('ActiveMachinesList', () => tablo([{ ID: '3', KOD: 'M1' }, { ID: '4', KOD: 'M2' }, { ID: 'x', KOD: 'BOZUK' }]));
  };
  const alarmCagrilari = () => sahte.cagrilar.filter((c) => c.metot === 'AlarmsList');
  const alarmSayisi = async () => (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM smartes_alarm'))!.n;

  test('SME-12: alarm makine başına okunur; satır makine, alarm no ve başlangıçla tekildir, bitişi güncellenir; ham satır saklanır', async () => {
    makineler();
    const alarm = (bitis?: string) => ({ ALARMTYPE: 'EX', ALARMNO: '1001', ALARMTEXT: 'Kapak açık', START_DATETIME: '2026-10-12T09:00:00', ...(bitis ? { END_DATETIME: bitis } : {}) });
    sahte.isleyiciler.set('AlarmsList', (p) => tablo(p['MachineID'] === '3' ? [alarm(), { ALARMNO: '7' }] : [alarm()]));
    const once = await alarmSayisi();
    assert.deepEqual(await okumaTuru(vt(), 'alarm', turOrtami()), { tur: 'okundu', okunan: 3, kimliksiz: 1 });
    assert.deepEqual(sahte.cagrilar.map((c) => c.metot), ['ActiveMachinesList', 'AlarmsList', 'AlarmsList']);
    assert.deepEqual(alarmCagrilari().map((c) => [c.parametreler['MachineID'], Object.keys(c.parametreler)]),
      [['3', [...(SERVIS_OKUMA_ADLARI['AlarmsList'] ?? [])]], ['4', [...(SERVIS_OKUMA_ADLARI['AlarmsList'] ?? [])]]]);
    // Aynı alarm iki makinede: iki kayıt; başlangıcı olmayan satır kimliksizdir.
    assert.equal(await alarmSayisi(), once + 2);
    const a = await vt().tek<{ alarm_kodu: string; aciklama: string; bitis: Date | null; ham: Record<string, string> }>(
      "SELECT alarm_kodu, aciklama, bitis, ham FROM smartes_alarm WHERE makine_kodu = 'M1' AND alarm_kodu = '1001'");
    assert.equal(a?.aciklama, 'Kapak açık');
    assert.equal(a?.bitis, null);
    assert.equal(a?.ham['ALARMTYPE'], 'EX');
    assert.equal(a?.ham['MACHINE_ID'], '3');

    // Biten alarm yeniden gelir: yeni kayıt açılmaz, bitiş yazılır.
    simdi += 15 * 60_000;
    sahte.isleyiciler.set('AlarmsList', (p) => tablo(p['MachineID'] === '3' ? [alarm('2026-10-12T09:05:00')] : []));
    assert.equal((await okumaTuru(vt(), 'alarm', turOrtami())).tur, 'okundu');
    assert.equal(await alarmSayisi(), once + 2);
    const b = await vt().tek<{ bitis: Date | null }>(
      "SELECT bitis FROM smartes_alarm WHERE makine_kodu = 'M1' AND alarm_kodu = '1001'");
    assert.ok(b?.bitis instanceof Date, 'bitiş güncellenir');
  });

  // ASMX gerçeği: serviste olmayan ad bağlanmaz, tarih parametresi 0001-01-01 kalır ve SQL tarafı taşar (D). Sahte servis bu davranışı taklit eder.
  const tarihTasmasi = (adlar: readonly string[], satirlar: Record<string, string>[]) => (p: Record<string, string>): SahteCevap =>
    (adlar.some((a) => (p[a] ?? '') === '')
      ? { tur: 'fault', ileti: 'SqlDateTime overflow. Must be between 1/1/1753 12:00:00 AM and 12/31/9999 11:59:59 PM.' }
      : tablo(satirlar));

  test('SME-11/12 (D): serviste ad harf ya da alt çizgi farklıysa istek servisin adıyla gider, tarihler dolu; taşma hatası bozuk adı gösterir', async () => {
    makineler();
    sahte.wsdlParametreleri = {
      ...sahte.wsdlParametreleri,
      DownTimeStatusListWithoutWorkOrder: ['START_DATETIME', 'EndDateTime', 'INCLUDE_ACTIVES'],
      AlarmsList: ['MachineID', 'StartDatetime', 'EndDatetime'],
    };
    sahte.isleyiciler.set('DownTimeStatusListWithoutWorkOrder', tarihTasmasi(['START_DATETIME', 'EndDateTime'],
      [{ ID: '601', MACHINE_CODE: 'M1', DOWNTIME_NAME: 'Bakım', START_DATETIME: '2026-10-12T09:00:00' }]));
    sahte.isleyiciler.set('AlarmsList', tarihTasmasi(['StartDatetime', 'EndDatetime'], [{ ALARMNO: '9', START_DATETIME: '2026-10-12T09:00:00' }]));
    await vt().sorgu("DELETE FROM smartes_okuma WHERE kaynak IN ('durus', 'alarm')");

    assert.deepEqual(await okumaTuru(vt(), 'durus', turOrtami()), { tur: 'okundu', okunan: 1, kimliksiz: 0 });
    const durus = sahte.cagrilar.find((c) => c.metot === 'DownTimeStatusListWithoutWorkOrder');
    assert.deepEqual(Object.keys(durus?.parametreler ?? {}), ['START_DATETIME', 'EndDateTime', 'INCLUDE_ACTIVES']);
    assert.match(durus?.parametreler['START_DATETIME'] ?? '', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    assert.equal((await okumaTuru(vt(), 'alarm', turOrtami())).tur, 'okundu');
    assert.ok(alarmCagrilari().every((c) => (c.parametreler['StartDatetime'] ?? '') !== '' && (c.parametreler['EndDatetime'] ?? '') !== ''));

    // Servis adı hiç eşleşmiyorsa ad uydurulmaz: taşma hatası iletisinde gönderilen ve servisin beklediği adlar yazılır.
    sahte.wsdlParametreleri = { ...sahte.wsdlParametreleri, DownTimeStatusListWithoutWorkOrder: ['BaslangicZamani!', 'BitisZamani!'] };
    sahte.isleyiciler.set('DownTimeStatusListWithoutWorkOrder', tarihTasmasi(['BaslangicZamani', 'BitisZamani'], []));
    simdi += 15 * 60_000;
    const r = await okumaTuru(vt(), 'durus', turOrtami());
    assert.equal(r.tur, 'hata');
    const ileti = r.tur === 'hata' ? r.ileti : '';
    assert.match(ileti, /SqlDateTime overflow/);
    assert.match(ileti, /gönderilen: StartDatetime, EndDatetime, IncludeActives/);
    assert.match(ileti, /serviste karşılığı yok: StartDatetime, EndDatetime, IncludeActives/);
    assert.match(ileti, /serviste olup gönderilmeyen: BaslangicZamani, BitisZamani/);
  });

  test('SME-11/12 (D): canlı WSDL adları serviste aynen varsa istek değişmez; tarihler geçerli aralıkta (4566)', async () => {
    makineler();
    sahte.isleyiciler.set('DownTimeStatusListWithoutWorkOrder', tarihTasmasi(['StartDatetime', 'EndDatetime'], []));
    sahte.isleyiciler.set('AlarmsList', tarihTasmasi(['StartDateTime', 'EndDateTime'], []));
    await vt().sorgu("DELETE FROM smartes_okuma WHERE kaynak IN ('durus', 'alarm')");
    assert.equal((await okumaTuru(vt(), 'durus', turOrtami())).tur, 'okundu');
    assert.equal((await okumaTuru(vt(), 'alarm', turOrtami())).tur, 'okundu');
    for (const c of sahte.cagrilar.filter((x) => x.metot === 'DownTimeStatusListWithoutWorkOrder' || x.metot === 'AlarmsList')) {
      const bas = Date.parse(`${c.parametreler['StartDatetime'] ?? c.parametreler['StartDateTime'] ?? ''}Z`);
      const son = Date.parse(`${c.parametreler['EndDatetime'] ?? c.parametreler['EndDateTime'] ?? ''}Z`);
      assert.ok(bas > Date.parse('1753-01-01Z') && son >= bas, `${c.metot} tarihleri geçerli`);
    }
  });

  test('SME-12 (ret): bir makinenin alarm okuması düşerse pencere ilerlemez, öteki makinenin satırı da yazılmaz; makine listesi düşerse alarm istenmez', async () => {
    makineler();
    await vt().sorgu("DELETE FROM smartes_okuma WHERE kaynak = 'alarm'");
    const once = await alarmSayisi();
    sahte.isleyiciler.set('AlarmsList', (p) => (p['MachineID'] === '4'
      ? { tur: 'fault', ileti: 'Timeout expired' }
      : tablo([{ ALARMNO: '55', START_DATETIME: '2026-10-12T09:30:00' }])));
    assert.deepEqual(await okumaTuru(vt(), 'alarm', turOrtami()), { tur: 'hata', ileti: 'SmartES hatası: Timeout expired' });
    assert.equal(await alarmSayisi(), once);
    assert.equal((await okumaSatiri('alarm'))?.son_bitis, null);

    sahte.cagrilar.length = 0;
    sahte.isleyiciler.set('ActiveMachinesList', () => ({ tur: 'fault', ileti: 'Makine listesi yok' }));
    assert.equal((await okumaTuru(vt(), 'alarm', turOrtami())).tur, 'hata');
    assert.deepEqual(sahte.cagrilar.map((c) => c.metot), ['ActiveMachinesList']);
  });

  // Pencere uzunluğu (dk): SmartES saatiyle yazılmış iki ofsetsiz zamanın farkı.
  const pencereDk = (c: { parametreler: Record<string, string> }): number =>
    (Date.parse(`${c.parametreler['EndDatetime'] ?? c.parametreler['EndDateTime']}Z`) - Date.parse(`${c.parametreler['StartDatetime'] ?? c.parametreler['StartDateTime']}Z`)) / 60_000;

  test('SME-19: kalıcı okuma hatasında pencere yarıya iner (en az 5 dk); SmartES hatası pencereyi hiç atlatmaz (KD-044)', async () => {
    sahte.isleyiciler.set('ActiveMachinesList', () => tablo([{ ID: '3', KOD: 'M1' }]));
    await vt().sorgu("DELETE FROM smartes_okuma WHERE kaynak = 'alarm'");
    sahte.isleyiciler.set('AlarmsList', () => ({ tur: 'fault', ileti: 'Timeout expired' }));
    const o = turOrtami();
    for (let i = 0; i < 15; i++) assert.equal((await okumaTuru(vt(), 'alarm', o)).tur, 'hata');
    const uzunluklar = alarmCagrilari().map(pencereDk);
    assert.deepEqual(uzunluklar.slice(0, 8), [1440, 720, 360, 180, 90, 45, 22.5, 11.25]);
    assert.deepEqual(uzunluklar.slice(9), [5, 5, 5, 5, 5, 5]);
    const satir = await okumaSatiri('alarm');
    assert.equal(satir?.son_bitis, null);
    assert.equal(satir?.son_sonuc, 'hata');
  });

  test('SME-19: asgari pencerede süren bozuk cevap pencereyi atlatır, atlama görünür; sonraki okuma atlanan pencereye örtüşmez', async () => {
    sahte.isleyiciler.set('ActiveMachinesList', () => tablo([{ ID: '3', KOD: 'M1' }]));
    await vt().sorgu("DELETE FROM smartes_okuma WHERE kaynak = 'alarm'");
    sahte.isleyiciler.set('AlarmsList', () => ({ tur: 'http', durum: 200, govde: 'xml değil' }));
    const o = turOrtami();
    const sonuclar: string[] = [];
    for (let i = 0; i < 12; i++) sonuclar.push((await okumaTuru(vt(), 'alarm', o)).tur);
    assert.deepEqual(sonuclar, [...Array<string>(11).fill('hata'), 'atlandi']);
    const atlanan = alarmCagrilari().at(-1);
    assert.equal(atlanan && pencereDk(atlanan), 5);
    const satir = await okumaSatiri('alarm');
    assert.equal(satir?.son_sonuc, 'hata');
    assert.match(satir?.son_hata ?? '', /^Okunamayan pencere atlandı/);
    assert.equal(satir?.son_bitis?.getTime(), simdi - 24 * 3_600_000 + 5 * 60_000);

    sahte.isleyiciler.set('AlarmsList', () => tablo([{ ALARMNO: '2', START_DATETIME: '2026-10-12T09:00:00' }]));
    assert.equal((await okumaTuru(vt(), 'alarm', o)).tur, 'okundu');
    const sonraki = alarmCagrilari().at(-1);
    assert.equal(sonraki?.parametreler['StartDatetime'], atlanan?.parametreler['EndDatetime']);
    assert.equal((await okumaSatiri('alarm'))?.son_sonuc, 'tamam');
  });

  test('SME-19: yasak karakter başvurusu (&#x0;) cevabı düşürmez; alan U+FFFD ile yazılır', async () => {
    sahte.isleyiciler.set('ActiveMachinesList', () => tablo([{ ID: '9', KOD: 'M9' }]));
    const govde = tabloCevapMetni('AlarmsList', [{ ALARMNO: '79', ALARMTEXT: 'YER', START_DATETIME: '2026-10-12T09:00:00' }]).replace('YER', 'A&#x0;B');
    sahte.isleyiciler.set('AlarmsList', () => ({ tur: 'http', durum: 200, govde }));
    assert.equal((await okumaTuru(vt(), 'alarm', turOrtami())).tur, 'okundu');
    assert.equal((await vt().tek<{ aciklama: string }>("SELECT aciklama FROM smartes_alarm WHERE makine_kodu = 'M9' AND alarm_kodu = '79'"))?.aciklama, 'A�B');
  });

  test('SME-13 (346 a): TMI "ERP\'ye aktarıldı" işaretini hiç koymaz; hiçbir iş ve tur SetErpOkRed çağırmaz, yasak metot kalır', async () => {
    await baglanti(true);
    sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo([
      { WORKORDER_STATUS_ID: '9101', OK: '5', END_DATETIME: '2026-10-12T10:00:00' },
      { WORKORDER_STATUS_ID: '9104', OK: '4', END_DATETIME: '2026-10-12T10:00:00' },
    ]));
    sahte.isleyiciler.set('SetErpOkRed', () => ({ tur: 'skaler', etkilenen: 1 }));
    const kesfedilen = (await modulIsleriniKesfet()).map((i) => i.ad);
    assert.equal(kesfedilen.includes('smartes-isaret'), false);
    // İşler ortam değişkenindeki gerçek istemciyi kullanır; sahte SmartES'e giden turlar doğrudan koşulur.
    for (let tur = 0; tur < 3; tur++) {
      const o = turOrtami();
      for (const k of ['is-emri-durumu', 'durus', 'alarm'] as const) await okumaTuru(vt(), k, o);
      for (const k of KALITE_AMBAR_KAYNAKLARI) await kaliteAmbarTuru(vt(), k, o);
      await gonderimTuru(vt(), o);
      await tanimTuru(vt(), o);
      simdi += 10 * 60_000;
    }
    assert.ok(sahte.cagrilar.some((c) => c.metot === 'WorkOrdersStatusList'), 'okuma koştu: bitmiş kayıt geldi');
    assert.deepEqual(sahte.cagrilar.filter((c) => c.metot === 'SetErpOkRed'), []);
    assert.equal(yasakMetotMu('SetErpOkRed'), true);
  });

  test('SME-17: eşleme yazma yetki, tekil kod ve sürümle; okuyucu okur ama yazamaz', async () => {
    const a = await istasyonAc();
    const b = await istasyonAc();
    const ata = (g: object, c = yonetici) => istek('POST', '/smartes/eslemeler/ata', g, c);
    const r1 = await ata({ tur: 'istasyon', tmiId: a, smartesKod: 'TIA', surum: null });
    assert.equal(r1.statusCode, 200, r1.body);
    assert.deepEqual(r1.json(), { tmiId: a, smartesKod: 'TIA', surum: 1 });
    // Atölyenin tek SmartES istasyonu birden çok CORE istasyonuna verilebilir (makinede kod tekildir: SME-18).
    const ortak = await ata({ tur: 'istasyon', tmiId: b, smartesKod: 'TIA', surum: null });
    assert.equal(ortak.statusCode, 200, ortak.body);
    assert.equal((await istek('POST', '/smartes/eslemeler/kaldir', { tur: 'istasyon', tmiId: b, surum: 1 })).statusCode, 200);
    // Yeni eşlemenin üstüne sürümsüz yazılmaz; eski sürüm reddedilir.
    assert.equal((await ata({ tur: 'istasyon', tmiId: a, smartesKod: 'TIB', surum: null })).statusCode, 409);
    const r2 = await ata({ tur: 'istasyon', tmiId: a, smartesKod: 'TIB', surum: 1 });
    assert.equal(r2.statusCode, 200, r2.body);
    assert.equal((await ata({ tur: 'istasyon', tmiId: a, smartesKod: 'TIC', surum: 1 })).statusCode, 409);
    // Kod değişmeden kaydetmek sürümü artırmaz; eski sürümle aynı kod yine reddedilir.
    const ayni = await ata({ tur: 'istasyon', tmiId: a, smartesKod: 'TIB', surum: 2 });
    assert.equal(ayni.statusCode, 200, ayni.body);
    assert.deepEqual(ayni.json(), { tmiId: a, smartesKod: 'TIB', surum: 2 });
    assert.equal((await ata({ tur: 'istasyon', tmiId: a, smartesKod: 'TIB', surum: 1 })).statusCode, 409);
    // Olmayan TMI kaydı, boş kod.
    assert.equal((await ata({ tur: 'istasyon', tmiId: 999999, smartesKod: 'X', surum: null })).statusCode, 404);
    assert.equal((await ata({ tur: 'istasyon', tmiId: b, smartesKod: '  ', surum: null })).statusCode, 400);
    // Okuyucu listeyi görür, yazamaz; sayfası olmayan göremez.
    const liste = await istek('GET', '/smartes/eslemeler?tur=istasyon', undefined, okuyucu);
    assert.equal(liste.statusCode, 200, liste.body);
    const satir = (liste.json() as { satirlar: { tmiId: number; smartesKod: string | null; surum: number | null }[] }).satirlar.find((s) => s.tmiId === a);
    assert.deepEqual(satir && { k: satir.smartesKod, s: satir.surum }, { k: 'TIB', s: 2 });
    assert.equal((await ata({ tur: 'istasyon', tmiId: b, smartesKod: 'Y', surum: null }, okuyucu)).statusCode, 403);
    assert.equal((await istek('GET', '/smartes/eslemeler?tur=istasyon', undefined, yetkisiz)).statusCode, 403);
    // Kaldırma sürümle.
    assert.equal((await istek('POST', '/smartes/eslemeler/kaldir', { tur: 'istasyon', tmiId: a, surum: 1 })).statusCode, 409);
    assert.equal((await istek('POST', '/smartes/eslemeler/kaldir', { tur: 'istasyon', tmiId: a, surum: 2 })).statusCode, 200);
    assert.equal((await istek('POST', '/smartes/eslemeler/kaldir', { tur: 'istasyon', tmiId: a, surum: 2 })).statusCode, 404);
    assert.equal((await istek('POST', '/smartes/eslemeler/kaldir', { tur: 'istasyon', tmiId: b, surum: 1 }, okuyucu)).statusCode, 403);
  });

  test('SMS-2: pasife alınan makinenin eşlemesi listede kalır, değiştirilir ve kaldırılır; serbest kalan kod başka makineye verilir', async () => {
    const sahip = ortam!.sahip;
    const ist = await istasyonAc();
    const makine = async () => (await sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id',
      [`SMP${(sayac += 1)}`, 'Tezgah', ist]))!.id;
    const [eski, yeni] = [await makine(), await makine()];
    const ata = (g: object, c = yonetici) => istek('POST', '/smartes/eslemeler/ata', g, c);
    assert.equal((await ata({ tur: 'makine', tmiId: eski, smartesKod: 'PM1', surum: null })).statusCode, 200);
    await sahip.sorgu('UPDATE makine SET aktif = false WHERE id = $1', [eski]);
    const liste = await istek('GET', '/smartes/eslemeler?tur=makine', undefined, okuyucu);
    assert.equal(liste.statusCode, 200, liste.body);
    const satir = (liste.json() as { satirlar: { tmiId: number; aktif: boolean; smartesKod: string | null }[] }).satirlar.find((s) => s.tmiId === eski);
    assert.deepEqual(satir && { a: satir.aktif, k: satir.smartesKod }, { a: false, k: 'PM1' });
    // Kod pasif makinede durdukça başkasına verilmez; pasif makinenin eşlemesi değiştirilir ve kaldırılır.
    assert.equal((await ata({ tur: 'makine', tmiId: yeni, smartesKod: 'PM1', surum: null })).statusCode, 409);
    const r = await ata({ tur: 'makine', tmiId: eski, smartesKod: 'PM2', surum: 1 });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal((await istek('POST', '/smartes/eslemeler/kaldir', { tur: 'makine', tmiId: eski, surum: 2 }, okuyucu)).statusCode, 403);
    assert.equal((await istek('POST', '/smartes/eslemeler/kaldir', { tur: 'makine', tmiId: eski, surum: 2 })).statusCode, 200);
    assert.equal((await ata({ tur: 'makine', tmiId: yeni, smartesKod: 'PM2', surum: null })).statusCode, 200);
  });

  // Rotalı emir: iki adım; ilk adımın istasyonu SmartES eşlemeli, ikincininki `ikinciEslemeli` değilse eşlemesiz.
  async function kartAc(): Promise<number> {
    const sahip = ortam!.sahip;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SMS-', 0) ON CONFLICT (onek) DO NOTHING");
    const n = (kartSayac += 1);
    return (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'SMS-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`sms-${n}`, n, JSON.stringify({ id: `sms-${n}`, com: { ad: 'Halka & flanş' } }), yoneticiId],
    ))!.no;
  }
  let kartSayac = 0;
  async function emirKur(ikinciEslemeli = false, ayniMerkez = false): Promise<{ uretimEmriId: number; ilk: number; ikinci: number; istasyonlar: [number, number]; tipKodu: string; kart: number }> {
    const sahip = ortam!.sahip;
    const eslemeli = await istasyonAc();
    const diger = await istasyonAc(ayniMerkez ? eslemeli : undefined);
    const makine = async (ist: number) => (await sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id',
      [`SMK${(sayac += 1)}`, 'Tezgah', ist]))!.id;
    const [m1, m2] = [await makine(eslemeli), await makine(diger)];
    const ata = async (tur: string, tmiId: number, smartesKod: string) =>
      assert.equal((await istek('POST', '/smartes/eslemeler/ata', { tur, tmiId, smartesKod, surum: null })).statusCode, 200);
    if (!ayniMerkez) await ata('istasyon', eslemeli, `TI${sayac}`);
    await ata('makine', m1, `CNC${sayac}`);
    if (ikinciEslemeli) await ata('istasyon', diger, `TJ${sayac}`);
    // Tip kodu harfle biter: numara ile biten kod önek eşlemesi olmadan bozuk birleşik kod sayılır (3705).
    const tipKodu = `ST${[...(sayac += 1).toString(26)].map((c) => String.fromCharCode(65 + Number.parseInt(c, 26))).join('')}`;
    const tip = (await sahip.tek<{ id: number }>('INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, $2, $3) RETURNING id', [tipKodu, 'Frezeleme', 'TAL']))!.id;
    opKodlari.push(`${tipKodu}10`, `${tipKodu}20`);
    const kart = await kartAc();
    await sahip.sorgu("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2)", [kart, yoneticiId]);
    const revizyon = (await sahip.tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND harf = 'A'", [kart]))!.id;
    const adim = (sira: number, makineId: number) => ({
      sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makineId }, ayarSuresiDk: '12.5', birimSureDk: '1.5',
      terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    });
    const { uretimEmriId, isEmriIdleri } = await vt().tx(async (db) => uretimEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      projeId: denemeProjeId, malzemeNo: kart, adet: 20, teslim: '2026-12-01', kaynakRotaRevizyonId: revizyon, isEmirleri: [adim(1, m1), adim(2, m2)],
    }));
    const [ilk, ikinci] = isEmriIdleri as [number, number];
    return { uretimEmriId, ilk, ikinci, istasyonlar: [eslemeli, diger], tipKodu, kart };
  }
  const iptalEt = (id: number) => vt().tx(async (db) => emirIptalEt(db, (await kullaniciYukle(db, yoneticiId))!, id));

  // 3705: durmuş adımı SmartES reddettirerek kurar; "eski kural" kaydı denenen özetin OperationCode'unu yalın adım numarasına çevirir.
  const adimlari = async (): Promise<{ isEmriId: number; opNo: number; operasyonTipi: string | null; operasyonKodu: string | null; gidecekKod: string | null; gidecekNedenKodu: string | null; gidecekNeden: string | null; eskiKural: boolean; durum: string | null; neden: string | null }[]> =>
    ((await istek('GET', '/smartes/giden/emirler')).json() as { emirler: { adimlar: never[] }[] }).emirler.flatMap((e) => e.adimlar);
  // Sonraki testin turu bu emirlerle karışmasın: emir iptal edilir, durmuş izleri silinir.
  const temizle = async (uretimEmriId: number): Promise<void> => {
    await vt().tx(async (db) => emirIptalEt(db, (await kullaniciYukle(db, yoneticiId))!, uretimEmriId));
    await ortam!.sahip.sorgu('DELETE FROM smartes_giden WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [uretimEmriId]);
  };
  const eskiKodluDurdur = async (isEmriId: number): Promise<void> => {
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'skaler', etkilenen: 0, hata: 'operasyon kodu 20 tanımlı değil' }));
    assert.equal((await gonderimTuru(vt(), turOrtami())).tur, 'islendi');
    sahte.isleyiciler.delete('WorkOrdersCreateUpdate');
    await ortam!.sahip.sorgu(`UPDATE smartes_giden SET denenen_ozet = '[["OperationCode","20"]]' WHERE is_emri_id = $1 AND durum = 'hata'`, [isEmriId]);
  };

  test('3705: eski kodla (20) durmuş adım yeniden gönderilince bugünkü kodla (önek+adım no) gider; ekran eski ve gidecek kodu ayrı gösterir', async () => {
    const saat = simdi;
    const { uretimEmriId, ilk, tipKodu } = await emirKur();
    await eskiKodluDurdur(ilk);
    const once = (await adimlari()).find((a) => a.isEmriId === ilk)!;
    assert.deepEqual([once.durum, once.operasyonKodu, once.gidecekKod, once.eskiKural, once.operasyonTipi], ['durdu', '20', `${tipKodu}10`, true, tipKodu]);
    sahte.cagrilar.length = 0;
    assert.deepEqual((await yenidenGonder([ilk])).json(), { sirada: 1, durmayan: 0, listeDisi: 0 });
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
    assert.equal(sahte.cagrilar.find((c) => c.metot === 'WorkOrdersCreateUpdate')!.parametreler['OperationCode'], `${tipKodu}10`);
    const sonra = (await adimlari()).find((a) => a.isEmriId === ilk)!;
    assert.deepEqual([sonra.durum, sonra.operasyonKodu, sonra.eskiKural], ['gonderildi', `${tipKodu}10`, false]);
    simdi = saat;
    await temizle(uretimEmriId);
  });

  test('3705: rotasız emrin durmuş adımı yeniden gönderilir, tipi ekranda dolu görünür; rotasız emrin gönderilmemiş adımı yeni gönderim kapsamına girmez', async () => {
    const saat = simdi;
    const { uretimEmriId, ilk, ikinci, tipKodu } = await emirKur(true);
    await eskiKodluDurdur(ilk);
    await ortam!.sahip.sorgu('UPDATE uretim_emri SET kaynak_rota_revizyonu_id = NULL WHERE id = $1', [uretimEmriId]);
    // Rotasız emirde adımın tipi kendi kaydından okunur; durmuş adım "Yeniden gönder"den sonra gider, ikinci adım (kaydı yok) gitmez.
    const durmus = (await adimlari()).find((a) => a.isEmriId === ilk)!;
    assert.deepEqual([durmus.operasyonTipi, durmus.gidecekKod], [tipKodu, `${tipKodu}10`]);
    sahte.cagrilar.length = 0;
    assert.deepEqual((await yenidenGonder([ilk])).json(), { sirada: 1, durmayan: 0, listeDisi: 0 });
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
    const gidenler = sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersCreateUpdate').map((c) => c.parametreler['ErpID']);
    assert.deepEqual(gidenler, [String(ilk)]);
    assert.equal(gidenler.includes(String(ikinci)), false);
    assert.equal((await adimlari()).find((a) => a.isEmriId === ikinci)!.operasyonTipi, tipKodu);
    // İkinci tur: SmartES'in kabul ettiği rotasız adım listede kalır; kapatılmaz, IsPassive gönderilmez, yeniden gönderilmez (Risk S1).
    simdi += 3 * 3_600_000;
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 });
    assert.equal(sahte.cagrilar.some((c) => c.metot === 'WorkOrdersCreateUpdate'), false);
    assert.equal((await adimlari()).find((a) => a.isEmriId === ilk)!.durum, 'gonderildi');
    assert.equal((await adimlari()).find((a) => a.isEmriId === ilk)!.neden, null);
    simdi = saat;
    await temizle(uretimEmriId);
  });

  test("4850: SmartES'ten devralınan emirden bölünen parti SmartES'e gönderilmez; CORE emrinden bölünen gönderilir", async () => {
    const [kok, parti] = [await emirKur(), await emirKur()];
    const bagla = (acilis: string) => ortam!.sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
      await db.sorgu(`UPDATE uretim_emri SET ${acilis} WHERE id = $1`, [kok.uretimEmriId]);
      await db.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = 1 WHERE id = $1', [parti.uretimEmriId, kok.uretimEmriId]);
      await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    });
    const giden = () => ortam!.sahip.sorgu('SELECT is_emri_id FROM smartes_giden WHERE is_emri_id = ANY($1::int[])', [[kok.ilk, kok.ikinci, parti.ilk, parti.ikinci]]);
    await bagla("acilis_kaynagi = 'smartes', smartes_no = 'ORN-4850', smartes_yonetim = 'core', smartes_sayimi = 'durdur'");
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 });
    assert.deepEqual([await giden(), sahte.cagrilar.some((c) => c.metot === 'WorkOrdersCreateUpdate')], [[], false]);
    await bagla("acilis_kaynagi = NULL, smartes_no = NULL, smartes_yonetim = NULL, smartes_sayimi = NULL");
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 2, kapanan: 0, hatali: 0 });
    await temizle(parti.uretimEmriId);
    await temizle(kok.uretimEmriId);
  });

  test('3705: bitmiş adımın durmuş kaydı yeniden gönderilemez (409), kayıt yerinde kalır; numaralı tip kodunun birleşik kodu SmartES listesindeyse gönderilir', async () => {
    const saat = simdi;
    const { uretimEmriId, ilk, tipKodu } = await emirKur();
    await eskiKodluDurdur(ilk);
    await ortam!.sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 20 WHERE id = $1", [ilk]);
    const r = await yenidenGonder([ilk]);
    assert.equal(r.statusCode, 409, r.body);
    assert.equal((await vt().tek<{ sonraki: Date | null }>('SELECT sonraki_deneme AS sonraki FROM smartes_giden WHERE is_emri_id = $1', [ilk]))?.sonraki, null);
    // Toplu istekte liste dışı adım atlanır ve ayrı sayılır; geçerli adım sıraya girer (tüm istek 409 olmaz).
    const ikinci = (await ortam!.sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND id <> $2', [uretimEmriId, ilk]))!.id;
    await ortam!.sahip.sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, durum, deneme_sayisi, ardisik_hata, son_deneme, son_hata, sonraki_deneme, denenen_ozet) VALUES ($1, 'ORN-2', 'hata', 1, 1, now(), 'x', NULL, '[]')", [ikinci]);
    const toplu = await yenidenGonder([ilk, ikinci]);
    assert.equal(toplu.statusCode, 200, toplu.body);
    assert.deepEqual(toplu.json(), { sirada: 1, durmayan: 0, listeDisi: 1 });
    await ortam!.sahip.sorgu('DELETE FROM smartes_giden WHERE is_emri_id = $1', [ikinci]);
    await ortam!.sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL, bitis = NULL, saglam_adet = NULL WHERE id = $1", [ilk]);
    assert.deepEqual((await yenidenGonder([ilk])).json(), { sirada: 1, durmayan: 0, listeDisi: 0 });
    // Numaralı tip kodu (önek yok): birleşik kod listedeyse gider.
    const yeniKod = `${tipKodu}3`;
    await ortam!.sahip.sorgu('UPDATE istasyonlar_operasyon_tipi SET kod = $1 WHERE kod = $2', [yeniKod, tipKodu]);
    opKodlari = [...opKodlari, `${yeniKod}10`];
    simdi += 3 * 3_600_000;
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
    assert.equal(sahte.cagrilar.find((c) => c.metot === 'WorkOrdersCreateUpdate')!.parametreler['OperationCode'], `${yeniKod}10`);
    simdi = saat;
    await temizle(uretimEmriId);
  });

  test('3705: önek eşlemesi olmayan, kodu numara içeren tipte bozuk birleşik kod kurulmaz; adım nedenle bekler, SmartES\'e gitmez', async () => {
    const saat = simdi;
    const { uretimEmriId, ilk, tipKodu } = await emirKur();
    const yeniKod = `${tipKodu}30`;
    await ortam!.sahip.sorgu('UPDATE istasyonlar_operasyon_tipi SET kod = $1 WHERE kod = $2', [yeniKod, tipKodu]);
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 1 });
    assert.equal(sahte.cagrilar.some((c) => c.metot === 'WorkOrdersCreateUpdate'), false, 'SmartES\'e iş emri gitmez');
    const a = (await adimlari()).find((x) => x.isEmriId === ilk)!;
    const neden = `Operasyon tipi ${yeniKod}’nin SmartES öneki yok; Eşlemeler > Operasyon tipi’nden önek verin`;
    assert.deepEqual([a.durum, a.neden, a.gidecekKod, a.gidecekNedenKodu, a.gidecekNeden, a.operasyonKodu], ['yeniden-denenecek', neden, null, 'onek-yok', neden, null]);
    simdi = saat;
    await temizle(uretimEmriId);
  });

  test('4664: süre gönderimi kapalıyken gönderilmiş iş emri güncellenir; SmartES\'te boş süre boş (xsi:nil), dolu süre ve 0 aynen gider', async () => {
    const onceki = simdi;
    const { uretimEmriId, ilk } = await emirKur();
    const isEmriCagrisi = () => sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersCreateUpdate' && c.parametreler['ErpID'] === String(ilk)).at(-1);
    const sonHata = async () => (await ortam!.sahip.tek<{ son_hata: string | null }>('SELECT son_hata FROM smartes_giden WHERE is_emri_id = $1', [ilk]))?.son_hata;
    const degistir = () => ortam!.sahip.sorgu('UPDATE uretim_emri SET adet = adet + 1 WHERE id = $1', [uretimEmriId]);
    try {
      assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
      const no = isEmriCagrisi()!.parametreler['WorkOrdersNo']!;
      // SmartES'teki kayıtta üç süre boş: WorkordersList satırında sütunlar hiç yazılmaz, yalnız şemada durur (sahte, canlı biçim).
      assert.equal(Object.keys(sahte.isEmirleri.get(no)!).some((a) => a.startsWith('Estimated')), false);
      await degistir();
      sahte.cagrilar.length = 0;
      assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
      assert.deepEqual(isEmriCagrisi()?.bos, [...SURE_ADLARI_SERVIS]);
      assert.equal(SURE_ADLARI_SERVIS.some((a) => isEmriCagrisi()?.parametreler[a] === '0'), false, 'istekte 0 yok');

      // Hazırlık 00:05:00, üretim 00:00:00, yenileme boş: 300, 0 ve boş gider.
      const kayit = { ...sahte.isEmirleri.get(no)!, EstimatedPreparationTime: '00:05:00', EstimatedRunTime: '00:00:00' };
      sahte.isEmirleri.set(no, kayit);
      await degistir();
      sahte.cagrilar.length = 0;
      assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
      const p = isEmriCagrisi()!;
      assert.deepEqual([p.parametreler['EstimatedPreparationTime'], p.parametreler['EstimatedRunTime'], p.bos], ['300', '0', ['EstimatedResetTime']]);

      // Hiçbir satırda ve şemada süre alanı yok: gönderilmez, neden yazılır.
      sahte.isleyiciler.set('WorkordersList', () => ({ tur: 'tablo', satirlar: [{ WORKORDER_NO: no }] }));
      await degistir();
      sahte.cagrilar.length = 0;
      assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 1 });
      assert.equal(isEmriCagrisi(), undefined);
      assert.equal(await sonHata(), `SmartES'te ${no} iş emrinin hazırlık, üretim, yenileme süre alanı WorkordersList cevabında yok; süresi korunamadığı için gönderilmedi`);

      // Süre metni tanınmıyor: gönderilmez, SmartES'teki süre ezilmez.
      sahte.isleyiciler.set('WorkordersList', () => ({ tur: 'tablo', satirlar: [{ WORKORDER_NO: no, ESTIMATED_PREPARATION_TIME: 'abc' }], sutunlar: ['WORKORDER_NO', ...MEVCUT_SURE_SUTUNLARI] }));
      simdi += 3_600_000;
      sahte.cagrilar.length = 0;
      assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 1 });
      assert.equal(isEmriCagrisi(), undefined);
      assert.equal(await sonHata(), `SmartES'te ${no} iş emrinin hazırlık süresi okunamadı ("abc"); süresi ezilmesin diye gönderilmedi`);
      assert.equal(sahte.isEmirleri.get(no)?.['EstimatedPreparationTime'], '300', 'son kabul edilen süre ezilmedi');

      // Bu hatayla bekleyen adım, servis düzelince sonraki denemede kendiliğinden gider (elle işlem yok).
      sahte.isleyiciler.delete('WorkordersList');
      simdi += 3_600_000;
      assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
    } finally {
      simdi = onceki;
      sahte.isleyiciler.delete('WorkordersList');
      await temizle(uretimEmriId);
    }
  });

  test('4549 D5: aday makineler MachineCode alanında ana makineden sonra virgülle gider; eşlemesiz aday atlanır, aday eklenince yeniden gider', async () => {
    const { uretimEmriId, ilk, istasyonlar } = await emirKur();
    const sahip = ortam!.sahip;
    const makine = async () => (await sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id',
      [`SMK${(sayac += 1)}`, 'Tezgah', istasyonlar[0]]))!.id;
    const [a1, a2, a3] = [await makine(), await makine(), await makine()];
    for (const [m, kod] of [[a1, `CNCA${sayac}`], [a3, `CNCC${sayac}`]] as const) {
      assert.equal((await istek('POST', '/smartes/eslemeler/ata', { tur: 'makine', tmiId: m, smartesKod: kod, surum: null })).statusCode, 200);
    }
    const aday = (m: number) => sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_adayi (is_emri_id, makine_id) VALUES ($1, $2)', [ilk, m]);
    try {
      await aday(a1);
      await aday(a2);
      sahte.cagrilar.length = 0;
      assert.equal((await gonderimTuru(vt(), turOrtami())).tur, 'islendi');
      const ilkKod = sahte.cagrilar.find((c) => c.metot === 'WorkOrdersCreateUpdate' && c.parametreler['ErpID'] === String(ilk))!.parametreler['MachineCode'];
      assert.match(ilkKod ?? '', new RegExp(`^CNC\\d+,CNCA${sayac}$`), 'ana makine başta, eşlemesiz aday yok');
      await aday(a3);
      sahte.cagrilar.length = 0;
      assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
      assert.equal(sahte.cagrilar.find((c) => c.metot === 'WorkOrdersCreateUpdate')!.parametreler['MachineCode'], `${ilkKod},CNCC${sayac}`);
    } finally {
      await temizle(uretimEmriId);
    }
  });

  test('SME-14, SME-15: eşlemeli istasyondaki iş emri SmartES\'e gider, değişmeyen yeniden gitmez, iptal edilen pasif olur', async () => {
    const { uretimEmriId, ilk, ikinci, tipKodu } = await emirKur();
    const r = await gonderimTuru(vt(), turOrtami());
    assert.deepEqual(r, { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
    // Operasyon açılmaz (OperationCreateUpdate yok); kod SmartES operasyon listesinde aranır.
    assert.deepEqual(sahte.cagrilar.map((c) => c.metot), ['OperationList', 'WorkOrdersCreateUpdate']);
    const p = sahte.cagrilar[1]!.parametreler;
    // 4529: servisin adları ve sırası (WSDL); numara CORE'unkidir, belgenin yazımı (WorkOrderNo, Multipler, QuantityUpdate) gitmez.
    assert.deepEqual(Object.keys(p), SERVIS_IS_EMRI_ADLARI);
    assert.equal(p['WorkOrdersNo'], sahte.isEmirleri.keys().next().value);
    assert.match(p['WorkOrdersNo'] ?? '', /-10$/);
    assert.equal(p['Multiplier'], '1');
    assert.equal(p['WorkstationCode'], `TI${sayac - 1}`);
    assert.equal(p['MachineCode'], `CNC${sayac - 1}`);
    assert.equal(p['OperationCode'], `${tipKodu}10`);
    assert.equal(p['ErpID'], String(ilk));
    assert.equal(p['Quantity'], '20');
    // Süre gönderimi kapalı (varsayılan): rotada süre olsa da yeni iş emrinde süreler boş (xsi:nil) gider, 0 gitmez (4664).
    assert.deepEqual(sahte.cagrilar[1]!.bos, ['EstimatedPreparationTime', 'EstimatedRunTime', 'EstimatedResetTime']);
    assert.deepEqual([p['EstimatedPreparationTime'], p['EstimatedRunTime'], p['EstimatedResetTime']], ['', '', '']);
    assert.equal(p['StockDescription'], 'Halka & flanş');
    assert.equal(p['DeliveryDatetime'], '2026-12-01T00:00:00');
    assert.equal(p['IsPassive'], 'false');
    assert.equal(sahte.cagrilar.some((c) => c.parametreler['ErpID'] === String(ikinci)), false, 'eşlemesiz istasyon gitmez');

    // Değişmeyen iş emri yeniden gönderilmez.
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 });
    assert.equal(sahte.cagrilar.length, 0);

    // SmartES'te süre elle girilir; adet değişince iş emri SmartES'teki süreyle aynen gider (ezilmez).
    const smartesKaydi = sahte.isEmirleri.get(p['WorkOrdersNo']!)!;
    Object.assign(smartesKaydi, { EstimatedPreparationTime: '900', EstimatedRunTime: '00:01:06', EstimatedResetTime: '6' });
    await ortam!.sahip.sorgu('UPDATE uretim_emri SET adet = 25 WHERE id = $1', [uretimEmriId]);
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
    const degisen = sahte.cagrilar.find((c) => c.metot === 'WorkOrdersCreateUpdate')!.parametreler;
    assert.deepEqual([degisen['Quantity'], degisen['EstimatedPreparationTime'], degisen['EstimatedRunTime'], degisen['EstimatedResetTime']], ['25', '900', '66', '6']);
    assert.equal('QuantityUpdate' in degisen, false);

    // Adet yine değişir, SmartES reddeder: iş emri durur, son başarılı özet korunur; "Yeniden gönder" sonrası deneme de QuantityUpdate true taşır.
    await ortam!.sahip.sorgu('UPDATE uretim_emri SET adet = 24 WHERE id = $1', [uretimEmriId]);
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'skaler', etkilenen: 0, hata: 'Kilitli' }));
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 1 });
    simdi += 2 * 60_000;
    sahte.isleyiciler.delete('WorkOrdersCreateUpdate');
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 }, 'duran iş emri kendiliğinden yinelenmez');
    assert.equal(sahte.cagrilar.length, 0);
    const yg = await yenidenGonder([ilk]);
    assert.equal(yg.statusCode, 200, yg.body);
    assert.deepEqual(yg.json(), { sirada: 1, durmayan: 0, listeDisi: 0 });
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
    const yeniden = sahte.cagrilar.find((c) => c.metot === 'WorkOrdersCreateUpdate')!.parametreler;
    assert.equal(yeniden['Quantity'], '24');
    await ortam!.sahip.sorgu('UPDATE uretim_emri SET adet = 25 WHERE id = $1', [uretimEmriId]);
    assert.equal((await gonderimTuru(vt(), turOrtami())).tur, 'islendi');
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 });
    assert.equal(sahte.cagrilar.length, 0);

    // İptal edilen emrin gönderilmiş iş emri pasif olarak kapatılır; silme çağrılmaz. Kapanış reddedilirse durur, izlemede Durdu görünür,
    // kendiliğinden yinelenmez; "Yeniden gönder" sonrası kapanış gider.
    await iptalEt(uretimEmriId);
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'skaler', etkilenen: 0, hata: 'Kilitli' }));
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 1 });
    const izlenen = ((await istek('GET', '/smartes/giden/sorunlar')).json() as SmartesGidenIzlemeCevabi).belgeler;
    assert.deepEqual(izlenen.filter((b) => b.isEmriId === ilk).map((b) => b.durdu), [true]);
    // 4947: satır emrin numarasını taşır; yer yalnız Üretim Emirleri'ni görebilene.
    const emirNo = (await vt().tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [uretimEmriId]))!.no;
    assert.deepEqual(izlenen.find((b) => b.isEmriId === ilk)?.kayit, { no: emirNo, tarih: null, firma: null, yol: `/uretim-emirleri/${String(uretimEmriId)}` });
    const goremeyen = (await vt().tx((db) => gidenIzleme(db, ['saglik.ayrinti-oku']))).belgeler.find((b) => b.isEmriId === ilk);
    assert.deepEqual(goremeyen?.kayit, { no: emirNo, tarih: null, firma: null, yol: null });
    simdi += 3 * 3_600_000;
    sahte.isleyiciler.delete('WorkOrdersCreateUpdate');
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 }, 'duran kapanış yinelenmez');
    assert.equal(sahte.cagrilar.length, 0);
    assert.deepEqual((await yenidenGonder([ilk])).json(), { sirada: 1, durmayan: 0, listeDisi: 0 });
    const k = await gonderimTuru(vt(), turOrtami());
    assert.deepEqual(k, { tur: 'islendi', gonderilen: 0, kapanan: 1, hatali: 0 });
    const kapanis = sahte.cagrilar.find((c) => c.metot === 'WorkOrdersCreateUpdate')!.parametreler;
    assert.equal(kapanis['ErpID'], String(ilk));
    assert.equal(kapanis['IsPassive'], 'true');
    assert.equal(kapanis['IsDone'], 'false');
    assert.equal(kapanis['Quantity'], '25');
    assert.equal(kapanis['EstimatedRunTime'], '66', 'kapanışta da SmartES\'teki süre korunur');
    assert.deepEqual(Object.keys(kapanis), Object.keys(p), 'kapanış aynı parametrelerle, servisin sırasında gider');
    assert.equal(sahte.cagrilar.some((c) => /Delete/.test(c.metot)), false);
    assert.equal((await vt().tek<{ durum: string }>('SELECT durum FROM smartes_giden WHERE is_emri_id = $1', [ilk]))?.durum, 'kapandi');
    // Kapanmış iş emri bir daha gönderilmez.
    sahte.cagrilar.length = 0;
    await gonderimTuru(vt(), turOrtami());
    assert.equal(sahte.cagrilar.length, 0);
  });

  test('4529: servis tanımında kodun adı yoksa iş emri gönderilmez, neden günlükte; servis tanımı okunamazsa da gönderilmez', async () => {
    const { uretimEmriId } = await emirKur();
    sahte.wsdlParametreleri = { ...sahte.wsdlParametreleri, WorkOrdersCreateUpdate: SERVIS_IS_EMRI_ADLARI.filter((a) => a !== 'WorkOrdersNo') };
    const r = await gonderimTuru(vt(), turOrtami());
    assert.equal(r.tur, 'atlandi');
    if (r.tur === 'atlandi') assert.match(r.ileti, /serviste olmayan ad WorkOrdersNo/);
    assert.equal(sahte.cagrilar.some((c) => c.metot === 'WorkOrdersCreateUpdate'), false);
    await temizle(uretimEmriId);
  });

  test('4529: 16.12 numarasız gönderilmiş adım (eski adlı özet) güncellenmez ve kapatılmaz, rozeti durdu; yeni adım CORE numarasıyla gider', async () => {
    const { uretimEmriId, ilk } = await emirKur();
    const eskiOzet = JSON.stringify([['WorkOrderNo', 'ORN-ESKI-10'], ['Quantity', 5], ['Multipler', 1], ['EstimatedRunTime', 30], ['IsPassive', false], ['IsDone', false]]);
    await ortam!.sahip.sorgu(
      "INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, durum, deneme_sayisi, ardisik_hata, son_deneme, ozet) VALUES ($1, 'ORN-ESKI-10', 'gonderildi', 1, 0, now(), $2)",
      [ilk, eskiOzet]);
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 });
    assert.equal(sahte.cagrilar.some((c) => c.metot === 'WorkOrdersCreateUpdate'), false, 'adet farkı olsa da güncelleme gitmez');
    const rozet = ((await istek('GET', `/smartes/emir-durumlari?emir=${uretimEmriId}`)).json() as { emirler: { adimlar: { isEmriId: number; durum: string | null; neden: string | null }[] }[] })
      .emirler[0]?.adimlar.find((a) => a.isEmriId === ilk);
    assert.deepEqual([rozet?.durum, rozet?.neden], ['durdu', ESLESMEMIS_ILETISI]);
    await iptalEt(uretimEmriId);
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 }, 'iptal edilse de kapanış gitmez');
    assert.equal((await vt().tek<{ ozet: string }>('SELECT ozet FROM smartes_giden WHERE is_emri_id = $1', [ilk]))?.ozet, eskiOzet);
    await ortam!.sahip.sorgu('DELETE FROM smartes_giden WHERE is_emri_id = $1', [ilk]);
  });

  test('4529: süre gönderimi açıkken süreler saniye ve parça başı gider; ayar değişince açık adım bir kez yeniden gider; kapalıyken süre değişmesi göndermez', async () => {
    const { uretimEmriId, ilk } = await emirKur();
    const sure = (p: Record<string, string>) => [p['EstimatedPreparationTime'], p['EstimatedRunTime'], p['EstimatedResetTime']];
    const giden = () => sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersCreateUpdate').map((c) => c.parametreler);
    assert.deepEqual((await gonderimTuru(vt(), turOrtami())).tur, 'islendi');
    assert.deepEqual(sure(giden()[0]!), ['', '', '']);
    // Kapalıyken iş emrinin süresi değişir: gönderim tetiklenmez.
    await ortam!.sahip.sorgu('UPDATE uretim_emirleri_is_emri SET ayar_suresi_dk = 40 WHERE id = $1', [ilk]);
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 });
    // Açılınca açık adım bir kez yeni süreyle gider (ayar 40 dk -> 2400 sn, birim 1,5 dk -> 90 sn, adetle çarpılmaz), sonra gitmez.
    assert.equal((await istek('POST', '/ayarlar/smartes.sure-gonderimi/degistir', { deger: true })).statusCode, 200);
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
    assert.deepEqual(sure(giden()[0]!), ['2400', '90', '0']);
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 });
    // Açıkken süre değişmesi gönderilir.
    await ortam!.sahip.sorgu('UPDATE uretim_emirleri_is_emri SET birim_sure_dk = 2 WHERE id = $1', [ilk]);
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
    assert.deepEqual(sure(giden()[0]!), ['2400', '120', '0']);
    // Rotada değişim süresi varsa (bağdan) yenileme süresidir, üretim birim - değişim: SmartES toplamı adet x birim kalır.
    rotaSureCozucusuKaydet(async (_db, istekler) => istekler.map(() => new Map([[10, { degisimSuresiDk: 0.5 }]])));
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
    assert.deepEqual(sure(giden().at(-1)!), ['2400', '90', '30']);
    rotaSureCozucusuKaydet(null);
    // Kapatılınca bir kez yeniden gider; SmartES'teki süre (elle değiştirilmiş) aynen korunur.
    Object.assign(sahte.isEmirleri.get(giden()[0]!['WorkOrdersNo']!)!, { EstimatedRunTime: '77' });
    assert.equal((await istek('POST', '/ayarlar/smartes.sure-gonderimi/degistir', { deger: false })).statusCode, 200);
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
    assert.deepEqual(sure(giden().at(-1)!), ['2400', '77', '30']);
    await temizle(uretimEmriId);
  });

  test('4529 D2: 16.12 SMRT kaydı önizlenir, istenince CORE numarasına çevrilir, süre 0 yazılır, özet yeni biçime geçer; tek olmayan çevrilmez; yetki', async () => {
    const { uretimEmriId, ilk } = await emirKur(true);
    // 16.12'yi kur: iki adım normal gider, sonra özetleri eski adlara, SmartES kayıtları SMRT numarasına çevrilir.
    assert.equal((await gonderimTuru(vt(), turOrtami())).tur, 'islendi');
    const satirlar = await vt().sorgu<{ is_emri_id: number; ozet: string }>('SELECT is_emri_id, ozet FROM smartes_giden WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1) ORDER BY is_emri_id', [uretimEmriId]);
    assert.equal(satirlar.length, 2);
    const eskiAd = (o: string) => o.replace('"WorkOrdersNo"', '"WorkOrderNo"').replace('"WorkOrdersDate"', '"WorkOrderDate"').replace('"Multiplier"', '"Multipler"')
      .replace('["EstimatedPreparationTime",0]', '["EstimatedPreparationTime",13]').replace('["EstimatedRunTime",0]', '["EstimatedRunTime",30]');
    const smrt = new Map<number, string>();
    for (const [i, r] of satirlar.entries()) {
      const o = JSON.parse(r.ozet) as [string, unknown][];
      // Kapalı ayarda özet süre taşımaz; 16.12 özeti taşıyordu.
      const tam = JSON.stringify([...o.slice(0, 8), ['EstimatedPreparationTime', 0], ['EstimatedRunTime', 0], ['EstimatedResetTime', 0], ...o.slice(8)]);
      await vt().sorgu('UPDATE smartes_giden SET ozet = $2 WHERE is_emri_id = $1', [r.is_emri_id, eskiAd(tam)]);
      const no = String(o[0]?.[1]);
      const kayit = sahte.isEmirleri.get(no)!;
      sahte.isEmirleri.delete(no);
      const yeni = `SMRT0000000016${i + 5}`;
      sahte.isEmirleri.set(yeni, { ...kayit, ID: String(165 + i), WorkOrdersNo: yeni, EstimatedRunTime: '1800' });
      smrt.set(r.is_emri_id, yeni);
    }
    const ikinci = satirlar[1]!.is_emri_id;
    // İkinci adımın eşi iki tane: çevrilmez.
    const ikiz = sahte.isEmirleri.get(smrt.get(ikinci)!)!;
    sahte.isEmirleri.set('SMRT00000000199', { ...ikiz, ID: '199', WorkOrdersNo: 'SMRT00000000199' });

    // Uç yetki ister; testte servis adresi (ortam değişkeni) yok: uç "bağlantı kapalı" der, önizleme servisle turun istemcisiyle okunur.
    assert.equal((await istek('GET', '/smartes/numara-duzeltme', undefined, okuyucu)).statusCode, 403);
    const uctan = await istek('GET', '/smartes/numara-duzeltme');
    assert.equal(uctan.statusCode, 200, uctan.body);
    assert.deepEqual([(uctan.json() as { hazir: boolean }).hazir, (uctan.json() as { adimlar: unknown[] }).adimlar.length], [false, 2]);
    const onizle = () => numaraOnizlemesi(vt(), turOrtami().istemci);
    // 4584 (Test M1): stok listesi okunamazsa iş emirleri okunamamış sayılır; boş SmartES listesi gibi "eşleşmedi" denmez.
    sahte.isleyiciler.set('StocksList', () => ({ tur: 'fault', ileti: 'ORN liste hatası' }));
    const hatali = await onizle();
    assert.deepEqual([hatali.hazir, hatali.adimlar.every((a) => a.smartesNo === null)], [false, true]);
    assert.match(hatali.ileti ?? '', /SmartES iş emirleri okunamadı: StocksList/);
    // 4599 (Test tur 1): stok listesi boş gelirse (iki deneme) ve iş emirleri STOCK_ID taşıyorsa okuma hatadır, stoksuz eşleşme denenmez.
    sahte.isleyiciler.set('StocksList', () => tablo([]));
    const bosListe = await onizle();
    assert.equal(bosListe.hazir, false);
    assert.match(bosListe.ileti ?? '', /SmartES iş emirleri okunamadı: StocksList boş geldi, ama \d+ iş emri STOCK_ID taşıyor/);
    sahte.isleyiciler.delete('StocksList');
    const onizleme = await onizle();
    assert.equal(onizleme.hazir, true, JSON.stringify(onizleme));
    const bul = (id: number) => onizleme.adimlar.find((a) => a.isEmriId === id)!;
    assert.deepEqual([bul(ilk).durum, bul(ilk).smartesNo], ['cevrilecek', smrt.get(ilk)]);
    assert.match(bul(ilk).hedefNo, /-10$/);
    assert.equal(bul(ikinci).durum, 'coklu');
    assert.equal(sahte.cagrilar.some((c) => c.metot === 'WorkOrdersNumberErpIDUpdate'), false, 'önizleme yazmaz');

    const cevir = (adimlar: unknown, c = yonetici) => app.inject({ method: 'POST', url: '/api/smartes/numara-duzeltme/cevir', headers: { cookie: c, 'istek-kimligi': randomUUID() }, payload: { adimlar } });
    assert.equal((await cevir([{ isEmriId: ilk, smartesNo: smrt.get(ilk) }], okuyucu)).statusCode, 403);
    const c1 = await cevir([{ isEmriId: ilk, smartesNo: smrt.get(ilk) }, { isEmriId: ikinci, smartesNo: smrt.get(ikinci) }]);
    assert.equal(c1.statusCode, 200, c1.body);
    assert.deepEqual(c1.json(), { sirada: 2, atlanan: 0 });
    // Numara düzeltmesi gönderim isteği beklemez: gönderim elleyken de sıradaki turda işlenir.
    await gonderimKipi('elle');
    sahte.cagrilar.length = 0;
    const r = await gonderimTuru(vt(), turOrtami());
    await gonderimKipi('otomatik');
    assert.equal(r.tur === 'islendi' ? r.cevrilen : null, 1);
    const numara = sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersNumberErpIDUpdate').map((c) => c.parametreler);
    const ilkOzet = new Map(JSON.parse(satirlar[0]!.ozet) as [string, unknown][]);
    assert.deepEqual(numara, [{
      WorkOrderNo: smrt.get(ilk), WorkstationCode: ilkOzet.get('WorkstationCode'), StockNo: ilkOzet.get('StockNo'), OperationCode: ilkOzet.get('OperationCode'),
      NewWorkOrderNo: bul(ilk).hedefNo, ErpID: String(ilk),
    }]);
    const numaraCagrisi = sahte.cagrilar.find((c) => c.metot === 'WorkOrdersNumberErpIDUpdate')!;
    assert.deepEqual(Object.keys(numaraCagrisi.parametreler), [...SERVIS_NUMARA_ADLARI], 'WSDL sırası');
    assert.equal(sahte.isEmirleri.get(bul(ilk).hedefNo)?.['ErpID'], String(ilk), 'SmartES kaydı CORE numarası ve ERP kimliğiyle');
    const sure = sahte.cagrilar.find((c) => c.metot === 'WorkOrdersCreateUpdate' && c.parametreler['WorkOrdersNo'] === bul(ilk).hedefNo)!.parametreler;
    assert.deepEqual([sure['EstimatedPreparationTime'], sure['EstimatedRunTime'], sure['EstimatedResetTime'], sure['Multiplier']], ['0', '0', '0', '1']);
    assert.equal('QuantityUpdate' in sure, false);
    const ozet = async (id: number) => (await vt().tek<{ ozet: string }>('SELECT ozet FROM smartes_giden WHERE is_emri_id = $1', [id]))!.ozet;
    assert.equal((await ozet(ilk)).includes('"WorkOrdersNo"'), true, 'özet yeni biçimde');
    assert.equal((await ozet(ikinci)).includes('"WorkOrderNo"'), true, 'tek olmayan çevrilmedi');
    const sonra = await onizle();
    assert.deepEqual(sonra.adimlar.map((a) => a.isEmriId), [ikinci]);
    assert.match(sonra.adimlar[0]?.sonDeneme ?? '', /2 iş emri var/);
    assert.equal(sonra.adimlar[0]?.sirada, false);
    // Sonraki tur çevrilen adımı yeni özetle değerlendirir: değişiklik yoksa göndermez; SmartES'te ikinci iş emri açılmaz.
    sahte.cagrilar.length = 0;
    await gonderimTuru(vt(), turOrtami());
    assert.equal(sahte.cagrilar.some((c) => c.metot === 'WorkOrdersCreateUpdate' && c.parametreler['ErpID'] === String(ilk)), false);
    // Önizlemeden sonra SmartES kaydı değişmişse çevrilmez.
    sahte.isEmirleri.delete('SMRT00000000199');
    assert.equal((await cevir([{ isEmriId: ikinci, smartesNo: 'SMRT00000000999' }])).statusCode, 200);
    sahte.cagrilar.length = 0;
    await gonderimTuru(vt(), turOrtami());
    assert.equal(sahte.cagrilar.some((c) => c.metot === 'WorkOrdersNumberErpIDUpdate'), false);
    assert.match((await onizle()).adimlar[0]?.sonDeneme ?? '', /önizlemeden sonra değişti/);
    // Bekleyen adım yokken istek 409.
    assert.equal((await cevir([{ isEmriId: ilk, smartesNo: 'X' }])).statusCode, 409);
    await temizle(uretimEmriId);
  });

  test('4529 D2: SmartES çevirdi ama CORE yazılamadan kaldıysa yeniden çalıştırma SmartES\'e ikinci çevirme göndermez, yalnız CORE\'u yazar', async () => {
    const { uretimEmriId, ilk } = await emirKur();
    assert.equal((await gonderimTuru(vt(), turOrtami())).tur, 'islendi');
    const o = (await vt().tek<{ ozet: string }>('SELECT ozet FROM smartes_giden WHERE is_emri_id = $1', [ilk]))!.ozet;
    await vt().sorgu('UPDATE smartes_giden SET ozet = $2 WHERE is_emri_id = $1', [ilk, o.replace('"WorkOrdersNo"', '"WorkOrderNo"')]);
    const hedef = String((JSON.parse(o) as [string, unknown][])[0]?.[1]);
    const on = await numaraOnizlemesi(vt(), turOrtami().istemci);
    assert.deepEqual(on.adimlar.map((a) => [a.isEmriId, a.durum, a.smartesNo]), [[ilk, 'smartes-cevrilmis', hedef]]);
    const c = await app.inject({ method: 'POST', url: '/api/smartes/numara-duzeltme/cevir', headers: { cookie: yonetici, 'istek-kimligi': randomUUID() }, payload: { adimlar: [{ isEmriId: ilk, smartesNo: hedef }] } });
    assert.equal(c.statusCode, 200, c.body);
    sahte.cagrilar.length = 0;
    const r = await gonderimTuru(vt(), turOrtami());
    assert.equal(r.tur === 'islendi' ? r.cevrilen : null, 1);
    assert.equal(sahte.cagrilar.some((x) => x.metot === 'WorkOrdersNumberErpIDUpdate'), false);
    assert.equal((await vt().tek<{ ozet: string }>('SELECT ozet FROM smartes_giden WHERE is_emri_id = $1', [ilk]))!.ozet.includes('"WorkOrdersNo"'), true);
    await temizle(uretimEmriId);
  });

  test('4529 D2: SmartES numara çevirmeyi reddederse adım çevrilmez, özet eski biçimde kalır, neden "SmartES reddetti" görünür', async () => {
    const { uretimEmriId, ilk } = await emirKur();
    assert.equal((await gonderimTuru(vt(), turOrtami())).tur, 'islendi');
    const o = (await vt().tek<{ ozet: string }>('SELECT ozet FROM smartes_giden WHERE is_emri_id = $1', [ilk]))!.ozet;
    const eski = o.replace('"WorkOrdersNo"', '"WorkOrderNo"');
    await vt().sorgu('UPDATE smartes_giden SET ozet = $2 WHERE is_emri_id = $1', [ilk, eski]);
    const no = String((JSON.parse(o) as [string, unknown][])[0]?.[1]);
    const kayit = sahte.isEmirleri.get(no)!;
    sahte.isEmirleri.delete(no);
    sahte.isEmirleri.set('SMRT0000000000190', { ...kayit, ID: '190', WorkOrdersNo: 'SMRT0000000000190' });
    sahte.isleyiciler.set('WorkOrdersNumberErpIDUpdate', () => ({ tur: 'skaler', etkilenen: 0, hata: 'ORN kayıt kilitli' }));
    try {
      const on = await numaraOnizlemesi(vt(), turOrtami().istemci);
      assert.deepEqual(on.adimlar.map((a) => [a.isEmriId, a.durum, a.smartesNo]), [[ilk, 'cevrilecek', 'SMRT0000000000190']]);
      const c = await app.inject({ method: 'POST', url: '/api/smartes/numara-duzeltme/cevir', headers: { cookie: yonetici, 'istek-kimligi': randomUUID() }, payload: { adimlar: [{ isEmriId: ilk, smartesNo: 'SMRT0000000000190' }] } });
      assert.equal(c.statusCode, 200, c.body);
      const r = await gonderimTuru(vt(), turOrtami());
      assert.equal(r.tur === 'islendi' ? (r.cevrilen ?? 0) : null, 0);
      assert.equal((await vt().tek<{ ozet: string }>('SELECT ozet FROM smartes_giden WHERE is_emri_id = $1', [ilk]))!.ozet, eski);
      assert.equal(sahte.isEmirleri.has('SMRT0000000000190'), true);
      const sonra = await numaraOnizlemesi(vt(), turOrtami().istemci);
      assert.match(sonra.adimlar[0]?.sonDeneme ?? '', /SmartES reddetti/);
      assert.equal(sonra.adimlar[0]?.sirada, false);
    } finally {
      sahte.isleyiciler.delete('WorkOrdersNumberErpIDUpdate');
      sahte.isEmirleri.delete('SMRT0000000000190');
      await temizle(uretimEmriId);
    }
  });

  test('4531 D1: kartta SmartES kodu varsa iş emri o stokla gider; kod girilince açık adımlar bir kez yeniden gider; kod yoksa CORE stok kodu', async () => {
    const { uretimEmriId, ilk, kart } = await emirKur(true);
    const stoklar = () => new Map(sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersCreateUpdate').map((c) => [c.parametreler['ErpID'], c.parametreler['StockNo']]));
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 2, kapanan: 0, hatali: 0 });
    const coreKodu = stoklar().get(String(ilk));
    assert.match(coreKodu ?? '', /^SMS-/);
    await vt().tx((db) => smartesKoduYaz(db, yoneticiId, { no: kart }, 'ORN-ESKI-7', null));
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 2, kapanan: 0, hatali: 0 });
    assert.deepEqual([...new Set(stoklar().values())], ['ORN-ESKI-7']);
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 }, 'değişmeyen yeniden gitmez');
    await vt().tx((db) => smartesKoduYaz(db, yoneticiId, { no: kart }, null, null));
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 2, kapanan: 0, hatali: 0 });
    assert.deepEqual([...new Set(stoklar().values())], [coreKodu]);
    await temizle(uretimEmriId);
  });

  test('4584 md4: proje gönderimi kapalıyken ProjectCode gitmez; açılınca SmartES\'te olmayan proje bir kez açılır, iş emri proje koduyla proje metoduna gider ve aynı metotla kapanır', async () => {
    const onceki = simdi;
    const { uretimEmriId, ilk } = await emirKur();
    const projeKodu = (await ortam!.sahip.tek<{ kod: string }>('SELECT kod FROM projeler_proje WHERE id = $1', [denemeProjeId]))!.kod;
    const cagri = (metot: string) => sahte.cagrilar.filter((c) => c.metot === metot).map((c) => c.parametreler);
    const projeOrtami = (): TurOrtami => ({ ...turOrtami(), niyetler: new Set() });
    try {
      // Kapalı: eski metot, ProjectCode yok; proje tanımı gitmez.
      assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
      assert.equal(cagri('WorkOrdersCreateUpdate')[0]?.['ProjectCode'], undefined);
      assert.equal(cagri(IS_EMRI_PROJE_METODU).length, 0);
      assert.equal((await tanimTuru(vt(), projeOrtami())).tur, 'akis-kapali');
      assert.equal(cagri('ProjectCreateUpdate').length, 0);

      // 4651: açık, proje SmartES'te yok: gönderim turu proje tanımını 15 dk'lık turu beklemeden açtırır (yalnız proje; tanım anahtarı
      // kapalı), iş emri aynı turda proje koduyla gider. Proje bir kez açılır; ikinci tur ne projeyi ne iş emrini yeniden gönderir.
      assert.equal((await istek('POST', '/ayarlar/smartes.proje-gonderimi/degistir', { deger: true })).statusCode, 200);
      sahte.cagrilar.length = 0;
      assert.deepEqual(await gonderimTuru(vt(), projeOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
      assert.equal(cagri('WorkStationCreateUpdate').length + cagri('StockCreateUpdate').length, 0);
      assert.ok(cagri('ProjectList').length >= 1);
      assert.equal(cagri('ProjectList')[0]?.['Code'], '', 'liste Code parametresiyle (boş: bütün projeler) istenir');
      assert.deepEqual(cagri('ProjectCreateUpdate').filter((p) => p['Code'] === projeKodu), [{ ID: '0', Code: projeKodu, Name: 'Deneme proje', IsPassive: 'false' }]);
      assert.ok(sahte.projeler.has(projeKodu));
      const sira = sahte.cagrilar.map((c) => c.metot);
      assert.ok(sira.indexOf('ProjectCreateUpdate') < sira.indexOf(IS_EMRI_PROJE_METODU), 'önce proje, hemen ardından iş emri');
      assert.equal(cagri('WorkOrdersCreateUpdate').length, 0);
      assert.equal(cagri(IS_EMRI_PROJE_METODU)[0]?.['ProjectCode'], projeKodu);
      assert.equal(cagri(IS_EMRI_PROJE_METODU)[0]?.['ErpID'], String(ilk));
      // 4664: gönderilmiş iş emri (süreleri SmartES'te boş) proje açılınca da güncellenir; süreler boş gider, 0 gitmez.
      assert.deepEqual(sahte.cagrilar.find((c) => c.metot === IS_EMRI_PROJE_METODU)?.bos, [...SURE_ADLARI_SERVIS]);
      // 4651: canlı servisin SOAPAction'ı (gerçek ad; aşırı yükün operation adı değil).
      assert.equal(sahte.cagrilar.find((c) => c.metot === IS_EMRI_PROJE_METODU)?.soapAction, '"http://tempuri.org/WorkOrdersCreateUpdateWithExtraDescriptionAndProjectCode"');
      sahte.cagrilar.length = 0;
      assert.deepEqual(await gonderimTuru(vt(), projeOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 });
      await tanimTuru(vt(), projeOrtami());
      assert.equal(cagri('ProjectCreateUpdate').length, 0, 'açılmış proje yeniden açılmaz');

      // İptal: proje metodunun adları tutmazsa kapanış bu tur gitmez (eski metoda da düşmez); tutunca özetteki proje koduyla aynı metottan pasif gider.
      await iptalEt(uretimEmriId);
      const projeAdlari = sahte.wsdlParametreleri[IS_EMRI_PROJE_METODU];
      sahte.wsdlParametreleri[IS_EMRI_PROJE_METODU] = SERVIS_IS_EMRI_ADLARI;
      sahte.cagrilar.length = 0;
      assert.equal((await gonderimTuru(vt(), turOrtami())).tur, 'islendi');
      assert.equal(sahte.cagrilar.filter((c) => c.metot.startsWith('WorkOrdersCreateUpdate') && c.parametreler['ErpID'] === String(ilk)).length, 0);
      // 5424: adlar tutmayınca neden yazılır ve iş beklemeye girer; kişi yeniden seçince ve adlar tutunca gider.
      const giden = () => ortam!.sahip.tek<{ durum: string; hata: string | null }>('SELECT durum, son_hata AS hata FROM smartes_giden WHERE is_emri_id = $1', [ilk]);
      const yazilan = await giden();
      assert.equal(yazilan?.durum, 'hata');
      assert.match(yazilan?.hata ?? '', new RegExp(IS_EMRI_PROJE_METODU));
      await ortam!.sahip.sorgu('INSERT INTO smartes_eski_acik (is_emri_id, istendi) VALUES ($1, now())', [ilk]);
      await vt().tx((db) => eskiAcikIste(db, [ilk!], new Date(simdi)));
      if (projeAdlari !== undefined) sahte.wsdlParametreleri[IS_EMRI_PROJE_METODU] = projeAdlari;
      sahte.cagrilar.length = 0;
      assert.equal((await gonderimTuru(vt(), turOrtami())).tur, 'islendi');
      const kapanis = cagri(IS_EMRI_PROJE_METODU).find((p) => p['ErpID'] === String(ilk));
      assert.equal(kapanis?.['IsPassive'], 'true');
      assert.equal(kapanis?.['ProjectCode'], projeKodu);
      assert.deepEqual(sahte.cagrilar.find((c) => c.metot === IS_EMRI_PROJE_METODU && c.parametreler['ErpID'] === String(ilk))?.bos, [...SURE_ADLARI_SERVIS]);
      assert.equal(cagri('WorkOrdersCreateUpdate').some((p) => p['ErpID'] === String(ilk)), false);
    } finally {
      simdi = onceki;
      // Erken düşen denemede emir açık kalmasın (sonraki testlerin sayıları); iptal edilmişse hata yok sayılır.
      await iptalEt(uretimEmriId).catch(() => undefined);
      await istek('POST', '/ayarlar/smartes.proje-gonderimi/degistir', { deger: false });
      await ortam!.sahip.sorgu("DELETE FROM smartes_tanim_giden WHERE tur = 'proje'");
      sahte.projeler.clear();
      await ortam!.sahip.sorgu('DELETE FROM smartes_giden WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [uretimEmriId]);
    }
  });

  test('5424: proje metodunun adları tutmazken bekleyen işler tur sınırını doldurmaz; ardından gelen projesiz iş kapanır', async () => {
    const emirler: { uretimEmriId: number; ilk: number }[] = [];
    const projeAdlari = sahte.wsdlParametreleri[IS_EMRI_PROJE_METODU]!;
    const durumlar = async () => (await ortam!.sahip.sorgu<{ durum: string }>(
      'SELECT durum FROM smartes_giden WHERE is_emri_id = ANY($1::int[]) ORDER BY is_emri_id', [emirler.map((e) => e.ilk)])).map((x) => x.durum);
    try {
      assert.equal((await istek('POST', '/ayarlar/smartes.proje-gonderimi/degistir', { deger: true })).statusCode, 200);
      for (let i = 0; i < GONDERIM_TUR_SINIRI; i++) emirler.push(await emirKur());
      const ortam1: TurOrtami = { ...turOrtami(), niyetler: new Set() };
      await gonderimTuru(vt(), ortam1);
      assert.equal(sahte.cagrilar.filter((c) => c.metot === IS_EMRI_PROJE_METODU && emirler.some((e) => String(e.ilk) === c.parametreler['ErpID'])).length, GONDERIM_TUR_SINIRI);
      assert.equal((await istek('POST', '/ayarlar/smartes.proje-gonderimi/degistir', { deger: false })).statusCode, 200);
      for (const e of emirler) await iptalEt(e.uretimEmriId);
      sahte.wsdlParametreleri[IS_EMRI_PROJE_METODU] = SERVIS_IS_EMRI_ADLARI;
      const projesiz = await emirKur();
      emirler.push(projesiz);
      await gonderimTuru(vt(), turOrtami());
      assert.equal((await durumlar()).at(-1), 'gonderildi');
      await iptalEt(projesiz.uretimEmriId);
      await gonderimTuru(vt(), turOrtami());
      assert.deepEqual(await durumlar(), [...Array.from({ length: GONDERIM_TUR_SINIRI }, () => 'hata'), 'kapandi']);
      // Adlar düzelse de iş bekleme dolmadan yeniden okunmaz; dolunca kimse seçmeden kapanır.
      sahte.wsdlParametreleri[IS_EMRI_PROJE_METODU] = projeAdlari;
      const onceki = simdi;
      try {
        await gonderimTuru(vt(), turOrtami());
        assert.equal((await durumlar()).filter((d) => d === 'hata').length, GONDERIM_TUR_SINIRI, 'bekleme sürüyor');
        simdi += 60 * 60_000;
        await gonderimTuru(vt(), turOrtami());
        assert.deepEqual(await durumlar(), Array.from({ length: GONDERIM_TUR_SINIRI + 1 }, () => 'kapandi'));
      } finally { simdi = onceki; }
    } finally {
      sahte.wsdlParametreleri[IS_EMRI_PROJE_METODU] = projeAdlari;
      for (const e of emirler) await iptalEt(e.uretimEmriId).catch(() => undefined);
      await ortam!.sahip.sorgu('DELETE FROM smartes_giden WHERE is_emri_id = ANY($1::int[])', [emirler.map((e) => e.ilk)]);
      await ortam!.sahip.sorgu("DELETE FROM smartes_tanim_giden WHERE tur = 'proje'");
      sahte.projeler.clear();
      await istek('POST', '/ayarlar/smartes.proje-gonderimi/degistir', { deger: false });
    }
  });

  test('4651 D3: ayar değişince tur beklemeden çalışır; proje açılamazsa adım "Proje açılıyor" bekler, deneme sayılmaz; proje açılınca iş emri aynı turda gider', async () => {
    const onceki = simdi;
    const { uretimEmriId, ilk } = await emirKur();
    const projeKodu = (await ortam!.sahip.tek<{ kod: string }>('SELECT kod FROM projeler_proje WHERE id = $1', [denemeProjeId]))!.kod;
    const satir = () => ortam!.sahip.tek<{ durum: string; deneme_sayisi: number; ardisik_hata: number; son_hata: string | null; son_deneme: Date }>(
      'SELECT durum, deneme_sayisi, ardisik_hata, son_hata, son_deneme FROM smartes_giden WHERE is_emri_id = $1', [ilk]);
    const rozet = async () => smartesEmirDurumlariCevabi.parse(await vt().tx((db) => emirDurumlari(db, [uretimEmriId], turOrtami().istemci)))
      .emirler[0]?.adimlar.find((a) => a.isEmriId === ilk);
    // Süreç belleği (niyetler) turlar arasında aynıdır: canlıdaki gibi tek ortam.
    const ortam1: TurOrtami = { ...turOrtami(), niyetler: new Set() };
    const projeOrtami = (): TurOrtami => ortam1;
    const bag = ayarlarBaglari().find((b) => b.ad === 'ayar değişti -> SmartES gönderim tetiği');
    assert.ok(bag !== undefined && !bag.eksik);
    bag.kur();
    const saat = () => new Date(simdi);
    gonderimTetiginiSifirla(saat);
    try {
      // İlk tik (yeniden açılış) adımı projesiz gönderir.
      assert.equal((await gonderimTiki(vt(), saat, projeOrtami())), undefined);
      assert.equal((await satir())?.durum, 'gonderildi');
      sahte.isleyiciler.set('ProjectList', () => ({ tur: 'fault', ileti: 'ORN liste hatası' }));
      // İstasyon ve stok tanım anahtarı da açık: gönderim turu yine yalnız proje tanımını açtırır.
      assert.equal((await istek('POST', '/ayarlar/smartes.tanim-gonderimi/degistir', { deger: true })).statusCode, 200);
      assert.equal((await istek('POST', '/ayarlar/smartes.proje-gonderimi/degistir', { deger: true })).statusCode, 200);
      const istasyonStok = (['istasyon', 'stok'] as const).flatMap((t) => [TANIM_METOTLARI[t], TANIM_LISTE_METOTLARI[t]]);
      sahte.cagrilar.length = 0;
      simdi += 6_000;
      await gonderimTiki(vt(), saat, projeOrtami());
      assert.ok(sahte.cagrilar.some((c) => c.metot === 'ProjectList'), 'ayar değişti olayı turu 5 dk beklemeden çalıştırır; tur projeyi açmayı dener');
      assert.deepEqual(sahte.cagrilar.filter((c) => istasyonStok.includes(c.metot)).map((c) => c.metot), [], 'gönderim turu istasyon ve stok tanımı göndermez');
      assert.equal(sahte.cagrilar.filter((c) => c.metot.startsWith('WorkOrdersCreateUpdate')).length, 0);
      const bekleyen = await satir();
      assert.equal(bekleyen?.son_hata, `Proje açılıyor: SmartES'te ${projeKodu} projesinin açılması bekleniyor`);
      assert.equal(bekleyen?.deneme_sayisi, 1, 'bekleme deneme sayılmaz');
      assert.equal(bekleyen?.ardisik_hata, 0);
      const r = await rozet();
      assert.equal(r?.durum, 'proje-bekliyor');
      assert.equal(r?.neden, `SmartES'te ${projeKodu} projesinin açılması bekleniyor`);
      // Sonraki tur yine bekler (proje yeniden denenir); sayılar artmaz.
      simdi += 60_000;
      assert.deepEqual(await gonderimTuru(vt(), projeOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 });
      assert.deepEqual(await satir(), bekleyen);
      // Liste düzelince proje açılır, iş emri aynı turda gider.
      sahte.isleyiciler.delete('ProjectList');
      simdi += 60_000;
      assert.deepEqual(await gonderimTuru(vt(), projeOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
      assert.equal(sahte.cagrilar.filter((c) => c.metot === IS_EMRI_PROJE_METODU).at(-1)?.parametreler['ProjectCode'], projeKodu);
      assert.ok(sahte.cagrilar.some((c) => c.metot === 'ProjectCreateUpdate'));
      assert.deepEqual(sahte.cagrilar.filter((c) => istasyonStok.includes(c.metot)).map((c) => c.metot), []);
      assert.equal((await rozet())?.durum, 'gonderildi');
    } finally {
      simdi = onceki;
      gonderimTetiginiSifirla();
      sahte.isleyiciler.delete('ProjectList');
      await istek('POST', '/ayarlar/smartes.tanim-gonderimi/degistir', { deger: false });
      await istek('POST', '/ayarlar/smartes.proje-gonderimi/degistir', { deger: false });
      await ortam!.sahip.sorgu("DELETE FROM smartes_tanim_giden WHERE tur = 'proje'");
      sahte.projeler.clear();
      await temizle(uretimEmriId);
    }
  });

  test('4651: metot serviste var ama parametre tanımı yoksa iş emri gitmez, ileti "parametre tanımı yok" der', async () => {
    const onceki = simdi;
    const { uretimEmriId, ilk } = await emirKur();
    const eskiAdlar = sahte.wsdlParametreleri[IS_EMRI_PROJE_METODU];
    try {
      assert.equal((await istek('POST', '/ayarlar/smartes.proje-gonderimi/degistir', { deger: true })).statusCode, 200);
      const projeKodu = (await ortam!.sahip.tek<{ kod: string }>('SELECT kod FROM projeler_proje WHERE id = $1', [denemeProjeId]))!.kod;
      sahte.projeler.set(projeKodu, { id: 78, ad: 'ORN var olan' });
      delete sahte.wsdlParametreleri[IS_EMRI_PROJE_METODU];
      simdi += 2 * 60 * 60_000;
      sahte.cagrilar.length = 0;
      assert.deepEqual(await gonderimTuru(vt(), { ...turOrtami(), niyetler: new Set() }), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 1 });
      assert.equal(sahte.cagrilar.filter((c) => c.metot.startsWith('WorkOrdersCreateUpdate')).length, 0);
      assert.equal((await ortam!.sahip.tek<{ son_hata: string }>('SELECT son_hata FROM smartes_giden WHERE is_emri_id = $1', [ilk]))?.son_hata,
        `Serviste ${IS_EMRI_PROJE_METODU} metodunun parametre tanımı yok; iş emri gönderilmez (Hazırlık kontrolü > Parametre adları)`);
    } finally {
      simdi = onceki;
      if (eskiAdlar !== undefined) sahte.wsdlParametreleri[IS_EMRI_PROJE_METODU] = eskiAdlar;
      await istek('POST', '/ayarlar/smartes.proje-gonderimi/degistir', { deger: false });
      await ortam!.sahip.sorgu("DELETE FROM smartes_tanim_giden WHERE tur = 'proje'");
      sahte.projeler.clear();
      await temizle(uretimEmriId);
    }
  });

  test('4584 md4: proje SmartES listesinde varsa açılmaz (zaten-var); proje metodunun adı serviste yoksa yalnız projeli iş emri bekler', async () => {
    const onceki = simdi;
    const { uretimEmriId, ilk } = await emirKur();
    const projeKodu = (await ortam!.sahip.tek<{ kod: string }>('SELECT kod FROM projeler_proje WHERE id = $1', [denemeProjeId]))!.kod;
    const eskiAdlar = sahte.wsdlParametreleri[IS_EMRI_PROJE_METODU];
    const eskiMetotlar = sahte.wsdlMetotlari;
    try {
      assert.equal((await istek('POST', '/ayarlar/smartes.proje-gonderimi/degistir', { deger: true })).statusCode, 200);
      // SmartES'te küçük harfle var: liste büyük/küçük harf duyarsız eşler.
      sahte.projeler.set(projeKodu.toLowerCase(), { id: 77, ad: 'ORN var olan' });
      sahte.cagrilar.length = 0;
      assert.equal((await tanimTuru(vt(), { ...turOrtami(), niyetler: new Set() })).tur, 'islendi');
      assert.equal(sahte.cagrilar.filter((c) => c.metot === 'ProjectCreateUpdate').length, 0);
      assert.equal((await ortam!.sahip.tek<{ durum: string }>("SELECT durum FROM smartes_tanim_giden WHERE tur = 'proje' AND tmi_id = $1", [denemeProjeId]))?.durum, 'zaten-var');
      await assert.rejects(ortam!.sahip.sorgu("INSERT INTO smartes_tanim_giden (tur, tmi_id, kod, durum, niyet_zamani) VALUES ('baska', 1, 'ORN', 'niyet', now())"), /smartes_tanim_giden_tur/);
      // Proje izi belirsiz ya da hata ise iş emri bekler; neden kullanıcıya doğru durumu söyler.
      const nedenSonra = async (durum: 'belirsiz' | 'hata'): Promise<string> => {
        await ortam!.sahip.sorgu("UPDATE smartes_tanim_giden SET durum = $2, son_hata = 'ORN', sonraki_deneme = CASE WHEN $2 = 'hata' THEN now() END WHERE tur = 'proje' AND tmi_id = $1", [denemeProjeId, durum]);
        simdi += 2 * 60 * 60_000;
        assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 1 });
        return (await ortam!.sahip.tek<{ son_hata: string }>('SELECT son_hata FROM smartes_giden WHERE is_emri_id = $1', [ilk]))?.son_hata ?? '';
      };
      assert.equal(await nedenSonra('belirsiz'), `SmartES'te ${projeKodu} projesinin açılışı belirsiz; SmartES'te kontrol edin (Hazırlık kontrolü > Proje kodu ve proje tanımı)`);
      assert.equal(await nedenSonra('hata'), `SmartES ${projeKodu} projesini açmadı; proje tanımı yeniden denenecek`);
      await ortam!.sahip.sorgu("UPDATE smartes_tanim_giden SET durum = 'zaten-var', son_hata = NULL WHERE tur = 'proje' AND tmi_id = $1", [denemeProjeId]);
      simdi += 2 * 60 * 60_000;
      // Tanım anahtarı kapalı, proje açık: istasyon ve stok adayı olsa da yalnız proje tanımı gider.
      sahte.cagrilar.length = 0;
      const kaynak = {
        istasyonlar: async () => [{ tur: 'istasyon' as const, tmiId: 990001, kod: 'ORN-TZ', ad: 'ORN' }],
        stoklar: async () => ({ kayitlar: [{ tur: 'stok' as const, tmiId: 990002, kod: 'ORN-SZ', ad: 'ORN' }], sonSayfa: true }),
        projeler: async () => [{ tur: 'proje' as const, tmiId: 990003, kod: 'ORN.PZ', ad: 'ORN' }],
      };
      assert.equal((await tanimTuru(vt(), { ...turOrtami(), tanimKaynagi: kaynak, niyetler: new Set() })).tur, 'islendi');
      assert.deepEqual([...new Set(sahte.cagrilar.map((c) => c.metot).filter((m) => m.endsWith('CreateUpdate')))], ['ProjectCreateUpdate']);
      assert.equal((await ortam!.sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM smartes_tanim_giden WHERE tur <> 'proje' AND tmi_id IN (990001, 990002)"))!.n, 0);
      // Servis proje metodunda ProjectCode tanımıyor: iş emri gitmez, nedeni adımda; tur atlanmaz.
      sahte.wsdlParametreleri[IS_EMRI_PROJE_METODU] = SERVIS_IS_EMRI_ADLARI;
      sahte.cagrilar.length = 0;
      assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 1 });
      assert.equal(sahte.cagrilar.filter((c) => c.metot.startsWith('WorkOrdersCreateUpdate')).length, 0);
      assert.match((await ortam!.sahip.tek<{ son_hata: string }>('SELECT son_hata FROM smartes_giden WHERE is_emri_id = $1', [ilk]))?.son_hata ?? '', new RegExp(`${IS_EMRI_PROJE_METODU}: serviste olmayan ad ProjectCode`));
      // 4651: tanım okundu ama metot serviste yoksa ileti "metodu yok" der (canlıdaki ad yanlışı); tanım okunamazsa tur "okunamadı" ile atlanır.
      sahte.wsdlMetotlari = (eskiMetotlar ?? []).filter((m) => m !== IS_EMRI_PROJE_METODU);
      delete sahte.wsdlParametreleri[IS_EMRI_PROJE_METODU];
      simdi += 2 * 60 * 60_000;
      assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 1 });
      assert.equal((await ortam!.sahip.tek<{ son_hata: string }>('SELECT son_hata FROM smartes_giden WHERE is_emri_id = $1', [ilk]))?.son_hata,
        `Serviste ${IS_EMRI_PROJE_METODU} metodu yok; iş emri gönderilmez (Hazırlık kontrolü > Servis tanımı)`);
      sahte.wsdlMetotlari = null;
      simdi += 2 * 60 * 60_000;
      const okunamadi = await gonderimTuru(vt(), turOrtami());
      assert.equal(okunamadi.tur, 'atlandi');
      assert.match('ileti' in okunamadi ? okunamadi.ileti : '', /servis tanımı \(WSDL\) okunamadı/);
    } finally {
      simdi = onceki;
      sahte.wsdlMetotlari = eskiMetotlar;
      if (eskiAdlar !== undefined) sahte.wsdlParametreleri[IS_EMRI_PROJE_METODU] = eskiAdlar;
      await istek('POST', '/ayarlar/smartes.proje-gonderimi/degistir', { deger: false });
      await ortam!.sahip.sorgu("DELETE FROM smartes_tanim_giden WHERE tur = 'proje'");
      sahte.projeler.clear();
      await temizle(uretimEmriId);
    }
  });

  test('4584 md4 (Test d4): proje tanım kaynağı yalnız açık iş emri olan emrin projesini verir; iptal edilen emrin projesi SmartES\'te açılmaz', async () => {
    const { uretimEmriId } = await emirKur();
    const p2 = (await ortam!.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('SMARTES.2', 'Deneme iki', $1) RETURNING id", [yoneticiId]))!.id;
    await ortam!.sahip.sorgu('UPDATE uretim_emri SET proje_id = $2 WHERE id = $1', [uretimEmriId, p2]);
    const projeler = async () => (await vt().tx((db) => tanimKaynagi.projeler(db))).map((k) => k.tmiId);
    assert.ok((await projeler()).includes(p2));
    await iptalEt(uretimEmriId);
    assert.equal((await projeler()).includes(p2), false);
    await ortam!.sahip.sorgu('DELETE FROM smartes_giden WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [uretimEmriId]);
  });

  test('4531 D1: SmartES kodu olan kart tanım olarak gitmez; SmartES\'te açılan ya da zaten olan stokun kodu kodu boş karta yazılır, dolu ve çakışan kod değişmez', async () => {
    assert.equal((await istek('POST', '/ayarlar/smartes.tanim-gonderimi/degistir', { deger: true })).statusCode, 200);
    await vt().sorgu('DELETE FROM smartes_tanim_giden');
    const [bos, varOlan, dolu, cakisan] = [await kartAc(), await kartAc(), await kartAc(), await kartAc()];
    const kod = async (no: number) => (await vt().tek<{ smartes_kodu: string | null }>('SELECT smartes_kodu FROM malzeme_katalog_karti WHERE no = $1', [no]))!.smartes_kodu;
    await vt().tx((db) => smartesKoduYaz(db, yoneticiId, { no: dolu }, 'ORN-DOLU', null));
    const kaynakta = new Map<number, string>();
    for (let sayfa = 1; ; sayfa++) {
      const r = await vt().tx((db) => tanimKaynagi.stoklar(db, sayfa));
      for (const k of r.kayitlar) kaynakta.set(k.tmiId, k.kod);
      if (r.sonSayfa) break;
    }
    assert.equal(kaynakta.has(dolu), false, 'kodlu kart tanım kaynağında yok');
    const [bosKod, varKod, cakisanKod] = [kaynakta.get(bos)!, kaynakta.get(varOlan)!, kaynakta.get(cakisan)!];
    // Çakışan kartın CORE kodu başka bir kartın SmartES kodudur: yazılmaz.
    await vt().tx((db) => smartesKoduYaz(db, yoneticiId, { no: dolu }, cakisanKod, null));
    const stok = (tmiId: number, k: string) => ({ tur: 'stok' as const, tmiId, kod: k, ad: 'ORN' });
    sahte.isleyiciler.set('StocksList', () => tablo([{ ID: '1', STOCK_NO: varKod, STOCK_DESCRIPTION: 'ORN' }]));
    const o = { ...turOrtami(), niyetler: new Set<string>() };
    o.tanimKaynagi = { istasyonlar: async () => [], stoklar: async () => ({ kayitlar: [stok(bos, bosKod), stok(varOlan, varKod), stok(cakisan, cakisanKod)], sonSayfa: true }), projeler: async () => [] };
    await tanimTuru(vt(), o);
    simdi += 15 * 60_000;
    const r = await tanimTuru(vt(), o);
    assert.deepEqual(r.tur === 'islendi' ? [r.gonderilen, r.zatenVar] : r, [2, 1]);
    assert.deepEqual([await kod(bos), await kod(varOlan), await kod(cakisan), await kod(dolu)], [bosKod, varKod, null, cakisanKod]);
    await vt().sorgu('DELETE FROM smartes_tanim_giden');
    assert.equal((await istek('POST', '/ayarlar/smartes.tanim-gonderimi/degistir', { deger: false })).statusCode, 200);
  });

  test('4531 D1: gönderim kısa tikle döner; tur ilk tikte, üretim emri olayından 5 sn sonra ya da 5 dk yedekte çalışır; olaysız tik istek atmaz', async () => {
    const { uretimEmriId } = await emirKur(true);
    const saat = () => new Date(simdi);
    const tik = () => gonderimTiki(vt(), saat, turOrtami());
    const gidenSayisi = () => sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersCreateUpdate').length;
    gonderimTetiginiSifirla(saat);
    await tik();
    assert.equal(gidenSayisi(), 2, 'ilk tik turu çalıştırır');
    await ortam!.sahip.sorgu("UPDATE uretim_emri SET teslim = teslim + 1 WHERE id = $1", [uretimEmriId]);
    sahte.cagrilar.length = 0;
    simdi += 15_000;
    await tik();
    assert.equal(sahte.cagrilar.length, 0, 'olay yokken tik istek atmaz');
    await gonderimTetigiDinleyicisi();
    simdi += 2_000;
    await tik();
    assert.equal(sahte.cagrilar.length, 0, 'olaydan hemen sonra beklenir (commit payı)');
    simdi += 5_000;
    await tik();
    assert.equal(gidenSayisi(), 2, 'olaydan sonra tur çalışır, değişen adımlar gider');
    sahte.cagrilar.length = 0;
    simdi += 15_000;
    await tik();
    assert.equal(sahte.cagrilar.length, 0, 'işaret tüketildi');
    // Olaysız değişiklik (ör. kart kodu) 5 dk yedek turda gider.
    await ortam!.sahip.sorgu("UPDATE uretim_emri SET teslim = teslim + 1 WHERE id = $1", [uretimEmriId]);
    simdi += 60_000;
    await tik();
    assert.equal(sahte.cagrilar.length, 0);
    simdi += 4 * 60_000;
    await tik();
    assert.equal(gidenSayisi(), 2, '5 dk yedek tur çalışır');
    gonderimTetiginiSifirla();
    await temizle(uretimEmriId);
  });

  test('4531 D1: adımı değiştiren üretim emri olayları gönderim tetiğine bağlı; emir açılınca ve iptal edilince tur 5 sn sonra çalışır', async () => {
    const baglar = uretimEmirleriBaglari().filter((b) => b.ad.endsWith('-> SmartES gönderim tetiği'));
    assert.deepEqual(baglar.map((b) => b.ad.split(' -> ')[0]), ['adım yeniden açıldı', 'iş emirleri değişti', 'emir açıldı', 'emir iptal', 'emir bitti', 'adım bitti', 'emir bekletmesi değişti']);
    assert.ok(baglar.every((b) => !b.eksik));
    // Bağlar kurulur (test uygulaması kablolamayı kurmaz); dinleyici yalnız işaret koyar.
    for (const b of baglar) b.kur();
    const saat = () => new Date(simdi);
    const tik = () => gonderimTiki(vt(), saat, turOrtami());
    gonderimTetiginiSifirla(saat);
    await tik();
    sahte.cagrilar.length = 0;
    const { uretimEmriId } = await emirKur(true);
    simdi += 6_000;
    await tik();
    assert.equal(sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersCreateUpdate').length, 2, 'emir açıldı olayı turu çalıştırır');
    sahte.cagrilar.length = 0;
    simdi += 15_000;
    await tik();
    assert.equal(sahte.cagrilar.length, 0);
    await iptalEt(uretimEmriId);
    simdi += 6_000;
    await tik();
    assert.ok(sahte.cagrilar.some((c) => c.metot === 'WorkOrdersCreateUpdate'), 'emir iptal olayı turu çalıştırır (pasif kapanış)');
    gonderimTetiginiSifirla();
    await ortam!.sahip.sorgu('DELETE FROM smartes_giden WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [uretimEmriId]);
  });

  test('4531 D1: SmartES hesaplarında tanımlı çevrim süresi kartın SmartES koduyla eşlenir', async () => {
    const { uretimEmriId, kart, tipKodu } = await emirKur(true);
    await vt().tx((db) => smartesKoduYaz(db, yoneticiId, { no: kart }, 'ORN-HSP-1', null));
    sahte.isleyiciler.set('OEEReport', () => tablo([]));
    sahte.isleyiciler.set('PartsCycleTimesList', () => tablo([
      { STOCK_INFORMATION: 'ORN-HSP-1', OPERATION_INFORMATION: `${tipKodu}10`, MACHINE_INFORMATION: 'ORN-M1', ESTIMATED_START_TIME: '00:01:00', TOTAL_PART_COUNT: '5', DAYS_AGO: '1' },
    ]));
    assert.equal((await hesapTuru(vt(), turOrtami(), { zorla: true })).tur, 'islendi');
    const c = await vt().tx(async (db) => hesaplar(db, (await kullaniciYukle(db, yoneticiId))!, new Date(simdi)));
    assert.deepEqual(c.cevrim.filter((x) => x.stokNo === 'ORN-HSP-1').map((x) => [x.operasyonKodu, x.tanimliSaniye]), [[`${tipKodu}10`, 90]]);
    await temizle(uretimEmriId);
  });

  test('4282: partilere dağıtılan emrin üst kaydı gidecek listeden çıkar (gönderilmiş adımı pasif kapanır), partilerin adımları gider', async () => {
    const { uretimEmriId, ilk } = await emirKur();
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
    const surum = (await ortam!.sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [uretimEmriId]))!.surum;
    const d = await app.inject({
      method: 'POST', url: `/api/adimli-emirler/${String(uretimEmriId)}/partilere-dagit`, headers: { cookie: yonetici, 'istek-kimligi': randomUUID() },
      payload: { surum, partiler: [{ adet: 12 }, { adet: 8 }] },
    });
    assert.equal(d.statusCode, 200, d.body);
    const altlar = (d.json() as { altEmirIdleri: number[] }).altEmirIdleri;
    const partiAdimlari = (await ortam!.sahip.sorgu<{ id: number }>(
      'SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = ANY($1::int[]) AND sira = 1 ORDER BY id', [altlar])).map((x) => String(x.id));
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 2, kapanan: 1, hatali: 0 });
    const giden = sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersCreateUpdate').map((c) => c.parametreler);
    assert.deepEqual(giden.filter((p) => p['ErpID'] === String(ilk)).map((p) => p['IsPassive']), ['true'], 'üst kaydın adımı yalnız pasif kapanışla gider');
    assert.deepEqual(giden.filter((p) => p['IsPassive'] === 'false').map((p) => [p['ErpID'], p['Quantity']]).sort(), [[partiAdimlari[0], '12'], [partiAdimlari[1], '8']].sort());
    // Partiler iptal edilince üst kayıt da iptal olur (uretim-emirleri 4282 madde 6); gönderim izi silinir.
    for (const id of altlar) await temizle(id);
    assert.equal((await ortam!.sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [uretimEmriId]))!.durum, 'iptal');
    await ortam!.sahip.sorgu('DELETE FROM smartes_giden WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [uretimEmriId]);
  });

  test('SME-14 (C): iş merkezi eşlenince altındaki iki istasyonun iş emri aynı SmartES kodıyla gider; istasyonun kendi eşlemesi önce gelir; tanım gönderilmez', async () => {
    const { ilk, ikinci, istasyonlar: [ist1, ist2] } = await emirKur(false, true);
    const merkez = (await merkezeBagliMi(ist1))!.is_merkezi_id;
    assert.equal((await merkezeBagliMi(ist2))!.is_merkezi_id, merkez, 'iki istasyon aynı iş merkezinde');
    const ata = (tur: string, tmiId: number, smartesKod: string, surum: number | null = null, c = yonetici) =>
      istek('POST', '/smartes/eslemeler/ata', { tur, tmiId, smartesKod, surum }, c);

    // Eşleme yokken iş emri gitmez; eşleme yetkisi `smartes.esleme-yaz` ister.
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 });
    assert.equal((await ata('is-merkezi', merkez, 'TLS-ORN', null, okuyucu)).statusCode, 403);
    assert.equal((await ata('is-merkezi', merkez, 'TLS-ORN')).statusCode, 200);
    const merkezSatiri = ((await istek('GET', '/smartes/eslemeler?tur=is-merkezi')).json() as { satirlar: { tmiId: number; altIstasyonlar: { kod: string; kendiKodu: string | null }[] | null }[] }).satirlar.find((x) => x.tmiId === merkez);
    assert.equal(merkezSatiri?.altIstasyonlar?.length, 2, 'merkezin iki istasyonu listelenir');
    assert.deepEqual(merkezSatiri?.altIstasyonlar?.map((x) => x.kendiKodu), [null, null]);
    const miraslar = ((await istek('GET', '/smartes/eslemeler?tur=istasyon')).json() as { satirlar: { tmiId: number; miras: { smartesKod: string } | null }[] }).satirlar;
    assert.deepEqual([ist1, ist2].map((id) => miraslar.find((x) => x.tmiId === id)?.miras?.smartesKod), ['TLS-ORN', 'TLS-ORN'], 'kendi eşlemesi olmayan istasyon merkezin kodunu miras alır');

    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 2, kapanan: 0, hatali: 0 });
    const gidenler = sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersCreateUpdate').map((c) => [c.parametreler['ErpID'], c.parametreler['WorkstationCode']]);
    assert.deepEqual(gidenler.sort(), [[String(ilk), 'TLS-ORN'], [String(ikinci), 'TLS-ORN']].sort());

    // Tanım gönderimi: iş merkezi eşli iki istasyon SmartES'e ayrı istasyon olarak açılmaz.
    assert.equal((await istek('POST', '/ayarlar/smartes.tanim-gonderimi/degistir', { deger: true })).statusCode, 200);
    sahte.isleyiciler.set('WorkStationList', () => tablo([]));
    sahte.cagrilar.length = 0;
    const o = turOrtami();
    o.tanimKaynagi = {
      istasyonlar: async () => [{ tur: 'istasyon', tmiId: ist1, kod: 'ORN-A', ad: 'ORN A' }, { tur: 'istasyon', tmiId: ist2, kod: 'ORN-B', ad: 'ORN B' }],
      stoklar: async () => ({ kayitlar: [], sonSayfa: true }),
      projeler: async () => [],
    };
    await tanimTuru(vt(), o);
    await tanimTuru(vt(), o);
    assert.equal(sahte.cagrilar.some((c) => c.metot === 'WorkStationCreateUpdate'), false);

    // İstasyonun kendi eşlemesi iş merkezininkinin önüne geçer.
    assert.equal((await ata('istasyon', ist2, 'FRZ-ORN')).statusCode, 200);
    await ortam!.sahip.sorgu("DELETE FROM smartes_giden WHERE is_emri_id IN ($1, $2)", [ilk, ikinci]);
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 2, kapanan: 0, hatali: 0 });
    const son = new Map(sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersCreateUpdate').map((c) => [c.parametreler['ErpID'], c.parametreler['WorkstationCode']]));
    assert.deepEqual([son.get(String(ilk)), son.get(String(ikinci))], ['TLS-ORN', 'FRZ-ORN']);

    // Sonraki testler bu emirleri görmesin: eşlemesiz istasyondaki emir gönderilmez.
    await ortam!.sahip.sorgu("DELETE FROM smartes_giden WHERE is_emri_id IN ($1, $2)", [ilk, ikinci]);
    await ortam!.sahip.sorgu("DELETE FROM smartes_esleme WHERE tur IN ('is-merkezi', 'istasyon') AND tmi_id IN ($1, $2, $3)", [merkez, ist1, ist2]);
  });

  test('SME-14 (A): operasyon kodu tip önekli gider; eşleme öneki kullanılır; geçici tip aynen gider; listede olmayan kod ve tipsiz adım gönderilmez, nedeni görünür; OperationCreateUpdate çağrılmaz', async () => {
    const { ilk, ikinci, tipKodu, istasyonlar: ist } = await emirKur(true);
    const saat0 = simdi;
    const kodlar = () => new Map(sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersCreateUpdate').map((c) => [c.parametreler['ErpID'], c.parametreler['OperationCode']]));
    const neden = async (id: number) => (await vt().tek<{ son_hata: string | null }>('SELECT son_hata FROM smartes_giden WHERE is_emri_id = $1', [id]))?.son_hata ?? null;

    // Adım 2 (op 20) listede yok: TRN20 gibi kod SmartES'te tanımlı değilse iş emri gitmez ve nedeni yazılır.
    opKodlari = opKodlari.filter((k) => k !== `${tipKodu}20`);
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 1 });
    assert.equal(kodlar().get(String(ilk)), `${tipKodu}10`);
    assert.equal(kodlar().has(String(ikinci)), false);
    assert.equal(await neden(ikinci), `SmartES'te ${tipKodu}20 operasyonu yok`);
    assert.equal(sahte.cagrilar.filter((c) => c.metot === 'OperationList').length, 1, 'liste tur başına bir kez okunur');
    assert.equal(sahte.cagrilar.some((c) => c.metot === 'OperationCreateUpdate'), false);

    // Eşleme ekranı, önek değişince kodu değişecek açık iş emri sayısını verir (3655 uyarısı).
    const tipSatirlari = (await istek('GET', '/smartes/eslemeler?tur=operasyon-tipi')).json() as { satirlar: { tmiKod: string; acikIsEmri: number | null }[] };
    assert.equal(tipSatirlari.satirlar.find((x) => x.tmiKod === tipKodu)?.acikIsEmri, 2);
    assert.equal(((await istek('GET', '/smartes/eslemeler?tur=istasyon')).json() as { satirlar: { acikIsEmri: number | null }[] }).satirlar.every((x) => x.acikIsEmri === null), true);

    // Tipin SmartES eşlemesi önek olur; değişen kod yeniden gönderilir.
    const tipId = (await ortam!.sahip.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = $1', [tipKodu]))!.id;
    assert.equal((await istek('POST', '/smartes/eslemeler/ata', { tur: 'operasyon-tipi', tmiId: tipId, smartesKod: 'ORNONEK', surum: null })).statusCode, 200);
    opKodlari = [...opKodlari, 'ORNONEK10', 'ORNONEK20'];
    simdi += 3 * 3_600_000;
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 2, kapanan: 0, hatali: 0 });
    assert.deepEqual([kodlar().get(String(ilk)), kodlar().get(String(ikinci))], ['ORNONEK10', 'ORNONEK20']);

    // Geçici tip: tip kodu listede aynen varsa (ör. FRZ20) kod aynen gider, adım numarası eklenmez.
    await ortam!.sahip.sorgu("DELETE FROM smartes_esleme WHERE tur = 'operasyon-tipi' AND tmi_id = $1", [tipId]);
    await ortam!.sahip.sorgu("UPDATE istasyonlar_operasyon_tipi SET kod = 'FRZ20' WHERE id = $1", [tipId]);
    opKodlari = [...opKodlari, 'FRZ20'];
    simdi += 3 * 3_600_000;
    sahte.cagrilar.length = 0;
    const r = await gonderimTuru(vt(), turOrtami());
    assert.equal(r.tur, 'islendi');
    assert.deepEqual([kodlar().get(String(ilk)), kodlar().get(String(ikinci))], ['FRZ20', 'FRZ20']);
    await ortam!.sahip.sorgu("UPDATE istasyonlar_operasyon_tipi SET kod = $2 WHERE id = $1", [tipId, tipKodu]);
    simdi = saat0;
    // Sonraki testler bu emirleri görmesin.
    await ortam!.sahip.sorgu("DELETE FROM smartes_giden WHERE is_emri_id IN ($1, $2)", [ilk, ikinci]);
    await ortam!.sahip.sorgu("DELETE FROM smartes_esleme WHERE tur = 'istasyon' AND tmi_id IN ($1, $2)", ist);
  });

  test('4528 b: kod tür içinde sayılır (araya başka tür girince ikinci adım TRN10 olur); gönderilmiş kod kalır, tip değişince yeniden kurulur', async () => {
    const { ilk, ikinci, tipKodu, istasyonlar: ist } = await emirKur(true);
    const kodlar = () => new Map(sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersCreateUpdate').map((c) => [c.parametreler['ErpID'], c.parametreler['OperationCode']]));
    // Eski kuralla gönderilmiş gibi: ikinci adım TRN20 ile gitmiş.
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 2, kapanan: 0, hatali: 0 });
    assert.deepEqual([kodlar().get(String(ilk)), kodlar().get(String(ikinci))], [`${tipKodu}10`, `${tipKodu}20`]);
    const stokNo = String(sahte.cagrilar.find((c) => c.metot === 'WorkOrdersCreateUpdate')!.parametreler['StockNo']);
    // Gönderim ekranı ve çevrim karşılaştırması gönderimle aynı kodu kullanır (gidecek kod; tanımlı süre bu kodla eşlenir, birim 1,5 dk = 90 sn).
    const ekranKodu = async (id: number) => (await adimlari()).find((a) => a.isEmriId === id)?.gidecekKod;
    const cevrimKur = async (kodlar_: string[]) => {
      await ortam!.sahip.sorgu("DELETE FROM smartes_cevrim_suresi WHERE anahtar LIKE '4528-%'");
      for (const k of kodlar_) {
        await ortam!.sahip.sorgu(`INSERT INTO smartes_cevrim_suresi (anahtar, stok_no, operasyon_kodu, makine_kodu, cevrim_metni, ham, ilk_okuma, son_okuma)
          VALUES ($1, $2, $3, 'ORN-M1', '00:01:30', '{}', now(), now())`, [`4528-${k}`, stokNo, k]);
      }
    };
    const tanimli = async () => new Map(((await istek('GET', '/smartes/hesaplar')).json() as { cevrim: { stokNo: string | null; operasyonKodu: string | null; tanimliSaniye: number | null }[] })
      .cevrim.filter((c) => c.stokNo === stokNo).map((c) => [c.operasyonKodu, c.tanimliSaniye]));
    // İlk adım başka türe geçer: kendi kodu yeniden kurulur; ikinci adım artık türünün ilki ama gönderdiği kodla kalır (yeniden gitmez).
    const baska = `${tipKodu}B`;
    const baskaId = (await ortam!.sahip.tek<{ id: number }>('INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, $2, $3) RETURNING id', [baska, 'Taşlama', 'TAL']))!.id;
    await ortam!.sahip.sorgu('UPDATE uretim_emirleri_is_emri SET operasyon_tipi_id = $2 WHERE id = $1', [ilk, baskaId]);
    opKodlari = [...opKodlari, `${baska}10`];
    simdi += 3 * 3_600_000;
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
    assert.deepEqual([kodlar().get(String(ilk)), kodlar().has(String(ikinci))], [`${baska}10`, false]);
    assert.deepEqual([await ekranKodu(ilk), await ekranKodu(ikinci)], [`${baska}10`, `${tipKodu}20`]);
    await cevrimKur([`${tipKodu}10`, `${tipKodu}20`, `${baska}10`]);
    const t1 = await tanimli();
    assert.deepEqual([t1.get(`${tipKodu}20`), t1.get(`${baska}10`), t1.get(`${tipKodu}10`)], [90, 90, null]);
    // Hiç gönderilmemiş olsaydı ikinci adım türünün ilk adımı olarak TRN10 ile giderdi.
    await ortam!.sahip.sorgu('DELETE FROM smartes_giden WHERE is_emri_id = $1', [ikinci]);
    assert.equal(await ekranKodu(ikinci), `${tipKodu}10`);
    const t2 = await tanimli();
    assert.deepEqual([t2.get(`${tipKodu}10`), t2.get(`${tipKodu}20`)], [90, null]);
    sahte.cagrilar.length = 0;
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
    assert.equal(kodlar().get(String(ikinci)), `${tipKodu}10`);
    await ortam!.sahip.sorgu("DELETE FROM smartes_cevrim_suresi WHERE anahtar LIKE '4528-%'");
    await ortam!.sahip.sorgu("DELETE FROM smartes_giden WHERE is_emri_id IN ($1, $2)", [ilk, ikinci]);
    await ortam!.sahip.sorgu("DELETE FROM smartes_esleme WHERE tur = 'istasyon' AND tmi_id IN ($1, $2)", ist);
  });

  test('3658: gönderim üretim emri başına gruplu ve adım adım gelir; sorunlu emir üstte, gönderilen alanlar ve neden görünür', async () => {
    const { uretimEmriId, ilk, ikinci, tipKodu, istasyonlar: ist } = await emirKur(true);
    opKodlari = opKodlari.filter((k) => k !== `${tipKodu}20`);
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 1 });
    const c = await istek('GET', '/smartes/giden/emirler');
    assert.equal(c.statusCode, 200, c.body);
    type Adim = { isEmriId: number; opNo: number; durum: string | null; operasyonKodu: string | null; kodKaynagi: string | null; smartesIstasyonKodu: string | null; istasyonEslemesi: string | null; neden: string | null; adet: number | null; alanlar: { ad: string; deger: string }[] };
    const o = c.json() as { toplam: number; emirler: { emirId: number; sorunlu: boolean; gonderilen: number; adimSayisi: number; adimlar: Adim[] }[] };
    const emir = o.emirler.find((e) => e.emirId === uretimEmriId)!;
    assert.ok(emir, 'emir gruplu listede');
    assert.equal(emir.sorunlu, true);
    assert.equal(o.emirler[0]?.sorunlu, true, 'sorunlu emirler üstte');
    assert.deepEqual([emir.gonderilen, emir.adimSayisi], [1, 2]);
    const a1 = emir.adimlar.find((a) => a.isEmriId === ilk)!;
    const a2 = emir.adimlar.find((a) => a.isEmriId === ikinci)!;
    assert.deepEqual([a1.durum, a1.operasyonKodu, a1.kodKaynagi, a1.istasyonEslemesi], ['gonderildi', `${tipKodu}10`, 'tip-kodu', 'istasyon']);
    assert.ok(a1.smartesIstasyonKodu !== null && a1.alanlar.some((x) => x.ad === 'WorkOrdersNo'), 'gönderilen alanlar özetten gelir');
    assert.deepEqual([a2.durum, a2.operasyonKodu, a2.neden], ['yeniden-denenecek', `${tipKodu}20`, `SmartES'te ${tipKodu}20 operasyonu yok`]);
    assert.equal((await istek('GET', '/smartes/giden/emirler', undefined, okuyucu)).statusCode, 200);
    await ortam!.sahip.sorgu("DELETE FROM smartes_giden WHERE is_emri_id IN ($1, $2)", [ilk, ikinci]);
    await ortam!.sahip.sorgu("DELETE FROM smartes_esleme WHERE tur = 'istasyon' AND tmi_id IN ($1, $2)", ist);
  });

  test('SME-14 (ret): SmartES reddederse iş emri durur ve kendiliğinden yinelenmez; ağ hatası bekleme yazar ve turu durdurur', async () => {
    const { uretimEmriId, ilk, ikinci } = await emirKur(true);
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'skaler', etkilenen: 0, hata: 'İstasyon tanımsız' }));
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 2 });
    const g = await vt().tek<{ durum: string; son_hata: string; sonraki_deneme: Date | null }>('SELECT durum, son_hata, sonraki_deneme FROM smartes_giden WHERE is_emri_id = $1', [ilk]);
    assert.equal(g?.durum, 'hata');
    assert.equal(g?.son_hata, 'SmartES reddetti: İstasyon tanımsız');
    assert.equal(g?.sonraki_deneme, null, 'kesin ret: sonraki deneme yok');
    simdi += 3 * 3_600_000;
    sahte.cagrilar.length = 0;
    await gonderimTuru(vt(), turOrtami());
    assert.deepEqual(sahte.cagrilar.map((c) => [c.metot]), [], 'duran iş emri saatler sonra da yinelenmez');
    const izleme = await istek('GET', '/smartes/giden/sorunlar');
    assert.equal(izleme.statusCode, 200, izleme.body);
    const satirlar = (izleme.json() as { belgeler: { isEmriId: number; durdu: boolean; sonrakiDeneme: string | null }[] }).belgeler;
    assert.deepEqual(satirlar.filter((b) => b.isEmriId === ilk || b.isEmriId === ikinci).map((b) => [b.durdu, b.sonrakiDeneme]), [[true, null], [true, null]]);

    // İkisi yeniden gönderilir, bağlantı kopar: ilk iş emrinde tur durur, ikinciye istek gitmez; ağ hatası bekleme yazar (durmaz).
    const yg = await yenidenGonder([ilk, ikinci]);
    assert.deepEqual(yg.json(), { sirada: 2, durmayan: 0, listeDisi: 0 });
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'kopar' }));
    const r = await gonderimTuru(vt(), turOrtami());
    assert.deepEqual(r, { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 1 });
    const erpIdleri = new Set(sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersCreateUpdate').map((c) => c.parametreler['ErpID']));
    assert.equal(erpIdleri.size, 1);
    assert.equal(erpIdleri.has(String(ikinci)) && erpIdleri.has(String(ilk)), false);
    const kopan = await vt().tek<{ id: number; sonraki_deneme: Date | null }>(
      'SELECT is_emri_id AS id, sonraki_deneme FROM smartes_giden WHERE is_emri_id = ANY($1::int[]) ORDER BY son_deneme DESC LIMIT 1', [[ilk, ikinci]]);
    assert.equal(kopan?.sonraki_deneme?.getTime(), simdi + 60_000, 'ağ hatası kesin değil: artan bekleme');
    await iptalEt(uretimEmriId);
  });

  test('SmartES durdu: Fault art arda üç kez gelince durur; HTTP 4xx hemen durur, 5xx yinelenir; değişen iş emri ve yeniden gönderme', async () => {
    const { uretimEmriId, ilk } = await emirKur();
    const durum = () => vt().tek<{ durum: string; sonraki_deneme: Date | null; ardisik_hata: number }>(
      'SELECT durum, sonraki_deneme, ardisik_hata FROM smartes_giden WHERE is_emri_id = $1', [ilk]);
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'fault', ileti: 'Sunucu istisnası' }));
    for (let i = 1; i <= 2; i++) {
      assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 1 });
      assert.notEqual((await durum())?.sonraki_deneme, null, `${i}. Fault yinelenir`);
      simdi += 2 * 3_600_000;
    }
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 1 });
    assert.equal((await durum())?.sonraki_deneme, null, 'üçüncü Fault: durdu');

    // Yetki: yeniden gönderme Sistem Ayarları yazma yetkisi ister; duran olmayan iş emri dokunulmaz sayılır.
    assert.equal((await yenidenGonder([ilk], okuyucu)).statusCode, 403);
    assert.equal((await durum())?.sonraki_deneme, null);
    assert.deepEqual((await yenidenGonder([ilk, 999_999])).json(), { sirada: 1, durmayan: 1, listeDisi: 0 });
    assert.equal((await durum())?.ardisik_hata, 0, 'yeniden gönderme Fault sayacını sıfırlar');

    // HTTP 5xx kesin değildir; 4xx hemen durur.
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'http', durum: 503, govde: 'kapali' }));
    await gonderimTuru(vt(), turOrtami());
    assert.notEqual((await durum())?.sonraki_deneme, null, '5xx yinelenir');
    // 4651: yeniden denenecek satır da beklemeden sıraya girer: sonraki deneme son denemeye çekilir, ardışık hata sıfırlanır.
    const yinelenecek = await durum();
    assert.ok(yinelenecek?.sonraki_deneme != null && yinelenecek.sonraki_deneme > new Date(simdi), 'bekleme sürüyor');
    assert.deepEqual((await yenidenGonder([ilk])).json(), { sirada: 1, durmayan: 0, listeDisi: 0 });
    assert.deepEqual({ ...(await durum()), sonraki_deneme: null, ardisik_hata: null }, { ...yinelenecek, sonraki_deneme: null, ardisik_hata: null });
    assert.ok((await durum())!.sonraki_deneme! <= new Date(simdi), 'bekleme kalktı');
    assert.equal((await durum())?.ardisik_hata, 0);
    simdi += 2 * 3_600_000;
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'http', durum: 400, govde: 'bozuk istek' }));
    await gonderimTuru(vt(), turOrtami());
    assert.equal((await durum())?.sonraki_deneme, null, '4xx durur');

    // Duran iş emri değişince kendiliğinden yeniden gider; değişmeyen tur istek atmaz.
    sahte.isleyiciler.delete('WorkOrdersCreateUpdate');
    sahte.cagrilar.length = 0;
    await gonderimTuru(vt(), turOrtami());
    assert.equal(sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersCreateUpdate').length, 0);
    await ortam!.sahip.sorgu('UPDATE uretim_emri SET adet = adet + 1 WHERE id = $1', [uretimEmriId]);
    assert.deepEqual(await gonderimTuru(vt(), turOrtami()), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
    // Gönderilmiş satır durmaz: yeniden gönderme dokunmaz.
    const gonderilmis = await durum();
    assert.deepEqual((await yenidenGonder([ilk])).json(), { sirada: 0, durmayan: 1, listeDisi: 0 });
    assert.deepEqual(await durum(), gonderilmis);
    await iptalEt(uretimEmriId);
  });

  test('3346: üretim emrinde SmartES rozeti; sırada, gönderildi, durdu, yeniden denenecek; eşlemesiz, kapalı bağlantı, iptal; yetki', async () => {
    const { uretimEmriId, ilk, ikinci } = await emirKur();
    type Cevap = { emirler: { emirId: number; toplam: Record<string, unknown>; adimlar: { isEmriId: number; durum: string | null; gonderilmez: string | null; smartesNo: string | null; neden: string | null }[] }[] };
    // Durumlar servisle, turun istemcisiyle okunur (testte TMIV2_SMARTES_ADRESI yok); uç yetki, sorgu ve adressiz durum için ayrıca çağrılır.
    const oku = async () => {
      const c = smartesEmirDurumlariCevabi.parse(await vt().tx((db) => emirDurumlari(db, [uretimEmriId, 999_999, uretimEmriId], turOrtami().istemci)));
      assert.deepEqual(c.emirler.map((x) => x.emirId), [uretimEmriId], 'olmayan emir cevapta yok, yinelenen bir kez');
      return c.emirler[0]!;
    };
    const uctan = (c = yonetici) => istek('GET', `/smartes/emir-durumlari?emir=${uretimEmriId}`, undefined, c);
    const adim = (e: Cevap['emirler'][number], id: number) => e.adimlar.find((a) => a.isEmriId === id)!;

    let e = await oku();
    assert.deepEqual(e.toplam, { durum: 'sirada', gonderilmez: null, gonderilen: 0, toplam: 1, opNo: 10, neden: null });
    assert.deepEqual([adim(e, ikinci).durum, adim(e, ikinci).gonderilmez], [null, 'esleme-yok']);

    // Yetki: emri okuyan görür; yalnız SmartES sayfası ya da ilgisiz yetki yetmez. Adres tanımsızken uç bağlantıyı kapalı sayar (bir şey gitmez).
    assert.equal((await uctan(okuyucu)).statusCode, 403);
    assert.equal((await uctan(yetkisiz)).statusCode, 403);
    const emirOkuyan = await uctan(await rolluKisi('sm-emir-okuyan', ['sayfa.uretim-emirleri']));
    assert.equal(emirOkuyan.statusCode, 200, emirOkuyan.body);
    assert.equal((emirOkuyan.json() as Cevap).emirler[0]?.toplam['gonderilmez'], 'baglanti-kapali');
    assert.equal((await istek('GET', '/smartes/emir-durumlari?emir=abc')).statusCode, 400);

    await baglanti(false);
    e = await oku();
    assert.deepEqual([e.toplam['durum'], e.toplam['gonderilmez']], [null, 'baglanti-kapali']);
    assert.equal(adim(e, ilk).gonderilmez, 'baglanti-kapali');
    await baglanti(true);

    await gonderimTuru(vt(), turOrtami());
    e = await oku();
    assert.deepEqual(e.toplam, { durum: 'gonderildi', gonderilmez: null, gonderilen: 1, toplam: 1, opNo: null, neden: null });
    assert.notEqual(adim(e, ilk).smartesNo, null);

    // SmartES güncellemeyi reddeder: Durdu (eylem ister); iş emri SmartES'te olduğu için açıklama bunu söyler (4664).
    await ortam!.sahip.sorgu('UPDATE uretim_emri SET adet = adet + 1 WHERE id = $1', [uretimEmriId]);
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'skaler', etkilenen: 0, hata: 'Kilitli' }));
    await gonderimTuru(vt(), turOrtami());
    e = await oku();
    assert.deepEqual(e.toplam, { durum: 'durdu', gonderilmez: null, gonderilen: 0, toplam: 1, opNo: 10,
      neden: "İş emri SmartES'te var, son değişiklik gitmedi: SmartES reddetti: Kilitli" });

    // Gönderilmiş iş emrinin güncellemesinde geçici hata (Fault): Güncelleme bekliyor (4664); başarılı denemeden sonra SmartES'te.
    await ortam!.sahip.sorgu('UPDATE uretim_emri SET adet = adet + 1 WHERE id = $1', [uretimEmriId]);
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'fault', ileti: 'Sunucu istisnası' }));
    await gonderimTuru(vt(), turOrtami());
    e = await oku();
    assert.equal(e.toplam['durum'], 'guncelleme-bekliyor');
    assert.match(String(adim(e, ilk).neden), /^İş emri SmartES'te var, son değişiklik gitmedi: /);
    sahte.isleyiciler.delete('WorkOrdersCreateUpdate');
    simdi += 3_600_000;
    await gonderimTuru(vt(), turOrtami());
    assert.equal((await oku()).toplam['durum'], 'gonderildi');

    // İptal edilen emir: kapanış bildirimi takılınca rozet kalır (SmartES'te iş emri açık); kapanış gidince rozet yok, iz ayrıntıda.
    await iptalEt(uretimEmriId);
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'skaler', etkilenen: 0, hata: 'Kilitli' }));
    simdi += 3 * 3_600_000;
    await gonderimTuru(vt(), turOrtami());
    e = await oku();
    assert.deepEqual([e.toplam['durum'], e.toplam['opNo']], ['durdu', 10], 'kapanışı duran iptal emri');
    // 4664: kapanışı geçici hatayla bekleyen iptal emri "Güncelleme bekliyor" rozetini taşır ("—" olmaz); Giden emirlerde adım gönderim
    // listesinde olmadığı için liste dışı notu çıkar (yeniden gönder kod hesabı yerine).
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'fault', ileti: 'Sunucu istisnası' }));
    assert.equal((await yenidenGonder([ilk])).statusCode, 200);
    await gonderimTuru(vt(), turOrtami());
    e = await oku();
    assert.deepEqual([e.toplam['durum'], e.toplam['opNo']], ['guncelleme-bekliyor', 10], 'kapanışı bekleyen iptal emri');
    const gidenAdim = (await adimlari()).find((a) => a.isEmriId === ilk);
    assert.deepEqual([gidenAdim?.durum, gidenAdim?.gidecekNedenKodu], ['guncelleme-bekliyor', 'liste-disi']);
    sahte.isleyiciler.delete('WorkOrdersCreateUpdate');
    assert.equal((await yenidenGonder([ilk])).statusCode, 200);
    await gonderimTuru(vt(), turOrtami());
    e = await oku();
    assert.deepEqual([e.toplam['durum'], e.toplam['gonderilmez'], e.toplam['toplam']], [null, 'adim-disi', 0]);
    assert.equal(adim(e, ilk).durum, 'gonderildi');
  });

  test('3346 (Test T1): gönderilmeyecek adım eşlemeli istasyonda da "—" ve adım dışı: bitmiş adım, fason adım, taslak emir', async () => {
    const sahip = ortam!.sahip;
    const { uretimEmriId, ilk, ikinci } = await emirKur(true);
    await sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 20 WHERE id = $1", [ilk]);
    await sahip.sorgu(`UPDATE uretim_emirleri_is_emri SET fason_firmasiz = true, makine_id = NULL, kisi_id = NULL, istasyon_id = NULL,
      ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE id = $1`, [ikinci]);
    const taslak = await emirKur(true);
    await sahip.sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE id = $1", [taslak.uretimEmriId]);
    const c = await vt().tx((db) => emirDurumlari(db, [uretimEmriId, taslak.uretimEmriId], turOrtami().istemci));
    const adimlar = c.emirler.flatMap((x) => x.adimlar.map((a) => [a.isEmriId, a.durum, a.gonderilmez]));
    assert.deepEqual(adimlar, [[ilk, null, 'adim-disi'], [ikinci, null, 'adim-disi'], [taslak.ilk, null, 'adim-disi'], [taslak.ikinci, null, 'adim-disi']]);
    assert.deepEqual(c.emirler.map((x) => [x.toplam.durum, x.toplam.gonderilmez]), [[null, 'adim-disi'], [null, 'adim-disi']]);
    // Gönderim de aynı kuralla gitmez: bu adımlardan SmartES'e istek yok.
    sahte.cagrilar.length = 0;
    await gonderimTuru(vt(), turOrtami());
    const giden = new Set(sahte.cagrilar.filter((x) => x.metot === 'WorkOrdersCreateUpdate').map((x) => x.parametreler['ErpID']));
    for (const id of [ilk, ikinci, taslak.ilk, taslak.ikinci]) assert.equal(giden.has(String(id)), false, String(id));
    // Bitmiş adımı olan emir iptal edilemez; sonraki testlerin gönderim sayısına girmesin diye kapanır.
    await sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 0 WHERE uretim_emri_id = $1 AND durum <> 'tamam'", [uretimEmriId]);
    await iptalEt(taslak.uretimEmriId);
  });

  // Testin verdiği tx ile aynı veritabanı: işin transaction'ları izlenir ya da kesilir.
  const txSarmali = (tx: <T>(is: (db: Db) => Promise<T>) => Promise<T>): Veritabani => ({ ...vt(), tx });

  test('borç 405: SmartES isteği beklenirken işin hiçbir transaction\'ı açık değildir (okuma, işaret, gönderim)', async () => {
    const pidler = new Set<number>();
    const izli = txSarmali((is) => vt().tx(async (db) => {
      pidler.add((await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid);
      return is(db);
    }));
    const acik: string[] = [];
    // Cevap verilmeden önce, ayrı bağlantıdan: işin transaction açtığı bağlantılardan hiçbiri transaction içinde olmamalı.
    sahte.cagriOncesi = async (cagri) => {
      const satirlar = await vt().sorgu<{ pid: number; state: string }>(
        'SELECT pid, state FROM pg_stat_activity WHERE pid = ANY($1::int[]) AND pid <> pg_backend_pid() AND xact_start IS NOT NULL', [[...pidler]]);
      for (const r of satirlar) acik.push(`${cagri.metot}: ${r.state}`);
    };
    sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo([{ WORKORDER_STATUS_ID: '9201', OK: '2', END_DATETIME: '2026-10-12T10:00:00' }]));
    const o = turOrtami();
    assert.equal((await okumaTuru(izli, 'is-emri-durumu', o)).tur, 'okundu');
    const { uretimEmriId } = await emirKur();
    assert.equal((await gonderimTuru(izli, o)).tur, 'islendi');
    await iptalEt(uretimEmriId);
    assert.equal((await gonderimTuru(izli, o)).tur, 'islendi');
    const metotlar = new Set(sahte.cagrilar.map((c) => c.metot));
    for (const m of ['WorkOrdersStatusList', 'OperationList', 'WorkOrdersCreateUpdate']) assert.ok(metotlar.has(m), m);
    assert.equal(metotlar.has('SetErpOkRed'), false);
    assert.equal(metotlar.has('OperationCreateUpdate'), false);
    assert.ok(pidler.size > 0);
    assert.deepEqual(acik, []);
  });

  test('borç 405: istekten sonra sonuç yazılamazsa sonraki tur sonucu isteği yinelemeden yazar; son durum kesintisiz turla aynıdır', async () => {
    // Önceki testlerin iptal ettiği, sahte serviste olmayan işlerin kapanışı beklemeye girer; sayıları bu turlara karışmaz.
    await gonderimTuru(vt(), turOrtami());
    const { uretimEmriId, ilk } = await emirKur();
    let kes = false;
    const kesintili = txSarmali((is) => {
      if (!kes) return vt().tx(is);
      kes = false;
      return Promise.reject(new Error('sonuç yazılırken kesinti'));
    });
    sahte.cagriOncesi = async (cagri) => { if (cagri.metot === 'WorkOrdersCreateUpdate') kes = true; };
    const o = turOrtami();
    const giden = () => vt().tek<{ durum: string; deneme_sayisi: number; ardisik_hata: number; ozet: string | null; son_deneme: Date }>(
      'SELECT durum, deneme_sayisi, ardisik_hata, ozet, son_deneme FROM smartes_giden WHERE is_emri_id = $1', [ilk]);
    const isEmriCagrilari = () => sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersCreateUpdate' && c.parametreler['ErpID'] === String(ilk)).length;

    await assert.rejects(gonderimTuru(kesintili, o), /kesinti/);
    assert.equal(isEmriCagrilari(), 1);
    assert.equal(await giden(), null, 'sonuç henüz yazılmadı');

    // Sonraki tur önce bekleyen sonucu yazar; iş emri değişmediği için istek gitmez.
    sahte.cagriOncesi = null;
    assert.deepEqual(await gonderimTuru(vt(), o), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 });
    assert.equal(isEmriCagrilari(), 1, 'istek yinelenmez');
    const g = await giden();
    assert.deepEqual(g && { durum: g.durum, deneme: g.deneme_sayisi, ardisik: g.ardisik_hata, ozetVar: g.ozet !== null, zaman: g.son_deneme.getTime() },
      { durum: 'gonderildi', deneme: 1, ardisik: 0, ozetVar: true, zaman: simdi });
    assert.equal(o.bekleyenler.get('gonderim')?.length, 0);
    await gonderimTuru(vt(), o);
    assert.equal(isEmriCagrilari(), 1);
    await iptalEt(uretimEmriId);
  });

  test('SME-18: durum, listeler ve menü sayaçları sayfa işlemiyle okunur', async () => {
    const d = await istek('GET', '/smartes/durum', undefined, okuyucu);
    assert.equal(d.statusCode, 200, d.body);
    const durum = d.json() as { baglanti: string; sayilar: { isEmriDurumu: number } };
    assert.equal(durum.baglanti, 'ortam-degiskeni-yok', 'testte adres değişkeni yok');
    assert.ok(durum.sayilar.isEmriDurumu >= 1);
    for (const yol of ['/smartes/is-emri-durumlari', '/smartes/duruslar', '/smartes/alarmlar', '/smartes/giden']) {
      const c = await istek('GET', `${yol}?sayfa=1`, undefined, okuyucu);
      assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
      assert.equal((await istek('GET', yol, undefined, yetkisiz)).statusCode, 403, yol);
    }
    const sayac1 = await istek('GET', '/smartes/menu-sayaclari', undefined, okuyucu);
    assert.equal(typeof (sayac1.json() as Record<string, unknown>)['is-emri-durumlari'], 'number');
    assert.deepEqual((await istek('GET', '/smartes/menu-sayaclari', undefined, yetkisiz)).json(), {});
  });
  test('3173 b, 3193 a: SmartES adedi onaylanınca SmartES kaynağıyla bir kez sayılır; red yazmaz; düzeltme farkıyla gelir', async () => {
    const { uretimEmriId, ilk, ikinci } = await emirKur(true);
    await gonderimTuru(vt(), turOrtami());
    const no = (await vt().tek<{ no: string }>('SELECT smartes_is_emri_no AS no FROM smartes_giden WHERE is_emri_id = $1', [ilk]))!.no;
    const noIki = (await vt().tek<{ no: string }>('SELECT smartes_is_emri_no AS no FROM smartes_giden WHERE is_emri_id = $1', [ikinci]))!.no;
    await vt().tx(async (db) => { await emirBaslat(db, (await kullaniciYukle(db, yoneticiId))!, uretimEmriId, undefined, undefined, ilk); });
    const gecerlilik = new Date(simdi - 3_600_000);
    await aktarimAc();
    await hepsiSmartes();
    const kayit = (smartesId: number, isEmriNo: string, saglam: number | null, baslangic: Date | null = new Date(simdi)): IsEmriDurumuKaydi => ({
      smartesId, isEmriNo, erpId: null, istasyonKodu: null, operasyonKodu: null, makineKodu: null, stokNo: null, saglam, red: 1, makineSaglam: null,
      makineRed: null, baslangic, bitis: null, bitti: null, erpSaglam: null, erpRed: null, aktivite: null, aktiviteAdi: null, aktiviteBaslangic: null, kullanici: { id: null, ad: null }, ham: {},
    });
    const yaz = async (k: IsEmriDurumuKaydi, g: Date | null = gecerlilik) => vt().tx(async (db) => {
      await db.sorgu(
        `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, saglam, red, baslangic, ham, ilk_okuma, son_okuma) VALUES ($1, $2, $3, $4, $5, '{}', now(), now())
         ON CONFLICT (smartes_id) DO UPDATE SET saglam = EXCLUDED.saglam, red = EXCLUDED.red, baslangic = EXCLUDED.baslangic`, [k.smartesId, k.isEmriNo, k.saglam, k.red, k.baslangic]);
      return adetOnayinaAl(db, k, new Date(simdi), g);
    });
    const bekleyenler = async () => (await istek('GET', '/smartes/adet-onaylari?gorunum=bekliyor', undefined, okuyucu)).json() as { satirlar: { id: number; adet: number; duzeltme: boolean; tur: string; emirId: number | null }[] };
    const sayimlar = () => vt().sorgu<{ adet: number; kaynak: string; kaynak_kimligi: string | null }>(
      "SELECT adet, kaynak, kaynak_kimligi::text FROM uretim_sayimi WHERE emir_id = $1 AND tur IN ('saglam', 'karar_bekliyor') ORDER BY id", [uretimEmriId]);

    // Terminalden sayılan istasyon (geçerlilik yok) ve SmartES'e geçmeden başlamış satır kuyruğa girmez; red şimdilik girmez.
    assert.equal(await yaz(kayit(7101, no, 4), null), 0);
    assert.equal(await yaz(kayit(7102, no, 4, new Date(simdi - 7_200_000))), 0);
    assert.equal(await yaz(kayit(7103, no, 10)), 1);
    assert.equal(await yaz(kayit(7103, no, 10)), 0, 'aynı adet ikinci okumada yeniden gelmez');
    const [satir] = (await bekleyenler()).satirlar;
    assert.deepEqual([satir?.adet, satir?.duzeltme, satir?.tur, satir?.emirId], [10, false, 'saglam', uretimEmriId]);
    assert.equal((await istek('GET', '/smartes/menu-sayaclari', undefined, okuyucu)).json()['onay-bekliyor'], 1);

    // Onay yetkisi olmayan onaylayamaz; onaylanan bir kez yazılır.
    assert.equal((await istek('POST', '/smartes/adet-onaylari/onayla', { idler: [satir!.id] }, okuyucu)).statusCode, 403);
    const onay = await istek('POST', '/smartes/adet-onaylari/onayla', { idler: [satir!.id, satir!.id] });
    assert.equal(onay.statusCode, 200, onay.body);
    assert.deepEqual(onay.json(), { islenen: 1, hatalar: [] });
    assert.deepEqual(await sayimlar(), [{ adet: 10, kaynak: 'smartes', kaynak_kimligi: String(satir!.id) }]);
    assert.deepEqual((await istek('POST', '/smartes/adet-onaylari/onayla', { idler: [satir!.id] })).json(),
      { islenen: 0, hatalar: [{ id: satir!.id, ileti: ONAY_ILETILERI.karardaDegil }] });

    // SmartES'te adet düzelir: farkı düzeltme satırıdır; reddedilen CORE'a yazmaz ve aynı adetle yeniden gelmez.
    assert.equal(await yaz(kayit(7103, no, 8)), 1);
    const [duzeltme] = (await bekleyenler()).satirlar;
    assert.deepEqual([duzeltme?.adet, duzeltme?.duzeltme], [-2, true]);
    assert.equal((await istek('POST', '/smartes/adet-onaylari/reddet', { idler: [duzeltme!.id], neden: '  ' })).statusCode, 400);
    assert.deepEqual((await istek('POST', '/smartes/adet-onaylari/reddet', { idler: [duzeltme!.id], neden: 'Sayım yanlış' })).json(), { islenen: 1, hatalar: [] });
    assert.equal(await yaz(kayit(7103, no, 8)), 0);
    assert.equal((await sayimlar()).length, 1);

    // Çalışmayan adımın adedi onaylanamaz: neden döner, satır bekler; öteki satır yine işlenir.
    assert.equal(await yaz(kayit(7104, noIki, 3)), 1);
    assert.equal(await yaz(kayit(7105, no, 2)), 1);
    const ikisi = (await bekleyenler()).satirlar.map((x) => x.id);
    const karar = (await istek('POST', '/smartes/adet-onaylari/onayla', { idler: ikisi })).json() as { islenen: number; hatalar: { id: number }[] };
    assert.equal(karar.islenen, 1);
    assert.equal(karar.hatalar.length, 1);
    assert.equal((await bekleyenler()).satirlar.length, 1);
    assert.deepEqual((await sayimlar()).map((x) => x.adet), [10, 2]);
    const kararlar = (await istek('GET', '/smartes/adet-onaylari?gorunum=karar', undefined, okuyucu)).json() as { satirlar: { durum: string; kararVeren: string | null; redNedeni: string | null }[] };
    assert.deepEqual(kararlar.satirlar.map((x) => [x.durum, x.kararVeren !== null, x.redNedeni]),
      [['onaylandi', true, null], ['reddedildi', true, 'Sayım yanlış'], ['onaylandi', true, null]]);

    // Aynı SmartES iş emri no'su iki CORE iş emrine çıkıyorsa satır eşleşmemiş görünür ve onaylanamaz: yanlış emre yazılmaz.
    await vt().sorgu('UPDATE smartes_giden SET smartes_is_emri_no = $1 WHERE is_emri_id = $2', [no, ikinci]);
    assert.equal(await yaz(kayit(7106, no, 5)), 1);
    const iki = (await bekleyenler()).satirlar.find((x) => x.adet === 5)!;
    assert.equal(iki.emirId, null);
    assert.deepEqual((await istek('POST', '/smartes/adet-onaylari/onayla', { idler: [iki.id] })).json(),
      { islenen: 0, hatalar: [{ id: iki.id, ileti: ONAY_ILETILERI.isEmriYok }] });
    assert.deepEqual((await sayimlar()).map((x) => x.adet), [10, 2]);
  });

  test('3376: iş emri bulunamayan satırın istasyonu, SmartES kodu birden çok CORE istasyonuna bağlıysa çıkarılmaz; satır onaya girmez', async () => {
    const [a, b, c] = [await istasyonAc(), await istasyonAc(), await istasyonAc()];
    const ata = (tmiId: number, smartesKod: string) => istek('POST', '/smartes/eslemeler/ata', { tur: 'istasyon', tmiId, smartesKod, surum: null });
    for (const [id, kod] of [[a, 'ORN-ORTAK'], [b, 'ORN-ORTAK'], [c, 'ORN-TEKIL']] as const) assert.equal((await ata(id, kod)).statusCode, 200);
    await aktarimAc();
    await hepsiSmartes();
    const kayit = (smartesId: number, istasyonKodu: string): IsEmriDurumuKaydi => ({
      smartesId, isEmriNo: 'ORN-IE-ESLESMEZ', erpId: null, istasyonKodu, operasyonKodu: null, makineKodu: null, stokNo: null, saglam: 6, red: null, makineSaglam: null,
      makineRed: null, baslangic: new Date(simdi), bitis: null, bitti: null, erpSaglam: null, erpRed: null, aktivite: null, aktiviteAdi: null, aktiviteBaslangic: null, kullanici: { id: null, ad: null }, ham: {},
    });
    const dene = (k: IsEmriDurumuKaydi) => vt().tx(async (db) => {
      await db.sorgu(
        `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, saglam, baslangic, ham, ilk_okuma, son_okuma) VALUES ($1, $2, $3, $4, '{}', now(), now())
         ON CONFLICT (smartes_id) DO NOTHING`, [k.smartesId, k.isEmriNo, k.saglam, k.baslangic]);
      const g = await sayimGecerliligi(db, k);
      return [g !== null, await adetOnayinaAl(db, k, new Date(simdi), g)] as const;
    });
    assert.deepEqual(await dene(kayit(7601, 'ORN-ORTAK')), [false, 0], 'ortak kodda sayım ilk eşlenen istasyona yazılmaz');
    assert.deepEqual(await dene(kayit(7602, 'ORN-TEKIL')), [true, 1]);
    // Ortak kod tek istasyona inince aynı satır onaya girer.
    assert.equal((await istek('POST', '/smartes/eslemeler/kaldir', { tur: 'istasyon', tmiId: b, surum: 1 })).statusCode, 200);
    assert.deepEqual(await dene(kayit(7601, 'ORN-ORTAK')), [true, 1]);
  });

  test('3173 b: karar verilmiş satır yeniden karara girmez; red de onay yetkisi ister; red adedi ve eşlenmiş makine korunur', async () => {
    const { uretimEmriId, ilk } = await emirKur(true);
    await gonderimTuru(vt(), turOrtami());
    const no = (await vt().tek<{ no: string }>('SELECT smartes_is_emri_no AS no FROM smartes_giden WHERE is_emri_id = $1', [ilk]))!.no;
    await vt().tx(async (db) => { await emirBaslat(db, (await kullaniciYukle(db, yoneticiId))!, uretimEmriId, undefined, undefined, ilk); });
    await aktarimAc();
    await hepsiSmartes();
    const [digerMakine, adimMakinesi] = (await vt().sorgu<{ id: number }>('SELECT id FROM makine ORDER BY id DESC LIMIT 2')).map((m) => m.id) as [number, number];
    const adimKodu = (await vt().tek<{ kod: string }>("SELECT smartes_kod AS kod FROM smartes_esleme WHERE tur = 'makine' AND tmi_id = $1", [adimMakinesi]))!.kod;
    assert.equal((await istek('POST', '/smartes/eslemeler/ata', { tur: 'makine', tmiId: digerMakine, smartesKod: 'ORN-DIGER', surum: null })).statusCode, 200);
    const kuyruga = async (smartesId: number, tur: 'saglam' | 'red', adet: number, makineKodu: string | null): Promise<number> => {
      await vt().sorgu(
        `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, makine_kodu, saglam, red, baslangic, ham, ilk_okuma, son_okuma) VALUES ($1, $2, $3, $4, 0, now(), '{}', now(), now())`,
        [smartesId, no, makineKodu, adet]);
      return (await vt().tek<{ id: number }>(
        'INSERT INTO smartes_adet_onayi (smartes_id, tur, adet, duzeltme, olusma) VALUES ($1, $2, $3, false, now()) RETURNING id::int AS id', [smartesId, tur, adet]))!.id;
    };
    const durum = async (id: number) => (await vt().tek<{ durum: string }>('SELECT durum FROM smartes_adet_onayi WHERE id = $1', [id]))!.durum;
    const sayimlar = () => vt().sorgu<{ adet: number; makine_id: number | null }>(
      "SELECT adet, makine_id FROM uretim_sayimi WHERE emir_id = $1 AND kaynak = 'smartes' ORDER BY id", [uretimEmriId]);

    // Red de CORE kaydının kaderini belirler: sayfayı gören reddedemez.
    const ilkSatir = await kuyruga(7201, 'saglam', 6, adimKodu);
    assert.equal((await istek('POST', '/smartes/adet-onaylari/reddet', { idler: [ilkSatir], neden: 'Deneme' }, okuyucu)).statusCode, 403);
    assert.equal(await durum(ilkSatir), 'bekliyor');

    // Makine SmartES makine eşlemesinden verilir: adımın makinesi sayıma yazılır.
    assert.deepEqual((await istek('POST', '/smartes/adet-onaylari/onayla', { idler: [ilkSatir] })).json(), { islenen: 1, hatalar: [] });
    assert.deepEqual(await sayimlar(), [{ adet: 6, makine_id: adimMakinesi }]);

    // Onaylanan satır CORE'a yazılmıştır: sonradan reddedilemez, kararı değişmez.
    assert.deepEqual((await istek('POST', '/smartes/adet-onaylari/reddet', { idler: [ilkSatir], neden: 'Geç red' })).json(),
      { islenen: 0, hatalar: [{ id: ilkSatir, ileti: ONAY_ILETILERI.karardaDegil }] });
    assert.equal(await durum(ilkSatir), 'onaylandi');

    // Adımda çalışmayan makineye eşlenmiş satır başka makineye yazılmaz; satır bekler.
    const baskaMakine = await kuyruga(7202, 'saglam', 3, 'ORN-DIGER');
    const r = (await istek('POST', '/smartes/adet-onaylari/onayla', { idler: [baskaMakine] })).json() as { islenen: number; hatalar: { id: number }[] };
    assert.deepEqual([r.islenen, r.hatalar.map((h) => h.id)], [0, [baskaMakine]]);
    assert.equal(await durum(baskaMakine), 'bekliyor');

    // Red adedi fire eşlemesi olmadan sağlam diye sayılmaz.
    const redSatiri = await kuyruga(7203, 'red', 2, adimKodu);
    assert.deepEqual((await istek('POST', '/smartes/adet-onaylari/onayla', { idler: [redSatiri] })).json(),
      { islenen: 0, hatalar: [{ id: redSatiri, ileti: ONAY_ILETILERI.redIslenmez }] });
    assert.equal(await durum(redSatiri), 'bekliyor');
    assert.deepEqual((await sayimlar()).map((x) => x.adet), [6]);
  });

  test('3173 b: sayım kaynağı SmartES olan istasyonun satırı okununca onaya düşer, terminal sayımı reddedilir; terminalden sayılan istasyonda değişen bir şey yok', async () => {
    const { uretimEmriId, ilk } = await emirKur(true);
    await gonderimTuru(vt(), turOrtami());
    const no = (await vt().tek<{ no: string }>('SELECT smartes_is_emri_no AS no FROM smartes_giden WHERE is_emri_id = $1', [ilk]))!.no;
    await vt().tx(async (db) => { await emirBaslat(db, (await kullaniciYukle(db, yoneticiId))!, uretimEmriId, undefined, undefined, ilk); });
    const istasyonId = (await vt().tek<{ id: number }>('SELECT istasyon_id AS id FROM makine ORDER BY id DESC OFFSET 1 LIMIT 1'))!.id;
    const gun = (fark: number) => new Date(simdi + fark * 86_400_000).toISOString().slice(0, 19);
    const oku = async (satirlar: Record<string, string>[]) => {
      sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo(satirlar));
      simdi += 5 * 60_000;
      assert.equal((await okumaTuru(vt(), 'is-emri-durumu', turOrtami())).tur, 'okundu');
    };
    const terminal = () => vt().tx(async (db) => emirSayim(db, (await kullaniciYukle(db, yoneticiId))!, uretimEmriId, { tur: 'saglam', adet: 1 }, { isEmriId: ilk }));
    const bekleyenler = async () => ((await istek('GET', '/smartes/adet-onaylari?gorunum=bekliyor')).json() as { satirlar: { id: number; smartesId: number; adet: number; duzeltme: boolean }[] }).satirlar
      .filter((x) => x.smartesId >= 9100 && x.smartesId < 9200);
    const sayimlar = () => vt().sorgu<{ adet: number; kaynak: string | null }>(
      "SELECT adet, kaynak FROM uretim_sayimi WHERE emir_id = $1 AND tur IN ('saglam', 'karar_bekliyor') ORDER BY id", [uretimEmriId]);
    await vt().sorgu("UPDATE istasyon SET sayim_kaynagi = 'terminal', sayim_kaynagi_gecerlilik = NULL");
    await aktarimAc();
    const yeniSatir = { WORKORDER_STATUS_ID: '9102', WORKORDER_NO: no, OK: '7', RED: '1', START_DATETIME: gun(1) };

    // İstasyon terminalden sayılırken SmartES satırı yalnız okunur; terminal sayar.
    await oku([yeniSatir]);
    assert.deepEqual(await bekleyenler(), []);
    await terminal();

    // İstasyon SmartES'e geçer: önce başlamış satır girmez, sonra başlayan bir kez girer; adedi değişirse farkı gelir.
    await vt().sorgu("UPDATE istasyon SET sayim_kaynagi = 'smartes', sayim_kaynagi_gecerlilik = $2 WHERE id = $1", [istasyonId, new Date(simdi)]);
    await oku([{ WORKORDER_STATUS_ID: '9101', WORKORDER_NO: no, OK: '4', START_DATETIME: gun(-1) }, yeniSatir, { WORKORDER_STATUS_ID: '9103', WORKORDER_NO: 'ORN-YOK', OK: '5', START_DATETIME: gun(1) }]);
    assert.deepEqual((await bekleyenler()).map((x) => [x.smartesId, x.adet, x.duzeltme]), [[9102, 7, false]]);
    const onayDurumu = async () => Object.fromEntries(((await istek('GET', '/smartes/is-emri-durumlari?sayfa=1')).json() as { satirlar: { smartesId: number; onay: string | null }[] })
      .satirlar.filter((x) => [9101, 9102, 9103].includes(x.smartesId)).map((x) => [x.smartesId, x.onay]));
    assert.deepEqual(await onayDurumu(), { 9101: null, 9102: 'bekliyor', 9103: null });
    await oku([yeniSatir]);
    assert.equal((await bekleyenler()).length, 1);
    await oku([{ ...yeniSatir, OK: '9' }]);
    assert.deepEqual((await bekleyenler()).map((x) => [x.adet, x.duzeltme]).sort(), [[2, true], [7, false]]);

    // Terminal sayımı sunucuda reddedilir; onaylanan SmartES adedi aynı emre SmartES kaynağıyla yazılır.
    await assert.rejects(terminal(), /SmartES’ten gelir/);
    // 3760: hurda da SmartES'ten gelir (onay kuyruğu); terminal hurdası reddedilir.
    const neden = (await ortam!.sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-SH', 'Deneme hurdası', 971) RETURNING id"))!.id;
    await assert.rejects(vt().tx(async (db) => emirSayim(db, (await kullaniciYukle(db, yoneticiId))!, uretimEmriId, { tur: 'hurda', adet: 1, hurdaNedeniId: neden }, { isEmriId: ilk })), /SmartES’ten gelir/);
    assert.equal((await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'hurda'", [uretimEmriId]))!.n, 0);
    const onay = (await istek('POST', '/smartes/adet-onaylari/onayla', { idler: (await bekleyenler()).map((x) => x.id) })).json();
    assert.deepEqual(onay, { islenen: 2, hatalar: [] });
    assert.equal((await onayDurumu())[9102], 'onaylandi');
    assert.deepEqual((await sayimlar()).map((x) => [x.adet, x.kaynak]).sort(), [[1, 'terminal'], [2, 'smartes'], [7, 'smartes']]);

    // 3760: bitirme de SmartES'ten gelir; terminalden adetli ya da adetsiz bitirme reddedilir.
    const bitir = (adet?: number) => vt().tx(async (db) => emirBitir(db, (await kullaniciYukle(db, yoneticiId))!, uretimEmriId, adet, undefined, ilk)).then(() => null, (h: Error) => h.message);
    assert.match((await bitir(15)) ?? '', /SmartES’ten gelir/);
    assert.match((await bitir()) ?? '', /SmartES’ten gelir/);

    // Anahtar kapanınca aktarım durur: terminal sayar, okunan satır onaya girmez, bekleyen onaylanamaz. Kapalıyken başlamış satır açılınca da girmez.
    await oku([{ ...yeniSatir, OK: '10' }]);
    const [bekleyen] = await bekleyenler();
    assert.deepEqual([bekleyen?.adet, bekleyen?.duzeltme], [1, true]);
    await aktarimAc(false);
    await terminal();
    await oku([{ ...yeniSatir, OK: '11' }]);
    assert.equal((await bekleyenler()).length, 1);
    assert.deepEqual((await istek('POST', '/smartes/adet-onaylari/onayla', { idler: [bekleyen!.id] })).json(),
      { islenen: 0, hatalar: [{ id: bekleyen!.id, ileti: ONAY_ILETILERI.kaynakDegisti }] });
    assert.equal((await istek('POST', '/ayarlar/smartes.sayim-aktarimi/degistir', { deger: true })).statusCode, 200);
    await oku([{ ...yeniSatir, OK: '11' }, { WORKORDER_STATUS_ID: '9105', WORKORDER_NO: no, OK: '3', START_DATETIME: gun(0) }]);
    assert.deepEqual([...new Set((await bekleyenler()).map((x) => x.smartesId))], [9102], 'açılıştan önce başlamış satır girmez');
    await aktarimAc();
    const bekleyenSayisi = (await bekleyenler()).length;

    // Satır beklerken istasyon terminale alınırsa o üretimi terminal sayar: bekleyen onaylanamaz, sonraki SmartES satırı onaya girmez.
    await vt().sorgu("UPDATE istasyon SET sayim_kaynagi = 'terminal', sayim_kaynagi_gecerlilik = $2 WHERE id = $1", [istasyonId, new Date(simdi)]);
    await terminal();
    assert.deepEqual((await istek('POST', '/smartes/adet-onaylari/onayla', { idler: [bekleyen!.id] })).json(),
      { islenen: 0, hatalar: [{ id: bekleyen!.id, ileti: ONAY_ILETILERI.kaynakDegisti }] });
    await oku([{ ...yeniSatir, OK: '14' }]);
    assert.equal((await bekleyenler()).length, bekleyenSayisi);
    assert.doesNotMatch((await bitir()) ?? '', /SmartES/);
  });
  test('3760: üretim kaynağı makine başına; SmartES makinesinde terminal hareketi, sayımı ve hurdası reddedilir, öteki makinede açık kalır', async () => {
    const { uretimEmriId, ilk, istasyonlar } = await emirKur();
    const sahip = ortam!.sahip;
    const [smartesMakinesi] = (await sahip.sorgu<{ id: number }>('SELECT id FROM makine WHERE istasyon_id = $1', [istasyonlar[0]])).map((m) => m.id) as [number];
    const terminalMakinesi = (await sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SMK${(sayac += 1)}`, 'Tezgah', istasyonlar[0]]))!.id;
    const kaynak = (id: number, k: 'smartes' | 'terminal' | null) =>
      sahip.sorgu('UPDATE makine SET uretim_kaynagi = $2, uretim_kaynagi_gecerlilik = now() WHERE id = $1', [id, k]);
    const komut = (is: (db: Db, k: NonNullable<Awaited<ReturnType<typeof kullaniciYukle>>>) => Promise<unknown>) =>
      vt().tx(async (db) => is(db, (await kullaniciYukle(db, yoneticiId))!)).then(() => null, (h: Error) => h.message);
    await vt().sorgu("UPDATE istasyon SET sayim_kaynagi = 'terminal', sayim_kaynagi_gecerlilik = NULL");
    await kaynak(smartesMakinesi, 'smartes');

    // Anahtar kapalıyken kaynak seçimi bir şeyi kapatmaz (canlıdaki bugünkü durum).
    await aktarimAc(false);
    assert.equal(await komut((db, k) => emirBaslat(db, k, uretimEmriId, [smartesMakinesi], undefined, ilk)), null);
    assert.equal(await komut((db, k) => emirDuraklat(db, k, uretimEmriId, undefined, ilk)), null);

    // Anahtar açık: SmartES makinesinde devam reddedilir; terminaldeki makinede devam açıktır, orada duraklat da açıktır.
    await aktarimAc();
    assert.match((await komut((db, k) => emirDevam(db, k, uretimEmriId, [smartesMakinesi], undefined, ilk))) ?? '', /SmartES’ten gelir/);
    assert.equal(await komut((db, k) => emirDevam(db, k, uretimEmriId, [terminalMakinesi], undefined, ilk)), null);
    assert.equal(await komut((db, k) => emirSayim(db, k, uretimEmriId, { tur: 'saglam', adet: 1 }, { isEmriId: ilk })), null);

    // Çalışan makine SmartES'e alınınca sayım, hurda, duraklatma ve bitirme reddedilir.
    await kaynak(terminalMakinesi, 'smartes');
    const neden = (await sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-3760', 'Deneme hurdası', 976) RETURNING id"))!.id;
    for (const is of [
      (db: Db, k: NonNullable<Awaited<ReturnType<typeof kullaniciYukle>>>) => emirSayim(db, k, uretimEmriId, { tur: 'saglam', adet: 1 }, { isEmriId: ilk }),
      (db: Db, k: NonNullable<Awaited<ReturnType<typeof kullaniciYukle>>>) => emirSayim(db, k, uretimEmriId, { tur: 'hurda', adet: 1, hurdaNedeniId: neden }, { isEmriId: ilk }),
      (db: Db, k: NonNullable<Awaited<ReturnType<typeof kullaniciYukle>>>) => emirDuraklat(db, k, uretimEmriId, undefined, ilk),
      (db: Db, k: NonNullable<Awaited<ReturnType<typeof kullaniciYukle>>>) => emirBitir(db, k, uretimEmriId, undefined, undefined, ilk),
    ]) assert.match((await komut(is)) ?? '', /SmartES’ten gelir/);

    // Makine istasyona uymaya dönünce istasyonun kaynağı (terminal) geçerlidir.
    await kaynak(terminalMakinesi, null);
    assert.equal(await komut((db, k) => emirDuraklat(db, k, uretimEmriId, undefined, ilk)), null);
    await kaynak(smartesMakinesi, null);
    await aktarimAc(false);
  });

  test('3760: Geçiş paneli kaynağı önizler ve uygular; önizleme yazmaz, makine seçimi istasyonu ezer; okuyucu görür, değiştiremez', async () => {
    const { istasyonlar } = await emirKur();
    const sahip = ortam!.sahip;
    const [makineId] = (await sahip.sorgu<{ id: number }>('SELECT id FROM makine WHERE istasyon_id = $1', [istasyonlar[0]])).map((m) => m.id) as [number];
    await vt().sorgu("UPDATE istasyon SET sayim_kaynagi = 'terminal', sayim_kaynagi_gecerlilik = NULL");
    const kaynaklar = () => sahip.tek<{ ist: string; mak: string | null }>(
      'SELECT i.sayim_kaynagi AS ist, m.uretim_kaynagi AS mak FROM makine m JOIN istasyon i ON i.id = m.istasyon_id WHERE m.id = $1', [makineId]);

    const onizleme = await istek('POST', '/smartes/gecis/degistir', { istasyonId: istasyonlar[0], makineId, kaynak: 'smartes', onizleme: true });
    assert.equal(onizleme.statusCode, 200, onizleme.body);
    const o = onizleme.json() as { uygulandi: boolean; gecerlilik: string | null; etkilenen: { makineId: number; once: string; sonra: string }[] };
    assert.equal(o.uygulandi, false);
    assert.equal(o.gecerlilik, null);
    assert.deepEqual(o.etkilenen.map((e) => [e.makineId, e.once, e.sonra]), [[makineId, 'terminal', 'smartes']]);
    assert.deepEqual(await kaynaklar(), { ist: 'terminal', mak: null });

    const uygula = await istek('POST', '/smartes/gecis/degistir', { istasyonId: istasyonlar[0], makineId, kaynak: 'smartes' });
    assert.equal(uygula.statusCode, 200, uygula.body);
    assert.equal((uygula.json() as { uygulandi: boolean }).uygulandi, true);
    assert.deepEqual(await kaynaklar(), { ist: 'terminal', mak: 'smartes' });

    // İstasyon SmartES'e alınınca kendi seçimi olan makine etkilenmez; istasyona "uymak" (null) istasyonun kaynağını verir.
    const ist = await istek('POST', '/smartes/gecis/degistir', { istasyonId: istasyonlar[0], makineId: null, kaynak: 'smartes', onizleme: true });
    assert.deepEqual((ist.json() as { etkilenen: unknown[] }).etkilenen, []);
    assert.equal((await istek('POST', '/smartes/gecis/degistir', { istasyonId: istasyonlar[0], makineId: null, kaynak: null })).statusCode, 400);

    const g = await istek('GET', '/smartes/gecis', undefined, okuyucu);
    assert.equal(g.statusCode, 200, g.body);
    const satir = (g.json() as { satirlar: { istasyonId: number; makineler: { id: number; secim: string | null; etkin: string }[] }[] }).satirlar
      .find((x) => x.istasyonId === istasyonlar[0]);
    const m = satir?.makineler.find((x) => x.id === makineId);
    assert.deepEqual([m?.secim, m?.etkin], ['smartes', 'smartes']);
    assert.equal((await istek('POST', '/smartes/gecis/degistir', { istasyonId: istasyonlar[0], makineId, kaynak: null }, okuyucu)).statusCode, 403);
    assert.equal((await istek('GET', '/smartes/gecis', undefined, yetkisiz)).statusCode, 403);

    assert.equal((await istek('POST', '/smartes/gecis/degistir', { istasyonId: istasyonlar[0], makineId, kaynak: null })).statusCode, 200);
    assert.deepEqual(await kaynaklar(), { ist: 'terminal', mak: null });
  });

  test('4248 K: Geçiş elle seçimini yazar; yok yalnız elle açıkken; istasyon elle kapanınca ona uyan yok makinesi 400; süren işte ikisi geçişi 409', async () => {
    const { uretimEmriId, ilk, istasyonlar } = await emirKur();
    const sahip = ortam!.sahip;
    const [makineId] = (await sahip.sorgu<{ id: number }>('SELECT id FROM makine WHERE istasyon_id = $1', [istasyonlar[0]])).map((m) => m.id) as [number];
    await vt().sorgu("UPDATE istasyon SET sayim_kaynagi = 'terminal', elle_giris = true, sayim_kaynagi_gecerlilik = NULL");
    await vt().sorgu('UPDATE makine SET uretim_kaynagi = NULL, elle_giris = NULL, uretim_kaynagi_gecerlilik = NULL WHERE istasyon_id = $1', [istasyonlar[0]]);
    const degistir = (g: Record<string, unknown>) => istek('POST', '/smartes/gecis/degistir', { istasyonId: istasyonlar[0], ...g });
    const secim = () => sahip.tek<{ ist: string; istElle: boolean; mak: string | null; makElle: boolean | null }>(
      'SELECT i.sayim_kaynagi AS ist, i.elle_giris AS "istElle", m.uretim_kaynagi AS mak, m.elle_giris AS "makElle" FROM makine m JOIN istasyon i ON i.id = m.istasyon_id WHERE m.id = $1', [makineId]);

    // Elle ayrı işarettir: makine SmartES + Elle; önizleme elle farkını da etkilenen sayar.
    const o = await degistir({ makineId, kaynak: 'smartes', elle: true, onizleme: true });
    assert.equal(o.statusCode, 200, o.body);
    assert.deepEqual((o.json() as { etkilenen: { once: string; sonra: string; elleOnce: boolean; elleSonra: boolean }[] }).etkilenen
      .map((e) => [e.once, e.elleOnce, e.sonra, e.elleSonra]), [['terminal', true, 'smartes', true]]);
    assert.equal((await degistir({ makineId, kaynak: 'smartes', elle: true })).statusCode, 200);
    assert.deepEqual(await secim(), { ist: 'terminal', istElle: true, mak: 'smartes', makElle: true });
    // İstasyona uymaya dönen makinenin kendi elle seçimi de boşalır (istasyonun elle'sine uyar).
    assert.equal((await degistir({ makineId, kaynak: null })).statusCode, 200);
    assert.deepEqual(await secim(), { ist: 'terminal', istElle: true, mak: null, makElle: null });
    assert.equal((await degistir({ makineId, kaynak: 'smartes', elle: true })).statusCode, 200);

    // Yalnız elle değişimi (kaynak aynı) de bir değişikliktir: önizlemede görünür, yazılır.
    const yalnizElle = await degistir({ makineId, kaynak: 'smartes', elle: false, onizleme: true });
    assert.deepEqual((yalnizElle.json() as { etkilenen: { once: string; sonra: string; elleOnce: boolean; elleSonra: boolean }[] }).etkilenen
      .map((e) => [e.once, e.elleOnce, e.sonra, e.elleSonra]), [['smartes', true, 'smartes', false]]);
    assert.equal((await degistir({ makineId, kaynak: 'smartes', elle: false })).statusCode, 200);
    assert.deepEqual(await secim(), { ist: 'terminal', istElle: true, mak: 'smartes', makElle: false });
    await vt().sorgu("UPDATE istasyon SET sayim_kaynagi = 'terminal', elle_giris = false WHERE id = $1", [istasyonlar[0]]);
    assert.equal((await degistir({ makineId: null, kaynak: 'terminal', elle: true })).statusCode, 200);
    assert.deepEqual(await secim(), { ist: 'terminal', istElle: true, mak: 'smartes', makElle: false });

    // Elle verilmezse kaynağın varsayılanı: terminal ve yok'ta açık, SmartES ve Terminal + SmartES'te kapalı.
    for (const [k, e] of [['terminal', true], ['ikisi', false], ['yok', true], ['smartes', false]] as const) {
      assert.equal((await degistir({ makineId, kaynak: k })).statusCode, 200, k);
      assert.deepEqual([(await secim())?.mak, (await secim())?.makElle], [k, e], k);
    }

    // Geçiş okuması: eşlemesiz ve makine seçimsiz Terminal + SmartES istasyonu da görünür; istasyonun elle'si, makinenin kendi elle'si
    // (boşsa istasyondan) cevaptadır.
    const yeniIst = (await sahip.tek<{ id: number }>(
      "INSERT INTO istasyon (kod, ad, is_merkezi_id, sayim_kaynagi, elle_giris, sayim_kaynagi_gecerlilik) SELECT 'ORN-K2-IKI', 'Deneme', is_merkezi_id, 'ikisi', false, now() FROM istasyon WHERE id = $1 RETURNING id",
      [istasyonlar[0]]))!.id;
    const yeniMak = (await sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('ORN-K2-M', 'Deneme', $1) RETURNING id", [yeniIst]))!.id;
    type GecisSatiri = { istasyonId: number; kaynak: string; elle: boolean; makineler: { id: number; secim: string | null; secimElle: boolean | null; etkin: string; etkinElle: boolean }[] };
    const gecisSatiri = async () => ((await istek('GET', '/smartes/gecis')).json() as { satirlar: GecisSatiri[] }).satirlar.find((x) => x.istasyonId === yeniIst);
    const ilkSatir = await gecisSatiri();
    assert.deepEqual([ilkSatir?.kaynak, ilkSatir?.elle], ['ikisi', false], 'ikisi istasyonu görünür');
    const im = ilkSatir?.makineler.find((x) => x.id === yeniMak);
    assert.deepEqual([im?.secim, im?.secimElle, im?.etkin, im?.etkinElle], [null, null, 'ikisi', false]);
    await sahip.sorgu("UPDATE makine SET uretim_kaynagi = 'terminal', elle_giris = true, uretim_kaynagi_gecerlilik = now() WHERE id = $1", [yeniMak]);
    const ik = (await gecisSatiri())?.makineler.find((x) => x.id === yeniMak);
    assert.deepEqual([ik?.secim, ik?.secimElle, ik?.etkin, ik?.etkinElle], ['terminal', true, 'terminal', true]);
    await sahip.sorgu('UPDATE makine SET aktif = false WHERE id = $1', [yeniMak]);
    await sahip.sorgu("UPDATE istasyon SET sayim_kaynagi = 'terminal', elle_giris = true WHERE id = $1", [yeniIst]);
    await sahip.sorgu("UPDATE makine SET uretim_kaynagi = 'smartes', elle_giris = true WHERE id = $1", [makineId]);

    // 'yok' elle kapalıyken boş kalır: 400 (sözlü ileti, şemaya düşmeden), yazılmaz; şema da aynı kısıtla reddeder.
    const bos = await degistir({ makineId, kaynak: 'yok', elle: false });
    assert.equal(bos.statusCode, 400, bos.body);
    assert.equal((bos.json() as { mesaj: string }).mesaj, KAYNAK_BOS);
    assert.deepEqual(await secim(), { ist: 'terminal', istElle: true, mak: 'smartes', makElle: true });
    await assert.rejects(sahip.sorgu("UPDATE makine SET uretim_kaynagi = 'yok', elle_giris = false WHERE id = $1", [makineId]), /makine_kaynak_bos_degil/);
    await assert.rejects(sahip.sorgu("UPDATE istasyon SET sayim_kaynagi = 'yok', elle_giris = false WHERE id = $1", [istasyonlar[0]]), /istasyon_kaynak_bos_degil/);

    // Makine 'yok' ve elle'si istasyona uyarken istasyonun elle'si kapatılamaz (makine kaynaksız kalırdı).
    await sahip.sorgu("UPDATE makine SET uretim_kaynagi = 'yok', elle_giris = NULL WHERE id = $1", [makineId]);
    assert.equal((await degistir({ makineId: null, kaynak: 'smartes', elle: false })).statusCode, 400);
    assert.deepEqual(await secim(), { ist: 'terminal', istElle: true, mak: 'yok', makElle: null });
    assert.equal((await degistir({ makineId, kaynak: null })).statusCode, 200);
    assert.deepEqual(await secim(), { ist: 'terminal', istElle: true, mak: null, makElle: null });

    // Koşul o: süren işi olan makine Terminal + SmartES'e alınamaz (önizleme işi gösterir, uygulama 409); iş yokken alınır.
    await vt().tx(async (db) => { await emirBaslat(db, (await kullaniciYukle(db, yoneticiId))!, uretimEmriId, [makineId], undefined, ilk); });
    const surenOnizleme = await degistir({ makineId, kaynak: 'ikisi', elle: true, onizleme: true });
    assert.notEqual((surenOnizleme.json() as { etkilenen: { calisanIs: string | null }[] }).etkilenen[0]?.calisanIs ?? null, null);
    const suren = await degistir({ makineId, kaynak: 'ikisi', elle: true });
    assert.equal(suren.statusCode, 409, suren.body);
    assert.deepEqual(await secim(), { ist: 'terminal', istElle: true, mak: null, makElle: null });
    assert.equal((await degistir({ makineId, kaynak: 'terminal', elle: false })).statusCode, 200, 'ikisi dışı geçiş süren işte açık kalır');
    await vt().tx(async (db) => { await emirBitir(db, (await kullaniciYukle(db, yoneticiId))!, uretimEmriId, undefined, undefined, ilk); });
    assert.equal((await degistir({ makineId, kaynak: 'ikisi', elle: true })).statusCode, 200);
    assert.deepEqual(await secim(), { ist: 'terminal', istElle: true, mak: 'ikisi', makElle: true });
    await vt().sorgu('UPDATE makine SET uretim_kaynagi = NULL, elle_giris = NULL, uretim_kaynagi_gecerlilik = NULL WHERE istasyon_id = $1', [istasyonlar[0]]);
  });

  test('3760: SmartES hareketleri sırayla CORE emrine yazılır; eşlenmemiş kişi bekler, eşlenince aynı anla yazılır; eski emir ve terminal makinesi aktarılmaz', async () => {
    const { uretimEmriId, ilk, ikinci, istasyonlar } = await emirKur(true);
    await gonderimTuru(vt(), turOrtami());
    const no = (id: number) => vt().tek<{ no: string }>('SELECT smartes_is_emri_no AS no FROM smartes_giden WHERE is_emri_id = $1', [id]).then((r) => r!.no);
    const makineKodu = (await vt().tek<{ kod: string }>(
      "SELECT e.smartes_kod AS kod FROM smartes_esleme e JOIN makine m ON m.id = e.tmi_id WHERE e.tur = 'makine' AND m.istasyon_id = $1", [istasyonlar[0]]))!.kod;
    await vt().sorgu("UPDATE istasyon SET sayim_kaynagi = 'terminal', sayim_kaynagi_gecerlilik = NULL");
    await vt().sorgu("UPDATE makine SET uretim_kaynagi = 'smartes', uretim_kaynagi_gecerlilik = '2026-01-01' WHERE istasyon_id = $1", [istasyonlar[0]]);
    await aktarimAc();
    const taban = Date.now() - 60 * 60_000;
    const t = (dk: number) => new Date(taban + dk * 60_000);
    const satir = (smartesId: number, isEmriNo: string, g: Partial<IsEmriDurumuKaydi>): IsEmriDurumuKaydi => ({
      smartesId, isEmriNo, erpId: null, istasyonKodu: null, operasyonKodu: null, makineKodu, stokNo: null, saglam: null, red: null, makineSaglam: null,
      makineRed: null, baslangic: t(0), bitis: null, bitti: null, erpSaglam: null, erpRed: null, aktivite: null, aktiviteAdi: null, aktiviteBaslangic: null,
      kullanici: { id: 71, ad: 'ORN Usta' }, ham: {}, ...g,
    });
    const oku = (k: IsEmriDurumuKaydi) => vt().tx(async (db) => {
      await db.sorgu(
        `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, makine_kodu, baslangic, bitis, bitti, ham, ilk_okuma, son_okuma)
         VALUES ($1, $2, $3, $4, $5, $6, '{}', now(), now())
         ON CONFLICT (smartes_id) DO UPDATE SET baslangic = EXCLUDED.baslangic, bitis = EXCLUDED.bitis, bitti = EXCLUDED.bitti`,
        [k.smartesId, k.isEmriNo, k.makineKodu, k.baslangic, k.bitis, k.bitti]);
      const n = await hareketleriAl(db, k, new Date());
      await hareketleriYaz(db, new Date());
      return n;
    });
    const iz = () => vt().sorgu<{ tur: string; durum: string; kisi_id: number | null; an: Date; durus_eslenmemis: boolean }>(
      'SELECT tur, durum, kisi_id, an, durus_eslenmemis FROM smartes_hareket WHERE smartes_id = 9760 ORDER BY sira');
    const emirDurumu = async () => (await vt().tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [ilk]))!.durum;
    const ilkNo = await no(ilk);

    // Satır kullanıcı numarası taşır (LOG_USER); eşleme kodu SmartES kullanıcı listesinden.
    await vt().sorgu(`INSERT INTO smartes_liste_kaydi (tur, anahtar, smartes_id, kod, ad, var, ham, ilk_gorulme, son_gorulme)
      VALUES ('kullanici', 'kod:ORN-U1', 71, 'ORN-U1', 'ORN Usta', true, '{}', now(), now())`);
    // Hazırlık: kişi eşlenmemiş, hareket bekler; CORE'a bir şey yazılmaz.
    assert.equal(await oku(satir(9760, ilkNo, { aktivite: 2 })), 1);
    assert.deepEqual((await iz()).map((h) => [h.tur, h.durum]), [['ayar', 'kisi-bekliyor']]);
    // Aynı satır yeniden okununca yeni hareket yok.
    assert.equal(await oku(satir(9760, ilkNo, { aktivite: 2 })), 0);

    // Toplu öneri onayı kullanıcıda kapalı; tek eşleme bekleyen hareketi SmartES'teki anla yazar.
    assert.equal((await istek('POST', '/smartes/eslemeler/onerileri-onayla', { tur: 'kullanici', satirlar: [{ tmiId: yoneticiId, smartesKod: 'ORN-U1' }] })).statusCode, 409);
    assert.equal((await istek('POST', '/smartes/eslemeler/ata', { tur: 'kullanici', tmiId: yoneticiId, smartesKod: 'ORN-U1', surum: null })).statusCode, 200);
    const [ayar] = await iz();
    assert.deepEqual([ayar?.durum, ayar?.kisi_id, ayar?.an.getTime()], ['yazildi', yoneticiId, t(0).getTime()]);

    // Üretim, eşlenmemiş adla duruş, aynı duruşun yeniden okunması, devam ve bitiş.
    await oku(satir(9760, ilkNo, { aktivite: 1, aktiviteBaslangic: t(10) }));
    assert.equal(await emirDurumu(), 'calisiyor');
    await oku(satir(9760, ilkNo, { aktivite: 3, aktiviteAdi: 'ORN Malzeme bekleme', aktiviteBaslangic: t(20) }));
    assert.equal(await oku(satir(9760, ilkNo, { aktivite: 3, aktiviteAdi: 'ORN Malzeme bekleme', aktiviteBaslangic: t(20) })), 0);
    const durus = await vt().tek<{ kod: string }>(
      `SELECT n.kod FROM uretim_olayi o JOIN durus_nedeni n ON n.id = o.durus_nedeni_id WHERE o.emir_id = $1 AND o.olay = 'durdur' ORDER BY o.id DESC LIMIT 1`,
      [uretimEmriId]);
    assert.equal(durus?.kod, ESLENMEMIS_DURUS.kod, JSON.stringify(await vt().sorgu('SELECT tur, durum, hata FROM smartes_hareket WHERE smartes_id = 9760 ORDER BY sira')));
    await oku(satir(9760, ilkNo, { aktivite: 1, aktiviteBaslangic: t(30) }));
    await oku(satir(9760, ilkNo, { aktivite: 1, bitti: true, bitis: t(40) }));
    assert.deepEqual((await iz()).map((h) => [h.tur, h.durum, h.durus_eslenmemis]), [
      ['ayar', 'yazildi', false], ['baslat', 'yazildi', false], ['durdur', 'yazildi', true], ['devam', 'yazildi', false], ['bitir', 'yazildi', false],
    ]);
    assert.equal(await emirDurumu(), 'tamam');
    // Karar 8 a: duruş adı sonradan eşlenince CORE olayı değişmez; düzeltme kaydı yazılır ve raporların okuduğu görünüm eşlenen nedeni verir.
    const sahip = ortam!.sahip;
    const eslenen = (await sahip.tek<{ id: number }>("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ('ORN-MB', 'ORN Malzeme', 'plansiz', 978) RETURNING id"))!.id;
    await sahip.sorgu(`INSERT INTO smartes_liste_kaydi (tur, anahtar, smartes_id, ad, var, ham, ilk_gorulme, son_gorulme)
      VALUES ('durus', 'ad:ORN Malzeme bekleme', NULL, 'ORN Malzeme bekleme', true, '{}', now(), now())`);
    const esle = await istek('POST', '/smartes/gelen-adlar/esle', { tur: 'durus', anahtar: 'ad:ORN Malzeme bekleme', nedenId: eslenen, sonuc: null, surum: null });
    assert.equal(esle.statusCode, 200, esle.body);
    const olay = (s: string) => sahip.tek<{ neden: number }>(
      `SELECT durus_nedeni_id AS neden FROM ${s} WHERE emir_id = $1 AND olay = 'durdur' ORDER BY id DESC LIMIT 1`, [uretimEmriId]);
    assert.notEqual((await olay('uretim_olayi'))?.neden, eslenen, 'olay değişmez');
    assert.equal((await olay('uretim_olayi_gecerli'))?.neden, eslenen);
    assert.equal((await sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_olayi_duzeltmesi d JOIN uretim_olayi o ON o.id = d.olay_id WHERE o.emir_id = $1', [uretimEmriId]))?.n, 1);
    assert.equal((await iz()).some((h) => h.durus_eslenmemis), false);
    // SmartES'te başlangıç sonradan değişirse CORE kaydı kendiliğinden değişmez; inceleme izi bir kez düşer.
    await oku(satir(9760, ilkNo, { aktivite: 1, bitti: true, bitis: t(40), baslangic: t(1) }));
    await oku(satir(9760, ilkNo, { aktivite: 1, bitti: true, bitis: t(40), baslangic: t(1) }));
    assert.deepEqual((await iz()).filter((h) => h.durum === 'inceleme').map((h) => h.tur), ['zaman-degisti']);

    // Eski programın emri ve terminaldeki istasyonun emri hareket üretmez.
    assert.equal(await oku(satir(9761, 'TMI26-ORN-1', { aktivite: 1 })), 0);
    assert.equal(await oku(satir(9762, await no(ikinci), { aktivite: 1, makineKodu: null })), 0);
    await vt().sorgu('UPDATE makine SET uretim_kaynagi = NULL, uretim_kaynagi_gecerlilik = NULL WHERE istasyon_id = $1', [istasyonlar[0]]);
    await aktarimAc(false);
  });

  test('3760: SmartES fireleri onay kuyruğundan geçer; hurda, "Fazla M30" sağlam düzeltmesi ve "Rework" hatalı parça olarak yazılır', async () => {
    const { uretimEmriId, ilk, istasyonlar } = await emirKur();
    await gonderimTuru(vt(), turOrtami());
    const sahip = ortam!.sahip;
    const no = (await vt().tek<{ no: string }>('SELECT smartes_is_emri_no AS no FROM smartes_giden WHERE is_emri_id = $1', [ilk]))!.no;
    const makineKodu = (await vt().tek<{ kod: string }>(
      "SELECT e.smartes_kod AS kod FROM smartes_esleme e JOIN makine m ON m.id = e.tmi_id WHERE e.tur = 'makine' AND m.istasyon_id = $1", [istasyonlar[0]]))!.kod;
    await vt().sorgu("UPDATE istasyon SET sayim_kaynagi = 'terminal', sayim_kaynagi_gecerlilik = NULL");
    await vt().tx(async (db) => {
      const k = (await kullaniciYukle(db, yoneticiId))!;
      await emirBaslat(db, k, uretimEmriId, undefined, undefined, ilk);
      await emirSayim(db, k, uretimEmriId, { tur: 'saglam', adet: 5 }, { isEmriId: ilk });
    });
    await vt().sorgu("UPDATE makine SET uretim_kaynagi = 'smartes', uretim_kaynagi_gecerlilik = '2026-01-01' WHERE istasyon_id = $1", [istasyonlar[0]]);
    await aktarimAc();
    const neden = async (kod: string) => (await sahip.tek<{ id: number }>('INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ($1, $1, 977) RETURNING id', [kod]))!.id;
    const fireEsle = (ad: string, nedenId: number, sonuc: string) => sahip.sorgu(
      "INSERT INTO smartes_ad_esleme (tur, anahtar, ad, neden_id, sonuc, guncelleyen_kisi_id) VALUES ('fire', $1, $2, $3, $4, $5)", [`ad:${ad}`, ad, nedenId, sonuc, yoneticiId]);
    await fireEsle('ORN Kırık', await neden('ORN-K3760'), 'hurda');
    await fireEsle('ORN Fazla M30', await neden('ORN-M3760'), 'sayim-duzeltme');
    await fireEsle('ORN Rework', await neden('ORN-R3760'), 'hatali');
    const red = (id: number, ad: string, adet: number, kod = makineKodu) => vt().tx(async (db) => {
      const k = { smartesId: id, isEmriNo: no, istasyonKodu: null, makineKodu: kod, stokNo: null, adet, nedenKodu: null, neden: ad, zaman: new Date(), ham: {} };
      await db.sorgu(
        `INSERT INTO smartes_red (smartes_id, is_emri_no, makine_kodu, adet, neden, zaman, ham, ilk_okuma, son_okuma) VALUES ($1, $2, $3, $4, $5, $6, '{}', now(), now())
         ON CONFLICT (smartes_id) DO UPDATE SET adet = EXCLUDED.adet`, [id, no, kod, adet, ad, k.zaman]);
      return hurdaOnayinaAl(db, k, new Date());
    });
    assert.equal(await red(97601, 'ORN Kırık', 2), 1);
    assert.equal(await red(97601, 'ORN Kırık', 2), 0, 'aynı adet ikinci kez kuyruğa girmez');
    await red(97602, 'ORN Fazla M30', 1);
    await red(97603, 'ORN Rework', 1);
    await red(97604, 'ORN Eşlenmemiş', 1);
    const bekleyen = ((await istek('GET', '/smartes/adet-onaylari?gorunum=bekliyor&sayfaBoyu=200')).json() as { satirlar: { id: number; tur: string; fireAdi: string | null; smartesId: number }[] }).satirlar
      .filter((x) => x.smartesId >= 97601 && x.smartesId <= 97604);
    assert.deepEqual(bekleyen.map((x) => [x.smartesId, x.tur]), [[97601, 'hurda'], [97602, 'sayim-duzeltme'], [97603, 'hatali'], [97604, 'hurda']]);
    const onay = (await istek('POST', '/smartes/adet-onaylari/onayla', { idler: bekleyen.map((x) => x.id) })).json() as { islenen: number; hatalar: { id: number; ileti: string }[] };
    assert.equal(onay.islenen, 3, JSON.stringify(onay.hatalar));
    assert.deepEqual(onay.hatalar.map((h) => h.ileti), [ONAY_ILETILERI.fireEslenmemis]);
    const sayimlar = await sahip.sorgu<{ tur: string; adet: number }>("SELECT tur, adet FROM uretim_sayimi WHERE emir_id = $1 AND kaynak = 'smartes' ORDER BY id", [uretimEmriId]);
    // M30 düzeltmesi sağlam sayımından düşer (ilk parça kararı bekleyen işte karar bekleyen sağlamdan).
    assert.deepEqual(sayimlar.map((x) => [x.tur === 'hurda' ? 'hurda' : 'saglam', x.adet]), [['hurda', 2], ['saglam', -1]]);
    assert.equal((await sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [uretimEmriId]))?.n, 1);

    // Risk R1: ekran onayın yazacağı türü gösterir; ekran açıkken fire eşlemesi değişirse görülen türle onay yazılmaz.
    await red(97605, 'ORN Kırık', 1);
    const satir = async () => ((await istek('GET', '/smartes/adet-onaylari?gorunum=bekliyor&sayfaBoyu=200')).json() as { satirlar: { id: number; tur: string; smartesId: number }[] }).satirlar
      .find((x) => x.smartesId === 97605)!;
    const gorulen = await satir();
    assert.equal(gorulen.tur, 'hurda');
    await sahip.sorgu("UPDATE smartes_ad_esleme SET sonuc = 'sayim-duzeltme' WHERE tur = 'fire' AND ad = 'ORN Kırık'");
    assert.equal((await satir()).tur, 'sayim-duzeltme', 'liste şimdiki eşlemeyi gösterir');
    const eski = (await istek('POST', '/smartes/adet-onaylari/onayla', { idler: [gorulen.id], turler: { [String(gorulen.id)]: 'hurda' } })).json() as { islenen: number; hatalar: { ileti: string }[] };
    assert.deepEqual([eski.islenen, eski.hatalar.map((h) => h.ileti)], [0, [ONAY_ILETILERI.fireTuruDegisti]]);
    await sahip.sorgu("UPDATE smartes_ad_esleme SET sonuc = 'hurda' WHERE tur = 'fire' AND ad = 'ORN Kırık'");

    // Risk R2: SmartES makinesinde sayım düzeltme yetkisi olanın eksi sayımı kilide takılmaz; artı sayım yine reddedilir.
    const sayim = (adet: number) => vt().tx(async (db) => emirSayim(db, (await kullaniciYukle(db, yoneticiId))!, uretimEmriId, { tur: 'saglam', adet }, { isEmriId: ilk }))
      .then(() => null, (h: Error) => h.message);
    assert.equal(await sayim(-1), null);
    assert.match((await sayim(1)) ?? '', /SmartES’ten gelir/);

    // Risk R3: makineleri farklı kaynaktan üreten istasyonda eşlenmemiş makine kodlu satır aktarılmaz.
    assert.equal(await red(97606, 'ORN Kırık', 1, 'ORN-ESLENMEMIS'), 0);

    await vt().sorgu('UPDATE makine SET uretim_kaynagi = NULL, uretim_kaynagi_gecerlilik = NULL WHERE istasyon_id = $1', [istasyonlar[0]]);
    await aktarimAc(false);
  });

  test('4248 K2-3: Terminal + SmartES istasyonunda SmartES satırı aktarım yoluyla onaya girer; çalışmayı terminal başlattıysa onay sahip iletisiyle reddedilir', async () => {
    const { uretimEmriId, ilk } = await emirKur(true);
    // Gönderim tur başına en çok GONDERIM_TUR_SINIRI adım gönderir; dosyanın sonunda önceki testlerin adımları sırada olabilir.
    const giden = () => vt().tek<{ no: string }>('SELECT smartes_is_emri_no AS no FROM smartes_giden WHERE is_emri_id = $1', [ilk]);
    for (let tur = 0; tur < 10 && (await giden()) === null; tur++) await gonderimTuru(vt(), turOrtami());
    const no = (await giden())!.no;
    await vt().tx(async (db) => { await emirBaslat(db, (await kullaniciYukle(db, yoneticiId))!, uretimEmriId, undefined, undefined, ilk); });
    await aktarimAc();
    const [, adimMakinesi] = (await vt().sorgu<{ id: number }>('SELECT id FROM makine ORDER BY id DESC LIMIT 2')).map((m) => m.id) as [number, number];
    const istasyonId = (await vt().tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [adimMakinesi]))!.id;
    const adimKodu = (await vt().tek<{ kod: string }>("SELECT smartes_kod AS kod FROM smartes_esleme WHERE tur = 'makine' AND tmi_id = $1", [adimMakinesi]))!.kod;
    const kaynak = (k: string) => vt().sorgu("UPDATE istasyon SET sayim_kaynagi = $2, sayim_kaynagi_gecerlilik = '2026-01-01' WHERE id = $1", [istasyonId, k]);
    await vt().sorgu('UPDATE makine SET uretim_kaynagi = NULL, elle_giris = NULL WHERE id = $1', [adimMakinesi]);
    await vt().sorgu(
      `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, makine_kodu, saglam, red, baslangic, ham, ilk_okuma, son_okuma) VALUES (7401, $1, $2, 4, 0, now(), '{}', now(), now())`,
      [no, adimKodu]);
    const satir = (await vt().tek<{ id: number }>(
      "INSERT INTO smartes_adet_onayi (smartes_id, tur, adet, duzeltme, olusma) VALUES (7401, 'saglam', 4, false, now()) RETURNING id::int AS id"))!.id;
    const onayla = async () => (await istek('POST', '/smartes/adet-onaylari/onayla', { idler: [satir] })).json() as { islenen: number; hatalar: { id: number; ileti: string }[] };
    try {
      // Terminal: satır aktarılmaz (kaynak değişti); Terminal + SmartES: aktarılır ama çalışmanın sahibi terminal.
      await kaynak('terminal');
      assert.deepEqual(await onayla(), { islenen: 0, hatalar: [{ id: satir, ileti: ONAY_ILETILERI.kaynakDegisti }] });
      await kaynak('ikisi');
      assert.deepEqual(await onayla(), { islenen: 0, hatalar: [{ id: satir, ileti: 'Bu çalışmayı terminal başlattı; sayım, duruş ve bitiş de terminal ile girilir.' }] });
      assert.equal((await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_sayimi WHERE emir_id = $1 AND kaynak = 'smartes'", [uretimEmriId]))!.n, 0);
    } finally {
      await kaynak('terminal');
      await aktarimAc(false);
    }
  });

  test('4531 D2: iş emri aynası kapalıyken okumaz; açılınca geçmişi pencere pencere okur, CORE satırını adıma bağlar, kapanmışı kapandi yazar; açılış anı bir kez; silinen satır tam okumada kapandi', async () => {
    await baglanti(true);
    const ayar = async (deger: boolean) => assert.equal((await istek('POST', '/ayarlar/smartes.is-emri-senkronu/degistir', { deger })).statusCode, 200);
    const gun = 86_400_000;
    const tarihi = (t: number) => new Date(t).toISOString().slice(0, 19);
    const bas = simdi;
    await vt().sorgu(`INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, ozet, durum, son_deneme) VALUES (990001, 'ORN-CORE-1', '[]', 'gonderildi', now())`);
    let satirlar: Record<string, string>[] = [
      { ID: '1', WORKORDER_NO: 'ORN-CORE-1', STOCK_ID: '21', STOCK_INFORMATION: 'ORN-MM-1 - ORN', OPERATION_INFORMATION: 'TRN10', TOTAL_QUANTITY: '10', PRODUCED_QUANTITY: '2', ISDONE: 'false', ISPASSIVE: 'false', WORKORDER_DATE: tarihi(bas - 10 * gun) },
      { ID: '2', WORKORDER_NO: 'ORN-ESKI-1', TRACKING_NO: 'ORN-T1', STOCK_INFORMATION: '209285 ', OPERATION_INFORMATION: 'FRZ10', TOTAL_QUANTITY: '20', PRODUCED_QUANTITY: '5', ISDONE: 'false', ISPASSIVE: 'false', WORKORDER_DATE: tarihi(bas - 20 * gun) },
      { ID: '3', WORKORDER_NO: 'ORN-ESKI-1', TRACKING_NO: 'ORN-T1', STOCK_INFORMATION: '209285 ', OPERATION_INFORMATION: 'TRN10', TOTAL_QUANTITY: '20', PRODUCED_QUANTITY: '20', ISDONE: 'true', ISPASSIVE: 'false', WORKORDER_DATE: tarihi(bas - 200 * gun) },
      { ID: '4', WORKORDER_NO: 'ORN-ESKI-2', STOCK_INFORMATION: '171632', OPERATION_INFORMATION: 'TRN10', TOTAL_QUANTITY: '5', PRODUCED_QUANTITY: '0', ISDONE: 'false', ISPASSIVE: 'true', WORKORDER_DATE: tarihi(bas - 400 * gun) },
      // Numarası tutmayan (16.12 SMRT) ama ErpID'si gönderilmiş adım olan satır CORE'undur; bilinmeyen ErpID bekler.
      { ID: '7', WORKORDER_NO: 'SMRT-ORN-7', ERP_ID: '990001', ISDONE: 'false', ISPASSIVE: 'false', WORKORDER_DATE: tarihi(bas - 12 * gun) },
      { ID: '8', WORKORDER_NO: 'SMRT-ORN-8', ERP_ID: '999999', ISDONE: 'false', ISPASSIVE: 'false', WORKORDER_DATE: tarihi(bas - 12 * gun) },
      // Uzun metin satırı düşürmez: alanlar 200 karaktere kırpılır, ham satır tam kalır.
      { ID: '6', WORKORDER_NO: 'ORN-ESKI-4', OPERATION_INFORMATION: 'x'.repeat(250), ISDONE: 'false', ISPASSIVE: 'false', WORKORDER_DATE: tarihi(bas - 30 * gun) },
    ];
    // Yalnız son 30 gün okumasında görünen satır: SmartES tarihi güncelleme anına bakıyorsa tam okuma sürerken pencere dışına kaymış satır.
    let kayan: Record<string, string> | null = null;
    const pencereler: string[] = [];
    sahte.isleyiciler.set('WorkordersList', (p) => {
      pencereler.push(`${p['StartDate']}|${p['EndDate']}`);
      const [b, s] = [Date.parse(p['StartDate'] ?? ''), Date.parse(p['EndDate'] ?? '')];
      const kisa = s - b <= 31 * gun;
      return tablo([...satirlar.filter((x) => { const t = Date.parse(x['WORKORDER_DATE'] ?? ''); return t >= b && t <= s; }), ...(kisa && kayan ? [kayan] : [])]);
    });
    // 4584: stok kodu STOCK_ID ile stok listesinden; liste turda bir kez okunur.
    sahte.isleyiciler.set('StocksList', () => tablo([{ ID: '21', STOCK_NO: 'ORN-MM-1', STOCK_DESCRIPTION: 'ORN' }]));
    const stokOkumasi = () => sahte.cagrilar.filter((x) => x.metot === 'StocksList').length;
    const satir = (id: number) => vt().tek<{ durum: string; is_emri_id: number | null; taban: string; uretilen: string; silindi: boolean; stok: string }>(
      'SELECT durum, is_emri_id, taban_uretilen::text AS taban, uretilen::text AS uretilen, silindi, stok FROM smartes_is_emri WHERE smartes_id = $1', [id]);
    const okuma = () => vt().tek<{ acilis: Date | null; imlec: Date | null; hata: string | null }>('SELECT acilis_ani AS acilis, tam_imlec AS imlec, son_hata AS hata FROM smartes_is_emri_okuma');
    try {
      assert.deepEqual(await aynaTuru(vt(), turOrtami()), { tur: 'akis-kapali' });
      assert.equal(pencereler.length, 0);
      await ayar(true);
      const stok0 = stokOkumasi();
      const r = await aynaTuru(vt(), turOrtami());
      assert.deepEqual(r, { tur: 'islendi', okunan: 11, kapanan: 0, hata: null });
      assert.equal(stokOkumasi() - stok0, 1, 'stok listesi turda bir kez');
      // 90 günlük pencereler: 4 dolu ya da arada boş, sonra art arda 8 boş; bitişte son 30 gün bir kez daha.
      assert.equal(pencereler.length, 5 + 8 + 1);
      assert.equal((await vt().tek<{ n: number }>('SELECT length(operasyon) AS n FROM smartes_is_emri WHERE smartes_id = 6'))?.n, 200);
      assert.deepEqual(await satir(1), { durum: 'core', is_emri_id: 990001, taban: '2', uretilen: '2', silindi: false, stok: 'ORN-MM-1' });
      assert.equal((await satir(2))?.stok, '209285', '4599: STOCK_ID yoksa tek parçalı bilgi metni koddur');
      assert.equal((await satir(2))?.durum, 'bekliyor');
      assert.equal((await satir(2))?.taban, '5');
      assert.deepEqual(await satir(7).then((x) => [x?.durum, x?.is_emri_id]), ['core', 990001]);
      assert.deepEqual(await satir(8).then((x) => [x?.durum, x?.is_emri_id]), ['bekliyor', null]);
      assert.equal((await satir(3))?.durum, 'kapandi');
      assert.equal((await satir(4))?.durum, 'kapandi');
      const acilis = (await okuma())?.acilis;
      assert.ok(acilis);
      assert.equal((await okuma())?.imlec, null);
      // 5 dakika dolmadan okumaz; dolunca son 30 gün tek istekle. Açılıştan sonra ilk görülen satırın tabanı 0; var olanın tabanı kalır.
      assert.deepEqual(await aynaTuru(vt(), turOrtami()), { tur: 'erken' });
      simdi = bas + 5 * 60_000;
      satirlar = [...satirlar.map((x) => (x['ID'] === '2' ? { ...x, PRODUCED_QUANTITY: '8' } : x)),
        { ID: '5', WORKORDER_NO: 'ORN-ESKI-3', STOCK_INFORMATION: '209285', OPERATION_INFORMATION: 'TRN10', TOTAL_QUANTITY: '4', PRODUCED_QUANTITY: '1', ISDONE: 'false', ISPASSIVE: 'false', WORKORDER_DATE: tarihi(bas - gun) }];
      pencereler.length = 0;
      assert.deepEqual(await aynaTuru(vt(), turOrtami()), { tur: 'islendi', okunan: 5, kapanan: 0, hata: null });
      assert.equal(pencereler.length, 1);
      assert.equal((await satir(2))?.uretilen, '8');
      assert.equal((await satir(2))?.taban, '5');
      assert.equal((await satir(5))?.taban, '0');
      assert.equal((await satir(3))?.silindi, false);
      // Günü dolunca tam okuma: SmartES'te olmayan 3 ve alınmış 5 silinmiş sayılır, durumları kalır; yalnız son 30 günde görünen 2 silinmez.
      await vt().sorgu(`UPDATE smartes_is_emri SET durum = 'alindi' WHERE smartes_id = 5`);
      kayan = { ...satirlar[1]!, WORKORDER_DATE: tarihi(bas - 500 * gun) };
      satirlar = satirlar.filter((x) => x['ID'] !== '2' && x['ID'] !== '5' && x['ID'] !== '3');
      simdi = bas + 25 * 60 * 60_000;
      const t = await aynaTuru(vt(), turOrtami());
      assert.equal(t.tur === 'islendi' && t.kapanan, 2);
      assert.deepEqual(await satir(3).then((x) => [x?.durum, x?.silindi]), ['kapandi', true]);
      assert.deepEqual(await satir(5).then((x) => [x?.durum, x?.silindi]), ['alindi', true]);
      assert.deepEqual(await satir(2).then((x) => [x?.durum, x?.silindi]), ['bekliyor', false]);
      assert.equal((await satir(4))?.silindi, false);
      // Yeniden görülen alınmış satır alınmış kalır, silindi işareti kalkar.
      satirlar.push({ ID: '5', WORKORDER_NO: 'ORN-ESKI-3', STOCK_INFORMATION: '209285', OPERATION_INFORMATION: 'TRN10', TOTAL_QUANTITY: '4', PRODUCED_QUANTITY: '2', ISDONE: 'false', ISPASSIVE: 'false', WORKORDER_DATE: tarihi(bas - gun) });
      simdi = bas + 25 * 60 * 60_000 + 5 * 60_000;
      await aynaTuru(vt(), turOrtami());
      assert.deepEqual(await satir(5).then((x) => [x?.durum, x?.silindi, x?.taban]), ['alindi', false, '0']);
      assert.equal((await okuma())?.acilis?.getTime(), acilis.getTime());
      // 4584 md4: projeli satır görülünce ProjectList turda bir kez okunur; kod PROJECT_ID ile, PROJECT_INFORMATION kod sayılmaz.
      // Liste okunamazsa ayna yine yazılır, satırın önceki projesi kalır.
      const projeOkumasi = () => sahte.cagrilar.filter((x) => x.metot === 'ProjectList').length;
      const proje = async (id: number) => (await vt().tek<{ p: string | null }>('SELECT proje AS p FROM smartes_is_emri WHERE smartes_id = $1', [id]))?.p;
      assert.equal(projeOkumasi(), 0, 'projesiz satırlarda liste okunmaz');
      sahte.isleyiciler.set('ProjectList', () => tablo([{ ID: '7', CODE: 'ORN.P1', NAME: 'ORN', ISPASSIVE: 'false' }]));
      satirlar = [...satirlar.map((x) => (x['ID'] === '5' ? { ...x, PROJECT_ID: '7', PROJECT_INFORMATION: 'ORN-BILGI - ORN' } : x)),
        { ID: '9', WORKORDER_NO: 'ORN-ESKI-9', OPERATION_INFORMATION: 'TRN10', PROJECT_ID: '8', PROJECT_INFORMATION: 'ORN.P8 - ORN', ISDONE: 'false', ISPASSIVE: 'false', WORKORDER_DATE: tarihi(bas - gun) }];
      simdi = bas + 25 * 60 * 60_000 + 10 * 60_000;
      await aynaTuru(vt(), turOrtami());
      assert.equal(projeOkumasi(), 1);
      assert.deepEqual([await proje(5), await proje(9)], ['ORN.P1', null]);
      sahte.isleyiciler.set('ProjectList', () => ({ tur: 'fault', ileti: 'ORN proje listesi hatası' }));
      simdi = bas + 25 * 60 * 60_000 + 15 * 60_000;
      const pj = await aynaTuru(vt(), turOrtami());
      assert.equal(pj.tur === 'islendi' && pj.hata, null, 'proje listesi okunamazsa ayna durmaz');
      assert.equal(await proje(5), 'ORN.P1', 'okunamayan listede önceki proje kalır');
      sahte.isleyiciler.delete('ProjectList');
      await assert.rejects(vt().sorgu('UPDATE smartes_is_emri_okuma SET acilis_ani = now()'), (e: { constraint?: string }) => e.constraint === 'smartes_is_emri_okuma_acilis');
      // Beklenen alanlar yoksa yazmaz, nedeni okuma durumunda.
      simdi = bas + 26 * 60 * 60_000;
      sahte.isleyiciler.set('WorkordersList', () => tablo([{ NO: 'x' }]));
      const h = await aynaTuru(vt(), turOrtami());
      assert.equal(h.tur === 'islendi' && h.hata !== null && h.okunan, 0);
      assert.match((await okuma())?.hata ?? '', /ID ve WORKORDER_NO/);
      // Stok listesi okunamazsa ayna yazılmaz (kodsuz yazım bütün aynayı stok-yok'a düşürürdü).
      simdi = bas + 27 * 60 * 60_000;
      sahte.isleyiciler.set('StocksList', () => ({ tur: 'fault', ileti: 'ORN liste hatası' }));
      const sh = await aynaTuru(vt(), turOrtami());
      assert.equal(sh.tur === 'islendi' && sh.okunan, 0);
      assert.match((await okuma())?.hata ?? '', /StocksList/);
      assert.equal((await satir(1))?.stok, 'ORN-MM-1');
      // 4584 (Test M2): liste ID ve STOCK_NO taşımıyorsa (alan adı farklı) tur durur, ayna yazılmaz.
      simdi = bas + 28 * 60 * 60_000;
      sahte.isleyiciler.set('WorkordersList', () => tablo([{ ID: '1', WORKORDER_NO: 'ORN-ESKI-1', STOCK_ID: '21', ISDONE: 'false', ISPASSIVE: 'false' }]));
      sahte.isleyiciler.set('StocksList', () => tablo([{ KIMLIK: '21', KOD: 'ORN-MM-9' }]));
      const ah = await aynaTuru(vt(), turOrtami());
      assert.equal(ah.tur === 'islendi' && ah.okunan, 0);
      assert.match((await okuma())?.hata ?? '', /StocksList cevabında ID ve STOCK_NO bulunamadı/);
      assert.equal((await satir(1))?.stok, 'ORN-MM-1');
    } finally {
      sahte.isleyiciler.delete('WorkordersList');
      sahte.isleyiciler.delete('StocksList');
      await ayar(false);
      simdi = bas;
    }
  });

  test('4599: stok listesi boş StockNo ile boş gelirse parametresiz okunur; ikisi de boşsa tur durur, stok korunur; tek parçalı bilgi kod; "Aynayı baştan oku" eski satırı düzeltir', async () => {
    await baglanti(true);
    const ayar = async (deger: boolean) => assert.equal((await istek('POST', '/ayarlar/smartes.is-emri-senkronu/degistir', { deger })).statusCode, 200);
    const gun = 86_400_000;
    const tarihi = (t: number) => new Date(t).toISOString().slice(0, 19);
    // Önceki testlerin okuma durumu (son tam/pencere okuması) ileri saatte kalmış olabilir: bu test bir ay sonrasında başlar.
    const eski = simdi;
    simdi += 30 * gun;
    const bas = simdi;
    const satirlar: Record<string, string>[] = [
      { ID: '4599001', WORKORDER_NO: 'ORN-W4599-1', STOCK_ID: '12', STOCK_INFORMATION: 'ORN-123876 - ORN mil', OPERATION_INFORMATION: 'TRN10', ISDONE: 'false', ISPASSIVE: 'false', WORKORDER_DATE: tarihi(bas - 2 * gun) },
      { ID: '4599002', WORKORDER_NO: 'ORN-W4599-2', STOCK_ID: '99', STOCK_INFORMATION: 'ORN-777', OPERATION_INFORMATION: 'TRN10', ISDONE: 'false', ISPASSIVE: 'false', WORKORDER_DATE: tarihi(bas - 3 * gun) },
      { ID: '4599003', WORKORDER_NO: 'ORN-W4599-3', STOCK_ID: '98', STOCK_INFORMATION: 'ORN-888 - ORN pul', OPERATION_INFORMATION: 'TRN10', ISDONE: 'false', ISPASSIVE: 'false', WORKORDER_DATE: tarihi(bas - 4 * gun) },
      // 30 günden eski satır yalnız tam okumada görülür.
      { ID: '4599004', WORKORDER_NO: 'ORN-W4599-4', STOCK_ID: '13', STOCK_INFORMATION: 'ORN-207398 - ORN sac', OPERATION_INFORMATION: 'TRN10', ISDONE: 'false', ISPASSIVE: 'false', WORKORDER_DATE: tarihi(bas - 200 * gun) },
    ];
    sahte.isleyiciler.set('WorkordersList', (p) => {
      const [b, s2] = [Date.parse(p['StartDate'] ?? ''), Date.parse(p['EndDate'] ?? '')];
      return tablo(satirlar.filter((x) => { const t = Date.parse(x['WORKORDER_DATE'] ?? ''); return t >= b && t <= s2; }));
    });
    const stoklar = [{ ID: '12', STOCK_NO: 'ORN-123876', STOCK_DESCRIPTION: 'ORN mil' }, { ID: '13', STOCK_NO: 'ORN-207398', STOCK_DESCRIPTION: 'ORN sac' }, { ID: '14', STOCK_NO: 'ORN-5', STOCK_DESCRIPTION: 'ORN' }];
    // Canlıdaki gibi: boş StockNo süzgeç sayılır (0 satır); parametresiz çağrı bütün listeyi verir.
    let listeBos = false;
    const stokCagrilari: Record<string, string>[] = [];
    sahte.isleyiciler.set('StocksList', (p) => { stokCagrilari.push(p); return tablo(listeBos || 'StockNo' in p ? [] : stoklar); });
    const stok = async (id: number) => (await vt().tek<{ stok: string | null }>('SELECT stok FROM smartes_is_emri WHERE smartes_id = $1', [id]))?.stok;
    const okuma = () => vt().tek<{ hata: string | null }>('SELECT son_hata AS hata FROM smartes_is_emri_okuma');
    try {
      await ayar(true);
      const r = await aynaTuru(vt(), turOrtami());
      assert.equal(r.tur === 'islendi' && r.hata, null, JSON.stringify(r));
      assert.deepEqual(stokCagrilari.map((x) => Object.keys(x)), [['StockNo'], []], 'önce boş StockNo, boş gelince parametresiz');
      assert.equal(await stok(4599001), 'ORN-123876', 'STOCK_ID 12 listeden çözülür');
      assert.equal(await stok(4599002), 'ORN-777', 'listede olmayan STOCK_ID: tek parçalı bilgi koddur');
      assert.equal(await stok(4599003), null, '"kod - açıklama" bilgisi çözülmeden kalır');
      assert.equal(await stok(4599004), 'ORN-207398');
      // İkisi de boşsa ve satırlar STOCK_ID taşıyorsa tur durur, aynadaki değer null'a yazılmaz.
      listeBos = true;
      simdi = bas + 5 * 60_000;
      const h = await aynaTuru(vt(), turOrtami());
      assert.equal(h.tur === 'islendi' && h.okunan, 0);
      assert.match((await okuma())?.hata ?? '', /StocksList boş geldi, ama 3 iş emri STOCK_ID taşıyor/);
      assert.equal(await stok(4599001), 'ORN-123876');
      listeBos = false;
      // Eski kuralla okunmuş, 30 günden eski satır pencere okumasında düzelmez; "Aynayı baştan oku" tam okumayı başlatır.
      await vt().sorgu("UPDATE smartes_is_emri SET stok = 'ORN-207398 - ORN sac' WHERE smartes_id = 4599004");
      simdi = bas + 10 * 60_000;
      await aynaTuru(vt(), turOrtami());
      assert.equal(await stok(4599004), 'ORN-207398 - ORN sac', 'pencere okuması eski satıra dokunmaz');
      const yetkisiz = await istek('POST', '/smartes/yonetim/ayna/bastan-oku', {}, await rolluKisi('orn-ayna-okur', ['sayfa.smartes']));
      assert.equal(yetkisiz.statusCode, 403);
      await ayar(false);
      await assert.rejects(vt().tx((db) => aynayiBastanOku(db, turOrtami().istemci)), /İş emri aynası kapalı/);
      await ayar(true);
      await assert.rejects(vt().tx((db) => aynayiBastanOku(db, null)), /servis adresi sunucuda tanımlı değil/);
      await baglanti(false);
      await assert.rejects(vt().tx((db) => aynayiBastanOku(db, turOrtami().istemci)), /bağlantısı kapalı/);
      await baglanti(true);
      // Süren tam okumanın imleci de silinir: okuma bugünden başlar; iş sıraya alınır.
      await vt().sorgu("UPDATE smartes_is_emri_okuma SET tam_imlec = now() - interval '100 days', tam_baslangic = now(), bos_sayfa = 3");
      const c = await vt().tx((db) => aynayiBastanOku(db, turOrtami().istemci));
      assert.equal(c.sonuc, 'tamam');
      assert.deepEqual(await vt().tek('SELECT tam_imlec AS imlec, tam_baslangic AS bas, bos_sayfa AS bos, son_tam AS son FROM smartes_is_emri_okuma'), { imlec: null, bas: null, bos: 0, son: null });
      assert.equal(kapiDurumu('smartes-is-emri-aynasi').istendi, true, 'ayna işi bir dakika içinde döner');
      simdi = bas + 11 * 60_000;
      const t = await aynaTuru(vt(), turOrtami());
      assert.equal(t.tur === 'islendi' && t.hata, null);
      assert.equal(await stok(4599004), 'ORN-207398', 'tam okuma eski satırı yeni kuralla yazar');
      // Risk: tur sürerken basılan "baştan oku" turun bellekteki imleciyle ezilmez; tur sonraki sayfada baştan başlar.
      const sayac = () => sahte.cagrilar.filter((x) => x.metot === 'WorkordersList').length;
      simdi = bas + 40 * 60 * 60_000;
      let n0 = sayac();
      await aynaTuru(vt(), turOrtami());
      const yalin = sayac() - n0;
      simdi = bas + 70 * 60 * 60_000;
      let tetik = 0;
      sahte.cagriOncesi = async (x) => {
        if (x.metot === 'WorkordersList' && ++tetik === 3) await vt().tx((db) => aynayiBastanOku(db, turOrtami().istemci));
      };
      n0 = sayac();
      await aynaTuru(vt(), turOrtami());
      sahte.cagriOncesi = null;
      assert.equal(sayac() - n0, yalin + 3, 'üç pencere okunduktan sonra tam okuma baştan');
    } finally {
      sahte.isleyiciler.delete('WorkordersList');
      sahte.isleyiciler.delete('StocksList');
      await ayar(false);
      simdi = eski;
    }
  });
});
