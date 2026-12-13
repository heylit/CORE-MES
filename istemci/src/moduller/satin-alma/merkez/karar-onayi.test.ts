import { describe, expect, it } from 'vitest';
import { kararOnayiKaydi } from './karar-onayi.ts';
import type { PurchaseRequest } from './tipler.ts';

const talep = (): PurchaseRequest => ({
  id: 't1', no: 'T-1', title: 'Deneme', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'approval',
  items: [], rfqs: [], quotes: [], log: [], createdAt: 1,
  award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '2026-09-02', approvals: [] },
});
const ben = { id: '7', name: 'Deneme Onaycı' };

describe('4436: karar onayı kaydı (ayrıntı ve Onaylar tablosu ortak)', () => {
  it('onay defterine onay ekler, durum değişmez, girdi değişmez', () => {
    const r = talep();
    const n = kararOnayiKaydi(r, 'onay', 'uygun', ben);
    expect(n.award?.approvals?.map((a) => [a.decision, a.note, a.by, a.name])).toEqual([['approved', 'uygun', '7', 'Deneme Onaycı']]);
    expect(n.status).toBe('approval');
    expect(r.award?.approvals).toEqual([]);
  });
  it('ret talebi değerlendirmeye döndürür', () => {
    const n = kararOnayiKaydi(talep(), 'ret', 'vade kısa', ben);
    expect(n.award?.approvals?.at(-1)?.decision).toBe('rejected');
    expect(n.status).toBe('eval');
  });
});
