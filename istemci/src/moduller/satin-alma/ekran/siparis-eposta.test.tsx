import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { tabloTercihleriniSifirla } from '../../../ortak/veri/tablo-tercihi.ts';
import '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest, Quote } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { S, V, bump } from '../merkez/store.ts';
import { setFiyatKilidi } from '../merkez/util.ts';
import { Siparisler } from './Siparisler.tsx';

// 4441 madde 9 (KURGU Test 13): Siparişler satırında e-posta zarfı; yazana her zaman (özellik kapalıysa nedeni pencere söyler),
// verilmemiş (onaylandı) siparişte ve fiyat görmeyende yok; zarf Sipariş Emri e-posta penceresini o firma için açar.
const teklif: Quote = {
  id: 'q1', supplierId: '5', supplierName: '', date: '2026-11-20', validUntil: '', currency: 'TRY', fxRate: null, prices: { k1: 10 }, discountPct: 0, shipping: 0, otherCost: 0,
  deliveryTerm: '', deliveryIncluded: true, leadDays: 10, payDays: 30, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
};
const talep = {
  id: 't1', no: 'ST-ORN-1', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '2026-12-15', notes: '', status: 'ordered',
  items: [{ id: 'k1', materialId: null, name: 'ORN-MIL-20', spec: '', qty: 12, unit: 'adet' }], rfqs: [], quotes: [teklif], log: [], createdAt: 1,
  award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '2026-11-20', orderNo: 'ORN-SP-1', orderDate: '2026-11-21', expectedDate: '2026-12-20',
    lines: [{ id: 11, itemId: 'k1', quoteId: 'q1', qty: 12, unit: 'adet', received: null }], siparisId: 11, grup: null },
} as unknown as PurchaseRequest;

function ciz(islemler: string[]) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  istemci.setQueryData(anahtarlar.kurumLogosu, { logo: null });
  return render(<QueryClientProvider client={istemci}><MemoryRouter><Siparisler /></MemoryRouter></QueryClientProvider>);
}
beforeEach(() => {
  document.body.innerHTML = '<main id="main"></main>';
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
  S.requests = { t1: talep };
  S.materials = {};
  S.suppliers = { 5: { id: '5', name: 'ORN Tedarikçi A' } as never };
  S.settings = { ...DEFAULT_SETTINGS };
  V.status = 'all'; V.view = 'list'; V.sort = ''; V.dir = 1; V.prio = ''; V.dept = ''; V.q = '';
  bump();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); setFiyatKilidi(false); tabloTercihleriniSifirla(); localStorage.clear(); S.requests = {}; });
const zarf = () => screen.queryByRole('button', { name: 'ORN-SP-1 sipariş emrini e-postayla gönder' });

describe('Siparişler e-posta zarfı (4441)', () => {
  it('yazana verilmiş siparişte zarf; basınca Sipariş Emri e-posta penceresi o firma için açılır', async () => {
    ciz(['satin-alma.oku', 'satin-alma.yaz']);
    fireEvent.click(zarf()!);
    expect(await screen.findByRole('dialog', { name: 'Sipariş emri e-postası: ORN Tedarikçi A' })).toBeTruthy();
    expect(vi.mocked(fetch).mock.calls.some(([a]) => String(a) === '/api/satin-alma-talepleri/t1/belge-epostasi/siparis-emri?firmaId=5')).toBe(true);
  });

  it('okuyanda zarf yok; fiyat görmeyende PDF sütunuyla birlikte yok', () => {
    ciz(['satin-alma.oku']);
    expect(zarf()).toBeNull();
    cleanup();
    setFiyatKilidi(true);
    ciz(['satin-alma.oku', 'satin-alma.yaz']);
    expect(zarf()).toBeNull();
  });

  it('onaylanmış ama verilmemiş siparişte PDF var, zarf yok', () => {
    S.requests = { t1: { ...talep, status: 'approval', award: { ...talep.award!, approvals: [{ decision: 'approved' }] } } as unknown as PurchaseRequest };
    ciz(['satin-alma.oku', 'satin-alma.yaz']);
    fireEvent.click(within(screen.getByRole('group', { name: 'Durum' })).getByRole('button', { name: /^Onaylandı \d/ }));
    expect(screen.getAllByRole('button', { name: /sipariş emri PDF$/ }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /e-postayla gönder$/ })).toBeNull();
  });
});
