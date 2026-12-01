import { describe, expect, it } from 'vitest';
import type { OrderInfo } from './calc.ts';
import type { Quote } from './tipler.ts';
import { teslimBilgisiHTML } from './views.ts';

// 4046: Teslim sekmesinin Kalite hücresi; karar eksikken sonuç yerine bekleyen GKK satırı görünür.
const q = { id: 'q1', supplierId: 'f1', supplierName: 'ORN Tedarik' } as unknown as Quote;
const siparis = (ek: Partial<OrderInfo>): OrderInfo => ({
  qid: 'q1', q, supplierId: 'f1', items: [], orderNo: 'ORN-SP-1', poNo: '', orderDate: '2026-11-01', expectedDate: '2026-11-10', deliveredDate: '',
  quality: '', gkkBekleyen: 0, excess: [], logo: null, ...ek,
} as OrderInfo);
const hucre = (html: string) => {
  const kok = document.createElement('div');
  kok.innerHTML = html;
  return [...kok.querySelectorAll('tbody tr td')].at(-1)!;
};

describe('teslim kalitesi (4046)', () => {
  it('GKK bekleyen satır varken "GKK bekliyor" ve parti sayısı görünür', () => {
    const td = hucre(teslimBilgisiHTML({ gkkBekleyen: 2 }, [siparis({ gkkBekleyen: 2 })], false));
    expect(td.querySelector('[data-gkk-bekliyor]')?.textContent).toBe('GKK bekliyor');
    expect(td.textContent).toContain('2 parti');
  });

  it('bekleyen yoksa kalite sonucu, o da yoksa çizgi', () => {
    expect(hucre(teslimBilgisiHTML({ quality: 'ok', gkkBekleyen: 0 }, [siparis({ quality: 'ok' })], false)).querySelector('[data-gkk-bekliyor]')).toBeNull();
    expect(hucre(teslimBilgisiHTML({}, [siparis({})], false)).textContent).toBe('–');
  });

  it('bölünmüş kararda her siparişin kendi bekleyeni', () => {
    const html = teslimBilgisiHTML({}, [siparis({ quality: 'ok' }), siparis({ qid: 'q2', gkkBekleyen: 1 })], true);
    const kok = document.createElement('div');
    kok.innerHTML = html;
    expect(kok.querySelectorAll('[data-gkk-bekliyor]').length).toBe(1);
  });
});
