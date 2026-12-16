import { describe, expect, it } from 'vitest';
import type { PurchaseRequest, Quote } from './tipler.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, bump } from './store.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
import { faizsizNotu, teklifMatrisi, toplamaAsamasi } from './teklif-matrisi.ts';
import { evaluate, hedefKuru } from './calc.ts';

// 4418 D4: teklif toplama sayfasının kalem x tedarikçi tablosu ve aşaması.
const teklif = (id: string, firma: string, fiyatlar: Record<string, number>, ek: Partial<Quote> = {}): Quote => ({
  id, supplierId: firma, supplierName: firma, date: '2026-12-05', validUntil: '', currency: 'TRY', fxRate: null,
  prices: fiyatlar, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
  leadDays: 10, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '', ...ek,
});
// Değerlendirme talep kimliğiyle önbelleğe alınır (store memo): her talep ayrı kimlik alır, karışık sırada başka testin hesabı okunmaz.
let talepNo = 0;
const talep = (ek: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  id: `t-${String(++talepNo)}`, no: 'ST-ORN-1', title: 'ORN', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'eval',
  items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }, { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 1, unit: 'kg' }],
  rfqs: [], quotes: [], log: [], createdAt: 1, award: null, ...ek,
} as PurchaseRequest);

describe('teklifMatrisi (4418 D4)', () => {
  it('en iyi fiyat TL karşılığıyla; tek teklifli kalemde en iyi yok; teklif vermeyen firma boş hücre', () => {
    const r = talep({ quotes: [teklif('q1', 'f1', { k1: 100, k2: 5 }), teklif('q2', 'f2', { k1: 3 }, { currency: 'EUR', fxRate: 40 })] });
    const m = teklifMatrisi(r, ['f1', 'f2', 'f3'], true);
    expect(m[0]!.hucreler['f1']).toMatchObject({ fiyat: 100, enIyi: true });
    expect(m[0]!.hucreler['f2']).toMatchObject({ fiyat: 3, paraBirimi: 'EUR', enIyi: false });
    expect(m[1]!.hucreler['f1']).toMatchObject({ fiyat: 5, enIyi: false });
    expect(m[1]!.hucreler['f2']!.fiyat).toBeNull();
    expect(m[0]!.hucreler['f3']).toMatchObject({ teklif: null, fiyat: null });
  });

  it('kademeli teklifte fiyat ve en iyi talep miktarında geçerli basamaktan; basamak eşiği döner (3181, 4442)', () => {
    const r = talep({ quotes: [teklif('q1', 'f1', { k1: 10 }, { tiers: { k1: [{ min: 2, price: 8 }, { min: 50, price: 6 }] } }), teklif('q2', 'f2', { k1: 9 })] });
    const m = teklifMatrisi(r, ['f1', 'f2'], true);
    expect(m[0]!.hucreler['f1']).toMatchObject({ fiyat: 8, basamak: 2, enIyi: true });
    expect(m[0]!.hucreler['f2']).toMatchObject({ fiyat: 9, basamak: null, enIyi: false });
  });

  it('seçim: tek teklifli kararda o teklifin hücreleri, kalem bazlı kararda kalemin teklifi', () => {
    const q = [teklif('q1', 'f1', { k1: 1, k2: 1 }), teklif('q2', 'f2', { k1: 2, k2: 2 })];
    const tek = teklifMatrisi(talep({ quotes: q, award: { mode: 'single', quoteId: 'q2', reason: '', by: '', decidedAt: '' } }), ['f1', 'f2'], true);
    expect(tek.map((k) => [k.hucreler['f1']!.secili, k.hucreler['f2']!.secili])).toEqual([[false, true], [false, true]]);
    const bol = teklifMatrisi(talep({ quotes: q, award: { mode: 'split', quoteId: null, splits: { k1: 'q1', k2: 'q2' }, reason: '', by: '', decidedAt: '' } }), ['f1', 'f2'], true);
    expect(bol.map((k) => [k.hucreler['f1']!.secili, k.hucreler['f2']!.secili])).toEqual([[true, false], [false, true]]);
  });

  it('fiyat görmeyende fiyat ve en iyi boş; teklif varlığı ve termin görünür; siparişten doğan teklif yok sayılır', () => {
    const r = talep({ quotes: [teklif('q1', 'f1', { k1: 100 }), teklif('q2', 'f2', { k1: 90 }), teklif('qs', 'f3', { k1: 1 }, { source: 'siparis' })] });
    const m = teklifMatrisi(r, ['f1', 'f2', 'f3'], false);
    expect(m[0]!.hucreler['f1']).toMatchObject({ fiyat: null, enIyi: false, terminGun: 10 });
    expect(m[0]!.hucreler['f1']!.teklif?.id).toBe('q1');
    expect(m[0]!.hucreler['f3']!.teklif).toBeNull();
  });

  it('aşama: istek yok 0, eklendi ama sorulmadı 1 (4450), sorulan ya da teklif var 2, değerlendirme 3, onayda 4, onaylı 5, sipariş 6', () => {
    expect(toplamaAsamasi(talep({ status: 'draft' }), false)).toBe(0);
    expect(toplamaAsamasi(talep({ status: 'rfq', rfqs: [{ supplierId: 'f1', sentAt: null, dueDate: '' }] }), false)).toBe(1);
    expect(toplamaAsamasi(talep({ status: 'rfq', rfqs: [{ supplierId: 'f1', sentAt: null, dueDate: '' }], quotes: [teklif('q1', 'f2', { k1: 100 })] }), false)).toBe(2);
    expect(toplamaAsamasi(talep({ status: 'rfq', rfqs: [{ supplierId: 'f1', sentAt: null, dueDate: '' }, { supplierId: 'f2', sentAt: '2026-11-02', dueDate: '' }] }), false)).toBe(2);
    expect(toplamaAsamasi(talep({ status: 'eval' }), false)).toBe(3);
    expect(toplamaAsamasi(talep({ status: 'approval' }), false)).toBe(4);
    expect(toplamaAsamasi(talep({ status: 'approval' }), true)).toBe(5);
    expect(toplamaAsamasi(talep({ status: 'ordered' }), false)).toBe(6);
  });
});

describe('teklifMatrisi karşılaştırma para birimi (4510)', () => {
  const kurlar = (eur: number | null) => {
    S.settings = { ...DEFAULT_SETTINGS, currencies: { ...DEFAULT_SETTINGS.currencies, TRY: { rate: 1, monthly: 2 }, EUR: { rate: eur, monthly: 2 } } };
    S.suppliers = {};
    bump();
  };
  const r = () => talep({ id: 't-4510-hedef', quotes: [teklif('q1', 'f1', { k1: 10 }, { currency: 'EUR', fxRate: 40 }), teklif('q2', 'f2', { k1: 420 }, { payDays: 30 })] });

  it('hedef EUR: TL fiyat EUR karşılığıyla, EUR teklifte karşılık yok; bugünkü birim maliyet EUR, vade bugünkü değeri düşürür', () => {
    kurlar(40);
    const h = teklifMatrisi(r(), ['f1', 'f2'], true, 'EUR')[0]!.hucreler;
    expect(h.f1!.hedefFiyat).toBeNull();
    expect(h.f2!.hedefFiyat).toBeCloseTo(10.5);
    expect(h.f1!.bugunBirim).toBeCloseTo(10);
    expect(h.f2!.bugunBirim!).toBeLessThan(10.5);
    expect(h.f2!.bugunBirim!).toBeGreaterThan(10.2);
    expect(h.f1!.bugunEnIyi).toBe(true);
    expect(h.f2!.bugunEnIyi).toBe(false);
  });
  it('varsayılan TL: önceki TL karşılığıyla aynı; hedefin kuru yoksa karşılık ve bugünkü maliyet boş (kur uydurulmaz)', () => {
    kurlar(40);
    const h = teklifMatrisi(r(), ['f1', 'f2'], true)[0]!.hucreler;
    expect(h.f1!.hedefFiyat).toBeCloseTo(400);
    expect(h.f1!.tl).toBeCloseTo(400);
    kurlar(null);
    const yok = teklifMatrisi(r(), ['f1', 'f2'], true, 'EUR')[0]!.hucreler;
    expect(yok.f2!.hedefFiyat).toBeNull();
    expect(yok.f2!.bugunBirim).toBeNull();
    expect(yok.f2!.bugunEnIyi).toBe(false);
  });
  it('fiyat görmeyende bugünkü maliyet yok', () => {
    kurlar(40);
    expect(teklifMatrisi(r(), ['f1', 'f2'], false, 'EUR')[0]!.hucreler.f2).toMatchObject({ hedefFiyat: null, bugunBirim: null });
  });
});

describe('teklifMatrisi kur kaynağı ve etiket (4510 Risk 1, 3, 4)', () => {
  const kurlar = () => {
    S.settings = { ...DEFAULT_SETTINGS, currencies: { ...DEFAULT_SETTINGS.currencies, TRY: { rate: 1, monthly: 2 }, EUR: { rate: 50, monthly: 2 }, USD: { rate: 45, monthly: 2 } } };
    S.suppliers = {};
    bump();
  };
  it('siparişte EUR teklif EUR seçili, vadesiz: bugünkü birim maliyet birim fiyata eşit (teklifin kendi kuru, bugünkü kur değil)', () => {
    kurlar();
    const r = talep({ id: 't-4510-sip', status: 'ordered', quotes: [teklif('q1', 'f1', { k1: 10 }, { currency: 'EUR', fxRate: 40 })] });
    expect(teklifMatrisi(r, ['f1'], true, 'EUR')[0]!.hucreler.f1!.bugunBirim).toBeCloseTo(10);
  });
  it('siparişte kararda USD kuru yok: USD seçilemez (bugünkü kur uydurulmaz); açık talepte Finans kuru', () => {
    kurlar();
    const sip = talep({ id: 't-4510-usd', status: 'ordered', quotes: [teklif('q1', 'f1', { k1: 10 }, { currency: 'EUR', fxRate: 40 })] });
    expect(hedefKuru(sip, 'USD', S.settings!)).toBeNull();
    expect(hedefKuru(talep({ id: 't-4510-acik' }), 'USD', S.settings!)).toBe(45);
  });
  it('en düşük fiyat da karar hesabının kuruyla: teklif günü kuru 30, güncel kur 50 iken 10 € (500 TL) 450 TL teklifi geçemez', () => {
    kurlar();
    const r = talep({ id: 't-4510-kur', quotes: [teklif('q1', 'f1', { k1: 10 }, { currency: 'EUR', fxRate: 30 }), teklif('q2', 'f2', { k1: 450 })] });
    const h = teklifMatrisi(r, ['f1', 'f2'], true)[0]!.hucreler;
    expect(h.f2!.enIyi).toBe(true);
    expect(h.f1!.enIyi).toBe(false);
    expect(h.f2!.bugunEnIyi).toBe(true);
  });
  it('üç teklifte en düşük ikisi kuruşta eşit (ham değer farklı): ikisi de etiket alır, pahalısı almaz', () => {
    kurlar();
    const r = talep({ id: 't-4510-uc', quotes: [teklif('q1', 'f1', { k1: 10.001 }), teklif('q2', 'f2', { k1: 10.004 }), teklif('q3', 'f3', { k1: 12 })] });
    const h = teklifMatrisi(r, ['f1', 'f2', 'f3'], true)[0]!.hucreler;
    expect([h.f1!.bugunEnIyi, h.f2!.bugunEnIyi, h.f3!.bugunEnIyi]).toEqual([true, true, false]);
  });
  it('kuruşta eşit iki bugünkü maliyette etiket yok; boş vade "vade girilmedi, peşin sayıldı"', () => {
    kurlar();
    const r = talep({ id: 't-4510-esit', quotes: [teklif('q1', 'f1', { k1: 10.001 }), teklif('q2', 'f2', { k1: 10.002 })] });
    const h = teklifMatrisi(r, ['f1', 'f2'], true)[0]!.hucreler;
    expect(h.f1!.bugunEnIyi || h.f2!.bugunEnIyi).toBe(false);
    expect(faizsizNotu(teklif('q', 'f', {}, { payDays: null as unknown as number }), false)).toBe('vade girilmedi, peşin sayıldı');
    expect(faizsizNotu(teklif('q', 'f', {}, { payDays: 0 }), false)).toBe('peşin; iskonto dahil');
  });
});

// 4508 D5: firmadan istenmeyen kalem hücresi "İstenmedi"; yalnız gösterimdir: tek tedarikçi uygunluğu bütün kalemlere göre kalır (Risk 3).
describe('İstenmedi (4508 D5)', () => {
  it('seçimli istekte istenmeyen kalem istenmedi; eski (bütün kalemler) istek ve isteği olmayan firma istenmedi değil', () => {
    const r = talep({ rfqs: [{ supplierId: 'f1', sentAt: null, dueDate: '', items: ['k1'] }, { supplierId: 'f2', sentAt: null, dueDate: '', items: null }] });
    const m = teklifMatrisi(r, ['f1', 'f2', 'f3'], true);
    expect(m.map((s) => [s.hucreler['f1']!.istenmedi, s.hucreler['f2']!.istenmedi, s.hucreler['f3']!.istenmedi])).toEqual([[false, false, false], [true, false, false]]);
  });

  it('A yalnız K1 istendi ve ucuz: A tek başına en iyi olmaz (bütün kalemleri veren önce); K1 kalem bazlı bölmede A\'dan', () => {
    const r = talep({
      rfqs: [{ supplierId: 'fa', sentAt: null, dueDate: '', items: ['k1'] }, { supplierId: 'fb', sentAt: null, dueDate: '', items: null }],
      quotes: [teklif('qa', 'fa', { k1: 1 }), teklif('qb', 'fb', { k1: 100, k2: 100 })],
    });
    S.settings = { ...DEFAULT_SETTINGS }; bump();
    const ev = evaluate(r);
    expect(ev.ranking[0]!.q.id).toBe('qb');
    expect(ev.ranking.find((x) => x.q.id === 'qa')!.c.covered).toBe(1);
    expect(ev.split?.plan.assign).toEqual({ k1: 'qa', k2: 'qb' });
  });
});
