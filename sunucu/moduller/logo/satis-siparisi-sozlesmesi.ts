import { ilkMetin, ilkSayi, ISO_TARIH, kayitNumarasi, sayfaAyikla, tamSayi } from './kurallar.ts';
import type { Sayfa } from './kurallar.ts';

// 4172-1 (EK 1 madde 1): Logo satış siparişi okuması (yalnız GET) için köprü sözleşmesi. Yardımcı tarafı araclar/logo-yardimcisi/EkSatisSiparisi.cs.
// Sütun eşlemesi DOĞRULANMADI (Sorgular.SatisSiparisiDogrulanmadi): canlıda ilk okumada Logo ekranıyla karşılaştırılır.

export const SATIS_SIPARISI_LISTESI_YOLU = '/api/SalesOrder/list';
export const satisSiparisiListesiYolu = (since: number, from: string, cariKodu: string | null): string =>
  `${SATIS_SIPARISI_LISTESI_YOLU}?since=${since}&from=${encodeURIComponent(from)}${cariKodu === null ? '' : `&arp=${encodeURIComponent(cariKodu)}`}`;
export const satisSiparisiIcerikYolu = (no: string): string => `/api/SalesOrder/${encodeURIComponent(no)}/content`;
export const malzemeAcikSatisYolu = (kod: string): string => `/api/SalesOrder/byItem/${encodeURIComponent(kod)}`;

// Tutarlar metin (ondalık kaybı olmasın); fiyat görmeyene null döner (SATIS_TUTAR_ALANLARI).
export interface SatisSiparisiBasligi {
  logoKayitNo: number;
  siparisNo: string;
  tarih: string;
  belgeNo: string | null;
  musteriSiparisNo: string | null;
  cariKodu: string | null;
  durum: number | null;
  iptal: boolean;
  dovizTuru: number | null;
  kur: string | null;
  brut: string | null;
  iskonto: string | null;
  kdv: string | null;
  net: string | null;
  dovizNet: string | null;
  odemePlani: string | null;
  proje: string | null;
  degisme: string | null;
}
export interface SatisSevkBagi {
  irsaliyeKayitNo: number;
  irsaliyeNo: string | null;
  iade: boolean;
  tarih: string | null;
  miktar: string;
  faturaNo: string | null;
}
export interface SatisSiparisiSatiri {
  logoKayitNo: number;
  siraNo: number | null;
  hizmet: boolean;
  kod: string | null;
  birim: string | null;
  miktar: string;
  sevkEdilen: string;
  kapali: boolean;
  iptal: boolean;
  // 4635: satırın Logo onay durumu (ORFLINE.STATUS: 1 öneri, 2 sevk edilemez, 4 sevk edilebilir); eski yardımcıda alan yoktur, null.
  onayDurumu?: number | null;
  fiyat: string | null;
  // 4464: belge dövizindeki birim fiyat (PRPRICE) ve türü (PRCURR); eski yardımcıda alan yoktur, null.
  dovizFiyati: string | null;
  dovizTuru: number | null;
  satirKuru: string | null;
  tutar: string | null;
  kdvOrani: string | null;
  termin: string | null;
  sevkler: SatisSevkBagi[];
}
export interface SatisSiparisiIcerigi extends SatisSiparisiBasligi { satirlar: SatisSiparisiSatiri[] }
export interface AcikSatisSatiri {
  siparisKayitNo: number;
  siparisNo: string;
  tarih: string | null;
  cariKodu: string | null;
  satirKayitNo: number;
  miktar: string;
  sevkEdilen: string;
  termin: string | null;
}
export interface SatisSiparisiSayfasi extends Sayfa<SatisSiparisiBasligi> { firma: number; donem: number }

const metinSayi = (n: number | null): string | null => (n === null ? null : String(n));
const tarihYa = (o: Record<string, unknown>, ad: string): string | null => {
  const t = ilkMetin(o, [ad], 10);
  return t !== null && ISO_TARIH.test(t) ? t : null;
};

function baslikAyikla(o: Record<string, unknown>): SatisSiparisiBasligi | null {
  const logoKayitNo = kayitNumarasi(o, ['logicalRef']);
  const siparisNo = ilkMetin(o, ['number'], 40);
  const tarih = tarihYa(o, 'date');
  if (logoKayitNo === null || siparisNo === null || tarih === null) return null;
  const doviz = tamSayi(ilkSayi(o, ['currencyType']));
  return {
    logoKayitNo, siparisNo, tarih, belgeNo: ilkMetin(o, ['docode'], 40), musteriSiparisNo: ilkMetin(o, ['customerOrderNo'], 40),
    cariKodu: ilkMetin(o, ['arpCode'], 64), durum: tamSayi(ilkSayi(o, ['status'])), iptal: o['cancelled'] === true,
    dovizTuru: doviz !== null && doviz > 0 ? doviz : null, kur: metinSayi(ilkSayi(o, ['rate'])),
    brut: metinSayi(ilkSayi(o, ['grossTotal'])), iskonto: metinSayi(ilkSayi(o, ['totalDiscounts'])), kdv: metinSayi(ilkSayi(o, ['totalVat'])),
    net: metinSayi(ilkSayi(o, ['netTotal'])), dovizNet: metinSayi(ilkSayi(o, ['currencyNet'])),
    odemePlani: ilkMetin(o, ['paymentPlan'], 40), proje: ilkMetin(o, ['project'], 100), degisme: ilkMetin(o, ['modifiedAt'], 40),
  };
}

function sevkAyikla(o: unknown): SatisSevkBagi | null {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return null;
  const k = o as Record<string, unknown>;
  const irsaliyeKayitNo = kayitNumarasi(k, ['dispatchRef']);
  const miktar = ilkSayi(k, ['quantity']);
  if (irsaliyeKayitNo === null || miktar === null) return null;
  return { irsaliyeKayitNo, irsaliyeNo: ilkMetin(k, ['dispatchNo'], 40), iade: k['return'] === true, tarih: tarihYa(k, 'date'), miktar: String(miktar), faturaNo: ilkMetin(k, ['invoiceNo'], 40) };
}

function satirAyikla(o: unknown): SatisSiparisiSatiri | null {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return null;
  const k = o as Record<string, unknown>;
  const logoKayitNo = kayitNumarasi(k, ['logicalRef']);
  const miktar = ilkSayi(k, ['quantity']);
  if (logoKayitNo === null || miktar === null) return null;
  const hamSevk = Array.isArray(k['dispatches']) ? k['dispatches'] : [];
  const sevkler = hamSevk.map(sevkAyikla);
  if (sevkler.some((x) => x === null)) return null;
  return {
    logoKayitNo, siraNo: tamSayi(ilkSayi(k, ['lineNo'])), hizmet: ilkSayi(k, ['type']) === 4, kod: ilkMetin(k, ['code'], 64), birim: ilkMetin(k, ['unitCode'], 20),
    miktar: String(miktar), sevkEdilen: String(ilkSayi(k, ['shippedQuantity']) ?? 0), kapali: k['closed'] === true, iptal: k['cancelled'] === true,
    onayDurumu: tamSayi(ilkSayi(k, ['status'])),
    fiyat: metinSayi(ilkSayi(k, ['price'])), dovizFiyati: metinSayi(ilkSayi(k, ['currencyPrice'])), dovizTuru: tamSayi(ilkSayi(k, ['currencyType'])), satirKuru: metinSayi(ilkSayi(k, ['lineRate'])), tutar: metinSayi(ilkSayi(k, ['total'])), kdvOrani: metinSayi(ilkSayi(k, ['vatRate'])),
    termin: tarihYa(k, 'dueDate'), sevkler: sevkler as SatisSevkBagi[],
  };
}

// Ayıklanamayan tek satır bile sayfayı okunmamış sayar (4154 Risk N2 ile aynı kural); firma ve dönem zorunlu.
export function satisSiparisiSayfasiniAyikla(govde: unknown): SatisSiparisiSayfasi | null {
  if (govde === null || typeof govde !== 'object' || Array.isArray(govde)) return null;
  const g = govde as Record<string, unknown>;
  if (!Array.isArray(g['data'])) return null;
  const sayfa = sayfaAyikla(govde, baslikAyikla);
  if (sayfa === null || sayfa.kayitlar.length !== g['data'].length) return null;
  const firma = g['firm'];
  const donem = g['period'];
  if (!(typeof firma === 'number' && Number.isSafeInteger(firma) && firma > 0 && typeof donem === 'number' && Number.isSafeInteger(donem) && donem > 0)) return null;
  return { ...sayfa, firma, donem };
}

export function satisSiparisiIceriginiAyikla(govde: unknown): SatisSiparisiIcerigi | null {
  if (govde === null || typeof govde !== 'object' || Array.isArray(govde)) return null;
  const g = govde as Record<string, unknown>;
  const b = baslikAyikla(g);
  if (b === null || !Array.isArray(g['lines'])) return null;
  const satirlar = g['lines'].map(satirAyikla);
  if (satirlar.some((x) => x === null)) return null;
  return { ...b, satirlar: satirlar as SatisSiparisiSatiri[] };
}

export function acikSatislariAyikla(govde: unknown): AcikSatisSatiri[] | null {
  if (!Array.isArray(govde)) return null;
  const l: AcikSatisSatiri[] = [];
  for (const o of govde) {
    if (o === null || typeof o !== 'object' || Array.isArray(o)) return null;
    const k = o as Record<string, unknown>;
    const siparisKayitNo = kayitNumarasi(k, ['orderRef']);
    const satirKayitNo = kayitNumarasi(k, ['lineRef']);
    const siparisNo = ilkMetin(k, ['number'], 40);
    const miktar = ilkSayi(k, ['quantity']);
    if (siparisKayitNo === null || satirKayitNo === null || siparisNo === null || miktar === null) return null;
    l.push({
      siparisKayitNo, siparisNo, tarih: tarihYa(k, 'date'), cariKodu: ilkMetin(k, ['arpCode'], 64), satirKayitNo, miktar: String(miktar),
      sevkEdilen: String(ilkSayi(k, ['shippedQuantity']) ?? 0), termin: tarihYa(k, 'dueDate'),
    });
  }
  return l;
}

// Fiyat görme yetkisi olmayana tutarlar gitmez (Soru Merkezi 4172 madde 3 a varsayımı): başlıkta brüt, iskonto, KDV, net, döviz net ve kur,
// satırda birim fiyat, tutar ve KDV oranı null olur; miktarlar kalır.
export function satisTutarlariniGizle<T extends SatisSiparisiBasligi>(b: T): T {
  const g = { ...b, kur: null, brut: null, iskonto: null, kdv: null, net: null, dovizNet: null };
  if ('satirlar' in b && Array.isArray(b.satirlar)) {
    return { ...g, satirlar: (b.satirlar as SatisSiparisiSatiri[]).map((s) => ({ ...s, fiyat: null, tutar: null, kdvOrani: null })) };
  }
  return g;
}
