import { describe, expect, it } from 'vitest';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { dstr } from '../merkez/util.ts';
import { reqTable } from '../merkez/views.ts';

// 3710 (karar: tüm satın alma talep listelerinde): talebin açıldığı gün ayrı sütun; kayıt zamanı yoksa "–".
// 4417: merkezin Talepler listesi ve hücresi kalktı; talep tarihi Talepler tek tablosunda ve malzeme hafızasında kalır.
const ogle = (gun: string) => new Date(`${gun}T12:00:00`).getTime();
function talep(id: string, no: string, createdAt: number): PurchaseRequest {
  return {
    id, no, title: `ORN talep ${no}`, department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'rfq',
    items: [{ id: `${id}-k`, materialId: null, name: 'ORN kalem', spec: '', qty: 1, unit: 'adet' }],
    rfqs: [], quotes: [], log: [], createdAt, award: null,
  };
}

describe('3710 talep tarihi', () => {
  it('malzeme hafızasındaki talep tablosu (reqTable): tam tabloda sütun var, sıkışık tabloda yok', () => {
    const r = talep('c', 'ORN-3', ogle('2026-11-18'));
    const tam = reqTable([r]);
    expect(tam).toContain('Talep tarihi');
    expect(tam).toContain('18.11.2026');
    expect(reqTable([r], true)).not.toContain('Talep tarihi');
    expect(dstr(new Date(ogle('2026-11-18')))).toBe('2026-11-18');
  });
});
