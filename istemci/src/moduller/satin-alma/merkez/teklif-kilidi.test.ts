import { describe, expect, it } from 'vitest';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { TEKLIF_KILIDI, teklifKilidi } from './teklif-kilidi.ts';
import type { PurchaseRequest } from './tipler.ts';

const onay = (at: number, decision = 'approved') => ({ id: 'a1', decision, by: 'u', name: 'ORN', at, note: '' });
const talep = (status: string, award: Record<string, unknown> | null) => ({ id: 't1', status, items: [], quotes: [], rfqs: [], log: [], award }) as unknown as PurchaseRequest;
const tek = { mode: 'single', quoteId: 'q1', approvals: [onay(1)] };

describe('5270 teklif kilidi (ekran)', () => {
  it('kararın teklifi onaylıda ve siparişte kilitlidir; seçilmeyen ve yeni teklif açıktır', () => {
    expect(['approval', 'ordered', 'received'].map((s) => teklifKilidi(talep(s, tek), 'q1'))).toEqual([TEKLIF_KILIDI.onayli, TEKLIF_KILIDI.sipariste, TEKLIF_KILIDI.sipariste]);
    for (const s of ['approval', 'ordered', 'received']) expect([teklifKilidi(talep(s, tek), 'q2'), teklifKilidi(talep(s, tek), null)]).toEqual([null, null]);
  });
  it('kalem kalem kararda seçilen her teklif kilitlidir', () => {
    const r = talep('approval', { ...tek, mode: 'split', quoteId: null, splits: { k1: 'q1', k2: 'q2' } });
    expect(['q1', 'q2', 'q3'].map((q) => teklifKilidi(r, q))).toEqual([TEKLIF_KILIDI.onayli, TEKLIF_KILIDI.onayli, null]);
  });
  it('onay bekleyen, reddedilmiş, yeniden onaya gönderilmiş ve değerlendirmedeki kararda kilit yoktur', () => {
    expect(teklifKilidi(talep('approval', { ...tek, approvals: [] }), 'q1')).toBeNull();
    expect(teklifKilidi(talep('approval', { ...tek, approvals: [onay(1), onay(2, 'rejected')] }), 'q1')).toBeNull();
    expect(teklifKilidi(talep('approval', { ...tek, kurKilidi: new Date(5).toISOString() }), 'q1')).toBeNull();
    expect(teklifKilidi(talep('eval', tek), 'q1')).toBeNull();
    expect(teklifKilidi(talep('rfq', null), null)).toBeNull();
  });
  it('iptalde bütün teklifler, yeni teklif de kilitlidir', () => {
    expect([teklifKilidi(talep('cancelled', tek), 'q2'), teklifKilidi(talep('cancelled', null), null)]).toEqual([TEKLIF_KILIDI.iptal, TEKLIF_KILIDI.iptal]);
  });
});
