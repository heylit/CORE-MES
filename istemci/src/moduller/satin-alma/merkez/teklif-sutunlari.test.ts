import { beforeEach, describe, expect, it } from 'vitest';
import type { PurchaseRequest, Quote } from './tipler.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
import { S } from './store.ts';
import { firmaKartAdi } from './teklif-kaydi.ts';
import { teklifSatiri } from './teklif-listesi.ts';
import { fiyatSapmasi, kalemGecikmesi, masrafUyarilari, masrafYeri, teklifSutunlari } from './teklif-sutunlari.ts';
import { addDays, parseNum, todayStr } from './util.ts';

const teklif = (id: string, ek: Partial<Quote> = {}): Quote => ({
  id, supplierId: 'f1', supplierName: 'ORN Bir', date: '2026-12-05', validUntil: '', currency: 'TRY', fxRate: null, prices: { k1: 10 }, discountPct: 0, shipping: 0, otherCost: 0,
  deliveryTerm: '', deliveryIncluded: true, leadDays: 10, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '', ...ek,
});
const SECILI = { mode: 'single', quoteId: 'q', reason: '', by: '', decidedAt: '', approvals: [] };
const parca = (id: string, no: string, q: Quote, ek: object = {}): PurchaseRequest => ({
  id, no, title: 'ORN', status: 'approval', needDate: '', priority: 'normal', items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 1, unit: 'adet' }],
  rfqs: [], quotes: [q], log: [], createdAt: 1, award: { ...SECILI, quoteId: q.id }, ...ek,
}) as unknown as PurchaseRequest;
beforeEach(() => { S.suppliers = { f1: { id: 'f1', name: 'ORN Bir' } } as unknown as typeof S.suppliers; S.settings = { ...DEFAULT_SETTINGS }; S.materials = {}; });

describe('bölünen talepte masrafın yeri', () => {
  const kur = (bu: PurchaseRequest, oteki: PurchaseRequest) => { S.requests = { [bu.id]: bu, [oteki.id]: oteki }; return teklifSutunlari(bu, teklifSatiri(bu, todayStr(), true, firmaKartAdi)!.firmalar); };
  const M = { otherCost: 50 };
  const cift = (bu: Partial<Quote>, oteki: Partial<Quote>, ekBu: object = {}, ekOteki: object = {}) => {
    const a = parca('t1', 'ST-ORN-1', teklif('q1', bu), { ayrilma: { ayrilanlar: [{ id: 't2' }] }, ...ekBu }), b = parca('t2', 'ST-ORN-1-2', teklif('q2', oteki), ekOteki);
    const s = kur(a, b);
    return { r: a, s };
  };
  it('öteki parçanın kararındaysa bilgi, oradaki karar kalktıysa eksik tutar uyarısı', () => {
    let x = cift({}, M);
    expect(masrafYeri(x.r, x.s[0]!)).toEqual({ metin: 'Nakliyesi ve masrafı ST-ORN-1-2 talebinde', uyari: false });
    expect(masrafUyarilari(x.r)).toEqual([]);
    x = cift({}, M, {}, { status: 'cancelled' });
    expect(masrafYeri(x.r, x.s[0]!)?.uyari).toBe(true);
    expect(masrafUyarilari(x.r)[0]).toContain('oradaki karar kalktı; bu tutara girmedi');
  });
  it('iki kararda iki ayrı masraf uyarıdır; bu parça karara girmediyse ya da masraf aynıysa değildir', () => {
    let x = cift({ otherCost: 30 }, M);
    expect(masrafYeri(x.r, x.s[0]!)).toMatchObject({ uyari: true, metin: expect.stringContaining('aynı teslimatsa birinden çıkarın') as string });
    x = cift({ otherCost: 30 }, M, { award: null, status: 'eval' });
    expect(masrafYeri(x.r, x.s[0]!)).toBeNull();
    x = cift({}, {});
    expect(masrafYeri(x.r, x.s[0]!)).toBeNull();
  });
  it('firma yalnız bir parçada karta bağlandıysa masraf karşılaştırılamaz, kişiye söylenir', () => {
    const x = cift({ otherCost: 50 }, { ...M, supplierId: '' });
    expect(masrafUyarilari(x.r)).toEqual(['ORN Bir: Nakliyesi ve masrafı ST-ORN-1-2 talebindekiyle karşılaştırılamadı; elle bakın']);
    expect(masrafUyarilari(cift({}, { supplierId: '' }).r)).toEqual([]);
  });
  it('fiyata dahil nakliye masraf sayılmaz', () => {
    const x = cift({}, { shipping: 90, deliveryIncluded: true });
    expect(masrafYeri(x.r, x.s[0]!)).toBeNull();
  });
});

it('fiyat son alışın on katı ya da onda biriyse sorulur; arası, bilinmeyen ve sıfır sorulmaz', () => {
  expect([fiyatSapmasi(100, 10), fiyatSapmasi(1, 12.5)]).toEqual(['Son alıştan 10 kat yüksek; ondalık işaretini kontrol edin', 'Son alıştan 13 kat düşük; ondalık işaretini kontrol edin']);
  expect([fiyatSapmasi(99, 10), fiyatSapmasi(null, 10), fiyatSapmasi(10, null), fiyatSapmasi(0, 10), fiyatSapmasi(10, 0)]).toEqual([null, null, null, null, null]);
});

it('gecikme kalemin kendi termininden sayılır; kalemin termini yoksa teklifinkinden, ikisi de yoksa bilinmez', () => {
  const r = parca('t1', 'ST-ORN-1', teklif('q1'), { needDate: addDays(todayStr(), 5), award: null });
  const g = (q: Partial<Quote>) => kalemGecikmesi(r, teklif('q1', q), { id: 'k1' });
  expect([g({}), g({ lineTerms: { k1: { lead: 8 } } }), g({ lineTerms: { k1: { lead: 5 } } }), g({ leadDays: null })]).toEqual([5, 3, null, null]);
});

it('fiyat kutusu Türkçe ve İngilizce yazımı aynı okur; binlik nokta ondalık sayılmaz', () => {
  expect(['1.250', '12.5', '12,5', '1,250', '1.250,75', '1,250.75', '0.125', '1.250.000', '₺ 12,50'].map(parseNum)).toEqual([1250, 12.5, 12.5, 1.25, 1250.75, 1250.75, 0.125, 1250000, 12.5]);
  expect(['', 'abc', null].map(parseNum)).toEqual([null, null, null]);
});
