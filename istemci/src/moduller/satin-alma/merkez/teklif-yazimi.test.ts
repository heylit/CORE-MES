import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from './constants.ts';
import { alanHatasi, BOS_KALEM, gecerliKosul, hepsineUygula, istenmedi, kalemleriYaz, kalemYazimi, kendiKosulundaKalan, kosuluDegisenler, taslakHatasi, teklifTaslagi, type KalemYazimi } from './teklif-yazimi.ts';
import { topluKayit, type TopluSutun } from './toplu-teklif.ts';
import type { PurchaseRequest, Quote, Settings } from './tipler.ts';

const set: Settings = { ...DEFAULT_SETTINGS, minQuotes: 2, ratesDate: '2026-12-05' };
const items = ['k1', 'k2', 'k3'].map((id) => ({ id, materialId: null, name: `ORN-${id}`, spec: '', qty: 10, unit: 'adet' }));
const teklif = (ek: Partial<Quote> = {}): Quote => ({
  id: 'q1', supplierId: 'f1', supplierName: 'ORN Bir', date: '2026-12-05', validUntil: '', currency: 'TRY', fxRate: null, prices: { k1: 100, k2: 50 }, discountPct: 0, shipping: 0, otherCost: 0,
  deliveryTerm: 'ORN depo', deliveryIncluded: true, leadDays: 10, payDays: 30, advancePct: 0, warrantyMonths: null, compliant: true, note: '', ...ek,
});
const talep = (quotes: Quote[]): PurchaseRequest => ({ id: 't1', no: 'ST-ORN-1', title: 'ORN', status: 'eval', items, rfqs: [], quotes, log: [], createdAt: 1, award: null } as unknown as PurchaseRequest);
const y = (ek: Partial<KalemYazimi>): KalemYazimi => ({ ...BOS_KALEM, ...ek });
const c = (ek: Partial<Quote> = {}): TopluSutun => teklifTaslagi(teklif(ek), 'f1', '', set);
const kaydet = (q: Quote, t: TopluSutun) => topluKayit(talep([q]), [t], set, {}, () => 'ORN Bir');

describe('kalem yazımı', () => {
  it('kutu yalnız kalemin kendi koşulunu gösterir; genelle aynı değer boş görünür, 0 gün peşin olarak görünür', () => {
    expect(kalemYazimi(teklif({ lineTerms: { k1: { pay: 0, lead: 10, disc: 5 }, k2: { pay: 60, term: 'ORN kargo' } } }), 'k1')).toEqual(y({ fiyat: '100', pay: '0', isk: '5' }));
    expect(kalemYazimi(teklif({ lineTerms: { k2: { pay: 60, term: 'ORN kargo' } } }), 'k2')).toEqual(y({ fiyat: '50', pay: '60', term: 'ORN kargo' }));
    expect(kalemYazimi(teklif(), 'k3')).toEqual(BOS_KALEM);
  });
  it('sıfır peşin kalır, silinen kutu genele döner', () => {
    const t = kalemleriYaz(c({ lineTerms: { k1: { pay: 60 }, k2: { pay: 60 } } }), items, { k1: y({ fiyat: '100', pay: '0' }), k2: y({ fiyat: '50' }) });
    expect([gecerliKosul(t, 'k1').pay, gecerliKosul(t, 'k2').pay]).toEqual([0, 30]);
    expect([t.lineTerms!.k1!.pay, t.lineTerms!.k2!.pay, t.payDays]).toEqual([0, null, 30]);
  });
  it('kalemin koşulu değişince teklifin geneli ve öteki kalem değişmez', () => {
    const t = kalemleriYaz(c(), items, { k1: y({ fiyat: '100', lead: '25', pay: '60', term: 'ORN kargo', isk: '3' }) });
    expect([t.leadDays, t.payDays, t.deliveryTerm]).toEqual([10, 30, 'ORN depo']);
    expect(gecerliKosul(t, 'k1')).toEqual({ lead: 25, pay: 60, term: 'ORN kargo', disc: 3 });
    expect(gecerliKosul(t, 'k2')).toEqual({ lead: 10, pay: 30, term: 'ORN depo', disc: 0 });
  });
  it('fiyatı hiç olmayan teklifte ilk yazılan kalemin koşulu genel olur', () => {
    const t = kalemleriYaz(teklifTaslagi(null, 'f2', '', set), items, { k1: y({ fiyat: '9', lead: '7', pay: '45' }), k2: y({ fiyat: '8', pay: '60' }) });
    expect([t.leadDays, t.payDays, t.lineTerms]).toEqual([7, 45, { k1: { disc: null, lead: null, pay: null, term: null }, k2: { disc: null, lead: null, pay: 60, term: null } }]);
  });
  it('silinen fiyat basamağı, en az miktarı ve koşulu da kaldırır; dokunulmayan uzun fiyat yuvarlanmaz', () => {
    const t = kalemleriYaz(c({ prices: { k1: 1.23456789, k2: 50 }, tiers: { k2: [{ min: 20, price: 40 }] }, minQty: { k2: 5 }, lineTerms: { k2: { pay: 60 } } }), items, { k1: { ...kalemYazimi(teklif({ prices: { k1: 1.23456789 } }), 'k1'), pay: '90' }, k2: BOS_KALEM });
    expect([t.prices, t.tiers, t.minQty, t.lineTerms!.k2]).toEqual([{ k1: 1.23456789 }, {}, {}, undefined]);
  });
  it('bütün kalemlere uygula geneli yazar, kendi değerlerini kaldırır, satır iskontosuna dokunmaz', () => {
    const once = c({ lineTerms: { k1: { pay: 60, disc: 5 } } }), sonra = hepsineUygula(once, y({ fiyat: '50', pay: '45', lead: '12' }));
    expect([sonra.payDays, sonra.leadDays, sonra.deliveryTerm]).toEqual([45, 12, 'ORN depo']);
    expect(gecerliKosul(sonra, 'k1')).toEqual({ lead: 12, pay: 45, term: 'ORN depo', disc: 5 });
    expect(kosuluDegisenler(once, sonra)).toEqual(['k1', 'k2']);
    expect(kendiKosulundaKalan(once, 'pay')).toBe(1);
  });
});

describe('denetim ve kayıt', () => {
  it('alan sınırları', () => {
    expect([alanHatasi('fiyat', '0'), alanHatasi('pay', '0'), alanHatasi('term', 'x'), alanHatasi('lead', '')]).toEqual([null, null, null, null]);
    for (const [a, m] of [['fiyat', 'abc'], ['fiyat', '-1'], ['pay', '1,5'], ['lead', '3651'], ['isk', '101'], ['min', '0']] as const) expect(alanHatasi(a, m), `${a} ${m}`).not.toBeNull();
  });
  it('teklifin son fiyatı silinemez', () => {
    const t = kalemleriYaz(c(), items, { k1: BOS_KALEM, k2: BOS_KALEM });
    expect(taslakHatasi([t], set)).toContain('son fiyatı silinemez');
    expect(taslakHatasi([kalemleriYaz(c(), items, { k1: BOS_KALEM })], set)).toBeNull();
  });
  it('yalnız kalem koşulu değişen teklif de yazılır; değişmeyen yazılmaz, tutar değişmediyse revizyon artmaz', () => {
    const q = teklif({ lineTerms: { k1: { pay: 60, lead: null } } });
    expect(kaydet(q, teklifTaslagi(q, 'f1', '', set)).guncellenen).toBe(0);
    const k = kaydet(q, kalemleriYaz(teklifTaslagi(q, 'f1', '', set), items, { k1: y({ fiyat: '100', pay: '90' }) }));
    expect([k.guncellenen, k.talep.quotes[0]!.lineTerms!.k1!.pay, k.talep.quotes[0]!.revisions]).toEqual([1, 90, 0]);
  });
  it('istenmeyen kalem yalnız seçimli istekte ayrılır', () => {
    const r = { rfqs: [{ supplierId: 'f1', sentAt: '', dueDate: '', items: ['k1'] }, { supplierId: 'f2', sentAt: '', dueDate: '' }] } as unknown as PurchaseRequest;
    expect([istenmedi(r, 'f1', 'k1'), istenmedi(r, 'f1', 'k2'), istenmedi(r, 'f2', 'k2')]).toEqual([false, true, false]);
  });
});
