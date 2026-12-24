import { describe, expect, it } from 'vitest';
import { finansMotoru, holt, type FinansMotoru, type Islem, type MotorDurumu } from './motor.ts';

// 4942: satış ve iade ayrımı tek işlevde (satisPayi). Bugün 15.12.2026; tutarlar uydurma, KDV %20.
const BUGUN = '2026-12-15';
function kur(tx: Islem[], ek: Partial<MotorDurumu> = {}): FinansMotoru {
  const m = finansMotoru(BUGUN), s = m.emptyState();
  s.company.openingCash = 0; s.company.openingDate = '2020-01-01';
  Object.assign(s, { tx }, ek);
  m.durum = s;
  return m;
}
const satis = (id: string, date: string, amount: number, ek: Partial<Islem> = {}): Islem =>
  ({ id, type: 'gelir', cat: 'Ürün satışı', party: 'ORN-M', date, due: date, amount, kdv: 20, status: 'acik', paidDate: null, ...ek });
const satisIadesi = (id: string, date: string, amount: number, ek: Partial<Islem> = {}): Islem => satis(id, date, amount, { type: 'gider', cat: 'Satış iadesi', iadeCat: 'Ürün satışı', ...ek });
const alis = (id: string, date: string, amount: number, ek: Partial<Islem> = {}): Islem => satis(id, date, amount, { type: 'gider', cat: 'Mal / hammadde alımı', party: 'ORN-T', ...ek });
const alisIadesi = (id: string, date: string, amount: number, ek: Partial<Islem> = {}): Islem => satis(id, date, amount, { cat: 'Alış iadesi', iadeCat: 'Mal / hammadde alımı', party: 'ORN-T', ...ek });

describe('tahsil ve ödeme süresi', () => {
  it('açık satış iadesi hem alacaktan hem satıştan düşer; alış iadesi müşteri alacağı değildir', () => {
    const w = (tx: Islem[]) => kur(tx).workingDays();
    const temel = [satis('s1', '2026-11-20', 1000), satis('s2', '2026-11-10', 1000, { status: 'odendi', paidDate: '2026-12-01' })];
    expect(w(temel)).toMatchObject({ dso: 45, sales90: 2400, ar: 1200 });
    expect(w([...temel, satisIadesi('i', '2026-12-01', 200)])).toMatchObject({ sales90: 2160, ar: 960, dso: 40 });
    expect(w([...temel, alis('a', '2026-11-20', 500), alisIadesi('i', '2026-12-01', 100)])).toMatchObject({ dso: 45, ar: 1200, purch90: 480, ap: 480, dpo: 90 });
  });
  it('aynı iade açık dururken ve faturayla mahsup edilince süre aynıdır', () => {
    const acik = [satis('s', '2026-11-20', 1000), satis('x', '2026-11-20', 1000, { status: 'odendi', paidDate: '2026-12-01' }), satisIadesi('i', '2026-12-01', 200)];
    const mahsup = [satis('s', '2026-11-20', 800), satis('sm', '2026-11-20', 200, { status: 'cek' }), acik[1]!, satisIadesi('i', '2026-12-01', 200, { status: 'cek' })];
    expect(kur(mahsup).workingDays().dso).toBeCloseTo(kur(acik).workingDays().dso, 9);
  });
  it('açılış alacağı payda durur; diğer gelir payda da paydada da yoktur', () => {
    const temel = [satis('s1', '2026-11-20', 1000)];
    expect(kur([...temel, satis('o', '2026-01-01', 1000, { np: true, kdv: 0 })]).workingDays().dso).toBeCloseTo((1200 + 1000) / 1200 * 90, 9);
    const diger = kur([...temel, satis('d', '2026-11-20', 5000, { cat: 'Diğer gelir' }), satisIadesi('i', '2026-12-01', 500, { iadeCat: 'Diğer gelir' })]).workingDays();
    expect(diger).toMatchObject({ dso: 90, sales90: 1200, ar: 1200 });
  });
  it('açılış borcu ödeme süresinin payında durur, alımda yoktur', () => {
    expect(kur([alis('a', '2026-11-20', 500), alis('o', '2026-01-01', 500, { np: true, kdv: 0 })]).workingDays()).toMatchObject({ ap: 1100, purch90: 600, dpo: 165 });
  });
  it('net alacak ya da net satış sıfır veya eksiyse süre boştur, en iyi puanı almaz', () => {
    for (const tx of [
      [satis('s1', '2026-11-20', 1000, { status: 'odendi', paidDate: '2026-12-01' }), satisIadesi('i', '2026-12-01', 200)],
      [satis('s0', '2026-01-20', 1000), satisIadesi('i', '2026-12-01', 1500)],
    ]) {
      const R = kur(tx).ratios();
      expect(R.by.dso.v).toBeNull();
      expect(R.by.dso.sc).toBeNull();
    }
  });
});

describe('nakit dönüşüm süresi', () => {
  const ccc = (tx: Islem[], stok = 1000): number | null => { const m = kur([alis('m', '2026-11-05', 500), ...tx]); m.durum.balance.stok = stok; m.degisti(); return m.ratios().by.ccc.v; };
  const acik = satis('s1', '2026-11-20', 1000), odendi = satis('s2', '2026-11-20', 1000, { status: 'odendi', paidDate: '2026-12-01' });
  it('süresi iade ya da satışsızlık yüzünden ölçülemeyende boştur, iadeyle iyileşmez; peşin çalışanda hesaplanır', () => {
    // Stok süresi 1.000 / 500 x 365 = 730, ödeme süresi 90 gün.
    expect(ccc([acik])).toBeCloseTo(730 + 90 - 90, 9);
    expect(ccc([odendi])).toBeCloseTo(730 - 90, 9);
    expect(ccc([odendi, satisIadesi('i', '2026-12-01', 200)])).toBeNull();
    expect(ccc([satis('s0', '2026-01-20', 1000), satisIadesi('i', '2026-12-01', 300)])).toBeNull();
    expect(ccc([satis('s0', '2026-01-20', 1000)])).toBeNull();
    expect(ccc([acik, alisIadesi('ai', '2026-12-01', 900)])).toBeNull();
  });
});

describe('satış temposu', () => {
  const YIL = ['2026-10-20', '2026-11-20', '2026-12-05'].map((d, i) => satis(`s${i}`, d, 1000, { due: '2026-12-31', status: 'odendi', paidDate: d }));
  it('haftalık tempo net satıştır; avans ve alış iadesi girmez, gün ortalaması iadeden etkilenmez', () => {
    const p0 = kur(YIL).salesProfile();
    const p = kur([...YIL, satisIadesi('i', '2026-12-10', 600, { due: '2027-12-10' }), alisIadesi('ai', '2026-12-10', 900), satis('av', '2026-12-10', 700, { np: true, kdv: 0 })]).salesProfile();
    expect(p0.wkSales).toBeCloseTo(3600 / 12, 9);
    expect(p.wkSales).toBeCloseTo((3600 - 720) / 12, 9);
    expect([p.term, p.collectDays, p.histMonths, p.delays]).toEqual([p0.term, p0.collectDays, p0.histMonths, p0.delays]);
    expect(p.grossFactor).toBeCloseTo(1.2, 9);
  });
  it('alım oranı alış iadesini düşer', () => {
    expect(kur([...YIL, alis('a', '2026-11-20', 1500), alisIadesi('ai', '2026-12-10', 300)]).salesProfile().varRatio).toBeCloseTo(1200 / 3000, 9);
  });
  it('iadesi satışını aşan dönemde tempo sıfırdır, oranlar varsayılandadır', () => {
    const p = kur([...YIL, satisIadesi('i', '2026-12-10', 9000), alis('a', '2026-11-20', 1500)]).salesProfile();
    expect(p).toMatchObject({ wkSales: 0, varRatio: 0.35, grossFactor: 1.2, cv: 0.5 });
  });
  it('açık alış iadesi nakit planında tahsilat olarak kalır', () => {
    const f = kur([alisIadesi('ai', '2026-12-10', 100, { due: '2026-12-20' })]).forecast();
    expect(f.weeks[0]!.inflow).toBe(120);
  });
});

describe('satış tahmini', () => {
  const ay = (k: number): string => `2026-${String(k).padStart(2, '0')}-10`;
  const seri = Array.from({ length: 11 }, (_, i) => satis(`s${i}`, ay(i + 1), 1000 + i * 10, { status: 'odendi', paidDate: ay(i + 1) }));
  it('seri net satıştır: avans, diğer gelir ve alış iadesi tahmini değiştirmez, satış iadesi değiştirir', () => {
    const tahmin = (ek: Islem[]) => kur([...seri, ...ek]).runAnalysis().hf!.fc[0]!.v;
    const temel = tahmin([]);
    expect(tahmin([satis('av', ay(11), 5000, { np: true }), satis('d', ay(11), 5000, { cat: 'Diğer gelir' }), alisIadesi('ai', ay(11), 5000)])).toBeCloseTo(temel, 6);
    expect(tahmin([satisIadesi('i', ay(11), 500)])).toBeLessThan(temel);
    expect(kur([...seri, satisIadesi('i', ay(11), 500)]).backtestSales()!.rows.at(-1)!.actual).toBe(600);
  });
  it('nakit tahmininin karnesi de net satış serisinden kurulur', () => {
    const gecmis = Array.from({ length: 20 }, (_, i) => { const d = `${2025 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}-10`; return satis(`g${i}`, d, 1000 + i * 10, { status: 'odendi', paidDate: d }); });
    const bant = (ek: Islem[]) => kur([...gecmis, ...ek]).backtestCash()!.runs.map((x) => x.bands.map((b) => Math.round(b.p50)));
    // Aynı gün aynı tutarda avans olarak çıkan para nakdi eşitler; yalnız seri değişebilir.
    const diger = Array.from({ length: 9 }, (_, i) => `2026-0${i + 1}-11`).flatMap((d, i) => [
      satis(`d${i}`, d, 5000, { cat: 'Diğer gelir', kdv: 0, status: 'odendi', paidDate: d }), satis(`e${i}`, d, 5000, { type: 'gider', cat: 'Diğer gider', kdv: 0, np: true, status: 'odendi', paidDate: d })]);
    expect(bant(diger)).toEqual(bant([]));
  });
  it('gelir, marj ve gelir tablosu alanları değişmez', () => {
    const m = kur([satis('s', ay(11), 1000), satisIadesi('i', ay(11), 100), alis('a', ay(11), 400), alisIadesi('ai', ay(11), 50)]).completeMonths(1)[0]!;
    expect(m).toMatchObject({ gelir: 1050, gider: 500, net: 550, satis: 900 });
  });
  it('düzeyi eksiye inen seride eğim oranı yoktur; çöküş büyüme puanı almaz', () => {
    const h = holt([100, 90, 80, 70, 60, 50, 40, 30, 20, 10, 5, -60])!;
    expect(h.L).toBeLessThanOrEqual(0);
    expect(h.trendPct).toBeNull();
    expect(h.fc.every((f) => f.v >= 0)).toBe(true);
    const cokus = Array.from({ length: 11 }, (_, i) => satis(`c${i}`, ay(i + 1), 1000 - i * 90));
    const a = kur([...cokus, satisIadesi('i', ay(11), 700)]).runAnalysis();
    expect(a.hf!.fc.every((f) => f.v >= 0)).toBe(true);
  });
});

describe('iadesi satışını aşan son aylar', () => {
  // Bu seride geçmişte en iyi tahmini geçen ayın tekrarı veriyor; son üç ayın neti eksi.
  const seri = [200, 437, 1560, 1026, 1159, 594, 285, 1422, -2138, -2904, -1251];
  const m = kur(seri.map((v, i) => {
    const gun = `2026-${String(i + 1).padStart(2, '0')}-10`, ek = { status: 'odendi' as const, paidDate: gun };
    return v > 0 ? satis(`s${i}`, gun, v, ek) : satisIadesi(`i${i}`, gun, -v, ek);
  }));
  it('seçilen tahmin sıfırın altına inmez', () => {
    const hf = m.runAnalysis().hf!;
    expect(hf.method).toBe('naif');
    expect(hf.fc.map((f) => f.v)).toEqual([0, 0, 0]);
  });
  it('karnedeki üç aylık ortalama da inmez', () => {
    expect(m.backtestSales()!.rows.at(-1)!.ort3).toBe(0);
  });
});

describe('müşteri payı ve tahsil olasılığı', () => {
  it('iade müşterinin satışından düşer; iadesi satışını aşanın payı sıfırdır; tedarikçi müşteri listesinde yoktur', () => {
    const cs = kur([satis('a', '2026-11-20', 1000, { party: 'ORN-A' }), satisIadesi('ai', '2026-12-01', 400, { party: 'ORN-A' }), satis('b', '2026-11-20', 600, { party: 'ORN-B' }),
      satis('c', '2026-11-20', 100, { party: 'ORN-C' }), satisIadesi('ci', '2026-12-01', 300, { party: 'ORN-C' }), alisIadesi('ti', '2026-12-01', 5000)]).customerStats();
    expect(cs.byParty['ORN-A']).toMatchObject({ sales12: 600, share: 0.5 });
    expect(cs.byParty['ORN-C']).toMatchObject({ sales12: -200, share: 0 });
    expect(cs.byParty['ORN-T']).toBeUndefined();
    expect(cs.hhi).toBeCloseTo(5000, 9);
  });
  it('tahsil olasılığı yalnız müşteri alacağından', () => {
    const mk = kur([satis('a', '2026-11-20', 1000), alisIadesi('ti', '2026-06-01', 5000)]).markovAR()!;
    expect(mk.totalOpen).toBe(1200);
  });
  it('alacak karnesi (180 gün önceki tahmin) alış iadesini saymaz', () => {
    const tx = [satis('a', '2026-05-01', 1000, { status: 'odendi', paidDate: '2026-08-01' }), satis('b', '2026-05-10', 500)];
    const karne = (ek: Islem[]) => kur([...tx, ...ek]).backtestAR();
    expect(karne([])).toMatchObject({ count: 2, total: 1800, actualOpenPct: 600 / 1800 });
    expect(karne([alisIadesi('ti', '2026-05-01', 5000)])).toEqual(karne([]));
  });
  it('tahsil süresi önerisindeki yıllık ciro net satıştır', () => {
    const ciro = (ek: Islem[]) => kur([satis('a', '2026-08-01', 900000), satis('b', '2026-11-20', 100000), ...ek]).runAnalysis().findings.find((f) => f.id === 'dso')?.why;
    expect(ciro([])).toContain('yıllık 1,2 Mn ₺ ciroda');
    expect(ciro([alisIadesi('ti', '2026-11-01', 5000000, { status: 'odendi', paidDate: '2026-11-01' })])).toContain('yıllık 1,2 Mn ₺ ciroda');
  });
});
