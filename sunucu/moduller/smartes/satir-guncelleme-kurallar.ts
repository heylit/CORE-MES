import {
  BOS_DEGER, mantiksal, metinAlani, tamSayi, tarihAlani, type Parametreler, type TabloSatiri,
} from './soap.ts';
import { BOS_SURELER, mevcutSureleriOku, satirProjeKodu, satirStokKodu, type SmartesProjeleri, type SmartesStoklari } from './kurallar.ts';

// 4850: CORE'a devralınmış, SmartES'ten üretim girişi süren emrin SmartES'teki var olan satırı. Yalnız emir adedindeki değişiklik ve kapanış gider;
// SmartES'te yeni iş emri açılmaz, kapanmış satır yeniden açılmaz.
export const GUNCELLEME_AYARI = 'smartes.devralinan-guncelleme';
export type SatirKapanisi = 'bitti' | 'pasif';
export interface SatirIzi {
  coreTaban: number; smartesTaban: number | null; coreAdet: number; kapanis: SatirKapanisi | null; sonGonderim: Date | null;
  denenen: string | null; hata: string | null; ardisikHata: number; sonrakiDeneme: Date | null;
}
// bolundu: emrin partisi ya da kolu var; emir adedi işin tamamı değildir.
export interface SatirAdimi { adet: number; bolundu: boolean; kapanis: SatirKapanisi | null }

export const SATIR_BOLUNDU = 'Emir partilere bölünmüş; SmartES adedi değiştirilmez, orada düzeltin.';
export const SATIR_COK = 'Aynı numara SmartES\'te birden çok satırda; hangisinin değişeceği bilinmediği için gönderilmez.';
export const SATIR_YOK = 'SmartES\'te bu satır bulunamadı; yenisi açılmaz.';
export const SATIR_KAPALI = 'SmartES\'te satır kapalı; CORE yeniden açmaz, iş sürecekse orada açın.';
export const SATIR_ADETSIZ = 'SmartES\'in adedi devralmada okunmamıştı; adet gönderilmez, orada düzeltin.';
export const SATIR_SIFIR = 'Yeni adet SmartES\'te sıfır ya da eksi olurdu; adet gönderilmez, orada düzeltin.';

// adet: SmartES satırına yazılacak adet; null ise SmartES'teki adet korunur. ozet aynıysa hatalı deneme bekleme süresini bekler.
// beklenen: CORE'un yazdığı son adet; SmartES'te başka adet varsa orada elle değiştirilmiştir ve ezilmez.
export type SatirIstegi = { ozet: string; adet: number | null; beklenen: number | null; kapanis: SatirKapanisi | null; neden: string | null };
export function satirIstegi(a: SatirAdimi, iz: Pick<SatirIzi, 'coreTaban' | 'smartesTaban' | 'coreAdet' | 'kapanis'>): SatirIstegi | null {
  if (iz.kapanis !== null) return null;
  const degisti = a.adet !== iz.coreAdet;
  if (!degisti && a.kapanis === null) return null;
  const adet = iz.smartesTaban === null ? null : iz.smartesTaban + a.adet - iz.coreTaban;
  const neden = !degisti ? null : a.bolundu ? SATIR_BOLUNDU : adet === null ? SATIR_ADETSIZ : adet <= 0 ? SATIR_SIFIR : null;
  // Adet gönderilemese de kapanış gider.
  return { ozet: `${String(a.adet)}|${a.kapanis ?? ''}`, adet: degisti && neden === null ? adet : null, beklenen: iz.smartesTaban === null ? null : iz.smartesTaban + iz.coreAdet - iz.coreTaban, kapanis: a.kapanis, neden: a.kapanis === null ? neden : null };
}
export const satirBekliyorMu = (iz: Pick<SatirIzi, 'denenen' | 'sonrakiDeneme'>, ozet: string, simdi: Date): boolean =>
  iz.denenen === ozet && iz.sonrakiDeneme !== null && simdi < iz.sonrakiDeneme;

// WorkOrdersCreateUpdate satırın bütün alanlarını yazar: değişmeyen her alan SmartES'in o anki değeriyle geri gider. Sütun adları WorkordersList'in
// adlarıdır; belgede olmayanlar VARSAYIM'dır. Sütunu cevapta görülmeyen alan korunamaz: satır gönderilmez, adı yazılır.
const SUTUNLAR = {
  istasyon: ['WORKSTATION_CODE', 'WORKSTATION_INFORMATION'], operasyon: ['OPERATION_CODE', 'OPERATION_INFORMATION'], makine: ['MACHINE_CODE', 'MACHINE_INFORMATION'],
  tarih: ['WORKORDER_DATE', 'WORKORDERS_DATE'], adet: ['TOTAL_QUANTITY', 'QUANTITY'], carpan: ['MULTIPLIER'], aciklama: ['DESCRIPTION', 'WORKORDER_DESCRIPTION'], oncelik: ['PRIORITY'],
  kalite: ['ISQUALITYCONTROL', 'IS_QUALITY_CONTROL'], erpId: ['ERP_ID', 'ERPID', 'ERP_ID_NO'], termin: ['DELIVERY_DATETIME', 'DELIVERY_DATE'], oncelik2: ['PRIORITY2', 'PRIORITY_2'],
  takipNo: ['TRACKING_NO'], rota: ['ROUTE_CODE', 'ROUTE_INFORMATION'], stokAdi: ['STOCK_INFORMATION'],
} as const;
const ADLAR: Readonly<Record<keyof typeof SUTUNLAR, string>> = {
  istasyon: 'istasyon', operasyon: 'operasyon', makine: 'makine', tarih: 'iş emri tarihi', adet: 'adet', carpan: 'çarpan', aciklama: 'açıklama', oncelik: 'öncelik', kalite: 'kalite kontrol', erpId: 'ERP no',
  termin: 'termin', oncelik2: 'ikinci öncelik', takipNo: 'takip no', rota: 'rota', stokAdi: 'stok adı',
};
export interface SatirOkumasi { satir: TabloSatiri; no: string; semaSutunlari: readonly string[]; stoklar: SmartesStoklari; projeler: SmartesProjeleri | null }

export function satirParametreleri(o: SatirOkumasi, g: Pick<SatirIstegi, 'adet' | 'beklenen' | 'kapanis'>): Parametreler | string {
  const s = o.satir;
  const eksik: string[] = [];
  const sutun = (a: keyof typeof SUTUNLAR): string | null => SUTUNLAR[a].find((x) => metinAlani(s, x) !== null) ?? null;
  const metin = (a: keyof typeof SUTUNLAR): string => {
    if (!SUTUNLAR[a].some((x) => s[x] !== undefined || o.semaSutunlari.includes(x))) eksik.push(ADLAR[a]);
    const ad = sutun(a);
    return ad === null ? '' : metinAlani(s, ad) ?? '';
  };
  // Kod sütunu yoksa "KOD - Ad" biçimli bilgiden okunur; birden çok kayıt taşıyan bilgide kodlar güvenle ayrılamaz.
  const kod = (a: 'istasyon' | 'operasyon' | 'makine' | 'rota'): string => {
    const m = metin(a);
    if (sutun(a)?.endsWith('_INFORMATION') !== true) return m;
    if (m.includes(',')) eksik.push(ADLAR[a]);
    return m.split(' - ')[0]!.trim();
  };
  const sayi = (a: 'adet' | 'carpan' | 'oncelik' | 'oncelik2', bos: number | null): number => {
    metin(a);
    const ad = sutun(a);
    const n = ad === null ? bos : tamSayi(s, ad) ?? (/^\d+[.,]0+$/.test(metinAlani(s, ad) ?? '') ? Number.parseInt(metinAlani(s, ad)!, 10) : null);
    if (n === null && !eksik.includes(ADLAR[a])) eksik.push(ADLAR[a]);
    return n ?? 0;
  };
  const tarih = (a: 'tarih' | 'termin'): Date | null => {
    metin(a);
    const ad = sutun(a);
    const t = ad === null ? null : tarihAlani(s, ad);
    if (t === null && (ad !== null || a === 'tarih') && !eksik.includes(ADLAR[a])) eksik.push(ADLAR[a]);
    return t;
  };
  const stok = satirStokKodu(s, o.stoklar);
  if (stok === null) eksik.push('stok');
  const { proje, projeBilinmiyor } = satirProjeKodu(s, o.projeler);
  if (projeBilinmiyor || (proje === null && metinAlani(s, 'PROJECT_ID') !== null && tamSayi(s, 'PROJECT_ID') !== 0)) eksik.push('proje');
  const sureler = mevcutSureleriOku([s], o.semaSutunlari).get(o.no) ?? BOS_SURELER;
  if (typeof sureler === 'string') return sureler;
  const sure = (n: number | null) => n ?? BOS_DEGER;
  metin('kalite');
  const kaliteSutunu = sutun('kalite');
  const kalite = kaliteSutunu === null ? false : mantiksal(s, kaliteSutunu);
  if (kalite === null) eksik.push(ADLAR.kalite);
  const stokBilgisi = metin('stokAdi');
  const stokAdi = stok === null || stokBilgisi === '' || stokBilgisi === stok ? '' : stokBilgisi.startsWith(`${stok} - `) ? stokBilgisi.slice(stok.length + 3) : null;
  if (stokAdi === null) eksik.push(ADLAR.stokAdi);
  const mevcutAdet = sayi('adet', null);
  // Gidip cevabı alınamamış gönderimde SmartES'teki adet zaten hedeftir.
  const degismis = g.adet !== null && mevcutAdet !== g.beklenen && mevcutAdet !== g.adet;
  const p: Parametreler = [
    ['WorkOrdersNo', o.no], ['WorkstationCode', kod('istasyon')], ['OperationCode', kod('operasyon')], ['MachineCode', kod('makine')], ['WorkOrdersDate', tarih('tarih')], ['StockNo', stok ?? ''],
    ['Quantity', degismis ? mevcutAdet : g.adet ?? mevcutAdet], ['Multiplier', sayi('carpan', 1)],
    ['EstimatedPreparationTime', sure(sureler.hazirlik)], ['EstimatedRunTime', sure(sureler.uretim)], ['EstimatedResetTime', sure(sureler.yenileme)],
    ['Description', metin('aciklama')], ['Priority', sayi('oncelik', 0)], ['IsPassive', g.kapanis === 'pasif'], ['IsDone', g.kapanis === 'bitti'],
    ['IsQualityControl', kalite === true],
    ['StockDescription', stokAdi ?? ''],
    ['ErpID', metin('erpId')], ['DeliveryDatetime', tarih('termin')], ['Priority2', sayi('oncelik2', 0)], ['TrackingNo', metin('takipNo')], ['RouteCode', kod('rota')],
    ...(proje === null ? [] : [['ProjectCode', proje] as const]),
  ];
  const l = [...new Set(eksik)];
  if (l.length === 0 && degismis && g.kapanis === null) return `SmartES'te adet ${String(mevcutAdet)} yapılmış; ezilmez, adedi orada düzeltin.`;
  return l.length === 0 ? p : `SmartES cevabından okunamayan alan: ${l.join(', ')}. Gönderilseydi SmartES'teki değeri silinirdi; adedi ve kapanışı orada yazın.`;
}
