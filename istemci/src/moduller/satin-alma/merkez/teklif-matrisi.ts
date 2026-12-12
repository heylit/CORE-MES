import type { PurchaseRequest, Quote } from './tipler.ts';

// 4418: teklif toplama sayfasının kalem x tedarikçi tablosu ve aşaması. Saf hesap; fiyat görmeyende fiyat alanları boştur (sıfır yazılmaz).
export interface MatrisHucresi { teklif: Quote | null; fiyat: number | null; paraBirimi: string | null; terminGun: number | null; enIyi: boolean; secili: boolean }
export interface MatrisSatiri { kalemId: string; ad: string; miktar: string; birim: string; hucreler: Record<string, MatrisHucresi> }

export function teklifMatrisi(r: PurchaseRequest, firmaIdleri: readonly string[], fiyatGorur: boolean): MatrisSatiri[] {
  const teklifler = (r.quotes ?? []).filter((q) => q.source !== 'siparis');
  const a = r.award;
  return (r.items ?? []).map((k) => {
    const hucreler: Record<string, MatrisHucresi> = {};
    for (const f of firmaIdleri) {
      const q = teklifler.find((x) => x.supplierId === f) ?? null;
      const p = q?.prices[k.id];
      const secili = !!q && !!a && (a.mode === 'split' ? a.splits?.[k.id] === q.id : a.quoteId === q.id);
      hucreler[f] = { teklif: q, fiyat: fiyatGorur && p !== undefined && p > 0 ? p : null, paraBirimi: q?.currency ?? null, terminGun: q?.leadDays ?? null, enIyi: false, secili };
    }
    const tl = (h: MatrisHucresi) => (h.fiyat === null ? null : h.fiyat * (h.teklif?.fxRate ?? 1));
    const enDusuk = Math.min(...Object.values(hucreler).flatMap((h) => tl(h) ?? []));
    for (const h of Object.values(hucreler)) h.enIyi = tl(h) !== null && tl(h) === enDusuk && Object.values(hucreler).filter((x) => tl(x) !== null).length > 1;
    return { kalemId: k.id, ad: k.name, miktar: String(k.qty), birim: k.unit, hucreler };
  });
}

export const TOPLAMA_ASAMALARI = ['Tedarikçi seç', 'Gönder', 'Fiyat topla', 'Seç', 'Onay', 'Sipariş'] as const;
export function toplamaAsamasi(r: PurchaseRequest, onaylandi: boolean): number {
  const istek = (r.rfqs ?? []).length + (r.quotes ?? []).filter((q) => q.source !== 'siparis').length;
  if (r.status === 'ordered' || r.status === 'received') return TOPLAMA_ASAMALARI.length;
  if (r.status === 'approval') return onaylandi ? 5 : 4;
  if (r.status === 'eval') return 3;
  return istek === 0 ? 0 : 2;
}
