import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from './constants.ts';
import type { PurchaseRequest, Quote, Settings } from './tipler.ts';
import { alanaYaz, baskasininMasrafi, degerHatasi, fiyatYapistir, kayitHatasi, topluBos, topluKayit, topluSutunlari, type TopluSutun } from './toplu-teklif.ts';
import { parseNum } from './util.ts';

// 4442: tek seferde teklif girişinin saf çekirdeği (eski toplu tablo ve teklif tablosunun giriş kipi aynı kuralı kullanır).
const set: Settings = { ...DEFAULT_SETTINGS, minQuotes: 2, ratesDate: '2026-12-05' };
const firmalar = { f1: { name: 'ORN Bir' }, f2: { name: 'ORN İki' } };
const adi = (id: string) => firmalar[id as keyof typeof firmalar]?.name ?? '';
const teklif = (id: string, firma: string, fiyatlar: Record<string, number>, ek: Partial<Quote> = {}): Quote => ({
  id, supplierId: firma, supplierName: adi(firma), date: '2026-12-05', validUntil: '', currency: 'TRY', fxRate: null,
  prices: fiyatlar, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
  leadDays: 10, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '', ...ek,
});
const talep = (ek: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  id: 't1', no: 'ST-ORN-1', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'rfq',
  items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }, { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 1, unit: 'adet' }],
  rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01' }, { supplierId: 'f2', sentAt: '2026-12-01', dueDate: '2099-01-01' }],
  quotes: [], log: [], createdAt: 1, award: null, ...ek,
} as PurchaseRequest);
const sutun = (firma: string, fiyatlar: Record<string, number>, ek: Partial<TopluSutun> = {}): TopluSutun => ({ ...topluBos(set, firma), prices: fiyatlar, ...ek });

describe('toplu teklif sütunları', () => {
  it('teklifi olan firmanın kayıtlı teklifi, olmayanın boş sütunu; sipariş adımındaki teklif sütun olmaz', () => {
    const r = talep({ quotes: [teklif('q1', 'f1', { k1: 10 }, { payDays: 30 }), teklif('qs', 'f2', { k1: 9 }, { source: 'siparis' })] });
    const c = topluSutunlari(r, ['f1', 'f2'], set);
    expect(c.map((x) => [x.qid, x.supplierId, x.prices, x.payDays])).toEqual([['q1', 'f1', { k1: 10 }, 30], [null, 'f2', {}, 0]]);
  });
});

describe('toplu teklif denetimi', () => {
  it('boş tablo kaydedilmez', () => {
    expect(kayitHatasi([topluBos(set, 'f1'), topluBos(set, 'f2')], set)?.mesaj).toBe('Kaydedilecek fiyat yok.');
  });
  it('boş sütun yok sayılır; fiyatlı sütunda tedarikçi zorunlu', () => {
    expect(kayitHatasi([topluBos(set, 'f1'), sutun('f2', { k1: 5 })], set)).toBeNull();
    expect(kayitHatasi([sutun('', { k1: 5 })], set)).toMatchObject({ sutun: 0, alan: 'supplierId' });
  });
  it('aynı tedarikçi iki sütunda olmaz', () => {
    expect(kayitHatasi([sutun('f1', { k1: 5 }), sutun('f1', { k1: 6 })], set)).toMatchObject({ sutun: 1, alan: 'supplierId' });
  });
  it('döviz teklifinde kur yoksa ve finansta da yoksa kur istenir', () => {
    expect(kayitHatasi([sutun('f1', { k1: 5 }, { currency: 'USD', fxRate: null, date: '2026-12-05' })], set)).toMatchObject({ alan: 'fxRate' });
    expect(kayitHatasi([sutun('f1', { k1: 5 }, { currency: 'USD', fxRate: 35, date: '2026-12-05' })], set)).toBeNull();
  });
  it('eksi fiyat, eksi şart ve 100 üstü yüzde kaydetmeden yakalanır', () => {
    expect(degerHatasi([sutun('f1', { k1: -1 })])).toMatchObject({ alan: 'fiyat', kalemId: 'k1' });
    expect(degerHatasi([sutun('f1', { k1: 1 }, { payDays: -3 })])).toMatchObject({ alan: 'payDays' });
    expect(degerHatasi([sutun('f1', { k1: 1 }), sutun('f2', { k1: 1 }, { discountPct: 120 })])).toMatchObject({ sutun: 1, alan: 'discountPct', mesaj: 'Yüzde 0 ile 100 arasında olur.' });
    expect(degerHatasi([sutun('f1', { k1: 1 }, { leadDays: -2 })])).toMatchObject({ alan: 'tarih' });
    expect(degerHatasi([sutun('f1', { k1: 0 }, { discountPct: 100 })])).toBeNull();
  });
});

describe('5259: iki masraf kutusu', () => {
  it('boş kutu 0 olur; yalnız dokunulmamış eski kayıtta boş kalır', () => {
    const eski = { otherCost: 170, thirdPartyCost: null };
    expect([baskasininMasrafi(undefined, 50, null), baskasininMasrafi(eski, 170, null), baskasininMasrafi({ otherCost: 170 }, 170, null)]).toEqual([0, null, null]);
    expect([baskasininMasrafi(eski, 50, null), baskasininMasrafi(eski, 170, 0), baskasininMasrafi(eski, 170, 120)]).toEqual([0, 0, 120]);
    expect([baskasininMasrafi({ otherCost: 50, thirdPartyCost: 120 }, 50, null), baskasininMasrafi({ otherCost: 50, thirdPartyCost: 0 }, 50, null)]).toEqual([0, 0]);
  });
  it('yeni teklifte iki kutu ayrı yazılır, toplama ikisi de girer', () => {
    const c = sutun('f1', { k1: 60 });
    alanaYaz(c, 'otherCost', '50', parseNum); alanaYaz(c, 'thirdPartyCost', '120', parseNum);
    const [q] = topluKayit(talep(), [c], set, firmalar, adi).talep.quotes;
    expect([q!.otherCost, q!.thirdPartyCost, q!.firstTotal]).toEqual([50, 120, 290]);
    alanaYaz(c, 'thirdPartyCost', '', parseNum);
    expect(topluKayit(talep(), [c], set, firmalar, adi).talep.quotes[0]!.thirdPartyCost).toBe(0);
    expect(degerHatasi([sutun('f1', { k1: 1 }, { thirdPartyCost: -1 })])).toMatchObject({ alan: 'thirdPartyCost', mesaj: 'Değer eksi olamaz.' });
  });
  it('eski teklif açılıp dokunulmadan ya da yalnız başka alanı değişerek kaydedilince masrafı olduğu gibi kalır', () => {
    const r = talep({ quotes: [teklif('q1', 'f1', { k1: 10 }, { otherCost: 170 })] });
    const [c] = topluSutunlari(r, ['f1'], set);
    expect(topluKayit(r, [c!], set, firmalar, adi).guncellenen).toBe(0);
    c!.payDays = 45;
    const k = topluKayit(r, [c!], set, firmalar, adi);
    expect([k.guncellenen, k.talep.quotes[0]!.otherCost, k.talep.quotes[0]!.thirdPartyCost]).toEqual([1, 170, null]);
    // Masraf iki kutuya ayrılır: toplam aynı, revizyon artmaz.
    alanaYaz(c!, 'otherCost', '50', parseNum); alanaYaz(c!, 'thirdPartyCost', '120', parseNum);
    const a = topluKayit(r, [c!], set, firmalar, adi).talep.quotes[0]!;
    expect([a.otherCost, a.thirdPartyCost, a.revisions]).toEqual([50, 120, 0]);
  });
});

describe('toplu teklif kaydı', () => {
  it('iki firmanın teklifi tek kayıtta eklenir; en az teklif sayısı dolunca talep değerlendirmeye geçer', () => {
    const k = topluKayit(talep(), [sutun('f1', { k1: 10, k2: 4 }, { payDays: 30 }), sutun('f2', { k1: 9 })], set, firmalar, adi);
    expect([k.eklenen, k.guncellenen, k.talep.status]).toEqual([2, 0, 'eval']);
    expect(k.talep.quotes.map((q) => [q.supplierName, q.prices, q.payDays, q.firstTotal])).toEqual([['ORN Bir', { k1: 10, k2: 4 }, 30, 24], ['ORN İki', { k1: 9 }, 0, 18]]);
    expect(k.gunluk).toBe('Toplu teklif girişi: 2 yeni');
  });
  it('kayıtlı teklifte toplam değişince revizyon artar, ilk toplam ve sütunda olmayan alan korunur', () => {
    const r = talep({ quotes: [teklif('q1', 'f1', { k1: 10 }, { firstTotal: 20, payMethod: 'banka' })] });
    const [c1] = topluSutunlari(r, ['f1'], set);
    c1!.prices.k1 = 8;
    const k = topluKayit(r, [c1!], set, firmalar, adi);
    const q = k.talep.quotes[0]!;
    expect([k.eklenen, k.guncellenen, q.revisions, q.firstTotal, q.prices.k1, q.payMethod]).toEqual([0, 1, 1, 20, 8, 'banka']);
  });
  it('kayıtlı teklifte yalnız şart değişip toplam aynı kalırsa güncellenir, revizyon artmaz', () => {
    const r = talep({ quotes: [teklif('q1', 'f1', { k1: 10 }, { firstTotal: 20, revisions: 2 })] });
    const [c1] = topluSutunlari(r, ['f1'], set);
    c1!.payDays = 45;
    const k = topluKayit(r, [c1!], set, firmalar, adi);
    const q = k.talep.quotes[0]!;
    expect([k.eklenen, k.guncellenen, q.revisions, q.payDays, q.firstTotal]).toEqual([0, 1, 2, 45, 20]);
  });
  it('değişmeyen teklif güncellenmiş sayılmaz', () => {
    const r = talep({ quotes: [teklif('q1', 'f1', { k1: 10 }, { firstTotal: 20 })] });
    const k = topluKayit(r, topluSutunlari(r, ['f1', 'f2'], set), set, firmalar, adi);
    expect([k.eklenen, k.guncellenen]).toEqual([0, 0]);
  });
});

describe('Excel yapıştırma', () => {
  it('satırlar kalem, sütunlar tedarikçi; başlangıç hücresinden sağa ve aşağı, taşan sütun yok sayılır', () => {
    const c = [topluBos(set, 'f1'), topluBos(set, 'f2')];
    expect(fiyatYapistir(c, ['k1', 'k2'], 'k1', 0, '10\t11\t12\n4,5\t5', parseNum)).toBe(4);
    expect(c.map((x) => x.prices)).toEqual([{ k1: 10, k2: 4.5 }, { k1: 11, k2: 5 }]);
  });
  it('tek değer yapıştırma normal yapıştırmadır', () => {
    const c = [topluBos(set, 'f1')];
    expect(fiyatYapistir(c, ['k1'], 'k1', 0, '10', parseNum)).toBe(0);
    expect(c[0]!.prices).toEqual({});
  });
});
