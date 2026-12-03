import type { Db } from '#cekirdek/db.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import type { KopruIstemcisi, OkumaSonucu } from './kopru.ts';
import type { KopruSonucu } from './kurallar.ts';

// 4172-5: Logo satın alma siparişi listesi, cariye göre başlıklar, malzemeye göre geçmiş ve durum yazması (yardımcı EkSatinAlmaSiparisi.cs).
// Silme yoktur. Okumalar "Logo: satın alma siparişi okuması", durum "Logo: sipariş onayı gönderimi" ve "satın alma gönderimi" ile açılır.

export const SATIN_ALMA_OKUMA_AYARI = 'logo.satin-alma-siparisi-okumasi';
export const SIPARIS_ONAY_AYARI = 'logo.siparis-onay-gonderimi';
// Ölçülmüş iki ORDER_STATUS değeri: 1 öneri, 4 sevk edilebilir (kurallar.ts SIPARIS_BEKLETME_DURUMLARI ile aynı); öteki değerler yazılmaz.
export type LogoSatinAlmaDurumu = 1 | 4;

export interface LogoSatinAlmaBasligi {
  logicalRef: number; no: string | null; tarih: string | null; cariKodu: string | null; durum: number; iptal: boolean;
  dovizTuru: number | null; brut: number | null; net: number | null;
}
export interface LogoSatinAlmaGecmisSatiri {
  siparisRef: number; no: string | null; tarih: string | null; cariKodu: string | null; durum: number; iptal: boolean;
  satirRef: number; miktar: number; sevk: number | null; birim: string | null; fiyat: number | null; dovizTuru: number | null; kapali: boolean;
}

const nesneMi = (d: unknown): d is Record<string, unknown> => d !== null && typeof d === 'object' && !Array.isArray(d);
const kayitNo = (d: unknown): number | null => (typeof d === 'number' && Number.isSafeInteger(d) && d > 0 ? d : null);
const sayi = (d: unknown): number | null => (typeof d === 'number' && Number.isFinite(d) ? d : null);
const metin = (d: unknown): string | null => (typeof d === 'string' && d.trim() !== '' ? d.trim() : null);

export function satinAlmaBasliklariniAyikla(g: unknown): { basliklar: LogoSatinAlmaBasligi[]; sonraki: number | null } | null {
  if (!nesneMi(g) || !Array.isArray(g['data'])) return null;
  const basliklar: LogoSatinAlmaBasligi[] = [];
  for (const b of g['data'] as unknown[]) {
    if (!nesneMi(b)) return null;
    const ref = kayitNo(b['logicalRef']);
    const durum = sayi(b['status']);
    if (ref === null || durum === null) return null;
    basliklar.push({
      logicalRef: ref, no: metin(b['number']), tarih: metin(b['date']), cariKodu: metin(b['arpCode']), durum, iptal: b['cancelled'] === true,
      dovizTuru: sayi(b['currencyType']), brut: sayi(b['grossTotal']), net: sayi(b['netTotal']),
    });
  }
  return { basliklar, sonraki: kayitNo(g['next']) };
}

export function satinAlmaGecmisiniAyikla(g: unknown): LogoSatinAlmaGecmisSatiri[] | null {
  if (!Array.isArray(g)) return null;
  const l: LogoSatinAlmaGecmisSatiri[] = [];
  for (const x of g as unknown[]) {
    if (!nesneMi(x)) return null;
    const siparisRef = kayitNo(x['orderRef']);
    const satirRef = kayitNo(x['lineRef']);
    const durum = sayi(x['status']);
    const miktar = sayi(x['amount']);
    if (siparisRef === null || satirRef === null || durum === null || miktar === null) return null;
    l.push({
      siparisRef, no: metin(x['number']), tarih: metin(x['date']), cariKodu: metin(x['arpCode']), durum, iptal: x['cancelled'] === true,
      satirRef, miktar, sevk: sayi(x['shippedAmount']), birim: metin(x['unitCode']), fiyat: sayi(x['price']), dovizTuru: sayi(x['currencyType']), kapali: x['closed'] === true,
    });
  }
  return l;
}

export type AnahtarliOkuma<T> = OkumaSonucu<T> | { tur: 'kapali' };

async function okumaAcik(db: Db): Promise<boolean> {
  return (await sistemAyariOku(db, 'logo.baglanti')) === true && (await sistemAyariOku(db, SATIN_ALMA_OKUMA_AYARI)) === true;
}

export async function satinAlmaListesi(
  db: Db, kopru: KopruIstemcisi, a: { son: number; baslangic: string; cariKodu?: string },
): Promise<AnahtarliOkuma<{ basliklar: LogoSatinAlmaBasligi[]; sonraki: number | null }>> {
  if (!(await okumaAcik(db))) return { tur: 'kapali' };
  const yol = a.cariKodu === undefined ? '/api/PurchaseOrder/list' : `/api/PurchaseOrder/byArp/${encodeURIComponent(a.cariKodu)}`;
  return kopru.ekOku(`${yol}?since=${String(a.son)}&from=${encodeURIComponent(a.baslangic)}`, satinAlmaBasliklariniAyikla);
}

export async function satinAlmaGecmisi(db: Db, kopru: KopruIstemcisi, stokKodu: string, baslangic: string): Promise<AnahtarliOkuma<LogoSatinAlmaGecmisSatiri[]>> {
  if (!(await okumaAcik(db))) return { tur: 'kapali' };
  return kopru.ekOku(`/api/PurchaseOrder/history?item=${encodeURIComponent(stokKodu)}&from=${encodeURIComponent(baslangic)}`, satinAlmaGecmisiniAyikla);
}

// Yalnız ORDER_STATUS yazılır; yardımcı yazdıktan sonra SQL ile geri okur, tutmazsa başarı dönmez.
export async function satinAlmaDurumuYaz(db: Db, kopru: KopruIstemcisi, no: string, durum: LogoSatinAlmaDurumu): Promise<KopruSonucu | { tur: 'kapali' }> {
  const acik = (await sistemAyariOku(db, 'logo.baglanti')) === true && (await sistemAyariOku(db, SIPARIS_ONAY_AYARI)) === true
    && (await sistemAyariOku(db, 'logo.satin-alma-gonderimi')) === true;
  if (!acik) return { tur: 'kapali' };
  return (await kopru.ekYaz('POST', `/api/PurchaseOrder/${encodeURIComponent(no)}/status`, { status: durum })).sonuc;
}
