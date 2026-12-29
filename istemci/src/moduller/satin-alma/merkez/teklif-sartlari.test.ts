import { describe, expect, it } from 'vitest';
import type { PurchaseRequest, Quote } from './tipler.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { teklifMatrisi } from './teklif-matrisi.ts';
import { teklifSartlari, type SartSatiri } from './teklif-sartlari.ts';

// Her talep ayrı kimlikle: değerlendirme talep kimliğiyle önbelleğe alınır.
// 4418 D9: teklif ayrıntıları yan yana; en iyi değer satır satır işaretli, fiyat görmeyende tutar satırı yok.
const teklif = (id: string, firma: string, fiyatlar: Record<string, number>, ek: Partial<Quote> = {}): Quote => ({
  id, supplierId: firma, supplierName: firma, date: '2026-12-05', validUntil: '', currency: 'TRY', fxRate: null,
  prices: fiyatlar, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
  leadDays: 10, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '', ...ek,
});
const talep = (ek: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  id: 't1', no: 'ST-ORN-1', title: 'ORN', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'eval',
  items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }, { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 1, unit: 'kg' }],
  rfqs: [], quotes: [], log: [], createdAt: 1, award: null, ...ek,
} as PurchaseRequest);
const satir = (l: SartSatiri[], a: string): SartSatiri => l.find((x) => x.anahtar === a)!;
const enIyiler = (l: SartSatiri[], a: string): string[] => Object.entries(satir(l, a).hucreler).flatMap(([f, h]) => (h?.enIyi ? [f] : []));

describe('teklifSartlari (4418 D9)', () => {
  const ucTeklif = talep({ quotes: [
    teklif('q1', 'f1', { k1: 100, k2: 10 }, { discountPct: 5, shipping: 50, deliveryIncluded: false, payDays: 30, leadDays: 10, warrantyMonths: 12, validUntil: '2099-01-01', note: 'ORN not' }),
    teklif('q2', 'f2', { k1: 2, k2: 0.5 }, { currency: 'USD', fxRate: 40, payDays: 60, advancePct: 30, leadDays: 21, warrantyMonths: 24, deliveryTerm: 'DAP' }),
    teklif('q3', 'f3', { k1: 120, k2: 12 }, { leadDays: 7, validUntil: '2000-01-01', compliant: false }),
  ] });

  it('her satırda en iyi değer: TL ve net en düşük, iskonto en yüksek, nakliye dahil olan, termin en kısa, garanti en uzun', () => {
    const l = teklifSartlari(ucTeklif, ['f1', 'f2', 'f3', 'f4'], true, '2026-12-13');
    expect(l.map((x) => x.anahtar)).toEqual(['toplam', 'toplam-tl', 'net', 'son-alis', 'iskonto', 'nakliye', 'odeme', 'termin', 'teslim-tarihi', 'teslim-sekli', 'garanti', 'gecerlilik', 'uygun', 'gecmis', 'not']);
    expect(enIyiler(l, 'toplam-tl')).toEqual(['f2']);
    expect(enIyiler(l, 'net')).toEqual(['f2']);
    expect(enIyiler(l, 'iskonto')).toEqual(['f1']);
    expect(enIyiler(l, 'nakliye')).toEqual(['f2', 'f3']);
    expect(enIyiler(l, 'odeme')).toEqual(['f2']);
    expect(enIyiler(l, 'termin')).toEqual(['f3']);
    expect(enIyiler(l, 'garanti')).toEqual(['f2']);
    // Para birimleri farklı olduğundan teklif para birimindeki toplam karşılaştırılmaz; dövizde kur altta yazar.
    expect(enIyiler(l, 'toplam')).toEqual([]);
    expect(satir(l, 'toplam').hucreler['f2']!.alt).toBe('kur 40');
    // Teklifi olmayan tedarikçi boş hücre; uyarılar süresi dolan ve şartlara uymayan teklifte.
    expect(satir(l, 'toplam').hucreler['f4']).toBeNull();
    expect(satir(l, 'gecerlilik').hucreler['f3']).toMatchObject({ alt: 'süresi doldu', uyari: true });
    expect(satir(l, 'uygun').hucreler['f3']).toMatchObject({ metin: 'Hayır', uyari: true });
    expect(satir(l, 'teslim-sekli').hucreler['f2']!.metin).toBe('DAP');
    expect(satir(l, 'not').hucreler['f1']!.metin).toBe('ORN not');
    expect(satir(l, 'son-alis').hucreler['f1']!.metin).toBe('–');
    // 4451 (T13): teslim süresi gün, teslim tarihi verilen günden (bugün sipariş verilirse); en iyi işareti yalnız süre satırında.
    expect(satir(l, 'termin').hucreler['f3']!.metin).toBe('7 gün');
    expect(satir(l, 'teslim-tarihi').hucreler['f3']!.metin).toBe('20.12.2026');
    expect(satir(l, 'teslim-tarihi').hucreler['f1']!.metin).toBe('23.12.2026');
    expect(enIyiler(l, 'teslim-tarihi')).toEqual([]);
    expect(satir(l, 'odeme').ad).toBe('Vade');
  });

  it('tek teklifte ya da değerler eşitken en iyi işareti yok', () => {
    const tek = teklifSartlari(talep({ id: 't2', quotes: [teklif('q1', 'f1', { k1: 1, k2: 1 })] }), ['f1'], true, '2026-12-13');
    expect(tek.flatMap((x) => Object.entries(x.hucreler).flatMap(([f, h]) => (h?.enIyi ? [x.anahtar + ':' + f] : [])))).toEqual([]);
    const esit = teklifSartlari(talep({ id: 't3', quotes: [teklif('q1', 'f1', { k1: 1, k2: 1 }), teklif('q2', 'f2', { k1: 1, k2: 1 })] }), ['f1', 'f2'], true, '2026-12-13');
    expect(esit.flatMap((x) => Object.entries(x.hucreler).flatMap(([f, h]) => (h?.enIyi ? [x.anahtar + ':' + f] : [])))).toEqual([]);
    expect(tek.length).toBeGreaterThan(0);
  });

  it('fiyat görmeyende tutar satırları (toplam, TL, net, son alış, iskonto, nakliye) yok; ticari şartlar kalır', () => {
    const l = teklifSartlari(ucTeklif, ['f1', 'f2', 'f3'], false, '2026-12-13');
    expect(l.map((x) => x.anahtar)).toEqual(['odeme', 'termin', 'teslim-tarihi', 'teslim-sekli', 'garanti', 'gecerlilik', 'uygun', 'gecmis', 'not']);
  });
});

describe('teklifSartlari kenar yolları (4418 D9, Test bakışı)', () => {
  it('siparişten doğan teklif (3574-1) sütuna ve en iyi hesabına girmez', () => {
    const r = talep({ id: 't5', quotes: [teklif('q1', 'f1', { k1: 100, k2: 10 }), teklif('q2', 'f2', { k1: 120, k2: 12 }), teklif('qs', 'f3', { k1: 1, k2: 1 }, { source: 'siparis', leadDays: 1 })] });
    const l = teklifSartlari(r, ['f1', 'f2', 'f3'], true, '2026-12-13');
    expect(satir(l, 'toplam-tl').hucreler['f3']).toBeNull();
    expect(enIyiler(l, 'toplam-tl')).toEqual(['f1']);
    expect(enIyiler(l, 'termin')).toEqual([]);
  });
  it('ödemede en iyi vade x (1 - avans) en yüksek: 60 gün %50 avans (30) 40 gün avanssızı (40) geçemez', () => {
    const r = talep({ id: 't6', quotes: [teklif('q1', 'f1', { k1: 1, k2: 1 }, { payDays: 60, advancePct: 50 }), teklif('q2', 'f2', { k1: 1, k2: 1 }, { payDays: 40 })] });
    expect(enIyiler(teklifSartlari(r, ['f1', 'f2'], true, '2026-12-13'), 'odeme')).toEqual(['f2']);
  });
});

describe('teklifMatrisi D9 alanları', () => {
  it('dövizli teklifte birim fiyatın TL karşılığı, TL teklifte ve fiyat görmeyende yok; son alış kaydı yoksa null', () => {
    const m = teklifMatrisi(ucTeklifIcin(), ['f1', 'f2'], true);
    expect(m[0]!.hucreler['f1']).toMatchObject({ tl: null, sonAlis: null });
    expect(m[0]!.hucreler['f2']!.tl).toBe(80);
    expect(teklifMatrisi(ucTeklifIcin(), ['f1', 'f2'], false)[0]!.hucreler['f2']).toMatchObject({ tl: null, sonAlis: null });
  });
});
function ucTeklifIcin(): PurchaseRequest {
  return talep({ id: 't4', quotes: [teklif('q1', 'f1', { k1: 100, k2: 10 }), teklif('q2', 'f2', { k1: 2, k2: 0.5 }, { currency: 'USD', fxRate: 40 })] });
}

describe('teklifSartlari toplamda eksik kalem (4510 Risk 2)', () => {
  it('2 kalem, A yalnız 1 kalemi fiyatladı ve ucuz: A toplam ve net etiketi almaz, "1/2 kalem" yazar', () => {
    const r = talep({ id: 't-4510-eksik', quotes: [teklif('qa', 'fa', { k1: 1 }), teklif('qb', 'fb', { k1: 100, k2: 10 }), teklif('qc', 'fc', { k1: 110, k2: 10 })] });
    const l = teklifSartlari(r, ['fa', 'fb', 'fc'], true, '2026-12-15');
    expect(enIyiler(l, 'net')).toEqual(['fb']);
    expect(enIyiler(l, 'toplam-tl')).toEqual(['fb']);
    expect(satir(l, 'net').hucreler['fa']).toMatchObject({ enIyi: false, alt: '1/2 kalem' });
  });
});
