import { createServer } from 'node:http';
import type { IncomingMessage } from 'node:http';

// Kara kutu SmartES: sunucunun okuduğu listelere senaryonun verdiği satırlarla cevap verir. Sunucunun kendi test taklidi ithal edilmez;
// senaryo sunucu kodunu görmez. Yalnız 127.0.0.1 dinler, kapısı TMIV2_SMARTES_ADRESI'ndendir.
export type Satir = Readonly<Record<string, string>>;
export interface SmartesTaklidi {
  // Metot adıyla tablo cevabı; verilmeyen liste boştur.
  tablolar: Map<string, readonly Satir[]>;
  cagrilar: { metot: string; alanlar: Record<string, string> }[];
  kapat(): Promise<void>;
}

const kacir = (d: string): string => d.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const coz = (d: string): string => d.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function istekCoz(xml: string): { metot: string; alanlar: Record<string, string> } | null {
  const metot = /<(?:\w+:)?Body[^>]*>\s*<([\w.]+)/.exec(xml)?.[1];
  if (metot === undefined) return null;
  const alanlar: Record<string, string> = {};
  for (const m of xml.matchAll(/<(\w+)(?:\s[^>]*)?>([^<]*)<\/\1>/g)) if (m[1] !== undefined) alanlar[m[1]] = coz(m[2] ?? '');
  return { metot, alanlar };
}

const zarf = (metot: string, sonuc: string): string => '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">'
  + `<soap:Body><${metot}Response xmlns="http://tempuri.org/"><${metot}Result>${sonuc}</${metot}Result></${metot}Response></soap:Body></soap:Envelope>`;

export function cevapYaz(metot: string, satirlar: readonly Satir[]): string {
  if (!/(List|Report)/.test(metot)) return zarf(metot, '<AffectedRows>1</AffectedRows><ErrorMessage></ErrorMessage>');
  const govde = satirlar.map((s, i) => `<Table diffgr:id="Table${String(i + 1)}" msdata:rowOrder="${String(i)}">${Object.entries(s).map(([a, d]) => `<${a}>${kacir(d)}</${a}>`).join('')}</Table>`).join('');
  return zarf(metot, '<xs:schema id="NewDataSet" xmlns="" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:msdata="urn:schemas-microsoft-com:xml-msdata"><xs:element name="NewDataSet" msdata:IsDataSet="true"/></xs:schema>'
    + `<diffgr:diffgram xmlns:msdata="urn:schemas-microsoft-com:xml-msdata" xmlns:diffgr="urn:schemas-microsoft-com:xml-diffgram-v1"><NewDataSet xmlns="">${govde}</NewDataSet></diffgr:diffgram>`);
}

// Sunucu iş emrini, adları servis tanımında görmeden göndermez.
const IS_EMRI_ADLARI = ['WorkOrdersNo', 'WorkstationCode', 'OperationCode', 'MachineCode', 'WorkOrdersDate', 'StockNo', 'Quantity', 'Multiplier',
  'EstimatedPreparationTime', 'EstimatedRunTime', 'EstimatedResetTime', 'Description', 'Priority', 'IsPassive', 'IsDone', 'IsQualityControl',
  'StockDescription', 'ErpID', 'DeliveryDatetime', 'Priority2', 'TrackingNo', 'RouteCode'];
export const TANIM = '<?xml version="1.0" encoding="utf-8"?><wsdl:definitions xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/" xmlns:s="http://www.w3.org/2001/XMLSchema" xmlns:tns="http://tempuri.org/" targetNamespace="http://tempuri.org/">'
  + `<wsdl:types><s:schema elementFormDefault="qualified" targetNamespace="http://tempuri.org/"><s:element name="WorkOrdersCreateUpdate"><s:complexType><s:sequence>${
    IS_EMRI_ADLARI.map((a) => `<s:element minOccurs="0" maxOccurs="1" name="${a}" type="s:string"/>`).join('')}</s:sequence></s:complexType></s:element></s:schema></wsdl:types>`
  + '<wsdl:portType name="ServiceSoap"><wsdl:operation name="WorkOrdersCreateUpdate"><wsdl:input message="tns:WorkOrdersCreateUpdateSoapIn"/><wsdl:output message="tns:WorkOrdersCreateUpdateSoapOut"/></wsdl:operation></wsdl:portType></wsdl:definitions>';

async function govdeOku(istek: IncomingMessage): Promise<string> {
  const parcalar: Buffer[] = [];
  for await (const p of istek) parcalar.push(p as Buffer);
  return Buffer.concat(parcalar).toString('utf8');
}

export async function smartesTaklidiAc(kapi: number): Promise<SmartesTaklidi & { kapi: number }> {
  const tablolar = new Map<string, readonly Satir[]>();
  const cagrilar: SmartesTaklidi['cagrilar'] = [];
  const sunucu = createServer((istek, cevap) => {
    void govdeOku(istek).then((xml) => {
      if (istek.method === 'GET') { cevap.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' }); cevap.end(TANIM); return; }
      const c = istekCoz(xml);
      if (c !== null) cagrilar.push(c);
      cevap.writeHead(c === null ? 404 : 200, { 'Content-Type': 'text/xml; charset=utf-8' });
      cevap.end(c === null ? '' : cevapYaz(c.metot, tablolar.get(c.metot) ?? []));
    });
  });
  await new Promise<void>((tamam, hata) => { sunucu.once('error', hata); sunucu.listen(kapi, '127.0.0.1', tamam); });
  const adres = sunucu.address();
  return {
    tablolar, cagrilar, kapi: typeof adres === 'object' && adres !== null ? adres.port : kapi,
    kapat: () => new Promise((tamam) => { sunucu.closeAllConnections(); sunucu.close(() => tamam()); }),
  };
}

// SmartES saati bölge bilgisi taşımayan tesis saatidir.
export const smartesSaati = (an: Date): string => new Date(an.getTime() + 3 * 3_600_000).toISOString().slice(0, 19);
