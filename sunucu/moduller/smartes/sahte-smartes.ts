import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { cocuk, SOAP_ZARF_AD_ALANI, xmlAyristir, xmlKacir } from './soap.ts';
import type { TabloSatiri } from './soap.ts';
import { IS_EMRI_METODU, IS_EMRI_PROJE_METODU, kodParametreleri, NUMARA_METODU } from './kurallar.ts';

// Sahte SmartES (SOAP/ASMX): YALNIZ test içindir (kart #778). Üretim kodu bunu ithal etmez; sunucu adresi yalnız
// TMIV2_SMARTES_ADRESI'nden alır. Yalnız 127.0.0.1'de dinler. Cevap biçimi brief 3.3'teki iki türü taklit eder
// (skaler AffectedRows/ErrorMessage, DataSet diffgram) ve GET ?WSDL; gerçek servisin alan adları ve ayrıntıları VARSAYIM'dır.

export type SahteCevap =
  | { tur: 'skaler'; etkilenen: number; hata?: string }
  // sutunlar: cevabın satır içi şemasındaki sütunlar (canlı DataSet gibi); verilmezse şema boş.
  | { tur: 'tablo'; satirlar: TabloSatiri[]; sutunlar?: readonly string[] }
  | { tur: 'fault'; ileti: string }
  | { tur: 'http'; durum: number; govde: string }
  // Cevap verilmez; istemci zaman aşımına düşer.
  | { tur: 'cevapsiz' }
  // Bağlantı cevap yazılmadan koparılır.
  | { tur: 'kopar' };

export interface SahteCagri {
  metot: string;
  soapAction: string | null;
  icerikTuru: string | null;
  parametreler: Record<string, string>;
  // xsi:nil="true" ile gelen parametreler (parametreler'de boş metinle de durur).
  bos: string[];
}

export type SahteIsleyici = (parametreler: Record<string, string>, cagri: SahteCagri) => SahteCevap;

export interface SahteSmartes {
  // Tam servis adresi (127.0.0.1, rastgele port, .asmx yolu).
  adres: string;
  cagrilar: SahteCagri[];
  // Metot başına cevap; tanımsız metotta skaler 1 döner.
  isleyiciler: Map<string, SahteIsleyici>;
  // GET ?WSDL cevabındaki metot adları; null ise WSDL isteği 404 alır.
  wsdlMetotlari: string[] | null;
  // Metot başına parametre adları (WSDL şeması); varsayılan, kodun gönderdiği adlardır (fark yok).
  wsdlParametreleri: Record<string, readonly string[]>;
  // GET istekleri (WSDL); SOAP çağrıları `cagrilar`dadır.
  getIstekleri: number;
  // SOAP çağrısının cevabından önce beklenir: istemci o sırada cevabı bekliyordur (testte çağrı anındaki veritabanı durumu okunur).
  cagriOncesi: ((cagri: SahteCagri) => Promise<void>) | null;
  // Kabul edilen WorkOrdersCreateUpdate çağrıları iş emri numarasıyla (son hali); isleyici verilmemişse WorkordersList bunları süreleriyle
  // döner (SmartES'teki iş emri). Testte süre elle değiştirilebilir.
  isEmirleri: Map<string, Record<string, string>>;
  // 4584: SmartES stok kartları (stok no -> kimlik, açıklama). İş emri gönderimi bilinmeyen stoğu açar (gerçek servis gibi); isleyici
  // verilmemişse StocksList bunları döner, WorkordersList satırı STOCK_ID ve "kod - açıklama" biçimli STOCK_INFORMATION taşır.
  stoklar: Map<string, { id: number; aciklama: string }>;
  // 4584 md4: SmartES projeleri (kod -> kimlik, ad). İsleyici verilmemişse ProjectList bunları döner, ProjectCreateUpdate ekler;
  // WorkordersList satırı iş emrinin ProjectCode'unu PROJECT_ID ve "kod - ad" biçimli PROJECT_INFORMATION olarak taşır.
  projeler: Map<string, { id: number; ad: string }>;
  kapat(): Promise<void>;
}

function govdeOku(istek: IncomingMessage): Promise<string> {
  return new Promise((coz) => {
    const parcalar: Buffer[] = [];
    istek.on('data', (p: Buffer) => parcalar.push(p));
    istek.on('end', () => coz(Buffer.concat(parcalar).toString('utf8')));
  });
}

const zarf = (govde: string): string =>
  `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="${SOAP_ZARF_AD_ALANI}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ` +
  `xmlns:xsd="http://www.w3.org/2001/XMLSchema"><soap:Body>${govde}</soap:Body></soap:Envelope>`;

export function skalerCevapMetni(metot: string, etkilenen: number, hata = ''): string {
  return zarf(`<${metot}Response xmlns="http://tempuri.org/"><${metot}Result><AffectedRows>${etkilenen}</AffectedRows>` +
    `<ErrorMessage>${xmlKacir(hata)}</ErrorMessage></${metot}Result></${metot}Response>`);
}

// WorkordersList şemasındaki sütunlar (sahte satırın yazdıkları); boş süre sütunu satırda yoksa da şemada vardır.
export const IS_EMRI_LISTESI_SUTUNLARI = ['ID', 'WORKORDER_NO', 'TRACKING_NO', 'STOCK_ID', 'STOCK_INFORMATION', 'PROJECT_ID', 'PROJECT_INFORMATION',
  'WORKSTATION_INFORMATION', 'OPERATION_INFORMATION', 'ESTIMATED_PREPARATION_TIME', 'ESTIMATED_RUN_TIME', 'ESTIMATED_RESET_TIME'] as const;
export function tabloCevapMetni(metot: string, satirlar: readonly TabloSatiri[], sutunlar: readonly string[] = []): string {
  const govde = satirlar.map((s, i) =>
    `<Table diffgr:id="Table${i + 1}" msdata:rowOrder="${i}">${Object.entries(s).map(([a, d]) => `<${a}>${xmlKacir(d)}</${a}>`).join('')}</Table>`).join('');
  return zarf(`<${metot}Response xmlns="http://tempuri.org/"><${metot}Result>` +
    '<xs:schema id="NewDataSet" xmlns="" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:msdata="urn:schemas-microsoft-com:xml-msdata">' +
    (sutunlar.length === 0 ? '<xs:element name="NewDataSet" msdata:IsDataSet="true"/>'
      : '<xs:element name="NewDataSet" msdata:IsDataSet="true"><xs:complexType><xs:choice minOccurs="0" maxOccurs="unbounded"><xs:element name="Table"><xs:complexType><xs:sequence>'
        + sutunlar.map((a) => `<xs:element name="${xmlKacir(a)}" type="xs:string" minOccurs="0"/>`).join('')
        + '</xs:sequence></xs:complexType></xs:element></xs:choice></xs:complexType></xs:element>') + '</xs:schema>' +
    '<diffgr:diffgram xmlns:msdata="urn:schemas-microsoft-com:xml-msdata" xmlns:diffgr="urn:schemas-microsoft-com:xml-diffgram-v1">' +
    `<NewDataSet xmlns="">${govde}</NewDataSet></diffgr:diffgram></${metot}Result></${metot}Response>`);
}

// En küçük WSDL: portType/operation adları ve verilirse metot başına parametre şeması (kontrol bunları okur). Gerçek servisin WSDL'i
// çok daha geniştir. Parametre adının sonundaki "!" zorunlu (minOccurs 1) demektir.
// 4651: canlı servis gibi aşırı yüklü metot operation adını ana metotla paylaşır, kendi adı input öğesinin name niteliğindedir.
export const ASIRI_YUKLER: Readonly<Record<string, string>> = { [IS_EMRI_PROJE_METODU]: IS_EMRI_METODU };
export function wsdlMetni(metotlar: readonly string[], parametreler: Readonly<Record<string, readonly string[]>> = {}): string {
  const sema = Object.entries(parametreler).map(([metot, adlar]) =>
    `<s:element name="${xmlKacir(metot)}"><s:complexType><s:sequence>${adlar.map((a) =>
      `<s:element minOccurs="${a.endsWith('!') ? 1 : 0}" maxOccurs="1" name="${xmlKacir(a.replace(/!$/, ''))}" type="s:string"/>`).join('')}</s:sequence></s:complexType></s:element>`).join('');
  const operasyon = (m: string): string => {
    const ana = ASIRI_YUKLER[m];
    const ad = xmlKacir(m);
    return ana === undefined
      ? `<wsdl:operation name="${ad}"><wsdl:input message="tns:${ad}SoapIn"/><wsdl:output message="tns:${ad}SoapOut"/></wsdl:operation>`
      : `<wsdl:operation name="${xmlKacir(ana)}"><wsdl:input name="${ad}" message="tns:${ad}SoapIn"/><wsdl:output name="${ad}" message="tns:${ad}SoapOut"/></wsdl:operation>`;
  };
  return '<?xml version="1.0" encoding="utf-8"?><wsdl:definitions xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/" xmlns:s="http://www.w3.org/2001/XMLSchema" xmlns:tns="http://tempuri.org/" targetNamespace="http://tempuri.org/">' +
    `<wsdl:types><s:schema elementFormDefault="qualified" targetNamespace="http://tempuri.org/">${sema}</s:schema></wsdl:types>` +
    `<wsdl:portType name="SmartFactoryWebServiceSoap">${metotlar.map(operasyon).join('')}</wsdl:portType>` +
    '</wsdl:definitions>';
}

// 4529: canlı servisin WorkOrdersCreateUpdate adları (16.12 hazırlık kontrolü; belgenin yazımı WorkOrderNo, Multipler değil). Kodun
// listesinden kurulmaz: ad yanlışı testte de görünsün.
export const SERVIS_IS_EMRI_ADLARI: readonly string[] = [
  'WorkOrdersNo', 'WorkstationCode', 'OperationCode', 'MachineCode', 'WorkOrdersDate', 'StockNo', 'Quantity', 'Multiplier',
  'EstimatedPreparationTime', 'EstimatedRunTime', 'EstimatedResetTime', 'Description', 'Priority', 'IsPassive', 'IsDone', 'IsQualityControl',
  'StockDescription', 'ErpID', 'DeliveryDatetime', 'Priority2', 'TrackingNo', 'RouteCode',
];

// 4584, 4651: proje metodu = temel adlar aynı sırada + ExtraDescription, ProjectCode (canlı WSDL, 21.12).
export const SERVIS_IS_EMRI_PROJE_ADLARI: readonly string[] = [...SERVIS_IS_EMRI_ADLARI, 'ExtraDescription', 'ProjectCode'];

// 4529 D2: numara çevirme metodunun adları belgede doğrulanmadı (md. 73); sahte servis SmartES kimliği, yeni numara ve ERP kimliği alır.
// Canlı WSDL sırası (4536).
export const SERVIS_NUMARA_ADLARI: readonly string[] = ['WorkOrderNo', 'WorkstationCode', 'StockNo', 'OperationCode', 'NewWorkOrderNo', 'ErpID'];

// 4566: canlı WSDL'deki okuma adları (17.12 hazırlık çıktısı). Kodun listesinden kurulmaz: ad yanlışı testte de görünsün.
export const SERVIS_OKUMA_ADLARI: Readonly<Record<string, readonly string[]>> = {
  // 4599: belge md. 57.
  StocksList: ['StockNo'],
  DownTimeStatusListWithoutWorkOrder: ['StartDatetime', 'EndDatetime', 'IncludeActives'],
  AlarmsList: ['MachineID', 'StartDateTime', 'EndDateTime'],
  OEEReport: ['StartDate', 'EndDate', 'MachineIDs'],
  PartsCycleTimesList: ['StockNo', 'OperationCode', 'MachineCode', 'StartDate', 'EndDate', 'WorkStationCode'],
};

export function faultMetni(ileti: string): string {
  return zarf(`<soap:Fault><faultcode>soap:Server</faultcode><faultstring>${xmlKacir(ileti)}</faultstring><detail/></soap:Fault>`);
}

export async function sahteSmartesAc(): Promise<SahteSmartes> {
  const bekleyenler = new Set<ServerResponse>();
  const sahte: SahteSmartes = {
    adres: '', cagrilar: [], isleyiciler: new Map(), kapat: async () => {}, getIstekleri: 0, cagriOncesi: null, isEmirleri: new Map(), stoklar: new Map(), projeler: new Map(),
    wsdlParametreleri: {
      ...Object.fromEntries(kodParametreleri()), ...SERVIS_OKUMA_ADLARI, [IS_EMRI_METODU]: SERVIS_IS_EMRI_ADLARI, [IS_EMRI_PROJE_METODU]: SERVIS_IS_EMRI_PROJE_ADLARI, [NUMARA_METODU]: SERVIS_NUMARA_ADLARI,
    },
    wsdlMetotlari: [
      'ActiveMachinesList', 'AlarmsList', 'DownTimeStatusListWithoutWorkOrder', 'OperationList', 'SetErpOkRed', IS_EMRI_METODU, IS_EMRI_PROJE_METODU, NUMARA_METODU,
      'WorkOrdersStatusList', 'WorkordersList', 'UsersList',
      // İsteğe bağlı akışlar: hesaplar (4566, canlı adlarla şema).
      'OEEReport', 'PartsCycleTimesList',
      // İsteğe bağlı akışların metotları (kalite/ambar okuması, tanım gönderimi).
      'ProjectCreateUpdate', 'ProjectList', 'QualityControlStatusList', 'StockCreateUpdate', 'StocksList', 'WarehouseStatusList', 'WorkStationCreateUpdate', 'WorkStationList',
      'WsWorkordersRejectStatusList',
    ],
  };

  const sunucu = createServer((istek, cevap) => {
    void (async () => {
      if (istek.method === 'GET') {
        sahte.getIstekleri++;
        const wsdlMi = /\?wsdl$/i.test(istek.url ?? '');
        cevap.writeHead(wsdlMi && sahte.wsdlMetotlari !== null ? 200 : 404, { 'Content-Type': 'text/xml; charset=utf-8' });
        cevap.end(wsdlMi && sahte.wsdlMetotlari !== null ? wsdlMetni(sahte.wsdlMetotlari, sahte.wsdlParametreleri) : '');
        return;
      }
      const metin = await govdeOku(istek);
      let metot = '';
      const parametreler: Record<string, string> = {};
      const bos: string[] = [];
      try {
        const kok = xmlAyristir(metin);
        const oge = cocuk(kok, 'Body')?.cocuklar[0];
        if (oge) {
          metot = oge.ad;
          for (const c of oge.cocuklar) {
            parametreler[c.ad] = c.metin;
            if (c.nitelikler['xsi:nil'] === 'true') bos.push(c.ad);
          }
        }
      } catch {
        cevap.writeHead(400, { 'Content-Type': 'text/xml; charset=utf-8' });
        cevap.end(faultMetni('Bozuk istek.'));
        return;
      }
      const cagri: SahteCagri = {
        metot, soapAction: istek.headers['soapaction']?.toString() ?? null, icerikTuru: istek.headers['content-type'] ?? null, parametreler, bos,
      };
      sahte.cagrilar.push(cagri);
      if (sahte.cagriOncesi !== null) await sahte.cagriOncesi(cagri);
      const stokNo = parametreler['StockNo'];
      if ((metot === 'WorkOrdersCreateUpdate' || metot === IS_EMRI_PROJE_METODU || metot === 'StockCreateUpdate') && stokNo && !sahte.stoklar.has(stokNo)) {
        sahte.stoklar.set(stokNo, { id: sahte.stoklar.size + 1, aciklama: parametreler['StockDescription'] ?? '' });
      }
      const stokBilgisi = (no: string): Record<string, string> => {
        const s = sahte.stoklar.get(no);
        return { STOCK_ID: s === undefined ? '' : String(s.id), STOCK_INFORMATION: s === undefined || s.aciklama === '' ? no : `${no} - ${s.aciklama}` };
      };
      const projeBilgisi = (kod: string): Record<string, string> => {
        const p = sahte.projeler.get(kod);
        return p === undefined ? {} : { PROJECT_ID: String(p.id), PROJECT_INFORMATION: `${kod} - ${p.ad}` };
      };
      const doluysa = (a: string, d: string | undefined): Record<string, string> => (d === undefined ? {} : { [a]: d });
      const isleyici = sahte.isleyiciler.get(metot);
      // 4651: canlı ASMX gibi WSDL'de olmayan metot reddedilir (bugüne dek her ad kabul edildiği için yanlış ad testte görünmedi).
      const tanimsiz = isleyici === undefined && sahte.wsdlMetotlari !== null && !sahte.wsdlMetotlari.includes(metot);
      const sonuc = tanimsiz ? { tur: 'fault' as const, ileti: `Server did not recognize the value of HTTP Header SOAPAction: ${cagri.soapAction ?? ''}.` } : isleyici?.(parametreler, cagri)
        ?? (metot === 'WorkordersList'
          ? { tur: 'tablo' as const, satirlar: [...sahte.isEmirleri.entries()].map(([no, p]) => ({
            ID: p['ID'] ?? '', WORKORDER_NO: no, TRACKING_NO: p['TrackingNo'] ?? '', ...stokBilgisi(p['StockNo'] ?? ''), ...projeBilgisi(p['ProjectCode'] ?? ''),
            WORKSTATION_INFORMATION: p['WorkstationCode'] ?? '', OPERATION_INFORMATION: p['OperationCode'] ?? '',
            // Canlı DataSet gibi boş (nil) süre sütunu satırda hiç yazılmaz.
            ...doluysa('ESTIMATED_PREPARATION_TIME', p['EstimatedPreparationTime']), ...doluysa('ESTIMATED_RUN_TIME', p['EstimatedRunTime']),
            ...doluysa('ESTIMATED_RESET_TIME', p['EstimatedResetTime']) })),
            sutunlar: IS_EMRI_LISTESI_SUTUNLARI }
          : metot === 'StocksList'
            ? { tur: 'tablo' as const, satirlar: [...sahte.stoklar.entries()].map(([no, s]) => ({ ID: String(s.id), STOCK_NO: no, STOCK_DESCRIPTION: s.aciklama })) }
            : metot === 'ProjectList'
              ? { tur: 'tablo' as const, satirlar: [...sahte.projeler.entries()].map(([kod, p]) => ({ ID: String(p.id), CODE: kod, NAME: p.ad, ISPASSIVE: 'false' })) }
              : { tur: 'skaler' as const, etkilenen: 1 });
      if (metot === 'ProjectCreateUpdate' && sonuc.tur === 'skaler' && !sonuc.hata && parametreler['Code'] && !sahte.projeler.has(parametreler['Code'])) {
        sahte.projeler.set(parametreler['Code'], { id: sahte.projeler.size + 1, ad: parametreler['Name'] ?? '' });
      }
      // Numara çevirme: WorkOrderNo ile bulunan iş emri yeni numarayı ve ERP kimliğini alır (sahte servisin kaydı numarayla anahtarlıdır).
      if (metot === NUMARA_METODU && sonuc.tur === 'skaler' && !sonuc.hata) {
        const eskiNo = parametreler['WorkOrderNo'];
        const eski = eskiNo === undefined ? undefined : sahte.isEmirleri.get(eskiNo);
        const yeniNo = parametreler['NewWorkOrderNo'];
        if (eski && eskiNo !== undefined && yeniNo) {
          sahte.isEmirleri.delete(eskiNo);
          sahte.isEmirleri.set(yeniNo, { ...eski, WorkOrdersNo: yeniNo, ErpID: parametreler['ErpID'] ?? '' });
        }
      }
      if ((metot === 'WorkOrdersCreateUpdate' || metot === IS_EMRI_PROJE_METODU) && sonuc.tur === 'skaler' && !sonuc.hata && parametreler['WorkOrdersNo']) {
        sahte.isEmirleri.set(parametreler['WorkOrdersNo'], Object.fromEntries(Object.entries(parametreler).filter(([a]) => !bos.includes(a))));
      }
      const yaz = (durum: number, govde: string): void => {
        cevap.writeHead(durum, { 'Content-Type': 'text/xml; charset=utf-8' });
        cevap.end(govde);
      };
      switch (sonuc.tur) {
        case 'skaler': return yaz(200, skalerCevapMetni(metot, sonuc.etkilenen, sonuc.hata));
        case 'tablo': return yaz(200, tabloCevapMetni(metot, sonuc.satirlar, sonuc.sutunlar));
        case 'fault': return yaz(500, faultMetni(sonuc.ileti));
        case 'http': return yaz(sonuc.durum, sonuc.govde);
        case 'cevapsiz': bekleyenler.add(cevap); return;
        case 'kopar': istek.socket.destroy(); return;
      }
    })();
  });
  await new Promise<void>((coz) => sunucu.listen(0, '127.0.0.1', coz));
  const { port } = sunucu.address() as AddressInfo;
  sahte.adres = `http://127.0.0.1:${port}/SmartFactoryWebService.asmx`;
  sahte.kapat = async () => {
    for (const c of bekleyenler) c.destroy();
    sunucu.closeAllConnections();
    await new Promise<void>((coz) => sunucu.close(() => coz()));
  };
  return sahte;
}

// Durum satırının kullanıcı alanları canlı satırdaki gibidir: kod gelmez, açanın ve tamamlayanın UsersList ID'si ile adı gelir. Numara koddan
// verilir; `sahteKullaniciListesi` aynı numaralarla UsersList satırlarını döner.
const kullaniciNolari = new Map<string, number>();
export function sahteKullaniciNo(kod: string): string {
  const no = kullaniciNolari.get(kod) ?? 12 + kullaniciNolari.size;
  kullaniciNolari.set(kod, no);
  return String(no);
}
export const acanAlanlari = (kod: string, ad = kod) => ({ LOG_USER: sahteKullaniciNo(kod), LOG_USER_NAME: ad });
export const tamamlayanAlanlari = (kod: string, ad = kod) => ({ LOG_COMPLETED_USER: sahteKullaniciNo(kod), LOG_COMPLETED_USER_NAME: ad });
export const sahteKullaniciListesi = (): TabloSatiri[] => [...kullaniciNolari].map(([kod, no]) => (
  { ID: String(no), NAME: `${kod} ad`, USERNAME: kod, EMAIL: '', ISADMIN: 'false', ISPASSIVE: 'false' }));
