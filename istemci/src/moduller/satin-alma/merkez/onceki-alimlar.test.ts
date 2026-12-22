import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, bump } from './store.ts';
import './ui.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
import { oncekiAlimlar } from './onceki-alimlar.ts';
import type { PurchaseRequest } from './tipler.ts';

// 4681: önceki alımlar talebin sayfasındaki sekmenin ve talep edenin kalem tablosunun ortak hesabıdır. Veriler uydurmadır (ORN-).
const talep = (id: string, ek: Partial<PurchaseRequest>): PurchaseRequest => ({
  id, no: `ORN-${id}`, title: `ORN talep ${id}`, department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'draft',
  items: [], quotes: [], rfqs: [], log: [], createdAt: 1, award: null, ...ek,
});
const kalem = (id: string, malzeme: string | null, qty: number | null = 10) => ({ id, materialId: malzeme, name: `ORN ${malzeme ?? 'serbest'}`, spec: '', qty, unit: 'adet' });
const teklif = (id: string, firma: string, tarih: string, fiyatlar: Record<string, number>) =>
  ({ id, supplierId: firma, supplierName: `ORN F${firma}`, date: tarih, currency: 'TRY', payDays: 0, prices: fiyatlar }) as never;
const siparis = (id: string, tarih: string, fiyat: number, ek: Partial<PurchaseRequest> = {}) => talep(id, {
  status: 'received', items: [kalem(`${id}k`, 'm1')], quotes: [teklif(`${id}a`, '1', tarih, { [`${id}k`]: fiyat }), teklif(`${id}b`, '2', tarih, { [`${id}k`]: fiyat + 5 })],
  award: { mode: 'single', quoteId: `${id}a`, approvals: [], date: tarih, lessons: `ORN not ${id}` } as never, ...ek,
});
const kur = (...l: PurchaseRequest[]) => { S.requests = Object.fromEntries(l.map((r) => [r.id, r])); bump(); return l[0]!; };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse('2026-12-22T10:00:00+03:00'));
  S.settings = { ...DEFAULT_SETTINGS };
  S.materials = { m1: { id: 'm1', name: 'ORN m1', aliases: [] } as never };
  S.suppliers = { 1: { id: '1', name: 'ORN F1' }, 2: { id: '2', name: 'ORN F2' } } as never;
});
afterEach(() => { vi.useRealTimers(); S.requests = {}; S.materials = {}; S.suppliers = {}; bump(); });

describe('4681 önceki alımlar', () => {
  it('son alış en yeni siparişten gelir; tahmini tutar miktarla çarpılır; malzemesi ya da alışı olmayan kalem tahmine girmez', () => {
    const r = kur(talep('yeni', { items: [kalem('k1', 'm1', 4), kalem('k2', null, 4)] }), siparis('eski', '2026-08-01', 20), siparis('son', '2026-11-01', 30));
    const o = oncekiAlimlar(r);
    expect(o.kalemler[0]).toMatchObject({ malzemeId: 'm1', tahmini: 120, teklifKaydi: 4 });
    expect(o.kalemler[0]!.sonAlis).toMatchObject({ unitTRY: 30, supplier: 'ORN F1', date: '2026-11-01' });
    expect(o.kalemler[1]).toMatchObject({ malzemeId: null, sonAlis: null, ortalama: null, tahmini: null, teklifKaydi: 0 });
    expect(o.tahminiToplam).toBe(120);
  });

  it('talebin kendi alışı ve notu önceki sayılmaz; hiç alış yoksa toplam null', () => {
    const o = oncekiAlimlar(kur(siparis('tek', '2026-11-01', 30)));
    expect([o.kalemler[0]!.sonAlis, o.kalemler[0]!.tahmini, o.tahminiToplam, o.firmalar, o.notlar]).toEqual([null, null, null, [], []]);
  });

  it('firma seçilme sayısıyla sıralanır; aynı malzeme iki kalemdeyse bir kez sayılır', () => {
    const r = kur(talep('yeni', { items: [kalem('k1', 'm1'), kalem('k2', 'm1')] }), siparis('eski', '2026-08-01', 20), siparis('son', '2026-11-01', 30));
    expect(oncekiAlimlar(r).firmalar).toEqual([{ id: '1', ad: 'ORN F1', secilme: 2 }, { id: '2', ad: 'ORN F2', secilme: 0 }]);
  });

  it('notlar en yeni talepten başlar, en çok dördü gelir', () => {
    const eskiler = [1, 2, 3, 4, 5].map((n) => siparis(`s${String(n)}`, '2026-10-01', 10, { createdAt: n }));
    const r = kur(talep('yeni', { items: [kalem('k1', 'm1')] }), ...eskiler);
    expect(oncekiAlimlar(r).notlar.map((n) => [n.talepId, n.metin])).toEqual([['s5', 'ORN not s5'], ['s4', 'ORN not s4'], ['s3', 'ORN not s3'], ['s2', 'ORN not s2']]);
  });
});
