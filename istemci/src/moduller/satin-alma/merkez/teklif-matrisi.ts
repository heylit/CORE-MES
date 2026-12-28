import type { Currency, PurchaseRequest } from './tipler.ts';

export const PARA_ADI: Record<Currency, string> = { TRY: 'TL', USD: 'USD', EUR: 'EUR', GBP: 'GBP' };

export const TOPLAMA_ASAMALARI = ['Tedarikçi seç', 'Gönder', 'Fiyat topla', 'Seç', 'Onay', 'Sipariş'] as const;
// 4450: tedarikçi eklenmiş ama hiçbirine form ya da e-posta gitmemişse ve teklif yoksa şimdiki adım Gönder'dir.
export function toplamaAsamasi(r: PurchaseRequest, onaylandi: boolean): number {
  const teklif = (r.quotes ?? []).filter((q) => q.source !== 'siparis').length;
  const istek = (r.rfqs ?? []).length + teklif;
  const sorulan = (r.rfqs ?? []).filter((x) => x.sentAt).length + teklif;
  if (r.status === 'ordered' || r.status === 'received') return TOPLAMA_ASAMALARI.length;
  if (r.status === 'approval') return onaylandi ? 5 : 4;
  if (r.status === 'eval') return 3;
  return istek === 0 ? 0 : sorulan === 0 ? 1 : 2;
}
