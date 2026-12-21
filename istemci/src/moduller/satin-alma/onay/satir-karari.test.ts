import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import type { OnayGecmisiSatiri } from './gecmis.ts';

const m = vi.hoisted(() => ({
  talepOnayiKarari: vi.fn(async () => true), siparisOnerisiKarari: vi.fn(async () => true),
  saveRequest: vi.fn(), yazimSonucu: vi.fn(async () => true), toast: vi.fn(), canWrite: vi.fn(() => true),
}));
vi.mock('../merkez/ui.ts', () => ({ toast: m.toast }));
vi.mock('../merkez/store.ts', async (asil) => {
  const g = await asil<object>();
  return { ...g, backend: { talepOnayiKarari: m.talepOnayiKarari, siparisOnerisiKarari: m.siparisOnerisiKarari }, saveRequest: m.saveRequest, yazimSonucu: m.yazimSonucu, canWrite: m.canWrite };
});
const { S } = await import('../merkez/store.ts');
const { setOnaylayabilir } = await import('../merkez/roles.ts');
const { kendiSatiri, onaylaGorunur, satirKarari, satirKarariVerilir } = await import('./satir-karari.ts');
const { DEFAULT_SETTINGS } = await import('../merkez/constants.ts');

const talep = (ek: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  id: 't1', no: 'T-1', title: 'Deneme', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'approval',
  items: [], rfqs: [], quotes: [], log: [], createdAt: 1,
  award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '2026-09-02', approvals: [] }, ...ek,
});
const satir = (ek: Partial<OnayGecmisiSatiri>): OnayGecmisiSatiri => ({
  anahtar: 'k:t1', tur: 'karar', talepId: 't1', talepNo: 'T-1', baslik: 'Deneme', tutar: null, gonderenAdi: null, gonderim: null,
  durum: 'bekliyor', kararVerenAdi: null, vekaletenAdi: null, karar: null, not: '', ...ek,
});

beforeEach(() => {
  vi.clearAllMocks();
  setOnaylayabilir(true);
  S.me = { id: '7', email: '', name: 'Deneme Onaycı' };
  S.requests = { t1: talep() };
});

describe('4436: satırdan karar', () => {
  it('karar onayı: onay defterine kayıt ve yazım sonucu; ret talebi değerlendirmeye döndürür', async () => {
    expect(await satirKarari(satir({}), 'onay', '')).toBe(true);
    const yazilan = m.saveRequest.mock.calls[0]![0] as PurchaseRequest;
    expect(yazilan.award?.approvals?.map((a) => a.decision)).toEqual(['approved']);
    expect(m.saveRequest.mock.calls[0]![1]).toBe('Onaylandı');
    expect(m.yazimSonucu).toHaveBeenCalledWith('requests', 't1');
    await satirKarari(satir({}), 'ret', 'vade kısa');
    const ret = m.saveRequest.mock.calls[1]![0] as PurchaseRequest;
    expect([ret.status, ret.award?.approvals?.at(-1)?.note]).toEqual(['eval', 'vade kısa']);
    expect(m.talepOnayiKarari).not.toHaveBeenCalled();
  });
  // 4665: talep onayı satırdan verilmez (talebin sayfasında); sipariş önerisi kendi ucuna gider.
  it('talep onayı satırdan yazılmaz; sipariş önerisi kendi ucuna gider', async () => {
    expect(await satirKarari(satir({ anahtar: 'tb:t1', tur: 'talep' }), 'onay', '')).toBe(false);
    expect(await satirKarari(satir({ anahtar: 'tb:t1', tur: 'talep' }), 'ret', 'stokta var')).toBe(false);
    expect(m.talepOnayiKarari).not.toHaveBeenCalled();
    await satirKarari(satir({ anahtar: 's:t1', tur: 'siparis' }), 'onay', '');
    expect(m.siparisOnerisiKarari).toHaveBeenCalledWith('t1', 'onay', '');
    expect(m.saveRequest).not.toHaveBeenCalled();
  });
  it('notsuz ret, kararlanmış satır ve onay işlemi olmayan için yazma yok', async () => {
    expect(await satirKarari(satir({ anahtar: 'tb:t1', tur: 'talep' }), 'ret', '')).toBe(false);
    expect(await satirKarari(satir({ durum: 'onaylandi' }), 'onay', '')).toBe(false);
    setOnaylayabilir(false);
    expect(satirKarariVerilir(satir({}))).toBe(false);
    expect(await satirKarari(satir({}), 'onay', '')).toBe(false);
    expect([m.saveRequest, m.talepOnayiKarari, m.siparisOnerisiKarari].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);
  });
  it('salt okunur görünümde karar onayı yazılmaz', async () => {
    m.canWrite.mockReturnValueOnce(false);
    expect(await satirKarari(satir({}), 'onay', '')).toBe(false);
    expect(m.saveRequest).not.toHaveBeenCalled();
    expect(m.yazimSonucu).not.toHaveBeenCalled();
  });
  it('sunucu reddederse false döner, başarı bildirimi çıkmaz', async () => {
    m.siparisOnerisiKarari.mockResolvedValueOnce(false);
    expect(await satirKarari(satir({ anahtar: 's:t1', tur: 'siparis' }), 'onay', '')).toBe(false);
    expect(m.toast).not.toHaveBeenCalled();
  });
});

describe('4661 D2: kendi kararı ya da talebi', () => {
  it('kararı veren ve talebi açan "kendi"; dört göz açıkken Onayla gizli, kapalıyken görünür', () => {
    S.requests = { t1: talep({ award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '2026-09-02', approvals: [], kararVerenId: '7' } }) };
    const k = satir({});
    expect(kendiSatiri(k)).toBe(true);
    S.settings = { ...DEFAULT_SETTINGS, dortGoz: true };
    expect(onaylaGorunur(k)).toBe(false);
    S.settings = { ...DEFAULT_SETTINGS, dortGoz: false };
    expect(onaylaGorunur(k)).toBe(true);
    S.requests = { t1: talep({ status: 'reqApproval', acanKisiId: 7, award: undefined }) };
    expect(kendiSatiri(satir({ tur: 'talep' }))).toBe(true);
    S.requests = { t1: talep({ status: 'reqApproval', acanKisiId: 8, award: undefined }) };
    expect(kendiSatiri(satir({ tur: 'talep' }))).toBe(false);
    S.requests = { t1: talep({ award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '2026-09-02', approvals: [], kararVerenId: '8' } }) };
    expect(kendiSatiri(satir({}))).toBe(false);
    S.settings = { ...DEFAULT_SETTINGS, dortGoz: true };
    expect(onaylaGorunur(satir({}))).toBe(true);
  });
});
