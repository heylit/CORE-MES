import { afterEach, describe, expect, it } from 'vitest';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, V } from './store.ts';
import './ui.ts';
import { talepYonu } from './bagla.ts';
import type { PurchaseRequest } from './tipler.ts';

// 4467 D4b, 4681: talebe gidiş aşamasının sayfasına yönlenir; satın almacının ayrı talep sayfası yoktur. Veriler uydurmadır (ORN-).
let sira = 0;
const talep = (status: PurchaseRequest['status'], ek: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  id: `t-sade-${String(++sira)}`, no: 'ST-ORN-4467', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status,
  items: [{ id: 'k1', name: 'ORN kalem A', spec: '', qty: 10, unit: 'adet' }], quotes: [], rfqs: [], log: [], ...ek,
} as unknown as PurchaseRequest);
const onay = (decision: 'approved' | 'rejected') => ({ award: { mode: 'single', quoteId: 'qa', approvals: [{ decision, by: 'ORN onaylayan', at: '2026-10-06' }] } as never });

afterEach(() => { V.tab = null; V.id = null; S.requests = {}; S.ready = false; });

describe('4467 D4b talebin gideceği yer (talepYonu)', () => {
  it('bölüme ve talebin durumuna göre', () => {
    const t = talep('eval');
    // Teklif toplama sayfasında talep yerinde açılır.
    expect(talepYonu(t, 'items', true)).toBeNull();
    // Kalemler, geçmiş ve öğrenilenler ile iptal talep talebin sayfasında.
    expect(talepYonu(t, 'items', false)).toBe('talep');
    expect(talepYonu(t, 'log', false)).toBe('talep');
    expect(talepYonu(talep('ordered'), 'lessons', false)).toBe('talep');
    expect(talepYonu(talep('cancelled'), 'rfq', false)).toBe('talep');
    // Sipariş verilmiş talep siparişin sayfasında.
    expect(talepYonu(talep('ordered'), null, false)).toBe('siparis');
    expect(talepYonu(talep('received'), 'compare', false)).toBe('siparis');
    // Teklif, karşılaştırma ve benzetim bölümleri ile teklif ve değerlendirme durumu teklif toplamada.
    for (const b of ['rfq', 'quotes', 'compare', 'sim']) expect(talepYonu(talep('draft'), b, false)).toBe('toplama');
    expect(talepYonu(talep('rfq'), null, false)).toBe('toplama');
    expect(talepYonu(t, null, false)).toBe('toplama');
    // Onayda: onaylanmış ve siparişi verilecek karar sipariş penceresi; bekleyen onay teklif toplamadaki onay bölümü.
    expect(talepYonu(talep('approval', onay('approved')), null, false)).toBe('pencere');
    expect(talepYonu(talep('approval', { award: { mode: 'single', quoteId: 'qa', approvals: [] } as never }), null, false)).toBe('toplama');
    // Taslak (bölümsüz) talebin sayfasında.
    expect(talepYonu(talep('draft'), null, false)).toBe('talep');
  });
});
