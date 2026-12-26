import { describe, expect, it } from 'vitest';
import { finansMotoru, sum, type FinansMotoru, type Islem } from './motor.ts';

// Birkaç faturadan 13 haftalık satış türetilmez: geçmiş üç aydan azsa yeni satış ve ona bağlı alım tahmine girmez. Bugün 15.12.2026.
const BUGUN = '2026-12-15';
const satis = (date: string, ek: Partial<Islem> = {}): Islem =>
  ({ id: `s${date}`, type: 'gelir', cat: 'Ürün satışı', party: 'ORN-M', date, due: date, amount: 100_000, kdv: 20, status: 'odendi', paidDate: date, ...ek });
const alis = (date: string): Islem => satis(date, { id: `a${date}`, type: 'gider', cat: 'Mal / hammadde alımı', party: 'ORN-T', amount: 40_000 });
function kur(gunler: readonly string[], beklenen = 0): FinansMotoru {
  const m = finansMotoru(BUGUN), s = m.emptyState();
  s.company.openingCash = 1_000_000; s.company.openingDate = '2020-01-01'; s.company.expSales = beklenen;
  s.tx = gunler.flatMap((d) => [satis(d), alis(d)]);
  m.durum = s;
  return m;
}
const yeni = (m: FinansMotoru, ad: string) => sum(m.forecast().weeks, (w) => sum(w.items.filter((x) => x.label.startsWith(ad)), (x) => x.amt));
const [IKI_AY, UC_AY] = [['2026-11-20', '2026-12-05'], ['2026-10-20', '2026-11-20', '2026-12-05']];

describe('satış geçmişi az', () => {
  it('iki ay geçmişte yeni satış da yeni alım da plana girmez', () => {
    const m = kur(IKI_AY);
    expect([yeni(m, 'Yeni satışlardan'), yeni(m, 'Yeni alımlara')]).toEqual([0, 0]);
    expect(m.salesProfile().yeniSatis).toBe(false);
  });
  it('olasılık hesabına da girmez: kayıtlı kalem dışında nakit değişmez', () => {
    const m = kur(IKI_AY), mc = m.runAnalysis().mc!;
    const plan = m.forecast();
    expect(mc.wkMean).toBe(0);
    expect(mc.bands.map((b) => [b.p5, b.p95])).toEqual(plan.weeks.map((w) => [w.close, w.close]));
  });
  it('beklenen aylık satış girilmişse tahmin girenindir ve katılır', () => {
    const m = kur(IKI_AY, 200_000);
    expect(m.salesProfile()).toMatchObject({ yeniSatis: true, assumed: true });
    expect(yeni(m, 'Yeni satışlardan')).toBeGreaterThan(0);
    expect(yeni(m, 'Yeni alımlara')).toBeLessThan(0);
    expect(m.runAnalysis().mc!.wkMean).toBeGreaterThan(0);
  });
  it('ay sayısı satış olan ayrı aylardır: bugünkü yarım ay ve aralı aylar sayılır, hiç satış yoksa katılmaz', () => {
    const say = (g: readonly string[]) => { const p = kur(g).salesProfile(); return [p.histMonths, p.yeniSatis]; };
    expect(say(['2026-10-05', '2026-11-05', '2026-12-14'])).toEqual([3, true]);
    expect(say(['2026-07-05', '2026-09-05', '2026-12-14'])).toEqual([3, true]);
    expect(say(['2026-11-05', '2026-11-20', '2026-12-14'])).toEqual([2, false]);
    expect(say([])).toEqual([0, false]);
  });
  it('üç aylık geçmişte bugünkü gibi katılır; kapatılınca girmez', () => {
    const m = kur(UC_AY);
    expect(yeni(m, 'Yeni satışlardan')).toBeGreaterThan(0);
    expect(m.runAnalysis().mc!.wkMean).toBeGreaterThan(0);
    expect(sum(m.forecast({ ...m.emptyState().scen, newBiz: false }).weeks, (w) => w.items.filter((x) => x.label.startsWith('Yeni')).length)).toBe(0);
  });
});
