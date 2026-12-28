import { useReducer, type ReactNode } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi } from 'vitest';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest, Quote, Supplier } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, V, bump } from '../merkez/store.ts';
import { transport } from '../merkez/tasiyici.ts';
import * as gorunum from '../merkez/views.ts';

// Yalnız testler için: teklif ekranlarının ortak örnek talebi ve çizimi. Adlar uydurmadır.
export const teklif = (id: string, firma: string, fiyatlar: Record<string, number>, ek: Partial<Quote> = {}): Quote => ({
  id, supplierId: firma, supplierName: firma, date: '2026-12-05', validUntil: '', currency: 'TRY', fxRate: null,
  prices: fiyatlar, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
  leadDays: 10, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '', ...ek,
});
export const K1 = { id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' };
export const K2 = { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 3, unit: 'kg' };
export const talep = (ek: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  id: 't1', no: 'ST-ORN-1', rfqNo: 'RFQ-ORN-1', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'rfq',
  items: [K1], rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01' }, { supplierId: 'f2', sentAt: '2026-12-01', dueDate: '2099-01-01' }],
  quotes: [], log: [], createdAt: 1, award: null, ...ek,
} as PurchaseRequest);
/** İki kalemli, teklifleri girilmiş talep. */
export const ikili = (ek: Partial<PurchaseRequest> = {}): PurchaseRequest => talep({ status: 'eval', items: [K1, K2], quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }), teklif('q2', 'f2', { k1: 12, k2: 18 })], ...ek });
export const karar = (ek: object = {}): PurchaseRequest['award'] => ({ mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '', approvals: [], ...ek }) as unknown as PurchaseRequest['award'];
export const ONAY = { id: 'a1', decision: 'approved', by: 'u', name: 'ORN Onaylayan', at: 1, note: '' };

export function kur(r: PurchaseRequest, digerleri: Record<string, PurchaseRequest> = {}): void {
  S.requests = { ...digerleri, t1: r };
  S.materials = {};
  S.suppliers = Object.fromEntries([['f1', 'ORN Bir'], ['f2', 'ORN İki'], ['f3', 'ORN Üç']].map(([id, name]) => [id, { id, name } as Supplier]));
  S.settings = { ...DEFAULT_SETTINGS };
  V.page = 'request'; V.id = 't1';
  bump();
}
let cizdir = (): void => {};
function Ust({ govde }: { govde: () => ReactNode }) {
  const [, yenile] = useReducer((n: number) => n + 1, 0);
  cizdir = yenile;
  return <>{govde()}</>;
}
/** Merkezin kaydı ve çizimi: kayıt sunucuya gitmez, çizim yalnız denenen ekranı yeniler. Yazılanları döner. */
export function merkeziTaklitEt() {
  vi.spyOn(transport, 'canWrite').mockReturnValue(true);
  vi.spyOn(gorunum, 'render').mockImplementation(() => { act(() => { cizdir(); }); });
  return vi.spyOn(transport, 'write').mockImplementation(() => undefined);
}
export function ciz(govde: () => ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, null);
  istemci.setQueryData(anahtarlar.kurumLogosu, { logo: null });
  return render(<QueryClientProvider client={istemci}><MemoryRouter><Ust govde={govde} /></MemoryRouter></QueryClientProvider>);
}
/** Talep sunucudan yeni hâliyle geldi. */
export function talepYenilendi(r: PurchaseRequest): void { act(() => { S.requests = { ...S.requests, [r.id]: r }; bump(); cizdir(); }); }

export const tablo = () => screen.getByRole('table', { name: 'Teklif karşılaştırma' });
export const bas = (ad: string | RegExp) => { fireEvent.click(screen.getByRole('button', { name: ad })); };
/** Kalem ile tedarikçinin kutusu; adı fiyatı, işaretleri ve etiketleri okur. */
export const kutu = (kalem: string, firma: string) => within(tablo()).getAllByRole('button').find((x) => x.classList.contains('tk-hucre') && (x.getAttribute('aria-label') ?? '').startsWith(`${kalem}: ${firma}`)) ?? null;
export const kutuAc = (kalem: string, firma: string) => { const k = kutu(kalem, firma); if (!k) throw new Error(`Kutu yok: ${kalem}, ${firma}`); fireEvent.click(k); return screen.getByRole('dialog', { name: `${kalem} · ${firma}` }); };
export const menu = (ad: string): HTMLElement[] => { bas(ad); return screen.getAllByRole('menuitem'); };
export const islemler = (firma: string): string[] => { const l = menu(`${firma} işlemleri`).map((x) => x.textContent ?? ''); fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' }); return l; };
export function islem(firma: string, ad: string): void { menu(`${firma} işlemleri`); fireEvent.click(screen.getByRole('menuitem', { name: ad })); }
export function doldur(kok: HTMLElement, ad: string | RegExp, deger: string): void { fireEvent.change(within(kok).getByRole('textbox', { name: ad }), { target: { value: deger } }); }
/** Telefon genişliği ölçülür, pencere çıkış hareketi beklenmez; eşleşmeyi afterEach'te vi.unstubAllGlobals geri alır. */
export const telefonda = (): void => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: /max-width|reduced-motion/.test(q), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })); };
