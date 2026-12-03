// 4172-4: yardımcının satış teklifi ve siparişi değişiklik uçları (EkSatisDegisiklik.cs). Silme ucu yoktur; iptal de silme değildir.
// Yollar Logo kayıt numarasıyla (logicalRef) kurulur; gövde alan adları yardımcının JSON adlarıdır.

export const TEKLIF_DURUMLARI = { oneri: 0, 'onay-bekliyor': 1, onaylanmadi: 2, onaylandi: 4 } as const;
export type TeklifDurumu = keyof typeof TEKLIF_DURUMLARI;

const ref = (r: number): string => {
  if (!Number.isInteger(r) || r <= 0) throw new Error(`Geçersiz Logo kayıt numarası: ${r}`);
  return String(r);
};
export const teklifDurumYolu = (r: number): string => `/api/SalesOffer/${ref(r)}/status`;
export const teklifDegisirYolu = (r: number): string => `/api/SalesOffer/${ref(r)}/editable`;
export const teklifYolu = (r: number): string => `/api/SalesOffer/${ref(r)}`;
export const siparisDegisirYolu = (r: number): string => `/api/SalesOrder/${ref(r)}/editable`;
export const siparisYolu = (r: number): string => `/api/SalesOrder/${ref(r)}`;
export const siparisIptalYolu = (r: number): string => `/api/SalesOrder/${ref(r)}/cancel`;

export interface SatirDegisebilirligi { logoRef: number; degisir: boolean; neden: string | null }
export interface Degisebilirlik { degisir: boolean; neden: string | null; satirlar: SatirDegisebilirligi[] }

const nesneMi = (g: unknown): g is Record<string, unknown> => g !== null && typeof g === 'object' && !Array.isArray(g);
const metinYaDaNull = (g: unknown): string | null | undefined => (g === null ? null : typeof g === 'string' ? g : undefined);

// Biçim tutmazsa null (okuma hatası sayılır).
export function degisebilirligiAyikla(g: unknown): Degisebilirlik | null {
  if (!nesneMi(g) || typeof g['editable'] !== 'boolean' || !Array.isArray(g['lines'])) return null;
  const neden = metinYaDaNull(g['reason']);
  if (neden === undefined) return null;
  const satirlar: SatirDegisebilirligi[] = [];
  for (const s of g['lines']) {
    if (!nesneMi(s) || typeof s['logicalRef'] !== 'number' || typeof s['editable'] !== 'boolean') return null;
    const n = metinYaDaNull(s['reason']);
    if (n === undefined) return null;
    satirlar.push({ logoRef: s['logicalRef'], degisir: s['editable'], neden: n });
  }
  return { degisir: g['editable'], neden, satirlar };
}

// logoRef yoksa yeni satır. Kilitli satır aynen (kod, miktar, fiyat) verilmelidir.
export interface SatisSatirDegisikligi {
  logoRef?: number;
  tur: 0 | 4;
  kod: string;
  miktar: number;
  fiyat: number;
  birim: string;
  kdv?: number;
  termin?: string;
  iskonto?: number;
  aciklama?: string;
}

export interface DovizBilgisi { dovizKodu: number; kur: number }

// Gövdede olmayan teklif satırı yardımcıda reddedilir (Logo'da teklif satırı silinmez).
export interface TeklifDegisikligi { tarih?: string; gecerlilik?: string; not?: string; doviz?: DovizBilgisi; satirlar: SatisSatirDegisikligi[] }
// Gövdede olmayan değişebilir sipariş satırı Logo'da kapatılır (ORDER_CLOSED), silinmez. durum: 1 öneri, 4 sevk edilebilir.
// kapatilacak: Logo'da kapatılacak satırların kayıt numaraları. Yardımcı, ne satırlarda ne burada olan değiştirilebilir satır görürse reddeder.
export interface SiparisDegisikligi { tarih?: string; durum?: 1 | 4; doviz?: DovizBilgisi; satirlar: SatisSatirDegisikligi[]; kapatilacak?: number[] }

function satirGovdesi(s: SatisSatirDegisikligi, teklif: boolean): Record<string, unknown> {
  const g: Record<string, unknown> = { type: s.tur, masterCode: s.kod, quantity: s.miktar, price: s.fiyat, unitCode: s.birim };
  if (s.logoRef !== undefined) g['logicalRef'] = s.logoRef;
  if (s.kdv !== undefined) g['vatRate'] = s.kdv;
  if (s.termin !== undefined) g['dueDate'] = s.termin;
  if (teklif && s.iskonto !== undefined) g['discountRate'] = s.iskonto;
  if (s.aciklama !== undefined) g['description'] = s.aciklama;
  return g;
}

const dovizGovdesi = (d: DovizBilgisi | undefined): Record<string, unknown> => (d === undefined ? {} : { currencyCode: d.dovizKodu, rate: d.kur });

export function teklifGovdesi(d: TeklifDegisikligi): Record<string, unknown> {
  return {
    ...(d.tarih !== undefined ? { date: d.tarih } : {}),
    ...(d.gecerlilik !== undefined ? { validUntil: d.gecerlilik } : {}),
    ...(d.not !== undefined ? { note: d.not } : {}),
    ...dovizGovdesi(d.doviz),
    lines: d.satirlar.map((s) => satirGovdesi(s, true)),
  };
}

export function siparisGovdesi(d: SiparisDegisikligi): Record<string, unknown> {
  return {
    ...(d.tarih !== undefined ? { date: d.tarih } : {}),
    ...(d.durum !== undefined ? { orderStatus: d.durum } : {}),
    ...dovizGovdesi(d.doviz),
    lines: d.satirlar.map((s) => satirGovdesi(s, false)),
    ...(d.kapatilacak === undefined || d.kapatilacak.length === 0 ? {} : { closeLines: d.kapatilacak }),
  };
}
