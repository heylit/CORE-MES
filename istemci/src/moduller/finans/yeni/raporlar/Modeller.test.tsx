import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { finansMotoru, type Islem } from '../motor.ts';
import { Modeller } from './Modeller.tsx';

type Kur = (r: Record<string, string>) => { data: { datasets: { label: string; data: (number | null)[] }[] } };
const cizilen = vi.hoisted(() => new Map<string, unknown>());
vi.mock('./Grafik.tsx', () => ({
  Grafik: (p: { etiket: string; kur: unknown }) => { cizilen.set(p.etiket, p.kur); return null; },
  ortakSecenekler: () => ({}), saydam: () => '',
}));
afterEach(cleanup);

describe('Teknik ayrıntılar grafikleri', () => {
  it('4942: "Gerçekleşen satış" çubuğu tahminle aynı seridir: alış iadesi ve diğer gelir girmez, satış iadesi düşer', () => {
    const motor = finansMotoru('2026-12-15');
    const ay = (k: number): string => `2026-${String(k).padStart(2, '0')}-10`;
    const kayit = (id: string, date: string, amount: number, ek: Partial<Islem> = {}): Islem =>
      ({ id, type: 'gelir', cat: 'Ürün satışı', party: 'ORN-M', date, due: date, amount, kdv: 20, status: 'odendi', paidDate: date, ...ek });
    motor.durum = { ...motor.emptyState(), tx: [
      ...Array.from({ length: 11 }, (_, i) => kayit(`s${i}`, ay(i + 1), 1000)),
      kayit('ai', ay(11), 700, { cat: 'Alış iadesi', iadeCat: 'Mal / hammadde alımı', party: 'ORN-T' }),
      kayit('d', ay(11), 300, { cat: 'Diğer gelir' }),
      kayit('si', ay(11), 200, { type: 'gider', cat: 'Satış iadesi', iadeCat: 'Ürün satışı' }),
    ] };
    render(<Modeller motor={motor} A={motor.runAnalysis()} />);
    const seri = (cizilen.get('Satış tahmini') as Kur)({}).data.datasets.find((d) => d.label === 'Gerçekleşen satış')!.data;
    expect(seri.slice(-3)).toEqual([1000, 1000, 800]);
  });
});
