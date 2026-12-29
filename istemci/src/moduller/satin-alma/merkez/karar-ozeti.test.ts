import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { S, bump } from './store.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
import { addDays, fmtDate, todayStr } from './util.ts';
import { kararOzeti } from './karar-ozeti.ts';
import type { PurchaseRequest } from './tipler.ts';
import { ikili, K1, K2, kur, merkeziTaklitEt, talep, teklif } from '../ekran/teklif-deneme.tsx';

beforeEach(() => { merkeziTaklitEt(); });
afterEach(() => { vi.restoreAllMocks(); });

const gun = (n: number) => addDays(todayStr(), n);
const hazirla = (r: PurchaseRequest, digerleri: Record<string, PurchaseRequest> = {}) => {
  kur(r, digerleri);
  S.settings = { ...DEFAULT_SETTINGS };
  S.materials = { m1: { id: 'm1', name: 'ORN-K1', aliases: [] } as never };
  bump();
  return S.requests.t1!;
};
const alinmis = (fiyat: number, birim = 'adet') => talep({ id: 'e', no: 'ST-e', status: 'received', items: [{ id: 'e1', materialId: 'm1', name: 'ORN-K1', spec: '', qty: 1, unit: birim }],
  quotes: [teklif('qe', 'f2', { e1: fiyat }, { date: '2026-08-01' })], award: { mode: 'single', quoteId: 'qe', reason: '', by: '', decidedAt: '2026-08-01', approvals: [{ id: 'o', at: 1, by: '9', name: 'ORN', decision: 'approved', note: '' }] } });
const malzemeli = (ek: Partial<PurchaseRequest> = {}) => ikili({ items: [{ ...K1, materialId: 'm1' }, K2], ...ek });

describe('kararOzeti', () => {
  it('seçilmeyen kalem sayılmaz; siparişler tedarikçi başınadır ve toplamı ödenecek tutardır', () => {
    const r = hazirla(ikili({ quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }, { payDays: 30, deliveryTerm: 'ORN depo', thirdPartyCost: 700 }), teklif('q2', 'f2', { k1: 12, k2: 18 })] }));
    const bir = kararOzeti(r, { k1: 'q2' });
    expect([bir.kalem, bir.siparisler.map((s) => [s.ad, s.kalem, s.vade])]).toEqual([1, [['ORN İki', 1, 'Peşin']]]);
    const iki = kararOzeti(r, { k1: 'q2', k2: 'q1' });
    expect(iki.siparisler).toHaveLength(2);
    expect(iki.siparisler.reduce((t, s) => t + s.odenecek, 0)).toBeCloseTo(iki.odenecek, 2);
    expect(iki.siparisler.find((s) => s.teklifId === 'q1')).toMatchObject({ masraf: 700, vade: '30 gün', teslimat: 'ORN depo' });
    expect([iki.masraf, iki.notlar[0]]).toEqual([700, 'başkasına ödenen 700 ₺ dahil']);
  });

  it('son alış farkı yalnız kıyaslanabilen kalemdedir ve nakliyeyi saymaz; kıyas yoksa fark uydurulmaz', () => {
    const r = hazirla(malzemeli({ quotes: [teklif('q1', 'f1', { k1: 12, k2: 20 }, { thirdPartyCost: 700 })] }), { e: alinmis(10) });
    const o = kararOzeti(r, { k1: 'q1', k2: 'q1' });
    expect([o.kiyasli, o.fark, Math.round(o.yuzde!)]).toEqual([1, 2 * (K1.qty ?? 0), 20]);
    expect(kararOzeti(hazirla(malzemeli(), { e: alinmis(10, 'kg') }), { k1: 'q1', k2: 'q1' })).toMatchObject({ kiyasli: 0, fark: null, yuzde: null });
  });

  it('ihtiyaç tarihi: geciken kalem, en uzun gecikme ve yetişen teklifi olmayan kalem; termini yazılmayan gecikmiş sayılmaz', () => {
    const r = hazirla(ikili({ needDate: gun(5), quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }, { leadDays: 12 }), teklif('q2', 'f2', { k1: 12 }, { leadDays: 3 }), teklif('q3', 'f3', { k1: 9 }, { leadDays: null } as never)] }));
    expect(kararOzeti(r, { k1: 'q1', k2: 'q1' })).toMatchObject({ geciken: 2, enGec: 7, caresiz: 1, terminsiz: 0, siparisler: [{ sonTeslim: fmtDate(gun(12)), gecikme: 7 }] });
    expect(kararOzeti(r, { k1: 'q3' })).toMatchObject({ geciken: 0, terminsiz: 1, siparisler: [{ sonTeslim: null, gecikme: 0 }] });
    expect(kararOzeti(r, { k1: 'q2' })).toMatchObject({ geciken: 0, terminsiz: 0 });
  });
});
