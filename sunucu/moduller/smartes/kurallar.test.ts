import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { AlimOrtami, AlimSatiri } from './kurallar.ts';
import {
  makineKoduAlani,
  gonderimZamaniMi, IS_ARALIKLARI_MS,
  alimGrubu, alimKarari, elleBagDenetimi, onektenTip, operasyonKoduCoz,
  aynaDurumu, aynaSatiriOku, grupProjeKodu, projeListesiOku, aynaSiradakiIs, AYNA_SAYFA_GUN, aynaStokAdi, smartesIsEmriSatiriOku, stokListesiOku, stokListesiAdimi, stokListesiDenemeAdi, stokListesiEksigi, STOK_LISTESI_PARAMETRELERI, STOK_LISTESI_YEDEK_PARAMETRELERI,
  hareketDurumu, hedefDurum, isEmriDurumuOku, yeniHareketler,
  acikSureler, eskiGonderimOku, numaraEslesmesi, numaraParametreleri, ESLESMEMIS_ILETISI, eskiBicimOzetMi, gonderimAdDenetimi, mevcutSureleriOku, servisSirasinaDiz, SIFIR_SURELER, SURE_PARAMETRELERI,
  alarmTekrarTonu, birikimliSayac, cizelgeParcalari, nedensizDuruslar, sayimKarsilastir, terminAsimi, alarmKimligi, alarmOku, alarmSatiri,
  ambarOku, ASGARI_PENCERE_MS, ATLAMA_ESIGI, durusOku, gonderimOzeti, isEmriParametreleri, kapanisParametreleri, kaliteOku, listedekiKodlar, okumaPenceresi,
  ORTUSME_MS, pencereAtlanmaliMi, redOku, smartesAkisDurumu, smartesMakineleri, sonucBilinmiyorMu, tanimEylemi, tanimKoduUygunMu, bugunDilimleri,
  DURUM_KODLARI, HAM_ORNEK_SINIRI, hamMakineOrnegi, hamOrnekEkle, ilerlemeOku, ISTEGE_BAGLI_METOTLAR, makineBilgisiOku, makineDurumu, turSirasi, yasakMetotMu, MAKINE_BILGI_METODU, ILERLEME_METODU,
  adBenzerligi, adDurumu, adNormali, BENZERLIK_ESIGI, kodOnerileri, LISTE_METOTLARI, LISTE_TURLERI, listeKaydiOku, listeKayitlari, listeOkunmaliMi,
  listeParametreleri, nedenOnerisi, type SayimIslenisi, cevrimOku, cevrimSaniyesi, gelenKalemleri, hamAlanlari, HESAP_METOTLARI, HESAP_TURLERI, hesapOkunmaliMi,
  hesapParametreleri, oeeOku, oeeYuzdeleri, tanimliAnahtari, tanimliSaniyeler, adetOnayFarklari, onayaGirerMi, sayimSiniri, surenIsMi, FAULT_SINIRI, gonderimEylemi, kesinRetMi,
  adimRozeti, emirRozeti, GUNCELLEME_ONEKI, PROJE_BEKLEME_IMI, rozetNedeni, ROZET_NEDENI_AZAMI,
  isEmriMetodu, IS_EMRI_METODU, IS_EMRI_PROJE_METODU, kodParametreleri, tanimParametreleri, TANIM_LISTE_METOTLARI, TANIM_LISTE_PARAMETRELERI, TANIM_TUR_AYARLARI,
  smartesOperasyonKodu, adimParcalari, korunanKod, korunanStok, turIciNumaralar, rotaSmartesKodlari, operasyonKoduKur, operasyonListesiKodlari, operasyonOnekleri, parametreAdlariniUydur, aktarimPlani,
  aramadaVar, eksikKumesi, eksikSuzgeci, acikEmirlerMetni,
  beklemisSayimMi, kullaniciCoz, smartesYedekKisiNotu, yazimKisisi,
} from './kurallar.ts';
import type { GidecekIsEmri } from './kurallar.ts';
import { BOS_DEGER } from './soap.ts';

const DK = 60_000;

describe('Okuma penceresi (KD-044)', () => {
  test('SME-19: hatasız pencere son okunan andan en çok 24 saat, örtüşmeyle başlar', () => {
    const son = new Date('2026-10-12T00:00:00Z');
    const p = okumaPenceresi(son, new Date(son.getTime() + 3 * 24 * 60 * DK));
    assert.equal(p.bas.getTime(), son.getTime() - ORTUSME_MS);
    assert.equal(p.son.getTime(), son.getTime() + 24 * 60 * DK);
  });

  test('SME-19: küçülen pencere de son okunan anı geçer (örtüşme pencereyi geri götürmez); şimdiyi geçmez', () => {
    const son = new Date('2026-10-12T00:00:00Z');
    const p = okumaPenceresi(son, new Date(son.getTime() + 60 * DK), 30);
    assert.equal(p.son.getTime(), son.getTime() + ASGARI_PENCERE_MS);
    assert.ok(p.son.getTime() > son.getTime());
    const simdi = new Date(son.getTime() + DK);
    assert.equal(okumaPenceresi(son, simdi, 30).son.getTime(), simdi.getTime());
  });

  test('SME-19: atlanan pencerenin sonundan geriye örtüşülmez', () => {
    const son = new Date('2026-10-12T00:00:00Z');
    const p = okumaPenceresi(son, new Date(son.getTime() + 60 * DK), 0, son);
    assert.equal(p.bas.getTime(), son.getTime());
  });

  test('SME-19: yalnız bozuk cevap ve asgari pencereye indikten sonra eşik kadar hata atlatır', () => {
    const esik = 9 + ATLAMA_ESIGI;
    assert.equal(pencereAtlanmaliMi(true, esik - 1), false);
    assert.equal(pencereAtlanmaliMi(true, esik), true);
    assert.equal(pencereAtlanmaliMi(false, 1000), false);
  });
});

describe('Kalite, hurda, ambar satır eşleme (SME-20, belge md. 46, 53, 64)', () => {
  test('belgedeki alan adları okunur; kimliği olmayan satır reddedilir; bozuk sayı null olur (sıfır uydurulmaz)', () => {
    assert.equal(redOku({ REJECT_QUANTITY: '3' }), null);
    const r = redOku({ ID: '7', REJECT_QUANTITY: 'çok', REJECT_NAME: 'OLCU', LOG_DATETIME: '2026-10-15T09:00:00' });
    assert.deepEqual([r?.smartesId, r?.adet, r?.nedenKodu, r?.neden, r?.zaman instanceof Date], [7, null, 'OLCU', null, true]);
    const a = ambarOku({ ID: '8', QUANTITY: '1,25', TYPE: 'ProductionEntry', DATE: '2026-10-15T09:00:00' });
    assert.deepEqual([a?.miktar, a?.hareketTuru, a?.isEmriNo, a?.zaman instanceof Date], [1.25, 'ProductionEntry', null, true]);
    assert.equal(ambarOku({ ID: '8', QUANTITY: 'x' })?.miktar, null);
    assert.equal(ambarOku({ ID: '0' }), null);
    const k = kaliteOku({ ID: '9', MEASURE_NAME: 'Çap', MEASURE_VALUE: '10.2', STATUS: '1' });
    assert.deepEqual([k?.smartesId, k?.olcumAdi, k?.olcumDegeri, k?.sonuc], [9, 'Çap', '10.2', '1']);
  });
});

describe('Duruş ve alarm satır eşleme (belge md. 91, 5, 1)', () => {
  test('duruş: ID ve DOWNTIME_NAME okunur; satırda iş emri yoktur', () => {
    const d = durusOku({ ID: '12', MACHINE_CODE: 'M1', DOWNTIME_NAME: 'Arıza', START_DATETIME: '2026-10-15T09:00:00', WORKORDER_NO: 'yok sayılır' });
    assert.deepEqual([d?.smartesId, d?.makineKodu, d?.nedenKodu, d?.isEmriNo], [12, 'M1', 'Arıza', null]);
    assert.equal(durusOku({ DOWNTIME_ID: '12' }), null, 'eski aday ad kimlik sayılmaz');
  });

  test('alarm: kimlik makine, alarm no ve başlangıçtan türer; aynı üçlü aynı kimliktir, biri eksikse satır kimliksizdir', () => {
    const m = { id: 3, kod: 'M1' };
    const satir = alarmSatiri({ ALARMNO: '1001', ALARMTEXT: 'Kapak açık', START_DATETIME: '2026-10-15T09:00:00' }, m);
    const a = alarmOku(satir);
    assert.ok(a !== null && a.smartesId > 0 && Number.isSafeInteger(a.smartesId));
    assert.deepEqual([a.makineKodu, a.alarmKodu, a.aciklama, a.ham['MACHINE_ID']], ['M1', '1001', 'Kapak açık', '3']);
    assert.equal(alarmOku({ ...satir, END_DATETIME: '2026-10-15T09:05:00' })?.smartesId, a.smartesId, 'bitiş kimliği değiştirmez');
    assert.notEqual(alarmOku(alarmSatiri({ ALARMNO: '1001', START_DATETIME: '2026-10-15T09:00:00' }, { id: 4, kod: 'M2' }))?.smartesId, a.smartesId);
    assert.notEqual(alarmOku({ ...satir, START_DATETIME: '2026-10-15T09:00:01' })?.smartesId, a.smartesId);
    assert.equal(alarmOku({ ALARMNO: '1001', START_DATETIME: '2026-10-15T09:00:00' }), null, 'makinesiz');
    assert.equal(alarmOku(alarmSatiri({ START_DATETIME: '2026-10-15T09:00:00' }, m)), null, 'alarm no yok');
    assert.equal(alarmOku(alarmSatiri({ ALARMNO: '1001' }, m)), null, 'başlangıç yok');
    assert.notEqual(alarmOku({ ...satir, ALARMTYPE: 'PS' })?.smartesId, alarmOku({ ...satir, ALARMTYPE: 'EX' })?.smartesId, 'tip ayırır');
    assert.equal(alarmKimligi(3, null, '1001', new Date(0)), alarmKimligi(3, '', '1001', new Date(0)));
  });

  test('ActiveMachinesList: ID pozitif tam sayı olan makineler alınır', () => {
    assert.deepEqual(smartesMakineleri([{ ID: '3', KOD: 'M1' }, { ID: '0', KOD: 'X' }, { KOD: 'Y' }, { ID: '5' }]), [{ id: 3, kod: 'M1' }, { id: 5, kod: null }]);
  });
});

describe('İş emri gönderimi (belge md. 39)', () => {
  const i: GidecekIsEmri = {
    isEmriId: 7, emirNo: 'UE-1', opNo: 10, ad: 'Frezeleme', durum: 'planli', adet: 20, oncelik: 1, teslim: null, baslangic: null, ayarSuresiDk: null,
    birimSureDk: null, istasyonKodu: 'TI1', makineKodu: null, stokNo: 'S1', stokAdi: 'X'.repeat(200), operasyonKodu: 'TRN10',
  };
  const ad = (p: ReturnType<typeof isEmriParametreleri>) => p.map(([a]) => a);

  test('4529: servisin adları gider (WorkOrdersNo, WorkOrdersDate, Multiplier); QuantityUpdate gitmez; stok açıklaması en çok 150', () => {
    const p = isEmriParametreleri(i, 'yok', '2026-10-15');
    assert.deepEqual(ad(p).filter((a) => ['WorkOrdersNo', 'WorkOrdersDate', 'Multiplier'].includes(a)), ['WorkOrdersNo', 'WorkOrdersDate', 'Multiplier']);
    for (const eski of ['WorkOrderNo', 'WorkOrderDate', 'Multipler', 'QuantityUpdate']) assert.equal(ad(p).includes(eski), false, eski);
    assert.equal(p.find(([a]) => a === 'WorkOrdersNo')?.[1], 'UE-1-10');
    assert.deepEqual(ad(p).slice(-2), ['TrackingNo', 'RouteCode']);
    assert.equal((p.find(([a]) => a === 'StockDescription')?.[1] as string).length, 150);
  });

  test('4584 md4: proje kodu yalnız doluyken ProjectCode olarak sona eklenir ve çağrı proje metoduna döner; kapanış özetten aynı metodu seçer', () => {
    const projesiz = isEmriParametreleri(i, 'yok', '2026-10-15');
    assert.equal(ad(projesiz).includes('ProjectCode'), false);
    assert.equal(isEmriMetodu(projesiz), IS_EMRI_METODU);
    assert.deepEqual(isEmriParametreleri({ ...i, projeKodu: null }, 'yok', '2026-10-15'), projesiz);
    const projeli = isEmriParametreleri({ ...i, projeKodu: 'ORN.P1' }, 'yok', '2026-10-15');
    assert.deepEqual(projeli.at(-1), ['ProjectCode', 'ORN.P1']);
    assert.deepEqual(projeli.slice(0, -1), projesiz);
    assert.equal(isEmriMetodu(projeli), IS_EMRI_PROJE_METODU);
    assert.notEqual(gonderimOzeti(projeli), gonderimOzeti(projesiz));
    const kapanis = kapanisParametreleri(gonderimOzeti(projeli), 'pasif', SIFIR_SURELER)!;
    assert.equal(isEmriMetodu(kapanis), IS_EMRI_PROJE_METODU);
    assert.deepEqual(kapanis.find(([a]) => a === 'ProjectCode'), ['ProjectCode', 'ORN.P1']);
    assert.equal(isEmriMetodu(kapanisParametreleri(gonderimOzeti(projesiz), 'pasif', SIFIR_SURELER)!), IS_EMRI_METODU);
  });

  test('4584 md4: proje tanımı ProjectCreateUpdate (ID 0, ad 50 karakter, aktif), liste ProjectList; anahtarı ayrı; kod parametreleri iki metodu da taşır', () => {
    assert.deepEqual(tanimParametreleri({ tur: 'proje', tmiId: 3, kod: 'ORN.P1', ad: 'A'.repeat(80) }), [['ID', 0], ['Code', 'ORN.P1'], ['Name', 'A'.repeat(50)], ['IsPassive', false]]);
    assert.equal(TANIM_LISTE_METOTLARI.proje, 'ProjectList');
    assert.deepEqual(TANIM_LISTE_PARAMETRELERI.proje, [['Code', '']]);
    assert.deepEqual([TANIM_TUR_AYARLARI.istasyon, TANIM_TUR_AYARLARI.stok, TANIM_TUR_AYARLARI.proje], ['smartes.tanim-gonderimi', 'smartes.tanim-gonderimi', 'smartes.proje-gonderimi']);
    assert.deepEqual([...listedekiKodlar('proje', [{ ID: '1', CODE: 'ORN.p1' }, { ID: '2', PROJECT_CODE: 'ORN.P2' }])!], ['orn.p1', 'orn.p2']);
    assert.equal(listedekiKodlar('proje', [{ ID: '1', KOD: 'ORN.P1' }]), null);
    const kod = kodParametreleri();
    assert.equal(kod.get(IS_EMRI_METODU)?.includes('ProjectCode'), false);
    assert.deepEqual(kod.get(IS_EMRI_PROJE_METODU), [...(kod.get(IS_EMRI_METODU) ?? []), 'ProjectCode']);
    assert.deepEqual(kod.get('ProjectCreateUpdate'), ['ID', 'Code', 'Name', 'IsPassive']);
    assert.ok(ISTEGE_BAGLI_METOTLAR.includes(IS_EMRI_PROJE_METODU));
  });

  test('4529: süre gönderimi kapalıyken süreler özete girmez (rotada süre değişmesi gönderim tetiklemez), açıkken girer', () => {
    const p1 = isEmriParametreleri(i, 'yok', '2026-10-15', { hazirlik: 100, uretim: 200, yenileme: 0 });
    const p2 = isEmriParametreleri(i, 'yok', '2026-10-15', { hazirlik: 300, uretim: 200, yenileme: 0 });
    assert.equal(gonderimOzeti(p1), gonderimOzeti(p2));
    assert.equal(gonderimOzeti(p1).includes('EstimatedRunTime'), false);
    assert.notEqual(gonderimOzeti(p1, true), gonderimOzeti(p2, true));
    assert.notEqual(gonderimOzeti(p1), gonderimOzeti(p1, true), 'ayar değişince özet değişir, açık adım bir kez yeniden gider');
  });

  test('4529: açık süre hesabı saniye, parça başı, adetle çarpılmaz; üretim = birim - değişim', () => {
    assert.deepEqual(acikSureler('300', '66', null), { hazirlik: 18000, uretim: 3960, yenileme: 0 });
    assert.deepEqual(acikSureler('300', '66', 6), { hazirlik: 18000, uretim: 3600, yenileme: 360 });
    assert.deepEqual(acikSureler(null, null, 6), { hazirlik: 0, uretim: 0, yenileme: 0 }, 'bilinmeyen süre 0; değişim birimi aşamaz');
    const p = isEmriParametreleri({ ...i, adet: 399 }, 'yok', '2026-10-15', acikSureler('300', '66', null));
    assert.deepEqual(SURE_PARAMETRELERI.map((a) => p.find(([x]) => x === a)?.[1]), [18000, 3960, 0]);
  });

  test('4529: gönderim öncesi ad denetimi: serviste olmayan ad ya da okunamayan servis tanımı gönderimi durdurur; sıra servisin', () => {
    const kod = ad(isEmriParametreleri(i, 'yok', '2026-10-15'));
    assert.equal(gonderimAdDenetimi(kod, null).tur, 'fark');
    const servis = [...kod].reverse().map((a) => ({ ad: a }));
    const d = gonderimAdDenetimi(kod, servis);
    assert.equal(d.tur, 'tamam');
    if (d.tur === 'tamam') assert.deepEqual(servisSirasinaDiz(isEmriParametreleri(i, 'yok', '2026-10-15'), d.sira).map(([a]) => a), [...kod].reverse());
    const eksik = gonderimAdDenetimi(kod, servis.filter((x) => x.ad !== 'WorkOrdersNo'));
    assert.equal(eksik.tur, 'fark');
    if (eksik.tur === 'fark') assert.match(eksik.ileti, /WorkOrdersNo/);
  });

  test('4651: tanım okunamadı, metot yok ve şema yok ayrı iletidir', () => {
    const ileti = (s: Parameters<typeof gonderimAdDenetimi>[1]): string => { const d = gonderimAdDenetimi(['ProjectCode'], s, IS_EMRI_PROJE_METODU); return d.tur === 'fark' ? d.ileti : ''; };
    assert.equal(ileti('okunamadi'), `${IS_EMRI_PROJE_METODU} için servis tanımı (WSDL) okunamadı; adlar doğrulanana kadar iş emri gönderilmez`);
    assert.equal(ileti(null), ileti('okunamadi'));
    assert.equal(ileti('metot-yok'), `Serviste ${IS_EMRI_PROJE_METODU} metodu yok; iş emri gönderilmez (Hazırlık kontrolü > Servis tanımı)`);
    assert.equal(ileti('sema-yok'), `Serviste ${IS_EMRI_PROJE_METODU} metodunun parametre tanımı yok; iş emri gönderilmez (Hazırlık kontrolü > Parametre adları)`);
    assert.equal(IS_EMRI_PROJE_METODU, 'WorkOrdersCreateUpdateWithExtraDescriptionAndProjectCode');
  });

  test('kapanış gönderim sırasında gider; eski özetteki adlar servisin adına çevrilir, QuantityUpdate düşer; süre özette yoksa verilen değer eklenir', () => {
    const p = isEmriParametreleri(i, 'yok', '2026-10-15', { hazirlik: 5, uretim: 6, yenileme: 7 });
    const k = kapanisParametreleri(gonderimOzeti(p, true), 'pasif');
    assert.deepEqual(k?.map(([a]) => a), ad(p));
    assert.equal(k?.find(([a]) => a === 'IsPassive')?.[1], true);
    assert.equal(kapanisParametreleri(gonderimOzeti(p), 'bitti'), null, 'süre özette yok, değer verilmedi');
    const k2 = kapanisParametreleri(gonderimOzeti(p), 'bitti', { hazirlik: 5, uretim: 6, yenileme: 7 });
    assert.deepEqual(k2?.map(([a]) => a), ad(p));
    assert.deepEqual(k2?.find(([a]) => a === 'EstimatedRunTime'), ['EstimatedRunTime', 6]);
    const eski = kapanisParametreleri(JSON.stringify([['WorkOrderNo', 'UE-1-10'], ['Multipler', 1], ['TrackingNo', 'UE-1'], ['QuantityUpdate', false]]), 'bitti', SIFIR_SURELER);
    assert.deepEqual(eski?.map(([a]) => a), ['WorkOrdersNo', 'Multiplier', 'EstimatedPreparationTime', 'EstimatedRunTime', 'EstimatedResetTime', 'TrackingNo']);
  });

  test('4529: 16.12 numarasız gönderimin özeti tanınır; rozet "durdu" ve neden', () => {
    const eski = JSON.stringify([['WorkOrderNo', 'UE-1-10'], ['Multipler', 1]]);
    assert.equal(eskiBicimOzetMi(eski), true);
    assert.equal(eskiBicimOzetMi(gonderimOzeti(isEmriParametreleri(i, 'yok', '2026-10-15'))), false);
    assert.equal(eskiBicimOzetMi(null), false);
    const r = adimRozeti({ eslemeli: true, gidecek: true, baglantiAcik: true, giden: { durum: 'gonderildi', sonrakiDeneme: null, sonHata: null, smartesIsEmriNo: 'UE-1-10', ozet: eski } });
    assert.equal(r.durum, 'durdu');
    assert.equal(r.neden, ESLESMEMIS_ILETISI);
  });

  test('4529: SmartES\'teki süre okunur (ss:dd:sn ya da düz saniye); numarasız satır atlanır', () => {
    const m = mevcutSureleriOku([
      { WORKORDER_NO: 'UE-1-10', ESTIMATED_PREPARATION_TIME: '00:05:00', ESTIMATED_RUN_TIME: '66', ESTIMATED_RESET_TIME: '0' },
      { WORKORDER_NO: ' ' },
    ]);
    assert.deepEqual(m.get('UE-1-10'), { hazirlik: 300, uretim: 66, yenileme: 0 });
    assert.equal(m.size, 1);
  });

  // DataSet boş sütunu satırda hiç yazmaz (servisin gerçek biçimi): alan başka satırda varsa bu satırda boştur.
  test('4664: boş süre null okunur, 0 sayılmaz; 00:00:00 0 kalır; üç alan bağımsız', () => {
    const m = mevcutSureleriOku([
      { WORKORDER_NO: 'UE-1-10', ESTIMATED_PREPARATION_TIME: '00:05:00' },
      { WORKORDER_NO: 'UE-1-20' },
      { WORKORDER_NO: 'UE-1-30', ESTIMATED_PREPARATION_TIME: '00:00:00', ESTIMATED_RUN_TIME: '00:00:00', ESTIMATED_RESET_TIME: '00:00:00' },
    ]);
    assert.deepEqual(m.get('UE-1-10'), { hazirlik: 300, uretim: null, yenileme: null });
    assert.deepEqual(m.get('UE-1-20'), { hazirlik: null, uretim: null, yenileme: null });
    assert.deepEqual(m.get('UE-1-30'), { hazirlik: 0, uretim: 0, yenileme: 0 });
  });

  test('4664: süre alanı hiçbir satırda yoksa ya da değer tanınmazsa ileti döner (gönderilmez)', () => {
    const yok = mevcutSureleriOku([{ WORKORDER_NO: 'UE-1-10' }, { WORKORDER_NO: 'UE-1-20', ESTIMATED_RUN_TIME: '00:01:00' }]);
    assert.equal(yok.get('UE-1-10'), "SmartES'te UE-1-10 iş emrinin hazırlık, yenileme süre alanı WorkordersList cevabında yok; süresi korunamadığı için gönderilmedi");
    assert.equal(typeof yok.get('UE-1-20'), 'string');
    // Bütün süreler boşsa satırlarda hiç yoktur; şemadaki sütun alanı bilinir kılar.
    assert.deepEqual(mevcutSureleriOku([{ WORKORDER_NO: 'UE-1-10' }], ['WORKORDER_NO', 'ESTIMATED_PREPARATION_TIME', 'ESTIMATED_RUN_TIME', 'ESTIMATED_RESET_TIME']).get('UE-1-10'),
      { hazirlik: null, uretim: null, yenileme: null });
    const tanimsiz = mevcutSureleriOku([{ WORKORDER_NO: 'UE-1-10', ESTIMATED_PREPARATION_TIME: 'abc', ESTIMATED_RUN_TIME: '', ESTIMATED_RESET_TIME: '' }]);
    assert.equal(tanimsiz.get('UE-1-10'), 'SmartES\'te UE-1-10 iş emrinin hazırlık süresi okunamadı ("abc"); süresi ezilmesin diye gönderilmedi');
  });

  test('4664: boş süre parametresi BOS_DEGER (xsi:nil) gider, özette null; dolu süre ve 0 aynen', () => {
    const p = isEmriParametreleri(i, 'yok', '2026-10-15', { hazirlik: 300, uretim: null, yenileme: 0 });
    const d = (ad: string) => p.find(([a]) => a === ad)?.[1];
    assert.equal(d('EstimatedPreparationTime'), 300);
    assert.equal(d('EstimatedRunTime'), BOS_DEGER);
    assert.equal(d('EstimatedResetTime'), 0);
    assert.deepEqual(isEmriParametreleri(i, 'yok', '2026-10-15').filter(([a]) => a.startsWith('Estimated')).map(([, x]) => x), [BOS_DEGER, BOS_DEGER, BOS_DEGER]);
    assert.ok(gonderimOzeti(p, true).includes('["EstimatedRunTime",null]'));
    const k = kapanisParametreleri(gonderimOzeti(p), 'bitti', { hazirlik: null, uretim: 5, yenileme: null })!;
    assert.deepEqual(k.filter(([a]) => a.startsWith('Estimated')).map(([, x]) => x), [BOS_DEGER, 5, BOS_DEGER]);
  });
});

describe('4529 D2: numara düzeltmesi kuralları', () => {
  const e = { isEmriId: 7, hedefNo: 'UE-1-10', takipNo: 'UE-1', stok: 'TMI-MM-00020', istasyon: 'TI1', operasyon: 'TRN10' };
  const satir = (no: string, x: Partial<Record<'id' | 'takipNo' | 'stok' | 'istasyon' | 'operasyon' | 'erpId', string | null>> = {}) => ({
    id: '1', no, takipNo: 'UE-1', stok: 'TMI-MM-00020', istasyon: 'TI1 - Torna', operasyon: 'TRN10 - Torna 1.Operasyon', erpId: null, ...x,
  });
  test('ERP kimliği okunamıyorsa Takip No + istasyon + stok + operasyon kodu (bilgi alanının kodu); tek kayıt çevrilir', () => {
    assert.deepEqual(numaraEslesmesi(e, [satir('SMRT1'), satir('SMRT2', { operasyon: 'TRN20 - x' })]).satir?.no, 'SMRT1');
    assert.equal(numaraEslesmesi(e, [satir('SMRT1'), satir('SMRT2', { id: '2' })]).durum, 'coklu');
    assert.equal(numaraEslesmesi(e, [satir('SMRT1', { takipNo: 'UE-2' })]).durum, 'eslesmedi');
    // 4584 (Test M3): stok kodu çözülmüş koddur; farklı kod da, " - açıklama" ekli eski bilgi metni de eşleşmez.
    const o = { ...e, stok: 'ORN-STK-1' };
    assert.equal(numaraEslesmesi(o, [satir('SMRT1', { stok: 'ORN-STK-2' })]).durum, 'eslesmedi');
    assert.equal(numaraEslesmesi(o, [satir('SMRT1', { stok: 'ORN-STK-1 - ORN parca' })]).durum, 'eslesmedi');
    assert.equal(numaraEslesmesi(o, [satir('SMRT1', { stok: ' ORN-STK-1 ' })]).satir?.no, 'SMRT1');
  });
  test('ERP kimliği okunuyorsa ERP kimliği + Takip No; hedef numara zaten varsa SmartES çevrilmiş sayılır', () => {
    assert.equal(numaraEslesmesi(e, [satir('SMRT1', { erpId: '7' }), satir('SMRT2', { erpId: '8' })]).satir?.no, 'SMRT1');
    assert.equal(numaraEslesmesi(e, [satir('SMRT1', { erpId: '8' })]).durum, 'eslesmedi');
    assert.equal(numaraEslesmesi(e, [satir('UE-1-10'), satir('SMRT9')]).durum, 'smartes-cevrilmis');
  });
  test('eski özetten hedef numara ve alanlar okunur', () => {
    const o = JSON.stringify([['WorkOrderNo', 'UE-1-10'], ['WorkstationCode', 'TI1'], ['OperationCode', 'TRN10'], ['StockNo', 'S'], ['TrackingNo', 'UE-1']]);
    assert.deepEqual(eskiGonderimOku(7, o), { isEmriId: 7, hedefNo: 'UE-1-10', takipNo: 'UE-1', stok: 'S', istasyon: 'TI1', operasyon: 'TRN10' });
    assert.equal(eskiGonderimOku(7, 'bozuk'), null);
  });
  test('4536: canlıdaki altı adla tamam; her ada belgedeki değer, sıra WSDL sırası', () => {
    const eski = { isEmriId: 7, hedefNo: 'UE-1-10', takipNo: 'UE-1', stok: 'ORN-S', istasyon: 'TI1', operasyon: 'TRN10' };
    const canli = ['WorkOrderNo', 'WorkstationCode', 'StockNo', 'OperationCode', 'NewWorkOrderNo', 'ErpID'].map((ad) => ({ ad }));
    const r = numaraParametreleri(canli, satir('SMRT1', { id: '165' }), eski);
    assert.deepEqual(r.tur === 'tamam' ? r.p : r, [
      ['WorkOrderNo', 'SMRT1'], ['WorkstationCode', 'TI1'], ['StockNo', 'ORN-S'], ['OperationCode', 'TRN10'], ['NewWorkOrderNo', 'UE-1-10'], ['ErpID', '7'],
    ]);
    const ters = numaraParametreleri([...canli].reverse(), satir('SMRT1'), eski);
    assert.deepEqual(ters.tur === 'tamam' ? ters.p.map((x) => x[0]) : ters, [...canli].reverse().map((x) => x.ad), 'WSDL sırası');
    // Boş değer hazır olmayı engellemez (önizlemenin ad denetimi).
    assert.equal(numaraParametreleri(canli, { no: 'ORN' }, { ...eski, stok: null, istasyon: null, operasyon: null }).tur, 'tamam');
  });
  test('4536: ad eksik, fazla ya da eski tahmin adlarıysa fark; ileti WSDL adlarını gösterir', () => {
    const eski = { isEmriId: 7, hedefNo: 'UE-1-10', takipNo: null, stok: null, istasyon: null, operasyon: null };
    const s = satir('SMRT1', { id: '165' });
    const canli = ['WorkOrderNo', 'WorkstationCode', 'StockNo', 'OperationCode', 'NewWorkOrderNo', 'ErpID'];
    const erpsiz = numaraParametreleri(canli.filter((a) => a !== 'ErpID').map((ad) => ({ ad })), s, eski);
    assert.equal(erpsiz.tur, 'fark');
    assert.match(erpsiz.tur === 'fark' ? erpsiz.ileti : '', /eksik ErpID/);
    const fazla = numaraParametreleri([...canli, 'Serbest'].map((ad) => ({ ad })), s, eski);
    assert.match(fazla.tur === 'fark' ? fazla.ileti : '', /WSDL: WorkOrderNo, .*Serbest; bilinmeyen Serbest/);
    assert.equal(numaraParametreleri([...canli, 'ErpID'].map((ad) => ({ ad })), s, eski).tur, 'fark', 'yinelenen ad');
    assert.equal(numaraParametreleri([{ ad: 'ID' }, { ad: 'WorkOrdersNo' }, { ad: 'ErpID' }], s, eski).tur, 'fark');
    assert.equal(numaraParametreleri([{ ad: 'OldWorkOrdersNo' }, { ad: 'NewWorkOrdersNo' }], s, eski).tur, 'fark');
    assert.equal(numaraParametreleri(null, s, eski).tur, 'fark');
    assert.equal(numaraParametreleri([], s, eski).tur, 'fark');
  });
});

describe('Tanım gönderimi kuralları (SME-21)', () => {
  const simdi = new Date('2026-10-15T08:00:00Z');
  test('niyet kalkanı: kayıt yoksa niyet; taze niyet gider; taze olmayan niyet belirsiz olur; belirsiz, gönderilmiş ve var olan atlanır', () => {
    assert.equal(tanimEylemi(null, false, simdi), 'niyet-yaz');
    assert.equal(tanimEylemi({ durum: 'niyet', ardisikHata: 0, sonrakiDeneme: null }, true, simdi), 'gonder');
    assert.equal(tanimEylemi({ durum: 'niyet', ardisikHata: 0, sonrakiDeneme: null }, false, simdi), 'belirsiz-yap');
    for (const durum of ['belirsiz', 'gonderildi', 'zaten-var'] as const) assert.equal(tanimEylemi({ durum, ardisikHata: 0, sonrakiDeneme: null }, true, simdi), 'atla', durum);
  });
  test('hata bekleme süresi dolmadan yinelenmez, dolunca yeniden niyet yazılır', () => {
    const bekle = new Date(simdi.getTime() + 60_000);
    assert.equal(tanimEylemi({ durum: 'hata', ardisikHata: 1, sonrakiDeneme: bekle }, false, simdi), 'atla');
    assert.equal(tanimEylemi({ durum: 'hata', ardisikHata: 1, sonrakiDeneme: bekle }, false, bekle), 'niyet-yaz');
  });
  test('sonucu bilinmeyen: ağ, zaman aşımı, bozuk cevap ve 5xx; SmartES Fault ve 4xx bilinen reddir', () => {
    for (const t of ['ag', 'zaman-asimi', 'bozuk'] as const) assert.equal(sonucBilinmiyorMu(t), true, t);
    assert.equal(sonucBilinmiyorMu('http', 503), true);
    assert.equal(sonucBilinmiyorMu('http', 404), false);
    assert.equal(sonucBilinmiyorMu('fault'), false);
  });
  test('kod uygunluğu ve SmartES liste kodları (büyük/küçük harf duyarsız; kod alanı hiç bulunamazsa null)', () => {
    assert.equal(tanimKoduUygunMu('TA1'), true);
    for (const kod of ['', ' TA1', 'TA1 ', 'X'.repeat(51)]) assert.equal(tanimKoduUygunMu(kod), false, kod);
    assert.deepEqual([...(listedekiKodlar('istasyon', [{ CODE: 'Ta1' }, { CODE: 'TA2' }]) ?? [])], ['ta1', 'ta2']);
    assert.equal(listedekiKodlar('istasyon', [{ WORKSTATION_CODE: 'TA1' }]), null, 'WorkStationList satırında kod alanı CODE (md. 44)');
    assert.equal(listedekiKodlar('istasyon', [{ ADI: 'x' }]), null);
    assert.deepEqual([...(listedekiKodlar('stok', []) ?? ['yok'])], [], 'boş liste geçerlidir');
  });
  test('akış anahtarı kapalıysa durum kapalıdır; anahtarı olmayan akış etkilenmez', () => {
    assert.equal(smartesAkisDurumu({ kaynak: 'bagli' }, { ortamVar: true, acik: true, akisAcik: false }), 'kapali');
    assert.equal(smartesAkisDurumu({ kaynak: 'bagli' }, { ortamVar: true, acik: true, akisAcik: true }), 'hazir');
    assert.equal(smartesAkisDurumu({ kaynak: 'bagli' }, { ortamVar: true, acik: true }), 'hazir');
    assert.equal(smartesAkisDurumu({ kaynak: 'bagli' }, { ortamVar: false, acik: true, akisAcik: true }), 'ayar-eksik');
  });
});

describe('Canlı makine panosu kuralları (SME-34)', () => {
  test('SME-34: okuma metotları yasak kalıba uymaz ve isteğe bağlıdır (eksikliği kontrolü kırmızı yapmaz)', () => {
    for (const m of [MAKINE_BILGI_METODU, ILERLEME_METODU]) {
      assert.equal(yasakMetotMu(m), false, m);
      assert.ok(ISTEGE_BAGLI_METOTLAR.includes(m), m);
    }
  });

  test('SME-34: durum kodunun karşılığı yoksa "bilinmiyor"; alarm her koddan önce gelir; karşılık tablosu uydurma değer taşımaz', () => {
    assert.deepEqual(Object.keys(DURUM_KODLARI), []);
    assert.equal(makineDurumu('ORN-KOD', false), 'bilinmiyor');
    assert.equal(makineDurumu(null, false), 'bilinmiyor');
    assert.equal(makineDurumu('ORN-KOD', true), 'alarm');
  });

  test('SME-34: makine satırı belgedeki alanlardan okunur; kod cevapta yoksa makine listesindeki kod kullanılır, o da yoksa satır yazılmaz', () => {
    const m = makineBilgisiOku({ AD: 'ORN makine', CNCSTATE: 'ORN-1', PARTS1: '5', PARTS2: '900', FSPD: '100', FOVR: '80', SLD: '30', SOVR: '70', SSPD: '1500',
      PROGNO: 'O1', PROGDESCRIPTION: 'ORN açıklama', ACTMOD: 'MDI', ALARMNO: '0', ALARMTEXT: '', CNCWARNING: 'ORN uyarı', TOOLNUM: '7' }, { id: 4, kod: 'ORN-M04' });
    assert.deepEqual(m, {
      makineKodu: 'ORN-M04', smartesMakineId: 4, makineAdi: 'ORN makine', durum: 'bilinmiyor', durumKodu: 'ORN-1', mod: 'MDI', alarm: null, uyari: 'ORN uyarı',
      programNo: 'O1', programAdi: 'ORN açıklama', sayac: 5, sayacToplam: 900, eksenHizi: 100, eksenOrani: 80, spindleYuku: 30, spindleOrani: 70, spindleHizi: 1500,
      takimCebi: 7,
    });
    assert.equal(makineBilgisiOku({ KOD: 'ORN-X', ALARMTEXT: 'ORN alarm' }, { id: 1, kod: 'ORN-M01' })?.makineKodu, 'ORN-X');
    assert.equal(makineBilgisiOku({ KOD: 'ORN-X', ALARMTEXT: 'ORN alarm' }, { id: 1, kod: null })?.alarm, 'ORN alarm');
    assert.equal(makineBilgisiOku({ KOD: 'ORN-X', ALARMNO: '12' }, { id: 1, kod: null })?.durum, 'alarm');
    // Sayı olmayan değer "veri yok"tur, sıfır uydurulmaz.
    assert.equal(makineBilgisiOku({ KOD: 'ORN-X', SLD: 'x' }, { id: 1, kod: null })?.spindleYuku, null);
    assert.equal(makineBilgisiOku({ AD: 'kodsuz' }, { id: 1, kod: null }), null);
  });

  test('3810: alarm yer tutucuları (boş, "0", "-", "alarm yok", ALARMNO 0 ya da eksi) alarm sayılmaz; gerçek alarm numarası ya da metni sayılır', () => {
    const oku = (s: Record<string, string>) => makineBilgisiOku({ KOD: 'ORN-X', ...s }, { id: 1, kod: null });
    const yoklar: Record<string, string>[] = [{ ALARMNO: '0', ALARMTEXT: '   ' }, { ALARMNO: '0', ALARMTEXT: '0' }, { ALARMTEXT: '-' }, { ALARMTEXT: '--' },
      { ALARMNO: '-1', ALARMTEXT: 'Alarm yok' }, { ALARMNO: '00', ALARMTEXT: 'NO ALARM' }, { ALARMTEXT: 'none' }, { ALARMNO: '', ALARMTEXT: '0.0' }];
    for (const yok of yoklar) {
      const m = oku(yok);
      assert.equal(m?.alarm, null, JSON.stringify(yok));
      assert.notEqual(m?.durum, 'alarm', JSON.stringify(yok));
    }
    assert.equal(oku({ ALARMNO: '0', ALARMTEXT: 'ORN eksen limiti' })?.durum, 'alarm');
    assert.equal(oku({ ALARMNO: '0', ALARMTEXT: ' ORN eksen limiti ' })?.alarm, 'ORN eksen limiti');
    assert.equal(oku({ ALARMNO: '1001', ALARMTEXT: '-' })?.alarm, '1001');
    assert.equal(oku({ ALARMNO: '1001', ALARMTEXT: 'ORN alarm' })?.alarm, '1001 ORN alarm');
  });

  test('4128: ham örnek SmartES alanlarını yorumsuz taşır; liste yeni önce ve sınırda kesilir', () => {
    const z = new Date('2026-04-10T08:00:00.000Z');
    const h = hamMakineOrnegi({ KOD: 'ORN-X', ALARMNO: ' 0 ', ALARMTEXT: 'NO ALARM', CNCSTATE: 'ORN-3', PARTS1: '41' }, z);
    assert.deepEqual(h, { zaman: z.toISOString(), alarmNo: ' 0 ', alarmMetni: 'NO ALARM', durumKodu: 'ORN-3', sayac: '41' });
    assert.deepEqual(hamMakineOrnegi({ KOD: 'ORN-X' }, z), { zaman: z.toISOString(), alarmNo: null, alarmMetni: null, durumKodu: null, sayac: null });
    let l: ReturnType<typeof hamOrnekEkle> = [];
    for (let i = 0; i < HAM_ORNEK_SINIRI + 3; i += 1) l = hamOrnekEkle(l, { ...h, sayac: String(i) });
    assert.deepEqual([l.length, l[0]?.sayac, l.at(-1)?.sayac], [HAM_ORNEK_SINIRI, String(HAM_ORNEK_SINIRI + 2), '3']);
  });

  test('3810: alarm yer tutucusu olan tezgâh durum kodunun karşılığına düşer (karşılığı yoksa bilinmiyor, kod görünür)', () => {
    const m = makineBilgisiOku({ KOD: 'ORN-X', CNCSTATE: 'ORN-ACTIVE', ALARMNO: '0', ALARMTEXT: '-' }, { id: 1, kod: null });
    assert.equal(m?.durum, 'bilinmiyor');
    assert.equal(m?.durumKodu, 'ORN-ACTIVE');
  });

  test('SME-34: tur sırası verilen makineden başlar ve listeyi dolanır; makine listede yoksa baştan başlanır', () => {
    const l = [{ id: 1 }, { id: 2 }, { id: 3 }];
    assert.deepEqual(turSirasi(l, null).map((m) => m.id), [1, 2, 3]);
    assert.deepEqual(turSirasi(l, 3).map((m) => m.id), [3, 1, 2]);
    assert.deepEqual(turSirasi(l, 9).map((m) => m.id), [1, 2, 3]);
    assert.deepEqual(turSirasi([], 1), []);
  });

  test('SME-34: bugünkü şerit gün başındaki durumdan başlar; art arda aynı durum tek dilimdir; sonuncu dilim açıktır', () => {
    const g = '2026-11-10T00:00:00+03:00';
    assert.deepEqual(bugunDilimleri(g, null, []), []);
    assert.deepEqual(bugunDilimleri(g, 'calisiyor', []), [{ durum: 'calisiyor', baslangic: g, bitis: null }]);
    assert.deepEqual(bugunDilimleri(g, 'calisiyor', [{ zaman: 't1', yeni: 'alarm' }, { zaman: 't2', yeni: 'bilinmiyor' }, { zaman: 't3', yeni: 'bilinmiyor' }]), [
      { durum: 'calisiyor', baslangic: g, bitis: 't1' }, { durum: 'alarm', baslangic: 't1', bitis: 't2' }, { durum: 'bilinmiyor', baslangic: 't2', bitis: null },
    ]);
    assert.deepEqual(bugunDilimleri(g, null, [{ zaman: 't1', yeni: 'bekliyor' }]), [{ durum: 'bekliyor', baslangic: 't1', bitis: null }]);
  });

  test('SME-34: ilerleme satırında iş emri no zorunludur; yüzde virgüllü de okunur, aralık dışı ve boş değer "veri yok"tur', () => {
    assert.deepEqual(ilerlemeOku({ WORKORDER_NO: 'ORN-1-10', COMPLETED_PERCENTAGE_BY_PIECE: '12,5' })?.tamamlananYuzde, 12.5);
    assert.equal(ilerlemeOku({ WORKORDER_NO: 'ORN-1-10', COMPLETED_PERCENTAGE_BY_PIECE: '-4' })?.tamamlananYuzde, null);
    assert.equal(ilerlemeOku({ WORKORDER_NO: 'ORN-1-10' })?.tahminiBitis, null);
    assert.equal(ilerlemeOku({ COMPLETED_PERCENTAGE_BY_PIECE: '5' }), null);
  });
});

describe('Makine bulguları kuralları (3192 D1)', () => {
  const t = (hm: string) => `2026-11-13T${hm}:00.000Z`;
  test('çizelge: kısa bekleme çalışmadır; nedenli duruşla örtüşen bekleme nedenli, değilse nedensiz; bağlantı yok boş; açık dilim şimdiye dek', () => {
    const p = cizelgeParcalari([
      { durum: 'calisiyor', baslangic: t('06:00'), bitis: t('07:00') },
      { durum: 'bekliyor', baslangic: t('07:00'), bitis: t('07:02') },
      { durum: 'calisiyor', baslangic: t('07:02'), bitis: t('08:00') },
      { durum: 'bekliyor', baslangic: t('08:00'), bitis: t('08:20') },
      { durum: 'baglanti-yok', baslangic: t('08:20'), bitis: t('08:30') },
      { durum: 'bekliyor', baslangic: t('08:30'), bitis: null },
    ], [{ nedenKodu: 'ORN-AYAR', baslangic: t('07:58'), bitis: t('08:15') }, { nedenKodu: null, baslangic: t('08:30'), bitis: null }], t('08:40'));
    assert.deepEqual(p.map((x) => [x.tur, x.baslangic.slice(11, 16), x.bitis.slice(11, 16), x.not]), [
      ['calisiyor', '06:00', '08:00', null], ['nedenli', '08:00', '08:20', 'ORN-AYAR'], ['nedensiz', '08:30', '08:40', null],
    ]);
    assert.deepEqual(nedensizDuruslar(p, t('08:40')).map((n) => [n.sureDk, n.suruyor]), [[10, true]]);
  });
  test('sayım: operatör sağlam + red ile makine karşılaştırılır; tolerans en az 2, %2; biri gelmediyse karşılaştırma yok', () => {
    assert.deepEqual(sayimKarsilastir({ saglam: 44, red: 2, makineSaglam: 52, makineRed: null }), { operator: 46, makine: 52, fark: 6, tolerans: 2, asti: true });
    assert.equal(sayimKarsilastir({ saglam: 500, red: 0, makineSaglam: 508, makineRed: 0 })?.asti, false, '508 × %2 = 11');
    assert.equal(sayimKarsilastir({ saglam: null, red: 1, makineSaglam: 5, makineRed: 0 }), null);
    assert.equal(sayimKarsilastir({ saglam: 48, red: 0, makineSaglam: 50, makineRed: 0 })?.asti, false, 'fark tam tolerans: aşmaz');
    assert.equal(sayimKarsilastir({ saglam: 47, red: 0, makineSaglam: 50, makineRed: 0 })?.asti, true, 'tolerans + 1 aşar');
    assert.equal(sayimKarsilastir({ saglam: 389, red: 0, makineSaglam: 400, makineRed: 0 })?.tolerans, 8, '400 × %2 = 8');
  });
  test('çizelge: bekleme nedenli duruşla tam yarı örtüşürse nedenli, yarıdan azsa nedensiz', () => {
    const bekleme = [{ durum: 'bekliyor' as const, baslangic: t('08:00'), bitis: t('08:20') }];
    assert.equal(cizelgeParcalari(bekleme, [{ nedenKodu: 'ORN-AYAR', baslangic: t('08:10'), bitis: t('08:30') }], t('09:00'))[0]?.tur, 'nedenli');
    assert.equal(cizelgeParcalari(bekleme, [{ nedenKodu: 'ORN-AYAR', baslangic: t('08:11'), bitis: t('08:30') }], t('09:00'))[0]?.tur, 'nedensiz');
  });
  test('termin: tahmini bitiş teslim gününü geçerse gün farkı; aynı gün sorun değil', () => {
    assert.equal(terminAsimi('2026-11-14T07:40:00.000Z', '2026-11-13'), 1);
    assert.equal(terminAsimi('2026-11-13T18:00:00.000Z', '2026-11-13'), null);
  });
  test('alarm: son 7 günde 3 kez uyarı, 5 kez hata; daha eskisi sayılmaz', () => {
    const g = (gun: number) => new Date(Date.parse(t('12:00')) - gun * 86_400_000).toISOString();
    assert.equal(alarmTekrarTonu([g(1), g(2)], t('12:00')), null);
    assert.deepEqual(alarmTekrarTonu([g(1), g(2), g(3), g(9)], t('12:00')), { sayi: 3, ton: 'uyari' });
    assert.deepEqual(alarmTekrarTonu([g(1), g(2), g(3), g(4), g(5)], t('12:00')), { sayi: 5, ton: 'hata' });
  });
  test('birikimli sayaç: yalnız artış toplanır, sıfırlanan sayaç düşürmez; toplam sayaç önce; örneksiz saat boş', () => {
    const saatler = ['06:00', '07:00', '08:00'].map((x) => Date.parse(t(x)));
    assert.deepEqual(birikimliSayac([
      { zaman: t('06:10'), sayac: 10, sayacToplam: null }, { zaman: t('06:50'), sayac: 18, sayacToplam: null },
      { zaman: t('08:10'), sayac: 2, sayacToplam: null }, { zaman: t('08:20'), sayac: 6, sayacToplam: null },
    ], saatler), [8, null, 12]);
    assert.deepEqual(birikimliSayac([{ zaman: t('06:10'), sayac: 1, sayacToplam: 100 }, { zaman: t('06:20'), sayac: 0, sayacToplam: 104 }], saatler), [4, null, null]);
  });
});

describe('SmartES listeleri ve eşleme önerisi (SME-30, SME-31)', () => {
  test('liste satırı: kodlu türde kod, fire ve duruşta kimlik ya da ad anahtardır; kodsuz ve adsız satır atlanır, yinelenen anahtar bir kez alınır', () => {
    assert.equal(listeKaydiOku('istasyon', { ID: '1', CODE: 'ORN-T1', NAME: 'ORN torna', ISPASSIVE: 'true' })?.anahtar, 'kod:ORN-T1');
    assert.equal(listeKaydiOku('istasyon', { ID: '1', NAME: 'kodsuz' }), null);
    assert.deepEqual(
      (({ anahtar, kod, ad, pasif }) => ({ anahtar, kod, ad, pasif }))(listeKaydiOku('makine', { ID: '5', KOD: 'ORN-M1', AD: 'ORN makine' })!),
      { anahtar: 'kod:ORN-M1', kod: 'ORN-M1', ad: 'ORN makine', pasif: null });
    const fire = listeKaydiOku('fire', { ID: '7', NAME: 'ORN çapak', GROUP_INFORMATION: 'ORN grup', ISOPERATOR_WELDED: 'true', ISPASSIVE: 'false' });
    assert.deepEqual([fire?.anahtar, fire?.grup, fire?.operatorKaynakli, fire?.pasif, fire?.kod], ['id:7', 'ORN grup', true, false, null]);
    assert.equal(listeKaydiOku('durus', { NAME: 'ORN arıza' })?.anahtar, 'ad:ORN arıza');
    assert.equal(listeKaydiOku('durus', { ID: '3' }), null);
    const r = listeKayitlari('operasyon', [{ ID: '1', CODE: 'ORN-OP' }, { ID: '2', CODE: 'ORN-OP' }, { ID: '3' }]);
    assert.deepEqual([r.kayitlar.length, r.kayitlar[0]?.smartesId, r.atlanan], [1, 1, 1]);
    for (const t of LISTE_TURLERI) assert.equal(yasakMetotMu(LISTE_METOTLARI[t]), false, t);
    assert.deepEqual(listeParametreleri('fire'), []);
    assert.deepEqual(listeParametreleri('istasyon'), [['WorkstationCode', ''], ['WorkstationName', '']]);
  });

  test('liste günde bir okunur; hiç okunmamış hemen, hatalı bir saat sonra yeniden denenir', () => {
    const simdi = new Date('2026-11-13T12:00:00Z');
    const once = (dk: number) => new Date(simdi.getTime() - dk * 60_000);
    assert.equal(listeOkunmaliMi(null, simdi), true);
    assert.equal(listeOkunmaliMi({ sonBasarili: once(60), sonDeneme: once(60), sonSonuc: 'tamam' }, simdi), false);
    assert.equal(listeOkunmaliMi({ sonBasarili: once(24 * 60), sonDeneme: once(24 * 60), sonSonuc: 'tamam' }, simdi), true);
    assert.equal(listeOkunmaliMi({ sonBasarili: once(10 * 60), sonDeneme: once(30), sonSonuc: 'hata' }, simdi), false);
    assert.equal(listeOkunmaliMi({ sonBasarili: null, sonDeneme: once(61), sonSonuc: 'hata' }, simdi), true);
  });

  test('ad benzerliği: harf büyüklüğü, Türkçe harf, noktalama ve kelime sırası sayılmaz; kısa ada benzerlik önerisi yok', () => {
    assert.equal(adNormali('  ÖLÇÜ-Dışı (ISIL) '), 'olcu disi isil');
    assert.equal(adBenzerligi('Takım kırılması', 'TAKIM KIRILMASI'), 1);
    assert.equal(adBenzerligi('arıza mekanik', 'Mekanik Arıza'), 1);
    assert.ok(adBenzerligi('Mekanik arıza', 'Mekanik arızası') >= BENZERLIK_ESIGI);
    assert.ok(adBenzerligi('Mekanik arıza', 'Elektrik arızası') < BENZERLIK_ESIGI);
    assert.equal(nedenOnerisi('Ayar', [{ id: 1, ad: 'Ayak' }]), null);
    assert.equal(adBenzerligi('', 'x'), 0);
  });

  test('kod önerisi: aynı kod, aynı ad, benzer ad sırasıyla; bir kod tek kayda, belirsiz olan kimseye önerilmez', () => {
    const kayitlar = [
      { id: 1, kod: 'T-01', ad: 'Birinci torna' }, { id: 2, kod: 'X-02', ad: 'Taşlama hücresi' }, { id: 3, kod: 'X-03', ad: 'Freze merkezi' },
      { id: 4, kod: 'X-04', ad: 'Kaynak hattı' }, { id: 5, kod: 'X-05', ad: 'Kaynak hattı' }, { id: 6, kod: 'X-06', ad: 'Karşılıksız' },
    ];
    const liste = [
      { kod: 't-01', ad: 'Başka' }, { kod: 'S2', ad: 'TAŞLAMA HÜCRESİ' }, { kod: 'S3', ad: 'Freze merkezleri' }, { kod: 'S4', ad: 'Kaynak hattı' },
      { kod: 'S9', ad: null },
    ];
    const o = kodOnerileri(kayitlar, liste);
    assert.deepEqual(o.get(1), { kod: 't-01', ad: 'Başka', gerekce: 'ayni-kod' });
    assert.deepEqual(o.get(2), { kod: 'S2', ad: 'TAŞLAMA HÜCRESİ', gerekce: 'ayni-ad' });
    assert.equal(o.get(3)?.gerekce, 'benzer-ad');
    // İki kayıt aynı SmartES kodunu isterse ikisine de önerilmez.
    assert.equal(o.has(4), false);
    assert.equal(o.has(5), false);
    assert.equal(o.has(6), false);
    assert.equal(kodOnerileri(kayitlar, []).size, 0);
    // Aynı adı taşıyan iki SmartES kaydı varsa seçim kişiye kalır.
    assert.equal(kodOnerileri([{ id: 1, kod: 'A', ad: 'Torna' }], [{ kod: 'K1', ad: 'Torna' }, { kod: 'K2', ad: 'torna' }]).size, 0);
  });

  test('neden önerisi: adı aynı olan tek neden, yoksa tek başına en benzeyen; eşitlikte öneri yok', () => {
    const nedenler = [{ id: 1, ad: 'Ölçü dışı' }, { id: 2, ad: 'Yüzey hatası' }, { id: 3, ad: 'Malzeme hatası' }];
    assert.equal(nedenOnerisi('OLCU DISI', nedenler)?.id, 1);
    assert.equal(nedenOnerisi('Yüzey hatasi.', nedenler)?.id, 2);
    assert.equal(nedenOnerisi('Yüzeyde hatası', nedenler)?.id, 2);
    assert.equal(nedenOnerisi('Boya hatası', nedenler), null);
    assert.equal(nedenOnerisi('Torna', [{ id: 1, ad: 'Torna' }, { id: 2, ad: 'torna' }]), null);
  });

  test('ad durumu: eşlenmiş ad listeden çıkınca "yok"; ilk listeden sonra gelen eşlenmemiş ad "yeni"', () => {
    const t0 = new Date('2026-11-01T00:00:00Z');
    const t1 = new Date('2026-11-02T00:00:00Z');
    assert.equal(adDurumu({ var: true, eslendi: true, ilkGorulme: t0, ilkBasarili: t0 }), 'eslendi');
    assert.equal(adDurumu({ var: false, eslendi: true, ilkGorulme: t0, ilkBasarili: t0 }), 'yok');
    assert.equal(adDurumu({ var: true, eslendi: false, ilkGorulme: t0, ilkBasarili: t0 }), 'eslenmedi');
    assert.equal(adDurumu({ var: true, eslendi: false, ilkGorulme: t1, ilkBasarili: t0 }), 'yeni');
    assert.equal(adDurumu({ var: true, eslendi: false, ilkGorulme: null, ilkBasarili: t0 }), 'eslenmedi');
  });
});

describe('SmartES’ten gelen bilgiler ve SmartES hesapları (SME-32, SME-33)', () => {
  test('özet: koşulu kapalı okuma "kapalı", CORE’un okumadığı bilgi "okunmuyor"; birden çok ize dayanan satırda en eski okuma gösterilir', () => {
    const izler = new Map<string, string | null>([['liste:fire', '2026-11-12T10:00:00+03:00'], ['liste:durus', '2026-11-12T08:00:00+03:00'], ['red', null]]);
    const k = gelenKalemleri({ baglantiAcik: true, kaliteAmbarAcik: false, izler, sayilar: new Map([['adlar', 4]]), islenis: 'dogrudan' });
    const al = (a: string) => k.find((x) => x.anahtar === a)!;
    assert.deepEqual([al('adlar').durum, al('adlar').sonOkuma, al('adlar').sayi], ['okunuyor', '2026-11-12T08:00:00+03:00', 4]);
    assert.deepEqual([al('fire').durum, al('fire').sonOkuma, al('fire').sayi], ['kapali', null, 0]);
    assert.deepEqual([al('makine').durum, al('makine').sayi, al('makine').yol], ['okunmuyor', null, null]);
    assert.equal(al('oee').yol, '/smartes/hesaplar');
  });

  test('sayım ve fire satırı CORE\'a nasıl yazıldığını ayara göre söyler (4969)', () => {
    const metin = (islenis: SayimIslenisi) => ['uretim', 'fire', 'durus'].map((a) =>
      gelenKalemleri({ baglantiAcik: true, kaliteAmbarAcik: true, izler: new Map(), sayilar: new Map(), islenis }).find((x) => x.anahtar === a)!.kullanim);
    assert.match(metin('dogrudan')[0]!, /onay beklemeden üretim emrine ve stoğa yazılır/);
    assert.match(metin('dogrudan')[1]!, /^Sayım gibi onay beklemeden yazılır; /);
    assert.match(metin('onayla')[0]!, /“Onay bekliyor” sayfasına düşer; onaylanınca/);
    assert.match(metin('onayla')[1]!, /^Sayım gibi onaylanınca yazılır; /);
    assert.match(metin('kapali')[0]!, /ayarı kapalı: adetler yalnız gösterilir/);
    assert.match(metin('kapali')[1]!, /^Yalnız gösterilir; /);
    assert.equal(metin('kapali')[2], metin('dogrudan')[2]);
  });

  test('ham alanlar ad sırasıyla; boş değer null, metin olmayan değer JSON yazımıyla', () => {
    assert.deepEqual(hamAlanlari({ B: '', A: 'x', C: 3, D: null }), [
      { ad: 'A', deger: 'x' }, { ad: 'B', deger: null }, { ad: 'C', deger: '3' }, { ad: 'D', deger: null },
    ]);
  });

  test('OEE satırı: vardiya günü yazılan gündür; vardiya, gün ya da makine yoksa satır atlanır; ondalık virgülle de gelir', () => {
    const k = oeeOku({ SHIFT_DATE: '2026-11-12T00:00:00+03:00', SHIFT: '2', MACHINE_CODE: 'ORN-M1', AVAILABILITY: '0,85', PERFORMANCE: '0.9', QUALITY: 'x' });
    assert.deepEqual([k?.vardiyaTarihi, k?.vardiya, k?.makineKodu, k?.kullanilabilirlik, k?.performans, k?.kalite, k?.oee], ['2026-11-12', 2, 'ORN-M1', 0.85, 0.9, null, null]);
    assert.equal(oeeOku({ SHIFT_DATE: '2026-11-12', SHIFT: '1', MACHINE_CODE: 'ORN-M1' })?.vardiyaTarihi, '2026-11-12');
    assert.equal(oeeOku({ SHIFT_DATE: '12.11.2026', SHIFT: '1', MACHINE_CODE: 'ORN-M1' }), null);
    assert.equal(oeeOku({ SHIFT_DATE: '2026-11-12', SHIFT: '0', MACHINE_CODE: 'ORN-M1' }), null);
    assert.equal(oeeOku({ SHIFT_DATE: '2026-11-12', SHIFT: '1' }), null);
  });

  test('OEE oranı her zaman yüzde çıkar: bütün oranlar 1’i geçmiyorsa kesirdir; hepsi sıfırsa ya da biri 1’den büyükse olduğu gibi; veri yoksa null', () => {
    assert.deepEqual(oeeYuzdeleri({ kullanilabilirlik: 0.85, performans: 0.9, kalite: 1, oee: 0.765 }), { kullanilabilirlik: 85, performans: 90, kalite: 100, oee: 76.5 });
    assert.deepEqual(oeeYuzdeleri({ kullanilabilirlik: 85, performans: 90.5, kalite: 100, oee: 0.9 }), { kullanilabilirlik: 85, performans: 90.5, kalite: 100, oee: 0.9 });
    assert.deepEqual(oeeYuzdeleri({ kullanilabilirlik: 0, performans: 0, kalite: null, oee: 0 }), { kullanilabilirlik: 0, performans: 0, kalite: null, oee: 0 });
    assert.deepEqual(oeeYuzdeleri({ kullanilabilirlik: null, performans: null, kalite: null, oee: null }), { kullanilabilirlik: null, performans: null, kalite: null, oee: null });
  });

  test('çevrim süresi yalnız "ss:dd:sn" biçiminden saniyeye çevrilir; düz sayının birimi bilinmediği için çevrilmez', () => {
    assert.equal(cevrimSaniyesi('00:01:30'), 90);
    assert.equal(cevrimSaniyesi('1:00:00,5'), 3600.5);
    for (const m of ['45', '1,5', '01:30', '', 'yok', null]) assert.equal(cevrimSaniyesi(m), null, String(m));
    const k = cevrimOku({ STOCK_INFORMATION: 'ORN-STK', OPERATION_INFORMATION: '10', MACHINE_INFORMATION: 'ORN-M1', ESTIMATED_START_TIME: '00:01:30', TOTAL_PART_COUNT: '120', DAYS_AGO: '7' });
    assert.deepEqual([k?.stokNo, k?.operasyonKodu, k?.makineKodu, k?.istasyonKodu, k?.cevrimMetni, k?.parcaSayisi, k?.gunSayisi], ['ORN-STK', '10', 'ORN-M1', null, '00:01:30', 120, 7]);
    assert.equal(cevrimOku({ ESTIMATED_START_TIME: '00:01:30' }), null);
  });

  test('tanımlı birim süre plandaki iş emirlerinden: dakika saniyeye çevrilir; süresiz iş sayılmaz; aynı stok ve operasyonda farklı süre varsa null', () => {
    const t = tanimliSaniyeler([
      { stokNo: 'ORN-A', operasyonKodu: '10', birimSureDk: '1.5' }, { stokNo: 'ORN-A', operasyonKodu: '10', birimSureDk: '1.50' }, { stokNo: 'ORN-A', operasyonKodu: '20', birimSureDk: null },
      { stokNo: 'ORN-B', operasyonKodu: '10', birimSureDk: '2' }, { stokNo: 'ORN-B', operasyonKodu: '10', birimSureDk: '3' },
    ]);
    assert.equal(t.get(tanimliAnahtari('ORN-A', '10')), 90);
    assert.equal(t.has(tanimliAnahtari('ORN-A', '20')), false);
    assert.equal(t.get(tanimliAnahtari('ORN-B', '10')), null);
  });

  test('hesap okuması: belgedeki parametreler, yalnız okuma metodu, saatte bir', () => {
    const simdi = new Date('2026-11-13T08:00:00Z');
    assert.deepEqual(hesapParametreleri('oee', simdi), [['StartDate', new Date('2026-11-06T08:00:00Z')], ['EndDate', simdi], ['MachineIDs', '']]);
    assert.deepEqual(hesapParametreleri('cevrim', simdi).map((p) => p[0]), ['StockNo', 'OperationCode', 'MachineCode', 'StartDate', 'EndDate', 'WorkStationCode']);
    for (const t of HESAP_TURLERI) assert.equal(yasakMetotMu(HESAP_METOTLARI[t]), false, t);
    assert.equal(hesapOkunmaliMi(null, simdi), true);
    assert.equal(hesapOkunmaliMi({ sonDeneme: new Date(simdi.getTime() - 59 * DK) }, simdi), false);
    assert.equal(hesapOkunmaliMi({ sonDeneme: new Date(simdi.getTime() - 60 * DK) }, simdi), true);
  });
});

describe('Adet onayı kuralları (3173 b, 3193 a)', () => {
  test('fark kuyruğa girmiş toplamın (reddedilen dahil) üstündendir; ilk satır düzeltme değildir, gelmeyen adet fark üretmez', () => {
    assert.deepEqual(adetOnayFarklari({ saglam: 10, red: null }, []), [{ tur: 'saglam', adet: 10, duzeltme: false }]);
    assert.deepEqual(adetOnayFarklari({ saglam: 10, red: 2 }, [{ tur: 'saglam', toplam: 10, satir: 1 }]), [{ tur: 'red', adet: 2, duzeltme: false }]);
    assert.deepEqual(adetOnayFarklari({ saglam: 7, red: null }, [{ tur: 'saglam', toplam: 10, satir: 2 }]), [{ tur: 'saglam', adet: -3, duzeltme: true }]);
    assert.deepEqual(adetOnayFarklari({ saglam: null, red: null }, [{ tur: 'saglam', toplam: 10, satir: 1 }]), []);
    assert.deepEqual(adetOnayFarklari({ saglam: 0, red: null }, []), []);
  });
  test('istasyon SmartES\'e geçmeden başlamış ya da başlangıcı gelmeyen satır onaya girmez', () => {
    const gecis = new Date('2026-11-13T10:00:00Z');
    assert.equal(onayaGirerMi(new Date('2026-11-13T09:59:59Z'), gecis), false);
    assert.equal(onayaGirerMi(new Date('2026-11-13T10:00:00Z'), gecis), true);
    assert.equal(onayaGirerMi(null, gecis), false);
  });
});

describe('SmartES gönderiminde kesin ret ve durma', () => {
  test('ret ve 4xx hemen kesin; Fault sınırda kesin; ağ, zaman aşımı, 5xx ve bozuk cevap hiçbir zaman', () => {
    assert.equal(kesinRetMi('ret', 1), true);
    assert.equal(kesinRetMi('http', 1, 400), true);
    assert.equal(kesinRetMi('http', 1, 404), true);
    assert.equal(kesinRetMi('http', 50, 500), false);
    assert.equal(kesinRetMi('http', 50, 408), false);
    assert.equal(kesinRetMi('http', 50, 429), false);
    assert.equal(kesinRetMi('http', 50, 503), false);
    assert.equal(kesinRetMi('fault', FAULT_SINIRI - 1), false);
    assert.equal(kesinRetMi('fault', FAULT_SINIRI), true);
    for (const tur of ['ag', 'zaman-asimi', 'bozuk'] as const) assert.equal(kesinRetMi(tur, 100), false, tur);
  });
  test('duran iş emri aynı özetle bekler, değişince gider; bekleyen hata süre dolunca gider', () => {
    const simdi = new Date('2026-11-16T10:00:00Z');
    const durdu = { ozet: null, denenenOzet: 'A', durum: 'hata' as const, sonrakiDeneme: null };
    assert.equal(gonderimEylemi(durdu, 'A', simdi), 'bekle');
    assert.equal(gonderimEylemi(durdu, 'B', simdi), 'gonder');
    assert.equal(gonderimEylemi({ ...durdu, denenenOzet: null }, 'B', simdi), 'bekle');
    const bekleyen = { ozet: null, denenenOzet: 'A', durum: 'hata' as const, sonrakiDeneme: new Date('2026-11-16T10:05:00Z') };
    assert.equal(gonderimEylemi(bekleyen, 'A', simdi), 'bekle');
    assert.equal(gonderimEylemi(bekleyen, 'A', new Date('2026-11-16T10:05:00Z')), 'gonder');
    // 4651: ayar ya da kayıt değişince (özet farklı) bekleme süresi beklenmez; denenen özeti olmayan eski satır süreyi bekler.
    assert.equal(gonderimEylemi(bekleyen, 'B', simdi), 'gonder');
    assert.equal(gonderimEylemi({ ...bekleyen, denenenOzet: null }, 'B', simdi), 'bekle');
  });

  test('4651: proje beklemesi rozette "proje-bekliyor", neden öneksiz; emir rozetinde yeniden denenecekten sonra, sıradadan önce', () => {
    const g = (sonHata: string, sonrakiDeneme: Date | null = new Date('2026-12-21T08:00:00Z')) => ({ durum: 'hata' as const, sonrakiDeneme, sonHata, smartesIsEmriNo: 'UE-1-10' });
    const r = adimRozeti({ eslemeli: true, gidecek: true, baglantiAcik: true, giden: g(`${PROJE_BEKLEME_IMI}SmartES'te ORN projesinin açılması bekleniyor`) });
    assert.deepEqual(r, { durum: 'proje-bekliyor', gonderilmez: null, smartesNo: 'UE-1-10', neden: 'SmartES\'te ORN projesinin açılması bekleniyor' });
    assert.equal(adimRozeti({ eslemeli: true, gidecek: true, baglantiAcik: true, giden: g(`${PROJE_BEKLEME_IMI}x`, null) }).durum, 'durdu', 'durmuş satır durdu kalır');
    assert.equal(adimRozeti({ eslemeli: true, gidecek: true, baglantiAcik: true, giden: g('SmartES ORN projesini açmadı') }).durum, 'yeniden-denenecek');
    const adim = (durum: 'proje-bekliyor' | 'yeniden-denenecek' | 'sirada', opNo: number) => ({ durum, gonderilmez: null, smartesNo: null, neden: durum, opNo });
    assert.equal(emirRozeti([adim('sirada', 10), adim('proje-bekliyor', 20)]).durum, 'proje-bekliyor');
    assert.equal(emirRozeti([adim('proje-bekliyor', 10), adim('yeniden-denenecek', 20)]).durum, 'yeniden-denenecek');
  });

  test('4664: önceden kabul edilmiş (özeti olan) adımın gidemeyen güncellemesi "guncelleme-bekliyor"; duran adım durdu kalır, açıklama önekli', () => {
    const g = (ozet: string | null, sonrakiDeneme: Date | null) => ({ durum: 'hata' as const, sonrakiDeneme, sonHata: 'SmartES yanıt vermedi', smartesIsEmriNo: 'UE-1-10', ozet });
    const acik = { eslemeli: true, gidecek: true, baglantiAcik: true };
    const zaman = new Date('2026-12-21T08:00:00Z');
    assert.deepEqual(adimRozeti({ ...acik, giden: g('[]', zaman) }),
      { durum: 'guncelleme-bekliyor', gonderilmez: null, smartesNo: 'UE-1-10', neden: `${GUNCELLEME_ONEKI}SmartES yanıt vermedi` });
    assert.equal(GUNCELLEME_ONEKI, "İş emri SmartES'te var, son değişiklik gitmedi: ");
    assert.deepEqual([adimRozeti({ ...acik, giden: g('[]', null) }).durum, adimRozeti({ ...acik, giden: g('[]', null) }).neden], ['durdu', `${GUNCELLEME_ONEKI}SmartES yanıt vermedi`]);
    assert.deepEqual([adimRozeti({ ...acik, giden: g(null, zaman) }).durum, adimRozeti({ ...acik, giden: g(null, zaman) }).neden], ['yeniden-denenecek', 'SmartES yanıt vermedi'], 'hiç gitmemiş adım bugünkü gibi');
    const adim = (durum: 'guncelleme-bekliyor' | 'yeniden-denenecek' | 'proje-bekliyor', opNo: number) => ({ durum, gonderilmez: null, smartesNo: null, neden: durum, opNo });
    assert.equal(emirRozeti([adim('proje-bekliyor', 10), adim('guncelleme-bekliyor', 20)]).durum, 'guncelleme-bekliyor');
    assert.equal(emirRozeti([adim('guncelleme-bekliyor', 10), adim('yeniden-denenecek', 20)]).durum, 'yeniden-denenecek');
  });
});

describe('Üretim emrinde SmartES rozeti (3346)', () => {
  const giden = (durum: 'gonderildi' | 'hata' | 'kapandi', sonrakiDeneme: Date | null = null) =>
    ({ durum, sonrakiDeneme, sonHata: durum === 'hata' ? 'SmartES reddetti: X' : null, smartesIsEmriNo: 'ORN-1' });
  const acik = { eslemeli: true, gidecek: true, baglantiAcik: true };
  test('adımın izi durumunu verir; izi yoksa nedeni sırayla: adım dışı, eşleme, bağlantı', () => {
    assert.equal(adimRozeti({ ...acik, giden: giden('gonderildi') }).durum, 'gonderildi');
    assert.equal(adimRozeti({ ...acik, giden: giden('kapandi') }).durum, 'gonderildi');
    assert.deepEqual(adimRozeti({ ...acik, giden: giden('hata') }), { durum: 'durdu', gonderilmez: null, smartesNo: 'ORN-1', neden: 'SmartES reddetti: X' });
    assert.equal(adimRozeti({ ...acik, giden: giden('hata', new Date('2026-11-16T10:00:00Z')) }).durum, 'yeniden-denenecek');
    assert.deepEqual(adimRozeti({ ...acik, giden: null }), { durum: 'sirada', gonderilmez: null, smartesNo: null, neden: null });
    assert.equal(adimRozeti({ eslemeli: false, gidecek: false, baglantiAcik: false, giden: null }).gonderilmez, 'adim-disi', 'fason adımın istasyonu yok');
    assert.equal(adimRozeti({ eslemeli: false, gidecek: true, baglantiAcik: false, giden: null }).gonderilmez, 'esleme-yok');
    assert.equal(adimRozeti({ ...acik, gidecek: false, baglantiAcik: false, giden: null }).gonderilmez, 'adim-disi');
    assert.equal(adimRozeti({ ...acik, baglantiAcik: false, giden: null }).gonderilmez, 'baglanti-kapali');
    assert.deepEqual(adimRozeti({ ...acik, baglantiAcik: false, giden: null, elle: { istek: false } }), { durum: 'gonderilmedi', gonderilmez: null, smartesNo: null, neden: null }, 'elle kipte gitmemiş adım kapalı bağlantıda da görünür');
    assert.equal(adimRozeti({ ...acik, gidecek: false, baglantiAcik: false, giden: null, elle: { istek: false } }).gonderilmez, 'adim-disi');
  });
  test('emir rozeti: Durdu > Yeniden denenecek > Sırada > Gönderildi; OP ve neden öne çıkan adımdan; gitmeyen adım sayılmaz', () => {
    const a = (opNo: number, durum: 'gonderildi' | 'sirada' | 'yeniden-denenecek' | 'durdu' | null, gonderilmez: 'esleme-yok' | 'adim-disi' | 'baglanti-kapali' | null = null) =>
      ({ opNo, durum, gonderilmez, smartesNo: null, neden: durum === null ? null : `n${opNo}` });
    assert.deepEqual(emirRozeti([a(10, 'gonderildi'), a(20, 'yeniden-denenecek'), a(30, 'durdu'), a(40, 'durdu'), a(50, null, 'esleme-yok')]),
      { durum: 'durdu', gonderilmez: null, gonderilen: 1, toplam: 4, opNo: 30, neden: 'n30' });
    assert.equal(emirRozeti([a(10, 'sirada'), a(20, 'yeniden-denenecek')]).durum, 'yeniden-denenecek');
    assert.equal(emirRozeti([a(10, 'gonderildi'), a(20, 'sirada')]).opNo, 20);
    assert.deepEqual(emirRozeti([a(10, 'gonderildi'), a(20, 'gonderildi')]), { durum: 'gonderildi', gonderilmez: null, gonderilen: 2, toplam: 2, opNo: null, neden: null });
    assert.equal(emirRozeti([a(10, null, 'esleme-yok'), a(20, null, 'esleme-yok')]).gonderilmez, 'esleme-yok');
    assert.equal(emirRozeti([a(10, null, 'esleme-yok'), a(20, null, 'adim-disi')]).gonderilmez, 'adim-disi');
    assert.equal(emirRozeti([a(10, null, 'esleme-yok'), a(20, null, 'baglanti-kapali')]).gonderilmez, 'baglanti-kapali');
    assert.equal(emirRozeti([]).gonderilmez, 'adim-disi');
  });
  test('neden tek satır ve en çok 200 karakter (ham SmartES metni emri okuyan herkese gider)', () => {
    assert.equal(rozetNedeni('SmartES reddetti:\n  satir 1\r\n\tsatir 2 '), 'SmartES reddetti: satir 1 satir 2');
    const uzun = rozetNedeni('x'.repeat(500))!;
    assert.equal(uzun.length, ROZET_NEDENI_AZAMI);
    assert.equal(uzun.endsWith('…'), true);
    assert.equal(rozetNedeni(null), null);
    const g = { durum: 'hata' as const, sonrakiDeneme: null, sonHata: `a\nb${'y'.repeat(300)}`, smartesIsEmriNo: 'ORN-1' };
    assert.equal(adimRozeti({ eslemeli: true, gidecek: true, baglantiAcik: true, giden: g }).neden?.length, ROZET_NEDENI_AZAMI);
  });
});

describe('Operasyon kodu: önek + adım numarası (A) ve parametre adı uyarlaması (D)', () => {
  const liste = new Set(['trn10', 'trn20', 'frz20']);
  test('TRN tipi, op 20 -> TRN20; SmartES eşlemesi varsa önek odur; tipsiz adımın kodu null', () => {
    assert.equal(smartesOperasyonKodu(20, { kod: 'TRN', smartesOnek: null }, liste), 'TRN20');
    assert.equal(smartesOperasyonKodu(20, { kod: 'TRN', smartesOnek: 'TORNA' }, liste), 'TORNA20');
    assert.equal(smartesOperasyonKodu(20, null, liste), null);
    assert.equal(smartesOperasyonKodu(20, undefined, liste), null);
  });
  test('geçici tip: tip kodu listede aynen varsa op no eklenmez; listede yoksa eklenir; eşlemesi olan tipe uygulanmaz', () => {
    assert.equal(smartesOperasyonKodu(20, { kod: 'FRZ20', smartesOnek: null }, liste), 'FRZ20');
    assert.equal(smartesOperasyonKodu(20, { kod: 'FRZ30', smartesOnek: null }, liste), 'FRZ3020');
    assert.equal(smartesOperasyonKodu(20, { kod: 'FRZ20', smartesOnek: 'X' }, liste), 'X20');
  });
  test('3705: operasyonKoduKur nedenli kurar; numaralı tip kodu önek olmadan listede yoksa bozuk birleşik kod kurulmaz', () => {
    assert.deepEqual(operasyonKoduKur(20, { kod: 'TRN', smartesOnek: null }, liste), { kod: 'TRN20', nedenKodu: null, neden: null });
    assert.deepEqual(operasyonKoduKur(20, { kod: 'FRZ20', smartesOnek: null }, liste), { kod: 'FRZ20', nedenKodu: null, neden: null });
    assert.deepEqual(operasyonKoduKur(20, null, liste), { kod: null, nedenKodu: 'tip-yok', neden: 'Adımın operasyon tipi yok' });
    assert.equal(operasyonKoduKur(20, { kod: 'FRZ30', smartesOnek: null }, liste).nedenKodu, 'onek-yok');
    // Birleşik kod listede varsa bozuk sayılmaz (OP2 + 20 = OP220); liste okunmadıysa ya da birleşik kod listede yoksa önek istenir.
    const birlesik = new Set(['op220']);
    assert.deepEqual(operasyonKoduKur(20, { kod: 'OP2', smartesOnek: null }, birlesik), { kod: 'OP220', nedenKodu: null, neden: null });
    assert.equal(operasyonKoduKur(20, { kod: 'OP2', smartesOnek: null }, new Set(['op230'])).nedenKodu, 'onek-yok');
    assert.equal(operasyonKoduKur(20, { kod: 'OP2', smartesOnek: null }, null).nedenKodu, 'onek-yok');
    assert.equal(operasyonKoduKur(20, { kod: 'FRZ30', smartesOnek: 'QQ' }, liste).nedenKodu, 'smartes-kodu-yok');
    assert.equal(operasyonKoduKur(20, { kod: 'FRZ30', smartesOnek: 'QQ' }, liste).neden, 'SmartES\'te QQ20 operasyonu yok');
    assert.equal(operasyonKoduKur(20, { kod: 'XYZ', smartesOnek: null }, liste).nedenKodu, 'smartes-kodu-yok');
    // Liste okunmadıysa (null) kod listede aranmaz.
    assert.equal(operasyonKoduKur(20, { kod: 'XYZ', smartesOnek: null }, null).kod, 'XYZ20');
  });
  test('operasyon listesi kodları ve eşleme önerisi önekleri', () => {
    assert.deepEqual([...(operasyonListesiKodlari([{ CODE: 'TRN10' }, { CODE: 'FRZ120' }]) ?? [])], ['trn10', 'frz120']);
    assert.equal(operasyonListesiKodlari([{ ALAN: 'x' }]), null);
    assert.deepEqual(operasyonOnekleri(['TRN10', 'TRN20', 'FRZ120', '15', 'OP5']), ['FRZ', 'OP', 'TRN']);
  });
  test('parametre adı: harf ya da alt çizgi farkı servisin adına çevrilir, eşleşmeyen ve eksik zorunlu bildirilir, değer uydurulmaz', () => {
    const u = parametreAdlariniUydur([['START_DATETIME', 'a'], ['EndDatetime', 'b'], ['XYZ', 'c']],
      [{ ad: 'StartDateTime', zorunlu: true }, { ad: 'EndDatetime', zorunlu: true }, { ad: 'Sube', zorunlu: true }]);
    assert.deepEqual(u.parametreler, [['StartDateTime', 'a'], ['EndDatetime', 'b'], ['XYZ', 'c']]);
    assert.deepEqual(u.cevrilen, [['START_DATETIME', 'StartDateTime']]);
    assert.deepEqual([u.eslesmeyen, u.eksik], [['XYZ'], ['Sube']]);
  });
});

describe('Neden aktarımı: kod uzunluğu (3655 N2)', () => {
  test('SME-<id> 12 karakteri aşan kimlik yalnız o satırı atlar, öbürleri eklenir', () => {
    const plan = aktarimPlani([
      { anahtar: 'id:5', smartesId: 5, ad: 'ORN kısa', grup: null, pasif: false },
      { anahtar: 'id:123456789', smartesId: 123456789, ad: 'ORN uzun kimlik', grup: null, pasif: false },
      { anahtar: 'id:12345678', smartesId: 12345678, ad: 'ORN sınırda', grup: null, pasif: false },
    ], new Map(), []);
    assert.deepEqual(plan.map((x) => [x.anahtar, x.eylem, x.kod]), [['id:5', 'ekle', 'SME-5'], ['id:123456789', 'atla', null], ['id:12345678', 'ekle', 'SME-12345678']]);
  });
});

describe('3760: SmartES ACTIVITY satırından CORE hareketleri', () => {
  const t = (dk: number) => new Date(Date.UTC(2026, 10, 26, 8, dk));
  const satir = (g: Record<string, string>) => isEmriDurumuOku({ WORKORDER_STATUS_ID: '1', START_DATETIME: '2026-11-26T08:00:00Z', ...g })!;
  const izle = (h: ReturnType<typeof yeniHareketler>, onceki: Parameters<typeof yeniHareketler>[0] = []) =>
    [...onceki, ...h.map((x, i) => ({ sira: onceki.length + i + 1, ...x }))];

  test('ACTIVITY, adı ve kullanıcısı satırdan okunur; değer anlamı tek tablodan', () => {
    const k = satir({ ACTIVITY: '3', ACTIVITY_NAME: 'ORN Arıza', LOG_USER: '12', LOG_USER_NAME: 'ORN Usta' });
    assert.deepEqual([k.aktivite, k.aktiviteAdi, k.kullanici], [3, 'ORN Arıza', { id: 12, ad: 'ORN Usta' }]);
    assert.deepEqual([1, 2, 3, 9].map((a) => hedefDurum({ aktivite: a, bitti: null, bitis: null })), ['calisiyor', 'hazirlik', 'durdu', null]);
    assert.equal(hedefDurum({ aktivite: 1, bitti: true, bitis: null }), 'bitti');
  });

  test('hazırlık, üretim, duruş, devam ve bitiş sırayla hareket olur; aynı satır ikinci kez hareket üretmez', () => {
    let iz = izle(yeniHareketler([], satir({ ACTIVITY: '2' }), t(1)));
    assert.deepEqual(iz.map((h) => [h.tur, h.an.toISOString()]), [['ayar', t(0).toISOString()]]);
    assert.deepEqual(yeniHareketler(iz, satir({ ACTIVITY: '2' }), t(2)), []);
    iz = izle(yeniHareketler(iz, satir({ ACTIVITY: '1', ACTIVITY_START_DATETIME: '2026-11-26T08:10:00Z' }), t(11)), iz);
    iz = izle(yeniHareketler(iz, satir({ ACTIVITY: '3', ACTIVITY_NAME: 'ORN Arıza' }), t(20)), iz);
    assert.deepEqual(yeniHareketler(iz, satir({ ACTIVITY: '3', ACTIVITY_NAME: 'ORN Arıza' }), t(21)), []);
    // Duruş adı değişince duruş kapanıp yenisi açılır.
    iz = izle(yeniHareketler(iz, satir({ ACTIVITY: '3', ACTIVITY_NAME: 'ORN Malzeme' }), t(25)), iz);
    iz = izle(yeniHareketler(iz, satir({ ACTIVITY: '1' }), t(30)), iz);
    iz = izle(yeniHareketler(iz, satir({ ACTIVITY: '1', IS_DONE: 'true', END_DATETIME: '2026-11-26T08:40:00Z' }), t(41)), iz);
    assert.deepEqual(iz.map((h) => h.tur), ['ayar', 'baslat', 'durdur', 'devam', 'durdur', 'devam', 'bitir']);
    assert.equal(iz.find((h) => h.tur === 'baslat')?.an.toISOString(), t(10).toISOString());
    assert.equal(iz.at(-1)?.an.toISOString(), t(40).toISOString());
    assert.equal(hareketDurumu(iz), 'bitti');
    assert.deepEqual(yeniHareketler(iz, satir({ ACTIVITY: '1', IS_DONE: 'true', END_DATETIME: '2026-11-26T08:40:00Z' }), t(50)), []);
  });

  test('ilk okumada bitmiş satır başlat ve bitir olur; başlamış işte hazırlığa dönüş duraklatmadır; an geri gitmez', () => {
    assert.deepEqual(yeniHareketler([], satir({ IS_DONE: 'true', END_DATETIME: '2026-11-26T08:30:00Z' }), t(31)).map((h) => h.tur), ['baslat', 'bitir']);
    const iz = izle(yeniHareketler([], satir({ ACTIVITY: '1' }), t(5)));
    const geri = yeniHareketler(iz, satir({ ACTIVITY: '2', ACTIVITY_START_DATETIME: '2026-11-26T07:00:00Z' }), t(6));
    assert.deepEqual(geri.map((h) => [h.tur, h.an.toISOString()]), [['duraklat', t(0).toISOString()]]);
    assert.deepEqual(yeniHareketler([], satir({}), t(1)), []);
  });

  test('yazılmış başlangıç SmartES\'te değişirse düzeltme izi bir kez düşer; CORE hareketi tekrarlanmaz', () => {
    const iz = izle(yeniHareketler([], satir({ ACTIVITY: '1' }), t(1)));
    const degisen = satir({ ACTIVITY: '1', START_DATETIME: '2026-11-26T08:03:00Z' });
    const d = yeniHareketler(iz, degisen, t(5));
    assert.deepEqual(d.map((h) => [h.tur, h.aktiviteAdi]), [['zaman-degisti', `baslat:${t(3).toISOString()}`]]);
    assert.deepEqual(yeniHareketler(izle(d, iz), degisen, t(6)), []);
  });
});

describe('4528 b SmartES operasyon kodu tür içinde sayılır, gönderilmiş kod kalır', () => {
  const adim = (isEmriId: number, opNo: number, operasyonTipiId: number, durum = 'bekliyor', uretimEmriId = 1) => ({ isEmriId, uretimEmriId, opNo, operasyonTipiId, durum });
  test('araya başka tür girse de aynı türün numarası 10’ar artar; iptal adım sayılmaz, emirler ayrı sayılır', () => {
    const n = turIciNumaralar([adim(4, 40, 1), adim(1, 10, 1), adim(2, 20, 2), adim(3, 30, 1, 'iptal'), adim(5, 10, 1, 'bekliyor', 2)]);
    assert.deepEqual([1, 2, 3, 4, 5].map((id) => n.get(id)), [10, 10, undefined, 20, 10]);
    assert.equal(smartesOperasyonKodu(n.get(4)!, { kod: 'TRN', smartesOnek: null }), 'TRN20');
  });
  test('5766: çok katmanlı emirde her parça kendi içinde sayılır; elle eklenen düğümsüz adım önündeki adımın parçasındadır', () => {
    const d = (dugum: string, dugumMalzemeNo: number, kaynakOpNo: number) => ({ dugum, dugumMalzemeNo, kaynakOpNo });
    // İş sırası: ek (başta), YM1 10, ek, YM1 20, YM2 10, YM2'nin altı 10, kök 10, ek, kök 20; öteki emir tek katmanlı.
    const adimlar = [adim(1, 1005, 1), adim(2, 1010, 1), adim(3, 1015, 2), adim(4, 1020, 1), adim(5, 1030, 1), adim(6, 1040, 1), adim(7, 10, 1), adim(8, 15, 1), adim(9, 20, 1), adim(10, 10, 1, 'bekliyor', 2)];
    const parcalar = adimParcalari(adimlar, new Map([[2, d('0.1', 71, 10)], [4, d('0.1', 71, 20)], [5, d('0.2', 72, 10)], [6, d('0.2.1', 73, 10)], [7, d('0', 70, 10)], [9, d('0', 70, 20)]]));
    assert.deepEqual([...parcalar].map(([id, p]) => [id, p.dugum, p.malzemeNo, p.rotaOpNo]), [[1, '0.1', 71, null], [2, '0.1', 71, 10], [3, '0.1', 71, null], [4, '0.1', 71, 20], [5, '0.2', 72, 10], [6, '0.2.1', 73, 10]]);
    const n = turIciNumaralar(adimlar.map((a) => { const p = parcalar.get(a.isEmriId); return p === undefined ? a : { ...a, dugum: p.dugum }; }));
    assert.deepEqual(adimlar.map((a) => n.get(a.isEmriId)), [10, 20, 10, 30, 10, 10, 10, 20, 30, 10]);
    assert.equal(adimParcalari(adimlar, new Map()).size, 0);
  });
  test('5773: düğümü yazılmış ek adım parçasındadır, rota numarası yoktur', () => {
    const parcalar = adimParcalari([adim(1, 1010, 1), adim(2, 1015, 2)], new Map([[1, { dugum: '0.1', dugumMalzemeNo: 71, kaynakOpNo: 10 }], [2, { dugum: '0.1', dugumMalzemeNo: 71, kaynakOpNo: null }]]));
    assert.deepEqual([...parcalar].map(([id, p]) => [id, p.dugum, p.rotaOpNo]), [[1, '0.1', 10], [2, '0.1', null]]);
  });
  test('5766: başka stokla gönderilmiş alt parça işi o stokla kalır; kod korunmuyorsa stok da korunmaz', () => {
    const eski = { no: 'ORN-MAMUL', ad: 'ORN mamul' };
    assert.deepEqual(korunanStok(eski, ['ORN-YM'], 'TRN20'), eski);
    assert.equal(korunanStok(eski, ['ORN-YM'], null), null);
    assert.equal(korunanStok({ no: 'ORN-YM', ad: null }, ['ORN-YM', 'SM-YM'], 'TRN20'), null);
    assert.equal(korunanStok(eski, null, 'TRN20'), null);
    assert.equal(korunanStok(null, ['ORN-YM'], 'TRN20'), null);
  });
  // 4608: pencerenin kodu gönderimin iki fonksiyonuyla kurulur; rota tek emir gibi sayılır.
  test('4608: rota kodları tür içi sırayla; araya giren tür bozmaz, önek görünür, fason/sayımsız adım da sayılır, tipsiz null', () => {
    const tipler = new Map([[1, { kod: 'TRN', smartesOnek: null }], [2, { kod: 'ISI', smartesOnek: null }], [3, { kod: 'FRZ', smartesOnek: 'FRX' }]]);
    const rota = [[10, 1], [20, 1], [30, 2], [40, 1], [50, 1], [60, 3], [70, 3], [80, 9]].map(([opNo, operasyonTipiId]) => ({ opNo: opNo!, operasyonTipiId: operasyonTipiId!, sayimsiz: opNo === 30 || opNo === 60 }));
    const kodlar = rotaSmartesKodlari([...rota].reverse(), (id) => tipler.get(id) ?? null);
    assert.deepEqual(Object.fromEntries(kodlar), { 10: 'TRN10', 20: 'TRN20', 30: 'ISI10', 40: 'TRN30', 50: 'TRN40', 60: 'FRX10', 70: 'FRX20', 80: null });
    // Gönderimin kendi yolu (emir adımları + turIciNumaralar + smartesOperasyonKodu) aynı kodu verir.
    const n = turIciNumaralar(rota.map((a, i) => adim(100 + i, a.opNo, a.operasyonTipiId)));
    assert.deepEqual(rota.map((a, i) => smartesOperasyonKodu(n.get(100 + i)!, tipler.get(a.operasyonTipiId))), [...kodlar.values()].reverse());
  });
  test('gönderilmiş kod (eski kuralla TRN30) kalır; tip değiştiyse ya da gönderilmediyse kalmaz', () => {
    const trn = { kod: 'TRN', smartesOnek: null };
    assert.equal(korunanKod('TRN30', trn), 'TRN30');
    assert.equal(korunanKod('TORNA30', { kod: 'TRN', smartesOnek: 'TORNA' }), 'TORNA30');
    assert.equal(korunanKod('FRZ30', trn), null);
    assert.equal(korunanKod('TRNX30', trn), null);
    assert.equal(korunanKod('', trn), null);
    assert.equal(korunanKod(undefined, trn), null);
    assert.equal(korunanKod('FRZ20', { kod: 'FRZ20', smartesOnek: null }), 'FRZ20');
  });
});

describe('4584: SmartES stok kodu STOCK_ID ile', () => {
  const stoklar = stokListesiOku([{ ID: '12', STOCK_NO: 'ORN-123', STOCK_DESCRIPTION: 'ORN parca' }, { ID: '13', STOCK_NO: 'ORN-9 - APARAT', STOCK_DESCRIPTION: 'ORN genel' }])!;
  test('4584 (Test M4): satır kendi STOCK_NO alanını taşıyorsa STOCK_ID listesinden önce o kullanılır', () => {
    assert.equal(aynaSatiriOku({ ID: '5', WORKORDER_NO: 'ORN-W5', STOCK_NO: ' ORN-KENDI ', STOCK_ID: '12' }, stoklar)?.stok, 'ORN-KENDI');
    assert.equal(aynaSatiriOku({ ID: '6', WORKORDER_NO: 'ORN-W6', STOCK_NO: '  ', STOCK_ID: '12' }, stoklar)?.stok, 'ORN-123');
  });

  test('kod stok listesinden; "kod - açıklama" metni kod sayılmaz; çözülemeyen null', () => {
    const s = aynaSatiriOku({ ID: '1', WORKORDER_NO: 'ORN-W1', STOCK_ID: '12', STOCK_INFORMATION: 'ORN-123 - ORN parca' }, stoklar);
    assert.equal(s?.stok, 'ORN-123');
    assert.equal(aynaStokAdi(s!.ham, s!.stok), 'ORN parca');
    assert.equal(aynaSatiriOku({ ID: '2', WORKORDER_NO: 'ORN-W2', STOCK_INFORMATION: 'ORN-123 - ORN parca' }, stoklar)?.stok, null);
    assert.equal(aynaSatiriOku({ ID: '3', WORKORDER_NO: 'ORN-W3', STOCK_ID: '99', STOCK_INFORMATION: 'ORN-X - Y' }, stoklar)?.stok, null);
    const i = smartesIsEmriSatiriOku({ WORKORDER_NO: 'ORN-W1', STOCK_ID: '12', STOCK_INFORMATION: 'ORN-123 - ORN parca' }, stoklar);
    assert.equal(i?.stok, 'ORN-123');
  });
  test('kodun kendisi " - " içerse de bölünmez; açıklaması boş stokta ad null', () => {
    const s = aynaSatiriOku({ ID: '4', WORKORDER_NO: 'ORN-W4', STOCK_ID: '13', STOCK_INFORMATION: 'ORN-9 - APARAT - ORN genel' }, stoklar);
    assert.equal(s?.stok, 'ORN-9 - APARAT');
    assert.equal(aynaStokAdi(s!.ham, s!.stok), 'ORN genel');
    assert.equal(aynaStokAdi({ STOCK_INFORMATION: 'ORN-123' }, 'ORN-123'), null);
    assert.equal(aynaStokAdi({ STOCK_INFORMATION: 'ORN-123 - A' }, null), null);
  });
  test('liste satırı var ama kimlik ya da kod alanı yoksa null (alan adı yanlış)', () => {
    assert.equal(stokListesiOku([{ KOD: 'x' }]), null);
    assert.equal(stokListesiOku([])?.size, 0);
  });
});

describe('4599: stok listesi boş ve tek parçalı stok bilgisi', () => {
  const stoklar = stokListesiOku([{ ID: '12', STOCK_NO: 'ORN-123876', STOCK_DESCRIPTION: 'ORN mil' }])!;
  test('listede olmayan STOCK_ID: tek parçalı STOCK_INFORMATION koddur; "kod - açıklama" ve boş bilgi çözülmez', () => {
    assert.equal(aynaSatiriOku({ ID: '1', WORKORDER_NO: 'ORN-W1', STOCK_ID: '99', STOCK_INFORMATION: ' ORN-777 ' }, stoklar)?.stok, 'ORN-777');
    assert.equal(aynaSatiriOku({ ID: '2', WORKORDER_NO: 'ORN-W2', STOCK_INFORMATION: 'ORN-777' }, stoklar)?.stok, 'ORN-777');
    assert.equal(aynaSatiriOku({ ID: '3', WORKORDER_NO: 'ORN-W3', STOCK_ID: '99', STOCK_INFORMATION: 'ORN-888 - ORN pul' }, stoklar)?.stok, null);
    assert.equal(aynaSatiriOku({ ID: '4', WORKORDER_NO: 'ORN-W4', STOCK_ID: '99', STOCK_INFORMATION: '  ' }, stoklar)?.stok, null);
    // Listedeki kod bilgi metninden önce gelir.
    assert.equal(aynaSatiriOku({ ID: '5', WORKORDER_NO: 'ORN-W5', STOCK_ID: '12', STOCK_INFORMATION: 'ORN-BASKA' }, stoklar)?.stok, 'ORN-123876');
  });
  test('liste boşken STOCK_ID taşıyan satır varsa okuma hatası; liste doluysa ya da satırlar kimliksizse hata yok', () => {
    const satirlar: Record<string, string>[] = [{ STOCK_ID: '12' }, { STOCK_ID: '0' }, { STOCK_INFORMATION: 'ORN-1' }, { STOCK_ID: '13' }];
    assert.match(stokListesiEksigi(new Map(), satirlar) ?? '', /^StocksList boş geldi, ama 2 iş emri STOCK_ID taşıyor/);
    assert.equal(stokListesiEksigi(stoklar, satirlar), null);
    assert.equal(stokListesiEksigi(new Map(), [{ STOCK_INFORMATION: 'ORN-1' }, { STOCK_ID: '0' }]), null);
  });
  test('Hazırlık adımı: parametre, satır sayısı, alan adları; kod çözülmezse hata', () => {
    assert.deepEqual([stokListesiDenemeAdi(STOK_LISTESI_PARAMETRELERI), stokListesiDenemeAdi(STOK_LISTESI_YEDEK_PARAMETRELERI)], ['StockNo=(boş)', 'Parametresiz']);
    const iyi = stokListesiAdimi(['StockNo'], [{ ad: 'StockNo=(boş)', satir: 0, alanlar: [], cozulen: 0 }, { ad: 'Parametresiz', satir: 3, alanlar: ['ID', 'STOCK_NO'], cozulen: 3 }]);
    assert.equal(iyi.sonuc, 'tamam');
    assert.equal(iyi.ileti, 'Servisteki parametreler: StockNo.\nStockNo=(boş): 0 satır, 0 stok kodu çözüldü.\nParametresiz: 3 satır, 3 stok kodu çözüldü; ilk satırın alanları: ID, STOCK_NO.');
    const bos = stokListesiAdimi(null, [{ ad: 'StockNo=(boş)', satir: 0, alanlar: [], cozulen: 0 }, { ad: 'Parametresiz', hata: 'ORN hata' }]);
    assert.equal(bos.sonuc, 'hata');
    assert.match(bos.ileti, /^Servisteki parametreler: bilinmiyor\.\n.*\nParametresiz: okunamadı \(ORN hata\)\.\nStok kodu çözülemiyor/);
    assert.equal(stokListesiAdimi([], [{ ad: 'Parametresiz', satir: 2, alanlar: ['KOD'], cozulen: 0 }]).sonuc, 'hata', 'satır var ama kod alanı yok');
  });
});

describe('4531 D2: iş emri aynası kuralları', () => {
  test('satır kimlik ve numarasız okunmaz; adetler eksi olamaz, bayraklar yoksa false', () => {
    // 4584 md4: proje PROJECT_ID ile listeden; liste yoksa (okunamadı) bilinmiyor, projesiz satır her zaman bilinir.
    const projeler = projeListesiOku([{ ID: '7', CODE: ' ORN.P1 ', NAME: 'ORN' }, { ID: 'x', CODE: 'ORN.P2' }])!;
    // Test d3 2: 50 karakterden uzun kod (göç CHECK 1-50) listeye girmez; ayna yazımı düşmez.
    const uzun = projeListesiOku([{ ID: '8', CODE: 'O'.repeat(51) }, { ID: '9', CODE: 'O'.repeat(50) }])!;
    assert.equal(uzun.has(8), false);
    assert.equal(uzun.get(9), 'O'.repeat(50));
    assert.deepEqual([...projeler], [[7, 'ORN.P1']]);
    assert.equal(projeListesiOku([{ NO: '1' }]), null);
    const pr = (h: Record<string, string>, l: ReadonlyMap<number, string> | null) => { const x = aynaSatiriOku({ ID: '1', WORKORDER_NO: 'ORN-W1', ...h }, new Map(), l); return [x?.proje, x?.projeBilinmiyor]; };
    assert.deepEqual(pr({ PROJECT_ID: '7', PROJECT_INFORMATION: 'ORN.X - ORN' }, projeler), ['ORN.P1', false]);
    assert.deepEqual(pr({ PROJECT_ID: '8' }, projeler), [null, false]);
    assert.deepEqual(pr({ PROJECT_ID: '7' }, null), [null, true]);
    assert.deepEqual(pr({ PROJECT_ID: '0', PROJECT_INFORMATION: 'ORN.X' }, null), [null, false]);
    assert.deepEqual(grupProjeKodu([{ proje: ' orn.p1' }, { proje: null }, { proje: 'ORN.P2', silindi: true }]), { kod: 'orn.p1', farkli: false });
    assert.deepEqual(grupProjeKodu([{ proje: 'ORN.P1' }, { proje: 'orn.p2' }]), { kod: null, farkli: true });
    assert.deepEqual(grupProjeKodu([{ proje: 'ORN.P1' }, { proje: 'orn.p1 ' }]), { kod: 'ORN.P1', farkli: false });
    // Risk d3 notu 1: CORE kod kuralıyla aynı (İ -> I); orn.pi ile ORN.PI tek projedir.
    assert.deepEqual(grupProjeKodu([{ proje: 'orn.pi' }, { proje: 'ORN.PI' }]), { kod: 'orn.pi', farkli: false });
    assert.equal(aynaSatiriOku({ WORKORDER_NO: 'ORN-1' }, new Map()), null);
    assert.equal(aynaSatiriOku({ ID: '3', WORKORDER_NO: '  ' }, new Map()), null);
    const s = aynaSatiriOku({ ID: '3', WORKORDER_NO: 'ORN-1 ', TOTAL_QUANTITY: '12,5', PRODUCED_QUANTITY: '-1', ISDONE: 'true' }, new Map());
    assert.equal(s?.smartesId, 3);
    assert.equal(s?.no, 'ORN-1');
    assert.equal(s?.adet, 12.5);
    assert.equal(s?.uretilen, null);
    assert.equal(s?.bitti, true);
    assert.equal(s?.pasif, false);
  });
  test('CORE adımı önce; alınmış satır alınmış kalır; bitti ya da pasif kapandi, değilse bekliyor', () => {
    const core = (no: string, erp: string | null) => (no === 'ORN-C' || erp === '7' ? 7 : null);
    const x = { no: 'ORN-E', erpId: null, pasif: false, bitti: false };
    assert.deepEqual(aynaDurumu({ ...x, no: 'ORN-C' }, 'bekliyor', core), { durum: 'core', isEmriId: 7 });
    assert.deepEqual(aynaDurumu({ ...x, erpId: '7' }, null, core), { durum: 'core', isEmriId: 7 });
    assert.deepEqual(aynaDurumu(x, 'alindi', core), { durum: 'alindi', isEmriId: null });
    assert.deepEqual(aynaDurumu({ ...x, bitti: true }, null, core), { durum: 'kapandi', isEmriId: null });
    assert.deepEqual(aynaDurumu(x, 'kapandi', core), { durum: 'bekliyor', isEmriId: null });
  });
  test('sıradaki iş: süren tam okuma imleçten geriye; gün dolunca tam; 5 dakikada pencere; arada erken', () => {
    const simdi = new Date('2026-12-16T12:00:00Z');
    const bos = { tamImlec: null, tamBaslangic: null, bosSayfa: 0, sonTam: null, sonPencere: null, acilisAni: null };
    const ilk = aynaSiradakiIs(bos, simdi);
    assert.equal(ilk.tur, 'tam');
    assert.equal(ilk.tur === 'tam' && simdi.getTime() - ilk.bas.getTime(), AYNA_SAYFA_GUN * 86_400_000);
    const imlec = new Date('2025-01-01T00:00:00Z');
    const suren = aynaSiradakiIs({ ...bos, tamImlec: imlec, tamBaslangic: simdi }, simdi);
    assert.equal(suren.tur === 'tam' && suren.son.getTime(), imlec.getTime());
    const sonTam = new Date(simdi.getTime() - 60 * 60_000);
    assert.equal(aynaSiradakiIs({ ...bos, sonTam, sonPencere: new Date(simdi.getTime() - 4 * 60_000) }, simdi).tur, 'erken');
    assert.equal(aynaSiradakiIs({ ...bos, sonTam, sonPencere: new Date(simdi.getTime() - 5 * 60_000) }, simdi).tur, 'pencere');
    assert.equal(aynaSiradakiIs({ ...bos, sonTam: new Date(simdi.getTime() - 24 * 60 * 60_000), sonPencere: simdi }, simdi).tur, 'tam');
  });
});

test('4531: gönderim zamanı: ilk tik, olaydan sonra bekleme payı dolunca ya da 5 dk yedekte', () => {
  const t0 = 1_000_000;
  assert.equal(gonderimZamaniMi(t0, null, null), true);
  assert.equal(gonderimZamaniMi(t0 + 60_000, t0, null), false);
  assert.equal(gonderimZamaniMi(t0 + 60_000, t0, t0 + 56_000), false, 'olaydan 4 sn sonra');
  assert.equal(gonderimZamaniMi(t0 + 60_000, t0, t0 + 55_000), true, 'olaydan 5 sn sonra');
  assert.equal(gonderimZamaniMi(t0 + IS_ARALIKLARI_MS.gonderim, t0, null), true);
  assert.equal(gonderimZamaniMi(t0 + IS_ARALIKLARI_MS.gonderim - 1, t0, null), false);
});

describe('4531 D3: aynadan CORE emri eşleştirmesi', () => {
  const satir = (smartesId: number, operasyon: string | null, ek: Partial<AlimSatiri> = {}): AlimSatiri => ({
    smartesId, no: 'ORN-W', takipNo: 'ORN-T', stok: 'ORN-SK', operasyon, adet: 10, termin: null, pasif: false, bitti: false,
    silindi: false, durum: 'bekliyor', ham: {}, ...ek,
  });
  const ortam = (ek: Partial<AlimOrtami> = {}): AlimOrtami => ({
    kart: (stok) => (stok.trim().toUpperCase() === 'ORN-SK' ? { malzemeId: 7, stokKodu: 'ORN-7', ad: 'ORN halka' } : null),
    tip: (onek) => ({ TRX: 1, FRZ: 2 })[onek] ?? null,
    rota: () => [{ opNo: 10, operasyonTipiId: 1, sira: 1 }, { opNo: 20, operasyonTipiId: 2, sira: 2 }, { opNo: 30, operasyonTipiId: 1, sira: 3 }],
    coreAcikEmri: () => [], kisiVar: true, ...ek,
  });
  const eksikleri = (k: ReturnType<typeof alimKarari>) => (k.tur === 'bekle' ? Object.fromEntries(k.eksikler) : k.tur);
  // Tek torna adımlı rota: tek satırlı grup rotanın tamamını taşır (4584 parça iş emri kuralına düşmez).
  const tekAdim = (ek: Partial<AlimOrtami> = {}): AlimOrtami => ortam({ rota: () => [{ opNo: 10, operasyonTipiId: 1, sira: 1 }], ...ek });

  test('operasyon kodu önek ve numaradır; ilk sözcük okunur, öneksiz ya da numarasız kod çözülmez', () => {
    assert.deepEqual(operasyonKoduCoz('trx20 - Tornalama'), { onek: 'TRX', no: 20 });
    assert.deepEqual(operasyonKoduCoz('OP2-10'), { onek: 'OP2-', no: 10 });
    for (const k of ['20', 'TRX', '', null, '  ']) assert.equal(operasyonKoduCoz(k), null, String(k));
    assert.equal(alimGrubu({ no: ' ORN-W1 ' }), 'ORN-W1');
  });

  test('önekten tip: SmartES eşlemesi önce, eşlemesiz tipte tip kodu; iki tip çıkarsa null', () => {
    const tipler = [{ id: 1, kod: 'TRN', smartesOnek: 'TRX' }, { id: 2, kod: 'FRZ', smartesOnek: null }, { id: 3, kod: 'TRX', smartesOnek: null }];
    assert.equal(onektenTip('TRX', tipler), 1);
    assert.equal(onektenTip('FRZ', tipler), 2);
    assert.equal(onektenTip('TRN', tipler), null);
    assert.equal(onektenTip('X', [...tipler, { id: 4, kod: 'Q', smartesOnek: 'X' }, { id: 5, kod: 'R', smartesOnek: 'x' }]), null);
  });

  test('tam grup açılır: n\'inci aynı tip satır rotadaki n\'inci adıma, adet en büyük, teslim en erken termin', () => {
    const k = alimKarari([
      satir(3, 'TRX20', { adet: 12, termin: new Date('2026-12-21T10:00:00Z') }), satir(1, 'TRX10', { bitti: true, durum: 'kapandi' }),
      satir(2, 'FRZ10', { termin: new Date('2026-12-20T10:00:00Z') }), satir(4, 'FRZ20', { silindi: true }), satir(5, 'TRX30', { pasif: true, durum: 'kapandi' }),
    ], ortam());
    assert.deepEqual(k, { tur: 'ac', malzemeId: 7, adet: 12, teslim: '2026-12-20', smartesNo: 'ORN-W', adimlar: [{ smartesId: 1, opNo: 10 }, { smartesId: 2, opNo: 20 }, { smartesId: 3, opNo: 30 }] });
  });

  test('karar e: açık satırı olmayan, CORE\'un gönderdiği ya da alınmış grup yeni emir açmaz', () => {
    assert.equal(alimKarari([satir(1, 'TRX10', { bitti: true, durum: 'kapandi' })], ortam()).tur, 'kapali');
    assert.equal(alimKarari([satir(1, 'TRX10', { silindi: true })], ortam()).tur, 'kapali');
    assert.deepEqual(eksikleri(alimKarari([satir(1, 'TRX10', { durum: 'core' }), satir(2, 'FRZ10')], ortam())), { 2: ['core-grubu'] });
    assert.deepEqual(eksikleri(alimKarari([satir(1, 'TRX10', { durum: 'alindi' }), satir(2, 'FRZ10')], ortam())), { 2: ['emir-acik'] });
  });

  test('eksikler satır başına; kart farklı, rota yok, CORE açık emri, adet ve kişi bütün gruba', () => {
    assert.deepEqual(eksikleri(alimKarari([satir(1, 'TRX10', { stok: null }), satir(2, 'ZZ10'), satir(3, 'X')], ortam())), {
      1: ['stok-yok', 'parca-is-emri'], 2: ['operasyon-tipi', 'parca-is-emri'], 3: ['operasyon-kodu', 'parca-is-emri'],
    });
    const iki = ortam({ kart: (s) => ({ malzemeId: s === 'A' ? 7 : 8, stokKodu: s, ad: null }) });
    assert.deepEqual(eksikleri(alimKarari([satir(1, 'TRX10', { stok: 'A' }), satir(2, 'FRZ10', { stok: 'B' })], iki)), { 1: ['kart-farkli'], 2: ['kart-farkli'] });
    assert.deepEqual(eksikleri(alimKarari([satir(1, 'TRX10')], ortam({ rota: () => null }))), { 1: ['rota-yok'] });
    assert.deepEqual(eksikleri(alimKarari([satir(1, 'TRX10')], tekAdim({ coreAcikEmri: () => ['ORN-UE-1'] }))), { 1: ["core-acik-emir: ORN-UE-1 (SmartES'e gitmedi)"] });
    // 4598: ayrı iş işareti yalnız bu eksiği geçirir; çok emirde ilk üçü ve kalan sayısı.
    assert.equal(alimKarari([satir(1, 'TRX10')], tekAdim({ coreAcikEmri: () => ['ORN-UE-1'], ayriIs: true })).tur, 'ac');
    assert.equal(acikEmirlerMetni(['A', 'B', 'C', 'D', 'E']), "A, B, C ve 2 emir daha (SmartES'e gitmedi)");
    assert.deepEqual(eksikleri(alimKarari([satir(1, 'TRX10', { adet: 0 })], tekAdim())), { 1: ['adet'] });
    assert.deepEqual(eksikleri(alimKarari([satir(1, 'TRX10')], tekAdim({ kisiVar: false }))), { 1: ['kisi'] });
  });

  test('Risk D1 notu 2: kod kartın kendi CORE koduysa SmartES stok adı kart adıyla karşılaştırılır; ad yoksa ya da elle kodda bakılmaz', () => {
    const kendi = tekAdim({ kart: () => ({ malzemeId: 7, stokKodu: 'ORN-SK', ad: 'ORN halka' }) });
    assert.deepEqual(eksikleri(alimKarari([satir(1, 'TRX10', { ham: { STOCK_NAME: 'ORN mil' } })], kendi)), { 1: ['kart-ad'] });
    assert.equal(alimKarari([satir(1, 'TRX10', { ham: { STOCK_NAME: ' orn  HALKA ' } })], kendi).tur, 'ac');
    assert.equal(alimKarari([satir(1, 'TRX10')], kendi).tur, 'ac');
    assert.equal(alimKarari([satir(1, 'TRX10', { ham: { STOCK_NAME: 'ORN mil' } })], tekAdim()).tur, 'ac');
    // 4584: ad STOCK_INFORMATION'dan (kod önekiyle) de okunur.
    assert.deepEqual(eksikleri(alimKarari([satir(1, 'TRX10', { ham: { STOCK_INFORMATION: 'ORN-SK - ORN mil' } })], kendi)), { 1: ['kart-ad'] });
  });

  test('4556: elle bağ kuralla bağlanamayan satırı seçilen adıma bağlar; fason/kontrol adımı, rotada olmayan, ikili ve ters sıralı bağ reddedilir, tip farkı uyarı', () => {
    const rota = [{ opNo: 10, operasyonTipiId: 1, sira: 1 }, { opNo: 20, operasyonTipiId: 2, sira: 2 }, { opNo: 30, operasyonTipiId: 1, sira: 3 },
      { opNo: 40, operasyonTipiId: 1, sira: 4, sayimsiz: true }];
    const grup = [satir(1, 'TRX10'), satir(2, 'TRX20'), satir(3, 'TRX30')];
    const o = ortam({ rota: () => rota });
    // Kuralla: TRX30 üçüncü torna adımı bulamaz; torna adımları kapsanmış, satırsız freze tipi kapsam dışı (4607 a: tip bazlı).
    assert.deepEqual(eksikleri(alimKarari(grup, o)), { 1: [], 2: [], 3: ['rota-adimi'] });
    // TRX20 freze adımına elle: TRX30 kalan tornaya düşer, emir açılır.
    const k = alimKarari(grup, ortam({ rota: () => rota, elle: new Map([[2, 20]]) }));
    assert.equal(k.tur, 'ac');
    const baglar = k.tur === 'ac' ? k.adimlar : [];
    assert.deepEqual([...baglar].sort((a, b) => a.smartesId - b.smartesId), [{ smartesId: 1, opNo: 10 }, { smartesId: 2, opNo: 20 }, { smartesId: 3, opNo: 30 }]);
    const d = elleBagDenetimi(grup, [{ smartesId: 2, opNo: 20 }], rota, baglar, o.tip);
    assert.ok('uyarilar' in d && d.uyarilar.length === 1, 'tip farkı uyarıyla geçer');
    const hata = (elle: { smartesId: number; opNo: number }[], b: { smartesId: number; opNo: number }[] = elle) => {
      const r = elleBagDenetimi(grup, elle, rota, b, o.tip);
      return 'hata' in r ? r.hata : null;
    };
    assert.match(hata([{ smartesId: 9, opNo: 10 }]) ?? '', /bekleyen satırı değil/);
    assert.match(hata([{ smartesId: 3, opNo: 99 }]) ?? '', /rotasında yok/);
    assert.match(hata([{ smartesId: 3, opNo: 40 }]) ?? '', /fason ya da dış kontrol/);
    assert.match(hata([{ smartesId: 2, opNo: 20 }, { smartesId: 3, opNo: 20 }]) ?? '', /birden çok SmartES satırı/);
    assert.match(hata([{ smartesId: 3, opNo: 10 }, { smartesId: 3, opNo: 30 }]) ?? '', /birden çok adım/);
    assert.match(hata([{ smartesId: 3, opNo: 20 }], [{ smartesId: 1, opNo: 10 }, { smartesId: 2, opNo: 30 }, { smartesId: 3, opNo: 20 }]) ?? '', /ilerlemiyor/);
    // Fason adımı elle seçilse kural da bağlamaz.
    const fason = alimKarari(grup, ortam({ rota: () => rota, elle: new Map([[3, 40]]) }));
    assert.deepEqual(fason.tur === 'bekle' ? fason.eksikler.get(3) : fason.tur, ['rota-adimi']);
  });

  test('4584: elle seçilen kart stoksuz ya da kartsız satırı o karta bağlar; kart adı ve farklı stok denetlenmez', () => {
    const elleKart = { malzemeId: 9, stokKodu: 'ORN-9', ad: 'ORN aparat' };
    const tek = ortam({ rota: () => [{ opNo: 10, operasyonTipiId: 1, sira: 1 }], elleKart });
    const k = alimKarari([satir(1, 'TRX10', { stok: null }), satir(2, 'TRX10', { stok: 'ORN-YOK' })].slice(0, 1), tek);
    assert.deepEqual(k.tur === 'ac' ? [k.malzemeId, k.adimlar] : k, [9, [{ smartesId: 1, opNo: 10 }]]);
    assert.equal(alimKarari([satir(1, 'TRX10', { stok: 'ORN-YOK' })], tek).tur, 'ac');
  });

  test('4584: rotanın bir kısmını taşıyan iş emri kendiliğinden açılmaz (parca-is-emri); elle bağla açılır; fason adımı sayılmaz', () => {
    const rota = [{ opNo: 10, operasyonTipiId: 1, sira: 1 }, { opNo: 20, operasyonTipiId: 1, sira: 2 }, { opNo: 30, operasyonTipiId: 2, sira: 3 },
      { opNo: 40, operasyonTipiId: 2, sira: 4, sayimsiz: true }];
    // Yalnız TRX20: kural onu ilk torna adımına (10) bağlardı.
    assert.deepEqual(eksikleri(alimKarari([satir(1, 'TRX20')], ortam({ rota: () => rota }))), { 1: ['parca-is-emri'] });
    const elle = alimKarari([satir(1, 'TRX20')], ortam({ rota: () => rota, elle: new Map([[1, 20]]) }));
    assert.deepEqual(elle.tur === 'ac' ? elle.adimlar : elle.tur, [{ smartesId: 1, opNo: 20 }]);
    // Tek iş emrindeki TRX10, TRX20, FRZ10 bütün sayılan adımları taşır: açılır (fason 40 beklenmez).
    const tam = alimKarari([satir(1, 'TRX10'), satir(2, 'TRX20'), satir(3, 'FRZ10')], ortam({ rota: () => rota }));
    assert.equal(tam.tur, 'ac');
  });

  // 4607 a (belge kabulü): kapsam tip bazlı. Grupta satırı olan tipin sayılan her adımı kapsanmalı; satırı olmayan tip (tesviye, muayene,
  // sevk) kapsam dışıdır, emirde CORE adımı olarak açılır.
  test('4607: 4 torna + 2 freze satırı, rotada ayrıca CNC dışı adımlar: emir açılır; yalnız TRX20 gelen iş parca-is-emri kalır', () => {
    const rota = [[10, 1], [20, 1], [30, 3], [40, 1], [50, 1], [60, 2], [70, 2], [80, 4], [90, 5]]
      .map(([opNo, operasyonTipiId], i) => ({ opNo: opNo!, operasyonTipiId: operasyonTipiId!, sira: i + 1, ...(opNo === 90 ? { sayimsiz: true } : {}) }));
    const grup = [satir(1, 'TRX10'), satir(2, 'TRX20'), satir(3, 'TRX30'), satir(4, 'TRX40'), satir(5, 'FRZ10'), satir(6, 'FRZ20')];
    const k = alimKarari(grup, ortam({ rota: () => rota }));
    assert.equal(k.tur, 'ac', JSON.stringify(k.tur === 'bekle' ? Object.fromEntries(k.eksikler) : k));
    assert.deepEqual(k.tur === 'ac' ? [...k.adimlar].sort((a, b) => a.smartesId - b.smartesId).map((a) => a.opNo) : [], [10, 20, 40, 50, 60, 70]);
    // Grupta freze satırı yokken freze tipi kapsam dışı: torna satırları bütün tornaları taşıyorsa açılır.
    assert.equal(alimKarari(grup.slice(0, 4), ortam({ rota: () => rota })).tur, 'ac');
    // Bir torna adımı eksikse (yalnız 3 torna satırı) tip kapsanmamıştır.
    assert.deepEqual(eksikleri(alimKarari(grup.slice(0, 3), ortam({ rota: () => rota }))), { 1: ['parca-is-emri'], 2: ['parca-is-emri'], 3: ['parca-is-emri'] });
    const ikiTorna = [{ opNo: 10, operasyonTipiId: 1, sira: 1 }, { opNo: 20, operasyonTipiId: 1, sira: 2 }];
    assert.deepEqual(eksikleri(alimKarari([satir(1, 'TRX20')], ortam({ rota: () => ikiTorna }))), { 1: ['parca-is-emri'] });
  });
});

describe('4549 D5 makineKoduAlani', () => {
  test('ana makine başta, adaylar sırayla virgülle; boş, eşlemesiz ve tekrar eden atlanır', () => {
    assert.equal(makineKoduAlani('CNC1', ['CNC2', undefined, null, ' ', 'CNC1', ' CNC3 ']), 'CNC1,CNC2,CNC3');
    assert.equal(makineKoduAlani(null, ['CNC2']), 'CNC2');
    assert.equal(makineKoduAlani('CNC1', []), 'CNC1');
    assert.equal(makineKoduAlani(null, [undefined]), null);
  });

  test('4597: eksik kümesi ilk eksikten; yok sayılan yalnız kendi kümesinde; eksik kodu süzgeci yok sayılanı almaz; bilinmeyen süzgeç null', () => {
    assert.equal(eksikKumesi([], false), 'sirada');
    assert.equal(eksikKumesi(['kart-yok', 'rota-adimi'], false), 'kart');
    assert.equal(eksikKumesi(['parca-is-emri'], false), 'rota');
    assert.equal(eksikKumesi(['emir-acik'], false), 'core');
    assert.equal(eksikKumesi(['acilamadi: ORN neden'], false), 'diger');
    assert.equal(eksikKumesi(['kart-yok'], true), 'yok-say');
    const hepsi = eksikSuzgeci('')!;
    assert.deepEqual([hepsi([], false), hepsi(['kart-yok'], false), hepsi([], true)], [true, true, false]);
    const kod = eksikSuzgeci('rota-adimi')!;
    assert.deepEqual([kod(['kart-yok', 'rota-adimi'], false), kod(['rota-adimi'], true), kod(['rota-yok'], false)], [true, false, false]);
    assert.equal(eksikSuzgeci('yok-say')!(['kart-yok'], true), true);
    assert.equal(eksikSuzgeci('uydurma'), null);
  });

  test('4597: arama büyük-küçük harf ve i/ı/I/İ farkı gözetmez, boşluğu teke indirir; boş arama hepsini alır; null alan atlanır', () => {
    assert.equal(aramadaVar('mil', [null, 'ORN MİL 12']), true);
    assert.equal(aramadaVar('MIL', ['orn mıl']), true);
    assert.equal(aramadaVar('orn  mil', ['ORN MIL']), true);
    assert.equal(aramadaVar('ORN-X', [null, undefined, 'ORN-Y']), false);
    assert.equal(aramadaVar('  ', [null]), true);
  });
});

describe('4676: SmartES kullanıcısı ve kaydın kişisi', () => {
  const satir = (g: Record<string, string>) => isEmriDurumuOku({ WORKORDER_STATUS_ID: '1', ...g })!.kullanici;

  test('kullanıcı tamamlayan, yoksa açandır; 0 ve boş numara yoktur; ad seçilen kullanıcınındır', () => {
    assert.deepEqual(satir({ LOG_USER: '12', LOG_USER_NAME: 'ORN Bir' }), { id: 12, ad: 'ORN Bir' });
    assert.deepEqual(satir({ LOG_USER: '12', LOG_USER_NAME: 'ORN Bir', LOG_COMPLETED_USER: '13', LOG_COMPLETED_USER_NAME: 'ORN İki' }), { id: 13, ad: 'ORN İki' });
    assert.deepEqual(satir({ LOG_USER: '12', LOG_USER_NAME: 'ORN Bir', LOG_COMPLETED_USER: '13' }), { id: 13, ad: null }, 'açanın adı tamamlayana yazılmaz');
    for (const bos of ['', '0']) assert.deepEqual(satir({ LOG_USER: '12', LOG_USER_NAME: 'ORN Bir', LOG_COMPLETED_USER: bos }), { id: 12, ad: 'ORN Bir' }, bos);
    assert.deepEqual(satir({}), { id: null, ad: null });
    assert.equal(satir({ LOG_USER: '12', LOG_USER_NAME: 'x'.repeat(300) }).ad?.length, 200);
  });

  test('numara listedeki koda çevrilir; listede olmayan ya da iki koda çıkan numara çevrilmez, adı yine görünür', () => {
    const l = (smartesId: number, kod: string, varMi = true, ad: string | null = null) => ({ smartesId, kod, ad, var: varMi });
    const liste = [l(12, 'ORN-A', true, 'ORN Usta A'), l(13, 'ORN-ESKI', false), l(13, 'ORN-YENI'), l(14, 'ORN-B'), l(14, 'ORN-C'), l(15, 'ORN-D', false)];
    assert.deepEqual(kullaniciCoz({ id: 12, ad: null }, liste), { kod: 'ORN-A', ad: 'ORN Usta A' });
    assert.deepEqual(kullaniciCoz({ id: 12, ad: 'ORN Satır' }, liste), { kod: 'ORN-A', ad: 'ORN Satır' });
    assert.equal(kullaniciCoz({ id: 13, ad: null }, liste).kod, 'ORN-YENI', 'listede duran satır geçerlidir');
    assert.deepEqual(kullaniciCoz({ id: 14, ad: null }, liste), { kod: null, ad: 'Kullanıcı no 14' });
    assert.equal(kullaniciCoz({ id: 15, ad: null }, liste).kod, 'ORN-D', 'listeden çıkmış kullanıcının eski kaydı');
    assert.deepEqual(kullaniciCoz({ id: 99, ad: 'ORN Satır' }, liste), { kod: null, ad: 'ORN Satır' });
    assert.deepEqual(kullaniciCoz({ id: null, ad: null }, liste), { kod: null, ad: null });
  });

  test('kişi: eşli etkin kişi, yoksa ayardaki etkin kişi, o da yoksa bekler; hareket ayar boşken eşli pasif kişiyle yazılır', () => {
    const etkin = new Set([1, 2]);
    assert.deepEqual(yazimKisisi(1, etkin, 2), { kisiId: 1, yedek: false });
    for (const eslenen of [null, 9]) assert.deepEqual(yazimKisisi(eslenen, etkin, 2), { kisiId: 2, yedek: true });
    for (const yedek of [null, 8]) assert.equal(yazimKisisi(9, etkin, yedek), null, 'ayar boş ya da ayardaki kişi pasif');
    assert.deepEqual(yazimKisisi(9, etkin, null, true), { kisiId: 9, yedek: false });
    assert.deepEqual(yazimKisisi(9, etkin, 2, true), { kisiId: 2, yedek: true });
    assert.equal(yazimKisisi(null, etkin, null, true), null);
  });

  test('yedek kişi notu ve beklemiş sayım sınırı', () => {
    assert.equal(smartesYedekKisiNotu('ORN Usta'), 'SmartES kullanıcısı: ORN Usta (kişi bulunamadı)');
    assert.equal(smartesYedekKisiNotu(null), 'SmartES kullanıcısı yok');
    const t = new Date('2026-12-01T08:00:00Z');
    assert.deepEqual([60_000, 60_001].map((ms) => beklemisSayimMi(t, new Date(t.getTime() + ms))), [false, true]);
  });
});

describe('4894 sayım sınırı ve süren iş', () => {
  const an = (saat: number) => new Date(Date.UTC(2026, 10, 2, saat));
  const sinir = (ek: Partial<Parameters<typeof sayimSiniri>[0]> = {}) =>
    sayimSiniri({ aktarim: an(5), izli: false, smartesEmri: null, makineBelirsiz: false, etkin: { kaynak: 'smartes', gecerlilik: an(1) }, ...ek })?.getTime() ?? null;

  test('sınır açılış, senkron ve kaynak geçişinin geç olanıdır; izli satırda açılış, tabanı açılışta donmuş adımda aktarım sınır değildir', () => {
    const emir = (senkron: Date | null, tabanAcilista = false) => ({ smartesEmri: { senkron, tabanAcilista, yonetim: null } });
    assert.deepEqual([sinir(), sinir({ izli: true }), sinir({ etkin: { kaynak: 'ikisi', gecerlilik: an(7) }, izli: true }), sinir({ etkin: { kaynak: 'smartes', gecerlilik: null } })],
      [an(5), an(1), an(7), an(5)].map((x) => x.getTime()));
    assert.deepEqual([sinir(emir(an(3))), sinir(emir(an(6))), sinir(emir(an(3), true)), sinir({ ...emir(an(3)), izli: true })], [an(5), an(6), an(3), an(3)].map((x) => x.getTime()));
    assert.deepEqual([sinir(emir(null)), sinir(emir(null, true)), sinir({ makineBelirsiz: true }), sinir({ etkin: { kaynak: 'terminal', gecerlilik: an(1) } })], [null, null, null, null]);
  });

  test('4850: devralınan emirde sınır devralma anıdır, Durdur\'da hiçbir satır girmez; izli satır da sınırı aşamaz', () => {
    const emir = (sayim: 'al' | 'durdur', devirAni: Date | null) => ({ smartesEmri: { senkron: an(3), tabanAcilista: true, yonetim: { devralindi: true, sayim, sinir: devirAni, esitlemeAni: null, sahip: null, durakladi: false } } });
    assert.deepEqual([sinir(emir('al', an(8))), sinir({ ...emir('al', an(8)), izli: true }), sinir(emir('al', null)), sinir(emir('durdur', null))], [an(8).getTime(), an(8).getTime(), an(3).getTime(), null]);
  });

  test('biten satır adedi ya da reddi varsa listededir; ikisi de sıfırsa değildir, bilinmeyen sıfır sayılmaz', () => {
    const suren = (saglam: number | null, red: number | null) => surenIsMi({ baslangic: an(4), bitti: true, bitis: an(6), sonOkuma: an(6), saglam, red }, an(5), an(8));
    assert.deepEqual([suren(3, 0), suren(0, 2), suren(null, null), suren(0, 0), suren(0, null)], [true, true, true, false, false]);
  });
});
