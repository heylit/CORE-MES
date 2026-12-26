import { beforeEach, describe, expect, it } from 'vitest';
import type { PurchaseRequest, Settings, Supplier } from './tipler.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, bump } from './store.ts';
import { pazarlikIndirimi, pazarlikToplami } from './calc.ts';
import { viewReports } from './memory.ts';

// Tedarikçi ve kalem uydurmadır.
const AYAR: Settings = { ...structuredClone(DEFAULT_SETTINGS), currencies: { TRY: { rate: 1, monthly: 0 } } as unknown as Settings['currencies'] };
const KALEM = [{ id: 'i1', name: 'Kalem 1', qty: 10, unit: 'adet' }];
const ucuz = { id: 'q1', supplierId: 's1', currency: 'TRY', prices: { i1: 100 }, discountPct: 0, shipping: 0, deliveryIncluded: true, otherCost: 0, advancePct: 0, payDays: 0, leadDays: 7, warrantyMonths: 0, compliant: true };
const pahali = { ...ucuz, id: 'q2', supplierId: 's2', prices: { i1: 130 } };
const talep = (secilen: string) => ({
  id: 'r1', no: 'T', title: 'Deneme', status: 'ordered', items: KALEM, quotes: [ucuz, pahali], updatedAt: 1,
  award: { mode: 'single', quoteId: secilen, approvals: [] },
}) as unknown as PurchaseRequest;

beforeEach(() => {
  S.settings = structuredClone(AYAR);
  S.requests = {}; S.materials = {};
  S.suppliers = { s1: { id: 's1', name: 'Deneme A' }, s2: { id: 's2', name: 'Deneme B' } } as unknown as Record<string, Supplier>;
  S.ready = true;
  bump();
});

// 2477-1 a, 4921 SA-11: aynı alımın tasarrufu Raporlar'da tekliflerin ortalamasına, Analiz'de en ucuz öteki teklife göre iki ayrı sayıydı.
// Teklifler arası kazanç yalnız Analiz'dedir; Raporlar yalnız pazarlıkla ineni gösterir.
describe('4921: Raporlar teklifler arası tasarruf hesaplamaz', () => {
  it('pazarlık indirimi seçilen teklifin ilk ve son toplamının farkıdır; öteki teklifler sonucu değiştirmez', () => {
    const pazarlikli = (secilen: string, ilk: number | undefined) => {
      const r = talep(secilen);
      return { ...r, id: `r-${secilen}-${String(ilk)}`, quotes: r.quotes.map((q) => (q.id === secilen ? { ...q, firstTotal: ilk } : q)) } as PurchaseRequest;
    };
    // q1 toplamı 1.000, q2 toplamı 1.300 TL.
    expect(pazarlikIndirimi(pazarlikli('q1', 1200))).toBe(200);
    expect(pazarlikIndirimi(pazarlikli('q2', 1200))).toBe(0);
    expect(pazarlikIndirimi(pazarlikli('q1', undefined))).toBeNull();
    expect(pazarlikToplami([pazarlikli('q1', 1200), pazarlikli('q1', undefined)])).toBe(200);
    expect(pazarlikToplami([pazarlikli('q1', undefined)])).toBeNull();
  });

  it('Raporlar sayfasında "Tasarruf" yok; ilk toplam yazılmamışsa sıfır uydurulmaz', () => {
    S.requests = { r1: talep('q2') };
    bump();
    const d = document.createElement('div');
    d.innerHTML = viewReports();
    const kutu = [...d.querySelectorAll('.strip > div')].map((x) => [x.querySelector('.k')?.textContent, x.querySelector('.v')?.textContent]);
    expect(kutu.map(([k]) => k)).not.toContain('Tasarruf');
    expect(kutu.find(([k]) => k === 'Pazarlık indirimi')).toEqual(['Pazarlık indirimi', '–']);
  });
});
