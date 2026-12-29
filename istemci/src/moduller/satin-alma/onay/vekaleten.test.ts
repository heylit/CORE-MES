import { beforeEach, describe, expect, it } from 'vitest';
import type { Approval, PurchaseRequest, Quote, Supplier } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, bump } from '../merkez/store.ts';
import { viewApproval, viewApprovals } from '../merkez/roles.ts';
import { kararVeren } from '../merkez/onaylayan.ts';

// 4421: vekaletle verilen kararın "vekaleten X adına" eki üç yerde: Son kararlarınız, onay kutusundaki geçmiş, Onaylandı satırı.
const teklif: Quote = {
  id: 'q1', supplierId: 'f1', supplierName: 'f1', date: '2026-09-01', validUntil: '', currency: 'TRY', fxRate: null,
  prices: { k1: 10 }, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
  leadDays: null, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
};
const onay = (ek: Partial<Approval>): Approval => ({ id: 'o1', at: 1_000, by: '7', name: 'Deneme Vekil', decision: 'approved', note: '', ...ek });
const talep = (onaylar: Approval[], status: PurchaseRequest['status'] = 'ordered'): PurchaseRequest => ({
  id: 'a', no: 'T-a', title: 'Deneme a', department: 'Bakım', requester: '', priority: 'normal', needDate: '', notes: '', status,
  items: [{ id: 'k1', materialId: null, name: 'Deneme kalem', spec: '', qty: 10, unit: 'adet' }],
  rfqs: [], quotes: [teklif], log: [], createdAt: 1,
  award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '2026-09-02', approvals: onaylar },
});
function kur(talepler: PurchaseRequest[]): void {
  S.requests = Object.fromEntries(talepler.map((t) => [t.id, t]));
  S.materials = {};
  S.suppliers = { f1: { id: 'f1', name: 'Deneme Tedarikçi' } as Supplier };
  S.settings = { ...DEFAULT_SETTINGS, approvalLimits: [{ max: null, role: 'Genel müdür' }] };
  S.me = { id: '7', email: '', name: 'Deneme Vekil' };
  bump();
}
const onayMetni = (r: PurchaseRequest): string => { const { ust, bilgi, olcut } = viewApproval(r); return ust + bilgi + olcut; };
const ciz = (html: string): HTMLElement => { const k = document.createElement('div'); k.innerHTML = html; return k; };
const EK = 'Deneme Vekil (vekaleten Deneme Müdür adına)';

beforeEach(() => kur([]));

describe('4421: vekaleten eki', () => {
  it('kararVeren: vekaletsiz kararda yalnız ad; ad boşsa yedek ad', () => {
    expect(kararVeren(onay({ vekaleten: 'Deneme Müdür' }))).toBe(EK);
    expect(kararVeren(onay({ vekaleten: null }))).toBe('Deneme Vekil');
    expect(kararVeren(onay({ name: '', vekaleten: 'Deneme Müdür' }), 'Yedek Ad')).toBe('Yedek Ad (vekaleten Deneme Müdür adına)');
  });

  it('Son kararlarınız satırında vekaletli karar eki taşır', () => {
    kur([talep([onay({ vekaleten: 'Deneme Müdür', note: 'uygun' })])]);
    const son = [...ciz(viewApprovals()).querySelectorAll('.jobs')].find((b) => b.textContent?.includes('Son kararlarınız'));
    expect(son?.querySelector('.job .sub')?.textContent).toContain(`${EK}: uygun`);
  });

  it('Onaylandı satırı ve karar kutusundaki önceki kararlar vekaletli kararda eki, vekaletsizde yalnız adı yazar', () => {
    const k = ciz(onayMetni(talep([onay({ vekaleten: 'Deneme Müdür' })])));
    expect(k.querySelector('.nextline.done')?.textContent).toContain(EK);
    const onceki = ciz(onayMetni(talep([onay({ vekaleten: 'Deneme Müdür', decision: 'rejected', note: 'vade' }), onay({ vekaleten: null })])));
    expect(onceki.querySelector('.sa-oy-gecmis')?.textContent).toContain(EK);
    const d = ciz(onayMetni(talep([onay({ vekaleten: null })])));
    expect(d.querySelector('.nextline.done')?.textContent).toContain('Deneme Vekil');
    expect(d.querySelector('.nextline.done')?.textContent).not.toContain('vekaleten');
  });
});
