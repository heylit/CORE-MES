import { beforeEach, describe, expect, it } from 'vitest';
import type { Approval, PurchaseRequest, Quote, Supplier } from './tipler.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, bump } from './store.ts';
import { viewApproval } from './roles.ts';

// 4440 a: onay içi tek kart (düzen A). Kişi ve firma adları uydurmadır.
const teklif = (id: string, firma: string, fiyat: Record<string, number>): Quote => ({
  id, supplierId: firma, supplierName: firma, date: '2026-09-01', validUntil: '', currency: 'TRY', fxRate: null,
  prices: fiyat, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
  leadDays: 7, payDays: 30, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
});
const KALEMLER = [
  { id: 'k1', materialId: null, name: 'Deneme rulman', spec: '', qty: 40, unit: 'adet' },
  { id: 'k2', materialId: null, name: 'Deneme pul', spec: '', qty: 20, unit: 'adet' },
];
function talep(ek: Partial<PurchaseRequest> = {}, onaylar: Approval[] = []): PurchaseRequest {
  return {
    id: 'a', no: 'T-a', title: 'Deneme a', department: 'Bakım', requester: '', priority: 'normal', needDate: '', notes: '', status: 'approval',
    items: KALEMLER, rfqs: [], log: [], createdAt: 1,
    quotes: [teklif('q1', 'f1', { k1: 85, k2: 110 }), teklif('q2', 'f2', { k1: 92, k2: 105 })],
    award: { mode: 'single', quoteId: 'q1', reason: 'En uygun fiyat', by: '', decidedAt: '2026-09-02', approvals: onaylar },
    ...ek,
  };
}
function kur(r: PurchaseRequest): HTMLElement {
  S.requests = { [r.id]: r };
  S.materials = {};
  S.suppliers = { f1: { id: 'f1', name: 'Deneme A' } as Supplier, f2: { id: 'f2', name: 'Deneme B' } as Supplier };
  S.settings = { ...DEFAULT_SETTINGS, approvalLimits: [{ max: null, role: 'Genel müdür' }] };
  S.me = { id: '7', email: '', name: 'Deneme Onaycı' };
  bump();
  const k = document.createElement('div');
  k.innerHTML = viewApproval(r);
  return k;
}
const kalemSatirlari = (k: HTMLElement) => [...k.querySelectorAll('.sa-oi-kalemler tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent?.replace(/\s+/g, ' ').trim()));

beforeEach(() => { S.requests = {}; });

describe('4440 a: onay içi tek kart', () => {
  it('bekleyen kararda şerit (tutar, tedarikçi, gereken onay, gerekçe), Not ve üç düğme kartta; kalem tablosu seçilen fiyat ve diğer tekliflerle fark', () => {
    const k = kur(talep());
    const serit = k.querySelector('.sa-oi-serit')!.textContent!.replace(/\s+/g, ' ');
    expect(serit).toContain('5.600');
    expect(serit).toContain('Deneme A');
    expect(serit).toContain('termin 7 gün');
    expect(serit).toContain('Genel müdür');
    expect(k.querySelector('.sa-oi-gerekce')?.textContent).toContain('En uygun fiyat');
    const karar = k.querySelector('.sa-oi-karar')!;
    expect(karar.querySelector('#ap-note')).not.toBeNull();
    expect(karar.querySelector('#ap-onayla[data-act="approve"]')?.getAttribute('data-onay-eylemi')).toBe('onayla');
    expect(karar.querySelector('[data-act="reject"]')).not.toBeNull();
    expect(karar.querySelector('[data-act="oneri-penceresi"]')).not.toBeNull();
    expect(kalemSatirlari(k)).toEqual([
      ['Deneme rulman', '40 adet', 'Deneme A', '85,00 ₺', '3.400 ₺', 'en ucuz'],
      ['Deneme pul', '20 adet', 'Deneme A', '110,00 ₺', '2.200 ₺', 'Deneme B 100 ₺ ucuz'],
    ]);
    // Telefon alt çubuğu yalnız bekleyende; ret orada pencereyle not ister.
    expect(k.querySelector('.sa-oy-alt [data-act="ret-penceresi"]')).not.toBeNull();
  });

  it('teklif kartları, onay geçmişi ve hareketler kapalı Ayrıntılar içinde; bugünkü "Satın almanın kararı" kartı ve yan kutu yok', () => {
    const k = kur(talep());
    const ayrinti = k.querySelector<HTMLDetailsElement>('details.sa-oi-ayrinti')!;
    expect(ayrinti.open).toBe(false);
    expect(ayrinti.querySelector('.sa-oy-gecmis, .small.muted')).not.toBeNull();
    expect(ayrinti.textContent).toContain('Deneme B');
    expect(k.querySelector('.appr-main, .sa-oy-yan')).toBeNull();
    expect(k.textContent).not.toContain('Satın almanın kararı');
  });

  it('kararlanmış onayda düğme ve Not yok; kart onay geçmişini gösterir; alt çubuk yok', () => {
    const k = kur(talep({ status: 'ordered' }, [{ id: 'o1', at: Date.parse('2026-09-03T10:00:00'), by: '9', name: 'Deneme Müdür', decision: 'approved', note: 'uygun' }]));
    expect(k.querySelector('[data-act="approve"], [data-act="reject"], #ap-note, .sa-oy-alt')).toBeNull();
    expect(k.querySelector('.sa-oi-gecmis')?.textContent).toContain('Deneme Müdür');
    expect(k.querySelector('.sa-oi-gecmis')?.textContent).toContain('uygun');
  });

  // Talep onaydayken son karar onaylı ise (sipariş bekliyor) beklemede değildir: talep durumu tek başına yetmez.
  it('talep hâlâ onaydayken onaylanmış kararda düğme, Not ve alt çubuk yok; "Onaylandı" satırı var', () => {
    const k = kur(talep({ status: 'approval' }, [{ id: 'o1', at: Date.parse('2026-09-03T10:00:00'), by: '9', name: 'Deneme Müdür', decision: 'approved', note: '' }]));
    expect(k.querySelector('[data-act="approve"], [data-act="reject"], [data-act="ret-penceresi"], #ap-note, .sa-oy-alt')).toBeNull();
    expect(k.querySelector('.nextline.done')?.textContent).toContain('Onaylandı');
    expect(k.querySelector('.sa-oi-gecmis')?.textContent).toContain('Deneme Müdür');
  });

  it('sipariş önerisi olan talepte öneri kutusu tek kartın üstünde, ikisi birlikte', () => {
    const r = talep({ siparisOnerisi: {
      tur: 'siparis-ver', paylar: [], basliklar: [], onayliTutar: 5600, yeniTutar: 6100, yeniFirmalar: [], gerekce: 'Deneme fiyat artışı',
      onerenId: '9', onerenAdi: 'Deneme Öneren', zaman: Date.parse('2026-09-04T08:00:00'),
    } } as unknown as Partial<PurchaseRequest>);
    const k = kur(r);
    const oneri = k.querySelector('[data-sa-siparis-onerisi]');
    expect(oneri?.textContent).toContain('Deneme fiyat artışı');
    const kart = k.querySelector('.sa-oi');
    expect(kart).not.toBeNull();
    expect(oneri!.compareDocumentPosition(kart!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(k.querySelector('.sa-oi-kalemler')).not.toBeNull();
  });

  it('bölünmüş kararda her kalem kendi tedarikçisi ve tutarıyla; şeritte tedarikçi sayısı; dağılım matrisi Ayrıntılar içinde', () => {
    const k = kur(talep({ award: { mode: 'split', quoteId: null, splits: { k1: 'q1', k2: 'q2' }, reason: '', by: '', decidedAt: '2026-09-02', approvals: [] } }));
    expect(k.querySelector('.sa-oi-serit')?.textContent).toContain('2 tedarikçi');
    expect(kalemSatirlari(k).map((s) => [s[2], s[4], s[5]])).toEqual([['Deneme A', '3.400 ₺', 'en ucuz'], ['Deneme B', '2.100 ₺', 'en ucuz']]);
    expect(k.querySelector('details.sa-oi-ayrinti [data-sa-onay-dagilimi]')).not.toBeNull();
  });

  it('önerilen teklif seçilmeyip gerekçe yazılmamışsa uyarı; tek teklifte "tek teklif"', () => {
    const k = kur(talep({ award: { mode: 'single', quoteId: 'q2', reason: '', by: '', decidedAt: '2026-09-02', approvals: [] } }));
    expect(k.querySelector('.sa-oi-gerekce')?.textContent).toContain('Önerilen teklif seçilmedi');
    const tek = kur(talep({ quotes: [teklif('q1', 'f1', { k1: 85, k2: 110 })] }));
    expect(kalemSatirlari(tek).map((s) => s[5])).toEqual(['tek teklif', 'tek teklif']);
  });
});
