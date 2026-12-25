import { beforeEach, describe, expect, it } from 'vitest';
import type { PurchaseRequest, Quote } from './tipler.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
import { S, bump } from './store.ts';
import { teklifGorunumu, type TeklifTaslagi } from './teklif-taslagi.ts';
import { tekliftenSutun, topluBos } from './toplu-teklif.ts';

// 5130: giriş açıkken tablo, kayıtlı teklif yerine yazılan sütunla hesaplanır.
const teklif = (id: string, firma: string, fiyat: number, ek: Partial<Quote> = {}): Quote => ({
  id, supplierId: firma, supplierName: firma, date: '2026-12-05', validUntil: '', currency: 'TRY', fxRate: null, prices: { k1: fiyat }, discountPct: 0, shipping: 0,
  otherCost: 0, deliveryTerm: '', deliveryIncluded: true, leadDays: 10, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '', ...ek,
});
const talep = (quotes: Quote[]): PurchaseRequest => ({
  id: 'tg1', no: 'ST-ORN-1', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'eval',
  items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }], rfqs: [], quotes, log: [], createdAt: 1, award: null,
} as PurchaseRequest);
const set = { ...DEFAULT_SETTINGS, currencies: { TRY: { rate: 1, monthly: 0 } }, ratesDate: '2026-12-01' } as typeof DEFAULT_SETTINGS;
const hesap = (r: PurchaseRequest, t: TeklifTaslagi | null) => teklifGorunumu(r, t, ['f1', 'f2', 'f3'], true, 'TRY', '2026-12-25', set);
const sart = (g: ReturnType<typeof hesap>, ad: string) => g.sartlar.find((x) => x.anahtar === ad)!.hucreler;
beforeEach(() => { S.settings = set; S.requests = {}; S.suppliers = {}; bump(); });

describe('teklif taslağıyla karşılaştırma (5130)', () => {
  it('kayıtlı teklifin yerine sütun hesaba girer, talep değişmez; ardışık sürüm eski hesabı göstermez', () => {
    const r = talep([teklif('q1', 'f1', 10), teklif('q2', 'f2', 12)]), once = structuredClone(r);
    const sutun = tekliftenSutun(r.quotes![1]!, set);
    expect(hesap(r, { firmaId: 'f2', sutun, surum: 1 }).matris[0]!.hucreler.f1!.bugunEnIyi).toBe(true);
    sutun.prices.k1 = 8;
    const g = hesap(r, { firmaId: 'f2', sutun, surum: 2 });
    expect([g.matris[0]!.hucreler.f1!.bugunEnIyi, g.matris[0]!.hucreler.f2!.bugunEnIyi, g.matris[0]!.hucreler.f2!.fiyat]).toEqual([false, true, 8]);
    expect(r).toEqual(once);
    expect(hesap(r, null).matris[0]!.hucreler.f2!.fiyat).toBe(12);
  });
  it('fiyatı girilmemiş yeni teklif karşılaştırmaya girmez, fiyatla girer', () => {
    const r = talep([teklif('q1', 'f1', 10)]), sutun = topluBos(set, 'f3');
    expect(hesap(r, { firmaId: 'f3', sutun, surum: 3 }).matris[0]!.hucreler.f3!.teklif).toBeNull();
    sutun.prices.k1 = 9;
    expect(hesap(r, { firmaId: 'f3', sutun, surum: 4 }).matris[0]!.hucreler.f3!.bugunEnIyi).toBe(true);
  });
  it('dövizde kur yoksa taslak ucuz görünmez: TL satırları "kur yok", işaret ötekiler arasında; kur yazılınca karşılaştırılır', () => {
    const r = talep([teklif('q1', 'f1', 100), teklif('q2', 'f2', 120)]);
    const sutun = { ...topluBos(set, 'f3'), currency: 'EUR' as const, prices: { k1: 5 } };
    const g = hesap(r, { firmaId: 'f3', sutun, surum: 5 });
    const h = g.matris[0]!.hucreler;
    expect([g.kurYok, h.f3!.fiyat, h.f3!.bugunBirim, h.f3!.bugunEnIyi, h.f1!.bugunEnIyi]).toEqual([true, 5, null, false, true]);
    expect(sart(g, 'toplam-tl').f3!.metin).toBe('kur yok');
    expect([sart(g, 'net').f1!.enIyi, sart(g, 'net').f3!.enIyi]).toEqual([true, false]);
    expect(sart(g, 'toplam').f3!.metin).toContain('10,00');
    const kurlu = hesap(r, { firmaId: 'f3', sutun: { ...sutun, fxRate: 10 }, surum: 6 });
    expect([kurlu.kurYok, kurlu.matris[0]!.hucreler.f3!.bugunBirim, kurlu.matris[0]!.hucreler.f3!.bugunEnIyi]).toEqual([false, 50, true]);
  });
  it('kursuz döviz: nakliye ve toplam satırında işaret ötekilerden hesaplanır, hedef para karşılığı yazılmaz', () => {
    const r = talep([teklif('q1', 'f1', 100, { deliveryIncluded: false, shipping: 50 }), teklif('q2', 'f2', 120, { deliveryIncluded: false, shipping: 80 })]);
    const sutun = { ...topluBos(set, 'f3'), currency: 'EUR' as const, prices: { k1: 5 }, deliveryIncluded: false, shipping: 2 };
    const g = hesap(r, { firmaId: 'f3', sutun, surum: 7 });
    for (const ad of ['nakliye', 'toplam']) expect(sart(g, ad).f3!.enIyi, ad).toBe(false);
    expect(sart(g, 'nakliye').f1!.enIyi).toBe(true);
    const h = g.matris[0]!.hucreler.f3!;
    expect([h.tl, h.sonAlis, h.hedefFiyat]).toEqual([null, null, null]);
  });
  it('aynı tedarikçinin ikinci teklifi taslakla yan yana hesaba girmez', () => {
    const r = talep([teklif('q1', 'f1', 10), teklif('q2', 'f2', 12), teklif('q3', 'f2', 5)]);
    const g = hesap(r, { firmaId: 'f2', sutun: tekliftenSutun(r.quotes![1]!, set), surum: 8 });
    expect([g.matris[0]!.hucreler.f2!.fiyat, g.matris[0]!.hucreler.f1!.bugunEnIyi]).toEqual([12, true]);
  });
});
