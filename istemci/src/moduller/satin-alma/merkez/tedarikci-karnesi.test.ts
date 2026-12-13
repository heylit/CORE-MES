import { describe, expect, it } from 'vitest';
import type { PurchaseRequest, Quote, Supplier } from './tipler.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, bump } from './store.ts';
import { supplierStats } from './calc.ts';

// 4450 (Test bakışı 3): tedarikçi karnesinin "soruldu" ve cevap oranı yalnız form ya da e-postası gitmiş istekten sayılır.
const teklif: Quote = {
  id: 'q1', supplierId: 'f1', supplierName: 'f1', date: '2026-11-25', validUntil: '', currency: 'TRY', fxRate: null,
  prices: { k1: 10 }, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
  leadDays: 7, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
};

describe('tedarikçi karnesi (4450)', () => {
  it('eklenip sorulmamış firma sorulmuş sayılmaz; sorulan firmanın cevap oranı ve süresi yalnız ondan', () => {
    S.requests = {
      t1: {
        id: 't1', no: 'T-1', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'rfq',
        items: [{ id: 'k1', materialId: null, name: 'ORN kalem', spec: '', qty: 1, unit: 'adet' }],
        rfqs: [{ supplierId: 'f1', sentAt: '2026-11-20', dueDate: '2026-11-27' }, { supplierId: 'f2', sentAt: null, dueDate: '2026-11-27' }],
        quotes: [teklif], log: [], createdAt: 1, award: null,
      } as PurchaseRequest,
    };
    S.materials = {};
    S.suppliers = { f1: { id: 'f1', name: 'ORN Tedarik A' } as Supplier, f2: { id: 'f2', name: 'ORN Tedarik B' } as Supplier };
    S.settings = { ...DEFAULT_SETTINGS };
    bump();
    const st = supplierStats();
    expect([st.f1?.asked, st.f1?.answered, st.f1?.responseRate, st.f1?.avgResp]).toEqual([1, 1, 100, 5]);
    expect(st.f2?.asked ?? 0).toBe(0);
    expect(st.f2?.responseRate ?? null).toBeNull();
  });
});
