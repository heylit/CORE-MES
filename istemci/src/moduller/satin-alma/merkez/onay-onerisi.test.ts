import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Approval, Award, LogEntry, OneriKosulu, PurchaseRequest, Quote, Supplier } from './tipler.ts';
import { evaluate } from './calc.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
import { S, backend, bump } from './store.ts';
import * as store from './store.ts';
import * as gorunum from './views.ts';
import * as ui from './ui.ts';
import { gerekceyiYaz, gonderim, kalemiSec, onayaGonder, onaylayaninOnerisi, onaylayaninOnerisiniGizle, taslagiBirak, taslak } from './karar-matrisi.ts';
import { acikOneri, gerekceyiAyir, gerekceyiKur, kosulKotulesti, kosullariTopla } from './onay-onerisi.ts';

// 3696, 5499: onaylayan kararı değiştirmez; öneri ret kaydında durur, satın almacı alırsa gerekçesi onaylayanın adıyla yazılır.
const teklif = (id: string, firma: string, prices: Record<string, number>, ek: Partial<Quote> = {}): Quote => ({
  id, supplierId: firma, supplierName: firma, date: '2026-09-01', validUntil: '', currency: 'TRY', fxRate: null, prices, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '',
  deliveryIncluded: true, leadDays: null, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '', ...ek,
});
const A = teklif('qa', 'f1', { k1: 100, k2: 100 }), B = teklif('qb', 'f2', { k1: 110, k2: 101 }), C = teklif('qc', 'f3', { k1: 130, k2: 95 }, { deliveryIncluded: false, shipping: 300 });
const kalem = (id: string) => ({ id, materialId: null, name: `ORN ${id}`, spec: '', qty: 10, unit: 'adet' });
const hareket = (at: number, t: string): LogEntry => ({ id: `h${String(at)}`, at, by: '1', t });
const GONDERILDI = 'Karar: ORN. Onaya gönderildi.';
function talep(ek: Partial<PurchaseRequest> = {}): PurchaseRequest {
  return { id: 't1', no: 'ORN-1', title: 'ORN talep', department: 'Bakım', requester: '', priority: 'normal', needDate: '', notes: '', status: 'eval', items: [kalem('k1'), kalem('k2')], rfqs: [], quotes: [A, B, C], log: [], createdAt: 1, ...ek };
}
const ret = (r: Pick<PurchaseRequest, 'items' | 'quotes'>, atama: Record<string, string>, ek: Partial<Approval> = {}): Approval => {
  // Hesap talep kimliğiyle önbellektedir; öneri günündeki teklifler yeniden hesaplanır.
  bump();
  return { id: 'o1', at: 100, by: '7', name: 'ORN Onaylayan', decision: 'rejected', note: 'ORN termin', oneri: { atama, gerekce: 'ORN termin', kosullar: kosullariTopla(talep(r), evaluate(talep(r)).all, atama) }, ...ek };
};
const karar = (approvals: Approval[], ek: Partial<Award> = {}): Award => ({ mode: 'single', quoteId: 'qa', reason: '', by: 'ORN Alıcı', decidedAt: '2026-09-02', approvals, suggested: { k1: 'qa', k2: 'qa' }, ...ek });
/** Onaylayanın 1. kalemde C'yi seçip döndürdüğü talep. */
const donen = (ek: Partial<PurchaseRequest> = {}, k: Partial<Award> = {}) => talep({ award: karar([ret(talep(), { k1: 'qc' })], k), log: [hareket(50, GONDERILDI)], ...ek });
const kur = (...l: PurchaseRequest[]) => { taslagiBirak(); S.requests = Object.fromEntries(l.map((r) => [r.id, r])); bump(); return l[0]!; };
const sec = (r: PurchaseRequest, k1: string | null, k2: string | null) => { for (const [id, q] of [['k1', k1], ['k2', k2]] as const) { const eski = taslak(r).atama[id]; if (q !== null && eski !== q) kalemiSec(r, id, q); if (q === null && eski) kalemiSec(r, id, eski); } };
const ileti = vi.fn();
/** İşareti çıkmayan önerinin görünümü. */
const ONERI = { id: 'o1', ad: 'ORN Onaylayan', gerekce: 'ORN termin', atama: {}, dusen: [] };

beforeEach(() => {
  S.materials = {}; S.suppliers = Object.fromEntries(['f1', 'f2', 'f3'].map((id) => [id, { id, name: `ORN ${id}` } as Supplier]));
  S.settings = { ...DEFAULT_SETTINGS, minQuotes: 1, approvalLimits: [{ max: null, role: 'Genel müdür' }] };
  S.me = { id: '1', email: '', name: 'ORN Alıcı' }; S.ready = true;
  vi.spyOn(gorunum, 'render').mockImplementation(() => undefined);
  vi.spyOn(ui, 'toast').mockImplementation(ileti); ileti.mockClear();
  vi.spyOn(store, 'canWrite').mockReturnValue(true);
});
afterEach(() => { vi.restoreAllMocks(); taslagiBirak(); S.requests = {}; });

describe('açık öneri', () => {
  it('yalnız değerlendirmeye dönen talepte ve son kayıt öneriyle retse okunur; "Kapat" gizler', () => {
    const r = kur(donen());
    expect(onaylayaninOnerisi(r)).toEqual({ id: 'o1', ad: 'ORN Onaylayan', gerekce: 'ORN termin', atama: { k1: 'qc' }, dusen: [] });
    expect(acikOneri({ ...r, status: 'approval' })).toBeNull();
    expect(acikOneri(donen({}, { approvals: [ret(talep(), { k1: 'qc' }), { id: 'o2', at: 200, by: '7', name: 'ORN', decision: 'rejected', note: 'düz ret' }] }))).toBeNull();
    const gizli = kur(donen({}, { approvals: [ret(talep(), { k1: 'qc' }, { id: 'gizli' })] }));
    onaylayaninOnerisiniGizle('gizli');
    expect(onaylayaninOnerisi(gizli)).toBeNull();
  });

  it('vekaletle verilen öneride iki ad da yazar', () => {
    expect(onaylayaninOnerisi(kur(donen({}, { approvals: [ret(talep(), { k1: 'qc' }, { vekaleten: 'ORN Müdür' })] })))!.ad).toBe('ORN Onaylayan, vekaleten ORN Müdür');
  });

  it('(p) öneri alınmadan yeniden gönderilip geri açılan talepte kapanır; ikinci dönüşün önerisi görünür', () => {
    const r = donen({ log: [hareket(50, GONDERILDI), hareket(150, GONDERILDI), hareket(160, 'Karar düzenlemeye açıldı')] });
    expect(acikOneri(kur(r))).toBeNull();
    const ikinci = { ...r, award: karar([r.award!.approvals![0]!, ret(talep(), { k2: 'qb' }, { id: 'o2', at: 200, name: 'ORN İkinci' })]) };
    expect(onaylayaninOnerisi(kur(ikinci))).toMatchObject({ ad: 'ORN İkinci', atama: { k2: 'qb' } });
  });

  it('gerekçede "onaya gönderildi" yazsa da öneri görünür; yalnız programın gönderim satırları kapatır', () => {
    const satirla = (...l: string[]) => onaylayaninOnerisi(kur(donen({ log: [hareket(50, GONDERILDI), ...l.map((t, i) => hareket(101 + i, t))] })));
    expect(satirla('Öneriyle geri gönderildi: ORN yanlış onaya gönderildi.', 'Reddedildi: Talep yeniden onaya gönderildi', 'Sipariş SP-1 değişikliği onaya gönderildi: miktar')?.atama).toEqual({ k1: 'qc' });
    for (const t of [GONDERILDI, 'Kalem bazlı karar: ORN f1, ORN f3, 2.600 ₺. Onaya gönderildi.', 'Kalan 1 kalem ORN-1-2 talebine ayrıldı; 1 kalem onaya gönderildi.', 'Talep yeniden onaya gönderildi']) expect(satirla(t), t).toBeNull();
  });

  it('eski kayıt bütün kalemleri taşır: karardakiyle aynı olan öneri sayılmaz, farksız kayıtta yalnız gerekçe kalır (e, E3)', () => {
    const eski = (atama: Record<string, string>) => kur(donen({}, { approvals: [ret(talep(), {}, { oneri: { atama, gerekce: 'ORN eski' } })] }));
    expect(onaylayaninOnerisi(eski({ k1: 'qc', k2: 'qa' }))!.atama).toEqual({ k1: 'qc' });
    expect(onaylayaninOnerisi(eski({ k1: 'qa', k2: 'qa' }))).toEqual({ ...ONERI, gerekce: 'ORN eski' });
  });

  it('(d) silinen, seçilemez olan teklif ve bölünen kalem işaretlenmez, nedeni yazılır', () => {
    expect(onaylayaninOnerisi(kur(donen({ quotes: [A, B] })))).toEqual({ ...ONERI, dusen: ['ORN k1: teklif silindi'] });
    expect(onaylayaninOnerisi(kur(donen({ quotes: [A, B, { ...C, compliant: false }] })))).toEqual({ ...ONERI, dusen: ['ORN k1: teknik şartlara uygun değil'] });
    expect(onaylayaninOnerisi(kur(donen({ items: [kalem('k1a'), kalem('k2')] })))).toEqual({ ...ONERI, dusen: ['1 kalem öneriden sonra bölündü ya da silindi'] });
  });
});

describe('ayrılan parça (o)', () => {
  const q = (x: Quote, id: string): Quote => ({ ...x, id });
  const ana = (ek: Partial<PurchaseRequest> = {}) => donen({ award: karar([ret(talep(), { k1: 'qc', k2: 'qb' })]), ...ek });
  // Parça, ana talebin gönderimiyle aynı anda açılır; teklif kimlikleri yenidir.
  const parca = (ek: Partial<PurchaseRequest> = {}) => talep({ id: 't2', no: 'ORN-1-2', createdAt: 300, items: [kalem('k2')], quotes: [q(A, 'ya'), q(B, 'yb'), q(C, 'yc')], ayrilma: { ayrildigi: { id: 't1', no: 'ORN-1' }, ayrilanlar: [] }, ...ek });
  const gonderilmis = () => ana({ status: 'approval', items: [kalem('k1')], log: [hareket(50, GONDERILDI), hareket(300, 'Kalan 1 kalem ORN-1-2 talebine ayrıldı; 1 kalem onaya gönderildi.')] });

  it('kalan kalemin önerisi ana talebin kaydından adıyla okunur ve alınınca gerekçe istenmez', () => {
    const r = kur(parca(), gonderilmis());
    expect(onaylayaninOnerisi(r)).toMatchObject({ ad: 'ORN Onaylayan', atama: { k2: 'yb' }, dusen: [] });
    kalemiSec(r, 'k2', 'yb');
    expect(gonderim(r)).toMatchObject({ gerekceIster: false, tutar: 1010 });
  });
  it('parçanın parçasında da okunur; parça gönderildiyse, ana talep arada gönderildiyse ya da okunamıyorsa öneri yoktur', () => {
    const torun = parca({ id: 't3', createdAt: 400, ayrilma: { ayrildigi: { id: 't2', no: 'ORN-1-2' }, ayrilanlar: [] } });
    expect(acikOneri(kur(torun, parca({ log: [hareket(400, 'Kalan 1 kalem ORN-1-3 talebine ayrıldı; 1 kalem onaya gönderildi.')] }), gonderilmis()))?.teklifler).toEqual({ k2: 'yb' });
    expect(acikOneri(kur(parca({ log: [hareket(350, GONDERILDI)] }), gonderilmis()))).toBeNull();
    expect(acikOneri(kur(parca(), ana({ log: [hareket(200, GONDERILDI)] })))).toBeNull();
    expect(acikOneri(kur(parca()))).toBeNull();
  });
  it('ana talep sonra yeni bir öneriyle dönse de parçada ayrılmadan önceki öneri okunur', () => {
    const g = gonderilmis();
    expect(onaylayaninOnerisi(kur(parca(), { ...g, status: 'eval', award: karar([...g.award!.approvals!, ret(talep(), { k1: 'qb' }, { id: 'o9', at: 500, name: 'ORN Sonraki' })]) }))).toMatchObject({ ad: 'ORN Onaylayan', atama: { k2: 'yb' } });
  });
  it('eski kayıtta dönen karar bilinmediğinden parçada yalnız gerekçe görünür', () => {
    const g = gonderilmis();
    g.award!.approvals![0]!.oneri = { atama: { k1: 'qc', k2: 'qb' }, gerekce: 'ORN eski' };
    expect(onaylayaninOnerisi(kur(parca(), g))).toEqual({ ...ONERI, gerekce: 'ORN eski' });
  });
});

describe('ayrılan parçada aynı firmanın birden çok teklifi', () => {
  // Sunucu parçaya yalnız ayrılan kaleme fiyat veren teklifleri kopyalar; sıra kayar.
  const f2 = (id: string, prices: Record<string, number>, ek: Partial<Quote> = {}) => teklif(id, 'f2', prices, ek);
  const parcada = (anadaki: Quote[], onerilen: string, kopya: Quote[], eski = false) => {
    const o = ret({ items: talep().items, quotes: [A, ...anadaki] }, { k2: onerilen });
    if (eski) delete o.oneri!.kosullar;
    const ana = talep({ quotes: [A, ...anadaki], status: 'approval', items: [kalem('k1')], award: karar([o]), log: [hareket(300, 'Kalan 1 kalem ORN-1-2 talebine ayrıldı; 1 kalem onaya gönderildi.')] });
    return onaylayaninOnerisi(kur(talep({ id: 't2', createdAt: 300, items: [kalem('k2')], quotes: [teklif('ya', 'f1', { k2: 100 }), ...kopya], ayrilma: { ayrildigi: { id: 't1', no: 'ORN-1' }, ayrilanlar: [] } }), ana));
  };
  const Q1 = f2('q1', { k1: 90 }), Q2 = f2('q2', { k2: 105 }), Q3 = f2('q3', { k2: 160 });
  it('sıra kaysa da o kaleme fiyat veren, birden çoksa öneri günündeki fiyatı tutan teklif işaretlenir', () => {
    expect(parcada([Q1, Q2], 'q2', [f2('y2', { k2: 105 })])).toEqual({ ...ONERI, atama: { k2: 'y2' } });
    expect(parcada([Q1, Q2, Q3], 'q3', [f2('y2', { k2: 105 }), f2('y3', { k2: 160 })])).toEqual({ ...ONERI, atama: { k2: 'y3' } });
    // Fiyatı parçada düzeltilmişse de bu kaleme fiyat veren tek teklif odur.
    expect(parcada([Q1, Q2], 'q2', [f2('y1', { k3: 90 }), f2('y2', { k2: 106 })])).toEqual({ ...ONERI, atama: { k2: 'y2' } });
  });
  it('ayırt edilemeyen, para birimi tutmayan ya da kopyası olmayan teklifte işaret çıkmaz, nedeni yazar', () => {
    expect(parcada([Q1, Q2, Q3], 'q3', [f2('y2', { k2: 105 }), f2('y3', { k2: 105 })])).toEqual({ ...ONERI, dusen: ['ORN k2: firmanın hangi teklifi olduğu anlaşılamadı'] });
    expect(parcada([Q2], 'q2', [f2('y2', { k2: 105 }, { currency: 'USD', fxRate: 10 })])).toEqual({ ...ONERI, dusen: ['ORN k2: teklif silindi'] });
    expect(parcada([Q2], 'q2', [])).toEqual({ ...ONERI, dusen: ['ORN k2: teklif silindi'] });
  });
});

describe('gerekçe kimden istenir (s)', () => {
  it.each([
    ['C + A: öneriyi aldı, gerisine dokunmadı', 'qc', 'qa', 2600, false],
    ['C + C: nakliyesi zaten ödenen teklif daha ucuz', 'qc', 'qc', 2550, false],
    ['C + B: ayrıca kendi pahalı seçimi', 'qc', 'qb', 2610, true],
    ['A + C: öneriyi almadı', 'qa', 'qc', 2250, true],
  ])('%s', (_ad, k1, k2, toplam, ister) => {
    const r = kur(donen());
    sec(r, k1, k2);
    expect(gonderim(r)).toMatchObject({ tutar: toplam, gerekceIster: ister });
  });
  it('kalemlerin bir kısmı gönderilirken de aynı ölçü', () => {
    const r = kur(donen());
    sec(r, 'qc', 'qb');
    expect(gonderim(r, ['k1']).gerekceIster).toBe(false);
    expect(gonderim(r, ['k2']).gerekceIster).toBe(true);
  });

  const degisen = (c: Partial<Quote>, ek: Partial<PurchaseRequest> = {}) => { const r = kur(donen({ quotes: [A, B, { ...C, ...c }], ...ek })); sec(r, 'qc', 'qa'); return gonderim(r).gerekceIster; };
  it('(k, r) öneriden sonra fiyatı, masrafı ya da avansı artan teklifte istenir, ucuzlayanda istenmez', () => {
    expect(degisen({ prices: { k1: 131, k2: 95 } })).toBe(true);
    expect(degisen({ shipping: 301 })).toBe(true);
    expect(degisen({ advancePct: 20 })).toBe(true);
    expect(degisen({ minQty: { k1: 12 } })).toBe(true);
    expect(degisen({ prices: { k1: 129, k2: 95 } })).toBe(false);
  });
  it('dönen karardaki teklif artık seçilemiyorsa o kalemin ölçüsü sistemin önerisidir', () => {
    const D = teklif('qd', 'f2', { k2: 110 });
    const r = kur(donen({ quotes: [A, { ...B, prices: { k1: 110, k2: 200 }, compliant: false }, C, D] }, { mode: 'split', quoteId: null, splits: { k1: 'qa', k2: 'qb' }, reason: 'ORN B daha hızlı' }));
    sec(r, 'qc', 'qd');
    gerekceyiYaz(r, 'ORN stokta');
    expect(gonderim(r)).toMatchObject({ tutar: 2700, gerekceIster: true });
  });
  it('(r) yalnız kuru değişen teklifte istenmez; kaydında o günün koşulu olmayan eski öneride istenir', () => {
    const usd = (kur1: number) => ({ ...C, currency: 'USD' as const, fxRate: kur1, prices: { k1: 13, k2: 9.5 }, shipping: 30 });
    const o = ret({ items: talep().items, quotes: [A, B, usd(10)] }, { k1: 'qc' });
    const r = kur(donen({ quotes: [A, B, usd(11)], award: karar([o]) }));
    sec(r, 'qc', 'qa');
    expect(gonderim(r).gerekceIster).toBe(false);
    const eski = kur(donen({ award: karar([{ ...o, oneri: { atama: { k1: 'qc' }, gerekce: 'ORN eski' } }]) }));
    sec(eski, 'qc', 'qa');
    expect(gonderim(eski).gerekceIster).toBe(true);
  });
  it('kısalan vade ve değişen para birimi kötüleşmedir', () => {
    const k: OneriKosulu = { birim: 0.0123, para: 'TRY', masraf: 0, vade: 60, avans: 0 };
    expect([kosulKotulesti(k, k), kosulKotulesti(k, { ...k, vade: 30 }), kosulKotulesti(k, { ...k, vade: 90 }), kosulKotulesti(k, { ...k, para: 'USD' }), kosulKotulesti(k, { ...k, birim: 0.0125 })]).toEqual([false, true, false, true, true]);
  });
});

describe('kayda giden gerekçe', () => {
  const gonder = (r: PurchaseRequest) => { const k = vi.spyOn(store, 'saveRequest').mockImplementation(() => undefined); onayaGonder(r); const n = k.mock.calls.at(-1)?.[0].award?.reason; k.mockRestore(); return n; };
  it('(i) alınan pahalı öneride onaylayanın sözü adıyla ve kalemiyle yazılır', () => {
    const r = kur(donen());
    sec(r, 'qc', 'qa');
    expect(gonder(r)).toBe('ORN Onaylayan önerdi (ORN k1): ORN termin');
  });
  it('(l) biri onaylayanın, biri satın almacının pahalı seçimi: iki söz de adıyla yazılır', () => {
    const r = kur(donen());
    sec(r, 'qc', 'qb');
    expect(gonder(r)).toBeUndefined();
    gerekceyiYaz(r, 'ORN stokta hazır');
    expect(gonder(r)).toBe('ORN Onaylayan önerdi (ORN k1): ORN termin\nORN Alıcı: ORN stokta hazır');
  });
  it('dönen kararın gerekçesi, anlattığı seçim duruyorsa korunur; bırakıldıysa gitmez ve kutuda görünmez (E2)', () => {
    const r = kur(donen({}, { mode: 'split', quoteId: null, splits: { k1: 'qb', k2: 'qb' }, reason: 'ORN B daha hızlı' }));
    sec(r, 'qc', 'qb');
    expect(gonderim(r)).toMatchObject({ gerekceIster: false, gerekce: 'ORN B daha hızlı' });
    expect(gonder(r)).toBe('ORN Onaylayan önerdi (ORN k1): ORN termin\nORN Alıcı: ORN B daha hızlı');
    const r2 = kur(donen({}, { mode: 'split', quoteId: null, splits: { k1: 'qb', k2: 'qa' }, reason: 'ORN B daha hızlı' }));
    sec(r2, 'qc', 'qa');
    expect(gonderim(r2).gerekce).toBe('');
    expect(gonder(r2)).toBe('ORN Onaylayan önerdi (ORN k1): ORN termin');
  });
  it('sonraki turda önceki "önerdi" satırı kutuya gelmez, ad ön eki soyulur', () => {
    const r = kur(donen({}, { mode: 'split', quoteId: null, splits: { k1: 'qc', k2: 'qb' }, reason: 'ORN Onaylayan önerdi (ORN k1): ORN termin\nORN Alıcı: ORN stokta: hazır', approvals: [] }));
    expect(taslak(r).gerekce).toBe('ORN stokta: hazır');
    expect(gerekceyiAyir('ORN Onaylayan, vekaleten ORN Müdür önerdi (ORN k1): x')).toEqual({ onaylayanlar: ['ORN Onaylayan, vekaleten ORN Müdür önerdi (ORN k1): x'], kendi: '' });
    expect(gerekceyiAyir('Tek satır: kendi sözü')).toEqual({ onaylayanlar: [], kendi: 'Tek satır: kendi sözü' });
    expect(gerekceyiAyir('ORN A önerdi (k1): x\nORN B önerdi (k2): y\nORN Alıcı: ORN C önerdi (sözle)')).toEqual({ onaylayanlar: ['ORN A önerdi (k1): x', 'ORN B önerdi (k2): y'], kendi: 'ORN C önerdi (sözle)' });
  });
  // İlk turda k1 için C önerilip alındı; karar bu kez k2 için B önerisiyle döndü.
  const ikinciTur = (reason: string, ek: Partial<PurchaseRequest> = {}) => talep({ log: [hareket(50, GONDERILDI), hareket(150, GONDERILDI)], ...ek,
    award: karar([ret(talep(), { k1: 'qc' }), ret(talep(), { k2: 'qb' }, { id: 'o2', at: 200, name: 'ORN Müdür' })], { mode: 'split', quoteId: null, splits: { k1: 'qc', k2: 'qa' }, reason }) });
  const ILK = 'ORN Onaylayan önerdi (ORN k1): ORN termin', IKINCI = 'ORN Müdür önerdi (ORN k2): ORN termin';
  it('ikinci turda da öneri alınınca, seçimi duran ilk önerinin satırı yenisinin altında kalır', () => {
    const r = kur(ikinciTur(ILK));
    sec(r, 'qc', 'qb');
    expect(gonderim(r).gerekceIster).toBe(false);
    expect(gonder(r)).toBe(`${IKINCI}\n${ILK}`);
    const r2 = kur(ikinciTur(`${ILK}\nORN Alıcı: ORN stokta`));
    sec(r2, 'qc', 'qb');
    expect(gonder(r2)).toBe(`${IKINCI}\n${ILK}\nORN Alıcı: ORN stokta`);
  });
  it('ilk önerinin seçimi bırakıldıysa satırı gitmez; satır duran pahalı kalemi anlatmıyorsa gerekçe istenir', () => {
    const r = kur(ikinciTur(ILK));
    sec(r, 'qa', 'qb');
    expect(gonder(r)).toBe(IKINCI);
    const r2 = kur(ikinciTur('ORN Onaylayan önerdi (ORN eski ad): ORN termin'));
    sec(r2, 'qc', 'qb');
    expect(gonderim(r2).gerekceIster).toBe(true);
    expect(gonder(r2)).toBeUndefined();
  });
  it('(m) önceki satırlar uzunsa kısalır; satın almacının sözü ve 2.000 sınırı korunur', () => {
    const metin = gerekceyiKur({ ad: 'ORN Onaylayan', gerekce: 'a'.repeat(500) }, ['ORN k1'], 'ORN Alıcı', 'c'.repeat(600), [`ORN Müdür önerdi (ORN k2): ${'b'.repeat(900)}`, `ORN Şef önerdi (ORN k3): ${'d'.repeat(900)}`]);
    expect(metin.length).toBeLessThanOrEqual(2000);
    expect(gerekceyiAyir(metin).onaylayanlar.map((s) => s.slice(0, 24))).toEqual(['ORN Onaylayan önerdi (OR', 'ORN Müdür önerdi (ORN k2', 'ORN Şef önerdi (ORN k3):']);
    expect(gerekceyiAyir(metin).kendi).toBe('c'.repeat(600));
  });
  it('(m) uzun cümle ve çok kalem 2.000 harfi aşmaz; satır sonları birleşir', () => {
    const uzun = gerekceyiKur({ ad: 'ORN Onaylayan', gerekce: 'a\nb '.repeat(500) }, Array.from({ length: 80 }, (_, i) => `ORN uzun kalem adı ${String(i)}`), 'ORN Alıcı', 'c'.repeat(2000));
    expect(uzun.length).toBeLessThanOrEqual(2000);
    expect(uzun).toMatch(/^ORN Onaylayan önerdi \(80 kalem\): a b a b/);
    expect(uzun.split('\n')).toHaveLength(2);
  });
  it('bir kısmı gönderilince de alınan öneri giden kararda adıyla yazar', () => {
    const p = vi.spyOn(backend, 'parcaliOnayaGonder').mockResolvedValue(null), r = kur(donen());
    sec(r, 'qc', 'qa');
    onayaGonder(r, ['k1']);
    expect(p.mock.calls[0]![2].award!.reason).toBe('ORN Onaylayan önerdi (ORN k1): ORN termin');
  });
});
