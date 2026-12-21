import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SmartesHazirlikCevabi, SmartesKontrolCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { smartesIstemcisiKur } from './istemci.ts';
import type { SmartesIstemcisi } from './istemci.ts';
import {
  CEVAP_DENETIMLERI, cevapAlanAdimi, cevapAlanlari, eksikMetotlar, GEREKLI_METOTLAR, IS_EMRI_METODU, IS_EMRI_PROJE_METODU, ISTEGE_BAGLI_METOTLAR, kapanisDenetimi, kodParametreleri, ozettekiAdet,
  parametreAdimi, parametreFarklari, smartesAkisDurumu, yasakMetotMu,
} from './kurallar.ts';
import type { CevapDenetimi } from './kurallar.ts';
import type { TabloSatiri } from './soap.ts';
import { sahteSmartesAc, SERVIS_OKUMA_ADLARI, wsdlMetni } from './sahte-smartes.ts';
import type { SahteSmartes } from './sahte-smartes.ts';
import { hazirlik, kontrol } from './servis.ts';
import { wsdlMetotlari, wsdlOku } from './soap.ts';

const PAROLA = 'dogru-parola-1';
// Veritabanına dokunmayan kontrol yolları için: sorgu boş döner.
const bosDb: Db = { sorgu: async () => [], tek: async () => null };
// Denetimin beklediği her alanın ilk aday adıyla dolu örnek satır (ORN- değerler).
const ornekSatir = (d: CevapDenetimi, ek: TabloSatiri = {}): TabloSatiri =>
  ({ ...Object.fromEntries(Object.values(d.alanlar).flatMap((a) => (a[0] === undefined ? [] : [[a[0], '1']]))), ...ek });
const denetim = (metot: string): CevapDenetimi => {
  const d = CEVAP_DENETIMLERI.find((x) => x.metot === metot);
  if (d === undefined) throw new Error(metot);
  return d;
};
// Bütün okuma metotları sütunları tam satırla cevap verir; durum listesi iki satır.
const okumaCevaplari = (s: SahteSmartes): void => {
  for (const d of CEVAP_DENETIMLERI) {
    s.isleyiciler.set(d.metot, () => ({ tur: 'tablo', satirlar: d.metot === 'WorkOrdersStatusList' ? [ornekSatir(d), ornekSatir(d)] : [ornekSatir(d)] }));
  }
};
const anindaBekle = async (): Promise<void> => {};
const kur = (s: SahteSmartes): SmartesIstemcisi =>
  smartesIstemcisiKur({ adres: s.adres, adAlani: 'http://tempuri.org/' }, { bekle: anindaBekle, istekSuresiMs: 3000, listeSuresiMs: 3000 });

describe('SME-H1 akış durumu', () => {
  test('kod bağlı, adres tanımlı ve anahtar açıksa hazır; değilse nedeni', () => {
    assert.equal(smartesAkisDurumu({ kaynak: 'bagli' }, { ortamVar: true, acik: true }), 'hazir');
    assert.equal(smartesAkisDurumu({ kaynak: 'bagli' }, { ortamVar: true, acik: false }), 'kapali');
    assert.equal(smartesAkisDurumu({ kaynak: 'bagli' }, { ortamVar: false, acik: true }), 'ayar-eksik');
    assert.equal(smartesAkisDurumu({ kaynak: 'baglanmadi' }, { ortamVar: true, acik: true }), 'baglanmadi');
    assert.equal(smartesAkisDurumu({ kaynak: 'kodda-yok' }, { ortamVar: true, acik: true }), 'kodda-yok');
  });
  test('WSDL metot adları portType altından okunur; eksik metot listelenir', () => {
    const metin = '<?xml version="1.0"?><wsdl:definitions xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/"><wsdl:types/>'
      + '<wsdl:portType name="A"><wsdl:operation name="DownTimeList"/><wsdl:operation name="AlarmsList"/></wsdl:portType>'
      + '<wsdl:portType name="B"><wsdl:operation name="AlarmsList"/></wsdl:portType></wsdl:definitions>';
    assert.deepEqual(wsdlMetotlari(metin), ['AlarmsList', 'DownTimeList']);
    assert.deepEqual(eksikMetotlar([...GEREKLI_METOTLAR]), []);
    assert.deepEqual(eksikMetotlar(['DownTimeStatusListWithoutWorkOrder']), GEREKLI_METOTLAR.filter((m) => m !== 'DownTimeStatusListWithoutWorkOrder'));
    // Alarm makine başına okunur: makine listesi gerekli metottur; tanım listeleri (DownTimeList, RejectsList) okunmaz.
    assert.ok(GEREKLI_METOTLAR.includes('ActiveMachinesList'));
    assert.equal(GEREKLI_METOTLAR.some((m) => m === 'DownTimeList' || m === 'RejectsList'), false);
    assert.throws(() => wsdlMetotlari('<html><body>giris</body></html>'), /WSDL değil/);
  });
});

describe('3368 parametre adları WSDL ile karşılaştırılır', () => {
  const sema = (p: Record<string, readonly string[]>) => wsdlOku(wsdlMetni(Object.keys(p), p)).parametreler;
  const kod = (): Record<string, string[]> => Object.fromEntries(kodParametreleri());

  test('WSDL şemasından metot başına parametre adı ve zorunluluk okunur; şeması olmayan ve metot olmayan öğe alınmaz', () => {
    const metin = '<wsdl:definitions xmlns:wsdl="w" xmlns:s="s"><wsdl:types><s:schema>'
      + '<s:element name="AlarmsList"><s:complexType><s:sequence><s:element minOccurs="1" maxOccurs="1" name="MachineID" type="s:int"/>'
      + '<s:element minOccurs="0" name="Not" type="s:string"/></s:sequence></s:complexType></s:element>'
      + '<s:element name="ActiveMachinesList"><s:complexType/></s:element>'
      + '<s:element name="AlarmsListResponse"><s:complexType><s:sequence><s:element name="AlarmsListResult"/></s:sequence></s:complexType></s:element>'
      + '</s:schema></wsdl:types><wsdl:portType name="A"><wsdl:operation name="AlarmsList"/><wsdl:operation name="ActiveMachinesList"/>'
      + '<wsdl:operation name="DownTimeList"/></wsdl:portType></wsdl:definitions>';
    const t = wsdlOku(metin);
    assert.deepEqual(t.metotlar, ['ActiveMachinesList', 'AlarmsList', 'DownTimeList']);
    assert.deepEqual([...t.parametreler.keys()].sort(), ['ActiveMachinesList', 'AlarmsList']);
    assert.deepEqual(t.parametreler.get('AlarmsList'), [{ ad: 'MachineID', zorunlu: true }, { ad: 'Not', zorunlu: false }]);
    assert.deepEqual(t.parametreler.get('ActiveMachinesList'), []);
  });

  test('4651: aşırı yüklü metodun adı input öğesinin name niteliğinden okunur; şeması o adla eşlenir, ana metot da kalır', () => {
    const metin = '<wsdl:definitions xmlns:wsdl="w" xmlns:s="s"><wsdl:types><s:schema>'
      + '<s:element name="WorkOrdersCreateUpdate"><s:complexType><s:sequence><s:element minOccurs="0" name="WorkOrdersNo" type="s:string"/></s:sequence></s:complexType></s:element>'
      + '<s:element name="WorkOrdersCreateUpdateWithExtraDescriptionAndProjectCode"><s:complexType><s:sequence>'
      + '<s:element minOccurs="0" name="WorkOrdersNo" type="s:string"/><s:element minOccurs="0" name="ProjectCode" type="s:string"/></s:sequence></s:complexType></s:element>'
      + '</s:schema></wsdl:types><wsdl:portType name="A">'
      + '<wsdl:operation name="WorkOrdersCreateUpdate"><wsdl:input message="tns:WorkOrdersCreateUpdateSoapIn"/><wsdl:output message="tns:WorkOrdersCreateUpdateSoapOut"/></wsdl:operation>'
      + '<wsdl:operation name="WorkOrdersCreateUpdate"><wsdl:input name="WorkOrdersCreateUpdateWithExtraDescriptionAndProjectCode" message="tns:X"/>'
      + '<wsdl:output name="WorkOrdersCreateUpdateWithExtraDescriptionAndProjectCode" message="tns:Y"/></wsdl:operation>'
      + '</wsdl:portType></wsdl:definitions>';
    const t = wsdlOku(metin);
    assert.deepEqual(t.metotlar, ['WorkOrdersCreateUpdate', IS_EMRI_PROJE_METODU]);
    assert.deepEqual(t.parametreler.get(IS_EMRI_PROJE_METODU)?.map((p) => p.ad), ['WorkOrdersNo', 'ProjectCode']);
    // Sahte servisin WSDL'i aynı biçimdedir: proje metodu ana metodun operation adıyla gelir.
    assert.match(wsdlMetni([IS_EMRI_METODU, IS_EMRI_PROJE_METODU]), /<wsdl:operation name="WorkOrdersCreateUpdate"><wsdl:input name="WorkOrdersCreateUpdateWithExtraDescriptionAndProjectCode"/);
    assert.deepEqual(wsdlOku(wsdlMetni([IS_EMRI_METODU, IS_EMRI_PROJE_METODU])).metotlar, [IS_EMRI_METODU, IS_EMRI_PROJE_METODU]);
  });

  test('kodun çağırdığı bütün gerekli ve isteğe bağlı metotlar denetime girer', () => {
    const adlar = [...kodParametreleri().keys()];
    for (const m of [...GEREKLI_METOTLAR, ...ISTEGE_BAGLI_METOTLAR]) assert.ok(adlar.includes(m), m);
    assert.deepEqual(kodParametreleri().get('ActiveMachinesList'), []);
    // 4529: servisin adları; belgenin yazımı (WorkOrderNo, Multipler, QuantityUpdate) gönderilmez.
    assert.ok(kodParametreleri().get('WorkOrdersCreateUpdate')?.includes('WorkOrdersNo'));
    assert.equal(kodParametreleri().get('WorkOrdersCreateUpdate')?.includes('QuantityUpdate'), false);
  });

  test('kabul: adlar aynıysa adım tamam ve metot sayısını yazar', () => {
    const r = parametreAdimi(sema(kod()));
    assert.equal(r.sonuc, 'tamam');
    assert.equal(r.ileti, `${kodParametreleri().size} metodun parametre adları servisle aynı.`);
  });

  test('(ret) serviste olmayan ad ve gönderilmeyen zorunlu ad fark; yalnız harfi farklı ad çalışırken çevrildiği için bilgi satırıdır (4566)', () => {
    const p = kod();
    p['WorkOrdersStatusList'] = (p['WorkOrdersStatusList'] ?? []).map((a) => (a === 'WorkorderStatusFilter' ? 'WorkOrderStatusFilter!' : a));
    p['WorkOrdersCreateUpdate'] = [...(p['WorkOrdersCreateUpdate'] ?? []).filter((a) => a !== 'Multiplier'), 'Multipler!', 'Serbest'];
    const r = parametreAdimi(sema(p));
    assert.equal(r.sonuc, 'hata');
    assert.deepEqual(r.ileti.split('\n'), [
      '1 metotta 2 fark var.',
      'WorkOrdersCreateUpdate: kodda Multiplier → serviste yok',
      'WorkOrdersCreateUpdate: servis Multipler bekliyor → kod göndermiyor',
      'Bilgi · WorkOrdersStatusList: kodda WorkorderStatusFilter, serviste WorkOrderStatusFilter; çalışırken çevriliyor',
    ], 'zorunlu olmayan fazla ad (Serbest) fark değildir; çevrilen zorunlu ad "bekliyor" diye yinelenmez');
  });

  test('isteğe bağlı akışın farkı adımı hata yapmaz, önekle ayrı satırda; gönderilmeyen alanı yalnız sayıyla özette; gerekli farkla özet ikisini de sayar', () => {
    const p = kod();
    p['AllMachineInformationList'] = ['ORNMakine!'];
    const yalniz = parametreAdimi(sema(p));
    assert.equal(yalniz.sonuc, 'tamam');
    assert.deepEqual(yalniz.ileti.split('\n'), [
      'Gerekli metotların parametre adları servisle aynı; isteğe bağlı akışlarda 1 fark; AllMachineInformationList: 1 isteğe bağlı alan gönderilmiyor.',
      'İsteğe bağlı · AllMachineInformationList: kodda MachineID → serviste yok',
    ]);
    p['AlarmsList'] = [...(SERVIS_OKUMA_ADLARI['AlarmsList'] ?? []), 'ORNSube!'];
    const ikisi = parametreAdimi(sema(p));
    assert.equal(ikisi.sonuc, 'hata');
    assert.equal(ikisi.ileti.split('\n')[0], '1 metotta 1 fark var; isteğe bağlı akışlarda 1 fark; AllMachineInformationList: 1 isteğe bağlı alan gönderilmiyor.');
    assert.equal(ikisi.ileti.split('\n')[1], 'AlarmsList: servis ORNSube bekliyor → kod göndermiyor', 'gerekli farklar önce');
  });

  test('4566 kabul: canlı WSDL örneğiyle (duruş, alarm, OEE, çevrim adları; StockCreateUpdate 8 fazla alan) adım tamam, fark satırı yok', () => {
    const p: Record<string, readonly string[]> = { ...kod(), ...SERVIS_OKUMA_ADLARI };
    p['StockCreateUpdate'] = [...(p['StockCreateUpdate'] ?? []),
      ...['ID', 'IsPassive', 'MirrorPressure', 'SpotPressure', 'FootType', 'FootStopType', 'EstimatedSettingsTime', 'MinQuantity'].map((a) => `${a}!`)];
    const r = parametreAdimi(sema(p));
    assert.equal(r.sonuc, 'tamam');
    assert.deepEqual(r.ileti.split('\n'), [`${kodParametreleri().size} metodun parametre adları servisle aynı; StockCreateUpdate: 8 isteğe bağlı alan gönderilmiyor.`]);
    const k = parametreFarklari(sema(p));
    assert.deepEqual([k.farklar, k.bilgiler], [[], []]);
  });

  test('yalnız WSDL\'de şeması bulunan metot karşılaştırılır; hiç şema yoksa adım atlanır', () => {
    assert.equal(parametreFarklari(sema({ AlarmsList: ['MachineID', 'StartDatetime', 'EndDatetime'] })).karsilastirilan, 1);
    const r = parametreAdimi(new Map());
    assert.equal(r.sonuc, 'atlandi');
    assert.match(r.ileti, /parametre şeması bulunamadı/);
  });
});

describe('SME-H2 canlı kontrol yalnız okur', () => {
  test('kabul: WSDL tamam ve son bir saatin listesi okunur; yalnız WSDL ve okuma metotları çağrılır', async () => {
    const s = await sahteSmartesAc();
    try {
      okumaCevaplari(s);
      // İsteğe bağlı metot yokken kontrolün davranışı (aşağıda adım 4) sınanır.
      s.wsdlMetotlari = (s.wsdlMetotlari ?? []).filter((m) => m !== 'WorkordersList');
      s.stoklar.set('ORN-123876', { id: 12, aciklama: 'ORN mil' });
      const r = await kontrol(bosDb, kur(s), () => new Date('2026-10-15T10:00:00Z'));
      assert.equal(r.ulasildi, true);
      assert.deepEqual(r.adimlar.map((a) => a.sonuc), ['tamam', 'tamam', 'tamam', 'tamam', 'tamam', 'tamam']);
      assert.equal(r.adimlar[5]?.ad, 'Stok listesi (StocksList)');
      assert.equal(r.adimlar[5]?.ileti, 'Servisteki parametreler: StockNo.\nStockNo=(boş): 1 satır, 1 stok kodu çözüldü; ilk satırın alanları: ID, STOCK_NO, STOCK_DESCRIPTION.');
      assert.match(r.adimlar[3]?.ileti ?? '', /^6 metodun cevabında kodun okuduğu sütunların hepsi var\./);
      assert.equal(r.adimlar[4]?.ileti, 'Serviste WorkordersList yok; denetlenemedi.', 'isteğe bağlı metot yoksa kontrol sorun demez');
      assert.deepEqual(r.adimlar.map((a) => a.ad)[1], 'Parametre adları (WSDL)');
      assert.match(r.adimlar[1]?.ileti ?? '', /metodun parametre adları servisle aynı/);
      assert.match(r.adimlar[2]?.ileti ?? '', /2 satır okundu/);
      assert.equal(s.getIstekleri, 1);
      assert.equal(s.cagrilar.filter((c) => c.metot === 'WorkOrdersStatusList').length, 1, 'durum listesi bir kez okunur, cevap alan denetimi aynı satırları kullanır');
      for (const c of s.cagrilar) assert.ok(/List(WithoutWorkOrder)?$/.test(c.metot) && !yasakMetotMu(c.metot), `yalnız okuma metodu: ${c.metot}`);
      const p = s.cagrilar[0]?.parametreler ?? {};
      assert.equal(p['StartDatetime'], '2026-10-15T12:00:00');
      assert.equal(p['EndDatetime'], '2026-10-15T13:00:00', 'tarih Z\'siz, yerel saatle');
    } finally {
      await s.kapat();
    }
  });

  test('(ret) WSDL\'de gerekli metot yoksa hata ve eksik adlar yazılır; liste yine denenir', async () => {
    const s = await sahteSmartesAc();
    try {
      s.wsdlMetotlari = ['WorkOrdersStatusList'];
      s.isleyiciler.set('WorkOrdersStatusList', () => ({ tur: 'tablo', satirlar: [] }));
      const r = await kontrol(bosDb, kur(s));
      assert.equal(r.adimlar[0]?.sonuc, 'hata');
      assert.match(r.adimlar[0]?.ileti ?? '', /ActiveMachinesList/);
      assert.doesNotMatch(r.adimlar[0]?.ileti ?? '', /SetErpOkRed/, 'TMI işaret metodunu istemez (346 a)');
      assert.equal(r.adimlar[2]?.sonuc, 'tamam');
    } finally {
      await s.kapat();
    }
  });

  test('isteğe bağlı metotlar (yeni akışlar) eksikse yalnız bildirilir, kontrol kırmızı olmaz; gerekli metotlar tamamdır', async () => {
    const s = await sahteSmartesAc();
    try {
      s.wsdlMetotlari = [...GEREKLI_METOTLAR];
      s.isleyiciler.set('WorkOrdersStatusList', () => ({ tur: 'tablo', satirlar: [] }));
      const r = await kontrol(bosDb, kur(s));
      assert.equal(r.adimlar[0]?.sonuc, 'tamam');
      assert.match(r.adimlar[0]?.ileti ?? '', /İsteğe bağlı akışların metotları yok: .*WsWorkordersRejectStatusList.*WorkStationCreateUpdate/);
      assert.deepEqual(GEREKLI_METOTLAR.filter((m) => ISTEGE_BAGLI_METOTLAR.includes(m)), [], 'yeni metotlar gerekli listesine girmedi');
    } finally {
      await s.kapat();
    }
  });

  test('4651: proje gönderimi açıkken proje metodu yoksa adım hata; kapalıyken yalnız isteğe bağlı bilgi', async () => {
    const s = await sahteSmartesAc();
    try {
      s.wsdlMetotlari = [...GEREKLI_METOTLAR];
      s.isleyiciler.set('WorkOrdersStatusList', () => ({ tur: 'tablo', satirlar: [] }));
      const projeAcikDb = (acik: boolean): Db => ({ sorgu: async () => [], tek: async <T>(sql: string) => (/FROM ayar/.test(sql) && acik ? { deger: true } as T : null) });
      const acik = await kontrol(projeAcikDb(true), kur(s));
      assert.equal(acik.adimlar[0]?.sonuc, 'hata');
      assert.equal(acik.adimlar[0]?.ileti, `Servis cevap verdi, ama şu metotlar yok: ${IS_EMRI_PROJE_METODU}.`);
      const kapali = await kontrol(projeAcikDb(false), kur(s));
      assert.equal(kapali.adimlar[0]?.sonuc, 'tamam');
      assert.match(kapali.adimlar[0]?.ileti ?? '', new RegExp(`İsteğe bağlı akışların metotları yok: .*${IS_EMRI_PROJE_METODU}`));
    } finally {
      await s.kapat();
    }
  });

  test('(ret) servise ulaşılamazsa liste atlanır, ileti adres taşımaz', async () => {
    const s = await sahteSmartesAc();
    const adres = s.adres;
    await s.kapat();
    const r = await kontrol(bosDb, smartesIstemcisiKur({ adres, adAlani: 'http://tempuri.org/' }, { bekle: anindaBekle, istekSuresiMs: 2000 }));
    assert.equal(r.ulasildi, false);
    assert.deepEqual(r.adimlar.map((a) => a.sonuc), ['hata', 'atlandi', 'atlandi', 'atlandi', 'atlandi', 'atlandi']);
    assert.ok(!JSON.stringify(r).includes(adres));
  });

  test('4599: stok listesi boş StockNo ile boş gelirse parametresiz denenir; ikisi de boşsa adım hata, satır sayısı ve parametre yazılır', async () => {
    const s = await sahteSmartesAc();
    try {
      okumaCevaplari(s);
      const stoklar = [{ ID: '12', STOCK_NO: 'ORN-123876' }, { ID: '13', STOCK_NO: 'ORN-207398' }, { ID: '14', STOCK_NO: 'ORN-5' }];
      let bos = false;
      s.isleyiciler.set('StocksList', (p) => ({ tur: 'tablo', satirlar: bos || 'StockNo' in p ? [] : stoklar }));
      const r = await kontrol(bosDb, kur(s));
      assert.equal(r.adimlar[5]?.sonuc, 'tamam');
      assert.equal(r.adimlar[5]?.ileti, 'Servisteki parametreler: StockNo.\nStockNo=(boş): 0 satır, 0 stok kodu çözüldü.\nParametresiz: 3 satır, 3 stok kodu çözüldü; ilk satırın alanları: ID, STOCK_NO.');
      assert.deepEqual(s.cagrilar.filter((c) => c.metot === 'StocksList').map((c) => c.parametreler), [{ StockNo: '' }, {}]);
      bos = true;
      const h = await kontrol(bosDb, kur(s));
      assert.equal(h.adimlar[5]?.sonuc, 'hata');
      assert.match(h.adimlar[5]?.ileti ?? '', /\nStok kodu çözülemiyor: SmartES iş emirleri stoksuz kalır, ayna turu durur\.$/);
      s.wsdlMetotlari = (s.wsdlMetotlari ?? []).filter((m) => m !== 'StocksList');
      const y = await kontrol(bosDb, kur(s));
      assert.deepEqual([y.adimlar[5]?.sonuc, y.adimlar[5]?.ileti], ['tamam', 'Serviste StocksList yok; denetlenemedi.']);
    } finally {
      await s.kapat();
    }
  });

  test('(ret) liste SOAP Fault dönerse hata, ileti Fault metnini taşır', async () => {
    const s = await sahteSmartesAc();
    try {
      s.isleyiciler.set('WorkOrdersStatusList', () => ({ tur: 'fault', ileti: 'Tarih biçimi hatalı' }));
      const r = await kontrol(bosDb, kur(s));
      assert.equal(r.adimlar[2]?.sonuc, 'hata');
      assert.match(r.adimlar[2]?.ileti ?? '', /Tarih biçimi hatalı/);
    } finally {
      await s.kapat();
    }
  });

  test('(ret) 3368: WSDL\'de karşılığı olmayan parametre varsa ikinci adım hata olur, harfi farklı ad bilgi satırıdır (4566); ek istek gitmez, liste yine denenir', async () => {
    const s = await sahteSmartesAc();
    try {
      s.wsdlParametreleri = { ...s.wsdlParametreleri, WorkOrdersStatusList: ['StartDatetime', 'EndDatetime', 'WorkOrderStatusFilter'] };
      s.isleyiciler.set('WorkOrdersStatusList', () => ({ tur: 'tablo', satirlar: [] }));
      const r = await kontrol(bosDb, kur(s));
      assert.deepEqual(r.adimlar.map((a) => a.sonuc).slice(0, 3), ['tamam', 'hata', 'tamam']);
      assert.match(r.adimlar[1]?.ileti ?? '', /\nWorkOrdersStatusList: kodda IncludeActives → serviste yok/);
      assert.match(r.adimlar[1]?.ileti ?? '', /\nBilgi · WorkOrdersStatusList: kodda WorkorderStatusFilter, serviste WorkOrderStatusFilter; çalışırken çevriliyor/);
      assert.equal(r.adimlar[1]?.sureMs, null);
      assert.equal(s.getIstekleri, 1, 'parametreler aynı WSDL cevabından okunur');
      assert.equal(s.cagrilar[0]?.metot, 'WorkOrdersStatusList');
    } finally {
      await s.kapat();
    }
  });

  test('(ret) 4578: WSDL okunamazsa beş adım döner; durum listesi yine denenir, son iki adım atlanır', async () => {
    const s = await sahteSmartesAc();
    try {
      s.wsdlMetotlari = null;
      s.isleyiciler.set('WorkOrdersStatusList', () => ({ tur: 'tablo', satirlar: [] }));
      const r = await kontrol(bosDb, kur(s));
      assert.deepEqual(r.adimlar.map((a) => a.sonuc), ['hata', 'atlandi', 'tamam', 'atlandi', 'atlandi', 'atlandi']);
      assert.match(r.adimlar[3]?.ileti ?? '', /Servis tanımı okunamadı/);
      assert.deepEqual(s.cagrilar.map((c) => c.metot), ['WorkOrdersStatusList']);
    } finally {
      await s.kapat();
    }
  });

  test('adres tanımlı değilse istek atılmaz', async () => {
    const r = await kontrol(bosDb, null);
    assert.ok(r.adimlar.every((a) => a.sonuc === 'atlandi'));
  });
});

describe('4578 cevap alan adları denetimi', () => {
  const durum = denetim('WorkOrdersStatusList');

  test('kabul: sütun varlığı satırların birleşiminden; ikinci satırdaki sütun bulunmuş sayılır', () => {
    const tam = ornekSatir(durum);
    const { WORKORDER_NO: _no, ...noYok } = tam;
    const r = cevapAlanlari([noYok, { WORKORDER_NO: 'ORN-1' }], durum);
    assert.deepEqual([r.satir, r.eksikAnahtar, r.eksik, r.okunmayan], [2, [], [], []]);
  });

  test('(ret) anahtar sütun hiçbir satırda yoksa eksik anahtar; öteki eksik bilgi; cevapta olup okunmayan sütunlar yazılır', () => {
    const { WORKORDER_NO: _no, USER_CODE: _u, ...satir } = ornekSatir(durum);
    const r = cevapAlanlari([{ ...satir, WORK_ORDER_NUMBER: 'ORN-1', OPERATOR: 'ORN' }], durum);
    assert.deepEqual(r.eksikAnahtar, ['WORKORDER_NO | WORKORDERNO']);
    assert.deepEqual(r.eksik, ['USER_CODE | USERNAME | USER_NAME | USER_ID | OPERATOR_CODE']);
    assert.deepEqual(r.okunmayan, ['OPERATOR', 'WORK_ORDER_NUMBER']);
  });

  test('adım: gerekli metotta anahtar eksikse hata; isteğe bağlı metotta eksik ve okuma hatası kırmızı yapmaz; satır yoksa denetlenemedi', () => {
    const ilerleme = denetim('WorkordersList');
    const { ESTIMATED_RUN_TIME: _s, ...sureYok } = ornekSatir(ilerleme);
    const tamam = cevapAlanAdimi([
      cevapAlanlari([ornekSatir(durum)], durum),
      cevapAlanlari([{ ...sureYok, RUN_TIME: '1' }], ilerleme),
      cevapAlanlari([], denetim('ActiveMachinesList')),
      { metot: 'QualityControlStatusList', gerekli: false, hata: 'SmartES hata döndü' },
      { metot: 'WarehouseStatusList', gerekli: false, wsdldeYok: true },
    ]);
    assert.equal(tamam.sonuc, 'tamam');
    assert.match(tamam.ileti, /\nBilgi · WorkordersList: 1 satırın hiçbirinde yok: ESTIMATED_RUN_TIME \| ESTIMATEDRUNTIME \| IDEAL_RUN_TIME/);
    assert.match(tamam.ileti, /\nBilgi · WorkordersList: cevapta olup okunmayan sütunlar: RUN_TIME/);
    assert.match(tamam.ileti, /\nActiveMachinesList: satır yok, denetlenemedi/);
    assert.match(tamam.ileti, /\nİsteğe bağlı · QualityControlStatusList: okunamadı/);
    assert.doesNotMatch(tamam.ileti, /WarehouseStatusList/);
    const { START_DATETIME: _b, ...basYok } = ornekSatir(durum);
    const hata = cevapAlanAdimi([cevapAlanlari([basYok], durum)]);
    assert.equal(hata.sonuc, 'hata');
    assert.match(hata.ileti, /^1 gerekli okumada .*\nWorkOrdersStatusList: anahtar sütun cevapta yok \(1 satır\): START_DATETIME/);
    assert.equal(cevapAlanAdimi([{ metot: 'ActiveMachinesList', gerekli: true, hata: 'x' }]).sonuc, 'hata');
  });

  test('isteğe bağlı metotta anahtar sütun eksikliği kontrolü kırmızı yapmaz, satırı yazılır', () => {
    const ilerleme = denetim('WorkordersList');
    const { WORKORDER_NO: _no, ...satir } = ornekSatir(ilerleme);
    const r = cevapAlanAdimi([cevapAlanlari([ornekSatir(durum)], durum), cevapAlanlari([satir], ilerleme)]);
    assert.equal(r.sonuc, 'tamam');
    assert.match(r.ileti, /\nİsteğe bağlı · WorkordersList: anahtar sütun cevapta yok \(1 satır\): WORKORDER_NO \| WORKORDERS_NO/);
  });

  test('okunmayan sütunlar yalnız eksik varken yazılır ve 20 ile sınırlıdır', () => {
    const fazla = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`ORN_${String(i).padStart(2, '0')}`, '1']));
    const tam = cevapAlanlari([ornekSatir(durum, fazla)], durum);
    assert.equal(tam.okunmayan.length, 20);
    assert.equal(tam.okunmayan[0], 'ORN_00');
    assert.doesNotMatch(cevapAlanAdimi([tam]).ileti, /okunmayan/);
  });

  test('satırı okuyan işlevlerin aday adları denetimle aynı kaynaktan (ilerleme, makine listesi, iş emri satırı)', () => {
    const ilerleme = denetim('WorkordersList');
    for (const ad of ['WORKORDER_NO', 'COMPLETED_PERCENTAGE_BY_PIECE', 'ESTIMATED_END_DATETIME', 'TRACKING_NO', 'ESTIMATED_RUN_TIME', 'IS_DONE', 'QUANTITY']) {
      assert.ok(Object.values(ilerleme.alanlar).some((a) => a.includes(ad)), ad);
    }
    assert.deepEqual(denetim('ActiveMachinesList').alanlar, { id: ['ID'], kod: ['KOD'] });
  });
});

describe('4578 kapanış ve adet denetimi', () => {
  const satir = (no: string, ek: TabloSatiri = {}): TabloSatiri => ({ WORKORDER_NO: no, IS_DONE: 'false', IS_PASSIVE: 'false', QUANTITY: '10', ...ek });

  test('kabul: kapanan bitti ya da pasif, açık iş emrinin adedi aynı; listede olmayan sayılır', () => {
    const r = kapanisDenetimi(
      [{ no: 'ORN-1', kapandi: true, adet: 5 }, { no: 'ORN-2', kapandi: true, adet: 5 }, { no: 'ORN-9', kapandi: true, adet: 5 }, { no: 'ORN-3', kapandi: false, adet: 10 }],
      [satir('ORN-1', { IS_DONE: 'true' }), satir('ORN-2', { IS_PASSIVE: '1' }), satir('ORN-3', { QUANTITY: '10.000' })],
    );
    assert.equal(r.sonuc, 'tamam');
    assert.match(r.ileti, /Kapanış: CORE'un kapattığı 3 iş emrinden 2 SmartES'te kapalı, 0 açık görünüyor, 1 listede yok\./);
    assert.match(r.ileti, /Adet: 1 açık iş emrinden 1 aynı, 0 farklı, 0 listede yok\./);
  });

  test('(ret) kapanan iş emri SmartES\'te açıksa ve adet farklıysa hata; numaralar yazılır', () => {
    const r = kapanisDenetimi(
      [{ no: 'ORN-1', kapandi: true, adet: 5 }, { no: 'ORN-3', kapandi: false, adet: 12 }],
      [satir('ORN-1'), satir('ORN-3')],
    );
    assert.equal(r.sonuc, 'hata');
    assert.match(r.ileti, /1 açık görünüyor[^\n]*\nAçık görünen: ORN-1/);
    assert.match(r.ileti, /\nFarklı: ORN-3 \(CORE 12, SmartES 10\)/);
  });

  test('açık görünen numaralardan ilk beşi yazılır', () => {
    const nolar = Array.from({ length: 7 }, (_, i) => `ORN-${i + 1}`);
    const r = kapanisDenetimi(nolar.map((no) => ({ no, kapandi: true, adet: null })), nolar.map((no) => satir(no)));
    assert.match(r.ileti, /\nAçık görünen: ORN-1, ORN-2, ORN-3, ORN-4, ORN-5 …/);
  });

  test('sütun yoksa ya da denetlenecek iş emri yoksa doğrulanamadı der, hata vermez', () => {
    const r = kapanisDenetimi([{ no: 'ORN-1', kapandi: true, adet: 5 }, { no: 'ORN-3', kapandi: false, adet: 12 }], [{ WORKORDER_NO: 'ORN-1' }, { WORKORDER_NO: 'ORN-3' }]);
    assert.equal(r.sonuc, 'tamam');
    assert.match(r.ileti, /Kapanış: cevapta bitti\/pasif sütunu yok .*doğrulanamadı/);
    assert.match(r.ileti, /Adet: cevapta adet sütunu yok .*doğrulanamadı/);
    const bos = kapanisDenetimi([], [satir('ORN-1')]);
    assert.match(bos.ileti, /CORE son 30 günde SmartES iş emri kapatmadı/);
    assert.match(bos.ileti, /gönderilmiş açık iş emri yok/);
  });

  test('özetteki adet son gönderilen Quantity değeridir; okunamazsa null', () => {
    assert.equal(ozettekiAdet(JSON.stringify([['WorkOrdersNo', 'ORN-1'], ['Quantity', 7]])), 7);
    assert.equal(ozettekiAdet('bozuk'), null);
    assert.equal(ozettekiAdet(null), null);
    assert.equal(ozettekiAdet(JSON.stringify([['Quantity', '7']])), null);
  });
});

describe('SmartES hazırlık uçları (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let ayarci = '';
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const giris = async (kullaniciAdi: string): Promise<string> => {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  };
  const oku = (yol: string, cerez: string) => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });

  before(async () => {
    ortam = await testVeritabaniKur('smhaz');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'sh-yonetici', parola: PAROLA }));
    const id = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Ayarcı', kullaniciAdi: 'sh-ayarci', parola: PAROLA }));
    await vt().sorgu("INSERT INTO rol (kod, ad) VALUES ('sh_ayarci', 'Ayarcı')");
    await vt().sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'sayfa.ayarlar' FROM rol WHERE kod = 'sh_ayarci'");
    await vt().sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'sh_ayarci') WHERE kisi_id = $1", [id]);
    yonetici = await giris('sh-yonetici');
    ayarci = await giris('sh-ayarci');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('yönetici okur; adres yokken bağlı akışlar "ayar eksik", son okuma hatası görünür', async () => {
    await vt().sorgu(
      `INSERT INTO smartes_okuma (kaynak, son_bitis, son_deneme, son_sonuc, son_hata) VALUES ('durus', NULL, '2026-10-15T08:00:00Z', 'hata', 'SmartES süresinde cevap vermedi.')`,
    );
    const c = await oku('/smartes/hazirlik', yonetici);
    assert.equal(c.statusCode, 200, c.body);
    const h = c.json<SmartesHazirlikCevabi>();
    assert.deepEqual(h.ortam, { adres: null, adAlani: null });
    assert.equal(h.akislar.find((a) => a.anahtar === 'is-emri')?.durum, 'ayar-eksik');
    assert.equal(h.akislar.find((a) => a.anahtar === 'uretim-kaydi')?.durum, 'baglanmadi');
    const durus = h.akislar.find((a) => a.anahtar === 'durus');
    assert.equal(durus?.sonHata, 'SmartES süresinde cevap vermedi.');
    assert.equal(durus?.islenen, 0);
  });

  test('adres tanımlı ve anahtar açıkken bağlı akış hazır; hazırlık SmartES\'e istek atmaz (servis)', async () => {
    const s = await sahteSmartesAc();
    try {
      const a = await app.inject({ method: 'POST', url: '/api/ayarlar/smartes.baglanti/degistir', headers: { cookie: yonetici }, payload: { deger: true } });
      assert.equal(a.statusCode, 200, a.body);
      const h = await vt().okumaTx((db) => hazirlik(db, kur(s), { adres: s.adres, adAlani: 'http://tempuri.org/' }));
      assert.equal(h.baglanti, 'acik');
      assert.equal(h.akislar.find((x) => x.anahtar === 'is-emri-durumu')?.durum, 'hazir');
      assert.equal(s.cagrilar.length + s.getIstekleri, 0);
    } finally {
      await s.kapat();
    }
  });

  test('kontrol ucu yönetici için cevap verir; adres yokken atlar', async () => {
    const c = await oku('/smartes/hazirlik/kontrol', yonetici);
    assert.equal(c.statusCode, 200, c.body);
    assert.ok(c.json<SmartesKontrolCevabi>().adimlar.every((a) => a.sonuc === 'atlandi'));
  });

  test('4578 kontrol veritabanından son giden iş emirlerini okur, SmartES\'teki kapanış ve adetle karşılaştırır; yazmaz', async () => {
    const s = await sahteSmartesAc();
    try {
      okumaCevaplari(s);
      s.wsdlMetotlari = [...(s.wsdlMetotlari ?? []), 'WorkordersList', 'WorkOrdersDonePassiveUpdate'];
      const simdi = new Date('2026-10-15T10:00:00Z');
      const ozet = (adet: number) => JSON.stringify([['WorkOrdersNo', 'ORN'], ['Quantity', adet]]);
      await vt().sorgu(
        `INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, ozet, durum, deneme_sayisi, son_deneme) VALUES
          (9101, 'ORN-K1', $1, 'kapandi', 1, $3), (9102, 'ORN-A1', $2, 'gonderildi', 1, $3), (9103, 'ORN-ESKI', $2, 'kapandi', 1, '2026-01-01T00:00:00Z')`,
        [ozet(5), ozet(10), simdi],
      );
      s.isleyiciler.set('WorkordersList', () => ({ tur: 'tablo', satirlar: [
        { WORKORDER_NO: 'ORN-K1', IS_DONE: 'false', IS_PASSIVE: 'false', QUANTITY: '5' }, { WORKORDER_NO: 'ORN-A1', IS_DONE: 'false', IS_PASSIVE: 'false', QUANTITY: '8' },
        { WORKORDER_NO: 'ORN-ESKI', IS_DONE: 'false', IS_PASSIVE: 'false', QUANTITY: '5' },
      ] }));
      const once = await vt().sorgu('SELECT * FROM smartes_giden ORDER BY is_emri_id');
      const r = await vt().okumaTx((db) => kontrol(db, kur(s), () => simdi));
      const k = r.adimlar[4];
      assert.equal(k?.ad, 'Kapanış ve adet (WorkordersList)');
      assert.equal(k?.sonuc, 'hata');
      assert.match(k?.ileti ?? '', /kapattığı 1 iş emrinden 0 SmartES'te kapalı, 1 açık görünüyor/, '30 günden eski kapanış denetime girmez');
      assert.match(k?.ileti ?? '', /\nAçık görünen: ORN-K1/);
      assert.match(k?.ileti ?? '', /\nFarklı: ORN-A1 \(CORE 10, SmartES 8\)/);
      assert.match(k?.ileti ?? '', /\nBilgi · Serviste ayrı metot var \(WorkOrdersDonePassiveUpdate\)/);
      assert.equal(s.cagrilar.filter((c) => c.metot === 'WorkordersList').length, 1, 'iş emri listesi bir kez okunur');
      assert.deepEqual(await vt().sorgu('SELECT * FROM smartes_giden ORDER BY is_emri_id'), once, 'giden kutusu değişmez');
    } finally {
      await s.kapat();
      await vt().sorgu('DELETE FROM smartes_giden WHERE is_emri_id IN (9101, 9102, 9103)');
    }
  });

  test('(ret) sistem ayrıntısı yetkisi olmayan iki ucu da göremez', async () => {
    assert.equal((await oku('/smartes/hazirlik', ayarci)).statusCode, 403);
    assert.equal((await oku('/smartes/hazirlik/kontrol', ayarci)).statusCode, 403);
  });
});
