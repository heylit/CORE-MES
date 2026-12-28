import { describe, expect, it } from 'vitest';
import type { PurchaseRequest, Quote } from './tipler.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, bump } from './store.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
import { toplamaAsamasi } from './teklif-matrisi.ts';
import { istenmedi } from './teklif-yazimi.ts';
import { evaluate, hedefKuru } from './calc.ts';

const teklif = (id: string, firma: string, fiyatlar: Record<string, number>, ek: Partial<Quote> = {}): Quote => ({
  id, supplierId: firma, supplierName: firma, date: '2026-12-05', validUntil: '', currency: 'TRY', fxRate: null,
  prices: fiyatlar, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
  leadDays: 10, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '', ...ek,
});
// Değerlendirme talep kimliğiyle önbelleğe alınır (store memo): her talep ayrı kimlik alır, karışık sırada başka testin hesabı okunmaz.
let talepNo = 0;
const talep = (ek: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  id: `t-${String(++talepNo)}`, no: 'ST-ORN-1', title: 'ORN', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'eval',
  items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }, { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 1, unit: 'kg' }],
  rfqs: [], quotes: [], log: [], createdAt: 1, award: null, ...ek,
} as PurchaseRequest);

describe('teklif toplama aşaması (4418 D4)', () => {
  it('aşama: istek yok 0, eklendi ama sorulmadı 1 (4450), sorulan ya da teklif var 2, değerlendirme 3, onayda 4, onaylı 5, sipariş 6', () => {
    expect(toplamaAsamasi(talep({ status: 'draft' }), false)).toBe(0);
    expect(toplamaAsamasi(talep({ status: 'rfq', rfqs: [{ supplierId: 'f1', sentAt: null, dueDate: '' }] }), false)).toBe(1);
    expect(toplamaAsamasi(talep({ status: 'rfq', rfqs: [{ supplierId: 'f1', sentAt: null, dueDate: '' }], quotes: [teklif('q1', 'f2', { k1: 100 })] }), false)).toBe(2);
    expect(toplamaAsamasi(talep({ status: 'rfq', rfqs: [{ supplierId: 'f1', sentAt: null, dueDate: '' }, { supplierId: 'f2', sentAt: '2026-11-02', dueDate: '' }] }), false)).toBe(2);
    expect(toplamaAsamasi(talep({ status: 'eval' }), false)).toBe(3);
    expect(toplamaAsamasi(talep({ status: 'approval' }), false)).toBe(4);
    expect(toplamaAsamasi(talep({ status: 'approval' }), true)).toBe(5);
    expect(toplamaAsamasi(talep({ status: 'ordered' }), false)).toBe(6);
  });
});

describe('karşılaştırma para birimi (4510)', () => {
  it('siparişte kararda USD kuru yok: USD seçilemez (bugünkü kur uydurulmaz); açık talepte Finans kuru', () => {
    S.settings = { ...DEFAULT_SETTINGS, currencies: { ...DEFAULT_SETTINGS.currencies, TRY: { rate: 1, monthly: 2 }, EUR: { rate: 50, monthly: 2 }, USD: { rate: 45, monthly: 2 } } };
    S.suppliers = {};
    bump();
    const sip = talep({ status: 'ordered', quotes: [teklif('q1', 'f1', { k1: 10 }, { currency: 'EUR', fxRate: 40 })] });
    expect(hedefKuru(sip, 'USD', S.settings)).toBeNull();
    expect(hedefKuru(talep(), 'USD', S.settings)).toBe(45);
  });
});

// 4508 D5: firmadan istenmeyen kalem "istenmedi" yazar; yalnız gösterimdir: tek tedarikçi uygunluğu bütün kalemlere göre kalır.
describe('istenmeyen kalem (4508 D5)', () => {
  it('seçimli istekte istenmeyen kalem istenmedi; bütün kalemlerin isteği ve isteği olmayan firma istenmedi değil', () => {
    const r = talep({ rfqs: [{ supplierId: 'f1', sentAt: null, dueDate: '', items: ['k1'] }, { supplierId: 'f2', sentAt: null, dueDate: '', items: null }] });
    expect(['k1', 'k2'].map((k) => ['f1', 'f2', 'f3'].map((f) => istenmedi(r, f, k)))).toEqual([[false, false, false], [true, false, false]]);
  });

  it('A yalnız K1 istendi ve ucuz: A tek başına en iyi olmaz (bütün kalemleri veren önce); K1 kalem bazlı bölmede A\'dan', () => {
    const r = talep({
      rfqs: [{ supplierId: 'fa', sentAt: null, dueDate: '', items: ['k1'] }, { supplierId: 'fb', sentAt: null, dueDate: '', items: null }],
      quotes: [teklif('qa', 'fa', { k1: 1 }), teklif('qb', 'fb', { k1: 100, k2: 100 })],
    });
    S.settings = { ...DEFAULT_SETTINGS }; bump();
    const ev = evaluate(r);
    expect(ev.ranking[0]!.q.id).toBe('qb');
    expect(ev.ranking.find((x) => x.q.id === 'qa')!.c.covered).toBe(1);
    expect(ev.split?.plan.assign).toEqual({ k1: 'qa', k2: 'qb' });
  });
});
