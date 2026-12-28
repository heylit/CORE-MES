import { describe, expect, it } from 'vitest';
import type { PurchaseRequest, RequestItem } from './tipler.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { bolmeKapaliNedeni, bolunemezNedeni, bolunmusTalep } from './kalem-kalem.ts';

const kalem = (ek: Partial<RequestItem> = {}): RequestItem => ({ id: 'k1', name: 'Deneme kalem', spec: '', qty: 10, unit: 'adet', ...ek } as RequestItem);
const talep = (ek: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  id: 't-kural', no: 'ST-2026-003', title: 'Deneme', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'eval',
  items: [kalem()],
  quotes: [
    { id: 'qa', supplierId: '3', date: '2026-10-05', currency: 'TRY', prices: { k1: 100 } },
    { id: 'qb', supplierId: '4', date: '2026-10-05', currency: 'TRY', prices: { k1: 120 } },
  ],
  rfqs: [], log: [],
  ...ek,
} as unknown as PurchaseRequest);

describe('3442-5 bölme kuralları', () => {
  it('bağlı kalem, birleştirilen talebin kaynak kalemi ve miktarsız kalem bölünmez', () => {
    expect(bolunemezNedeni(kalem({ sabit: 'bag' }))).toMatch(/bağlı kalem bölünemez/);
    expect(bolunemezNedeni(kalem({ sabit: 'kaynak' }))).toMatch(/Birleştirilen talebin kalemi bölünemez/);
    expect(bolunemezNedeni(kalem({ qty: 0 }))).toMatch(/Miktarı girilmemiş/);
    expect(bolunemezNedeni(kalem())).toBeNull();
  });

  it('sipariş verilmiş ya da kapanmış talepte bölme kapalıdır', () => {
    expect(bolmeKapaliNedeni(talep({ status: 'ordered' }))).toMatch(/Sipariş verildi/);
    expect(bolmeKapaliNedeni(talep({ status: 'received' }))).toMatch(/Sipariş verildi/);
    expect(bolmeKapaliNedeni(talep({ status: 'eval' }))).toBeNull();
  });

  it('Böl karar vermez: eski karar düşer, bölünen satırlar kendi tedarikçisine atanır, öteki kalem atanmaz', () => {
    const r = talep({
      items: [kalem(), kalem({ id: 'k2', name: 'Öteki kalem', qty: 3 })],
      award: { mode: 'single', quoteId: 'qa', reason: '', by: 'Deneme', decidedAt: '2026-10-12', approvals: [] } as unknown as PurchaseRequest['award'],
    });
    const { talep: n, atama, metin } = bolunmusTalep(r, 'k1', { qa: 6, qb: 4 });
    expect(n.award).toBeNull();
    const [a, b] = n.items;
    expect(n.items.map((x) => x.qty)).toEqual([6, 4, 3]);
    expect(atama).toEqual({ [a!.id]: 'qa', [b!.id]: 'qb' });
    expect(metin).toContain('Deneme kalem 10 → 6');
  });

  it('bölünen kalemin vadesi, termini, teslimat türü ve satır iskontosu iki satırda da kalır (5448)', () => {
    const r = talep();
    r.quotes[0]!.lineTerms = { k1: { disc: 5, lead: 12, pay: 60, term: 'Fabrikada teslim' } };
    const { talep: n } = bolunmusTalep(r, 'k1', { qa: 6, qb: 4 });
    const q = n.quotes[0]!;
    expect(n.items.map((x) => q.lineTerms?.[x.id])).toEqual(Array(2).fill({ disc: 5, lead: 12, pay: 60, term: 'Fabrikada teslim' }));
    expect(q.lineTerms).not.toHaveProperty('k1');
  });
});
