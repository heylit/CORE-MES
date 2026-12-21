import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest, Quote, Supplier } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, V, backend, bump } from '../merkez/store.ts';
import * as ui from '../merkez/ui.ts';
import { belgeEpostasiKur } from '../merkez/belge-epostasi-kopru.ts';
import { TeklifToplama } from './TeklifToplama.tsx';

// 4658 D2: siparişi verilmiş teklifte "Düzenlemeye aç"; pencere sunucunun engelini ve uyarılarını gösterir, gerekçe zorunlu.
const yetki = vi.hoisted(() => ({ yazar: true }));
vi.mock('../../../ortak/veri/yetki.ts', () => ({ useYetki: () => ({ var: (islem: string) => islem !== 'satin-alma.yaz' || yetki.yazar }) }));

const teklif: Quote = {
  id: 'q1', supplierId: 'f1', supplierName: 'ORN Bir', date: '2026-12-05', validUntil: '', currency: 'TRY', fxRate: null,
  prices: { k1: 10 }, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
  leadDays: 10, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
};
const talep = (ek: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  id: 't1', no: 'ST-ORN-1', rfqNo: 'RFQ-ORN-1', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'ordered',
  items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }], rfqs: [], quotes: [teklif], log: [], createdAt: 1,
  award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '', approvals: [{ id: 'a1', decision: 'approved', by: 'u', name: 'ORN Onaylayan', at: 1, note: '' }] },
  ...ek,
} as unknown as PurchaseRequest);
function ciz(r: PurchaseRequest) {
  S.requests = { t1: r };
  S.suppliers = { f1: { id: 'f1', name: 'ORN Bir' } as Supplier };
  S.settings = { ...DEFAULT_SETTINGS };
  V.page = 'request'; V.id = 't1';
  bump();
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, null);
  istemci.setQueryData(anahtarlar.kurumLogosu, { logo: null });
  return render(<QueryClientProvider client={istemci}><MemoryRouter><TeklifToplama /></MemoryRouter></QueryClientProvider>);
}
beforeEach(() => { yetki.yazar = true; vi.spyOn(ui, 'eylemCalistir').mockImplementation(() => undefined); belgeEpostasiKur(() => undefined); });
afterEach(() => { belgeEpostasiKur(null); cleanup(); vi.restoreAllMocks(); });

describe('4658 D2 siparişi düzenlemeye aç', () => {
  it('uyarılar gösterilir; gerekçe yazılmadan düğme kapalı; açınca gerekçeyle sunucuya gider', async () => {
    const bakis = vi.spyOn(backend, 'siparisDuzenlemesi').mockResolvedValue({ engel: null, uyarilar: ["Logo'daki sipariş iptal kuyruğuna girer: SP-ORN-1."] });
    const ac = vi.spyOn(backend, 'duzenlemeyeAc').mockResolvedValue({ uyarilar: [] });
    vi.spyOn(ui, 'toast').mockImplementation(() => undefined);
    ciz(talep());
    fireEvent.click(screen.getByRole('button', { name: 'Düzenlemeye aç' }));
    const p = screen.getByRole('dialog');
    await within(p).findByText(/iptal kuyruğuna girer: SP-ORN-1/);
    expect(bakis).toHaveBeenCalledWith('t1');
    const dugme = within(p).getByRole('button', { name: 'Düzenlemeye aç' });
    expect((dugme as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(p).getByRole('textbox', { name: /Gerekçe/ }), { target: { value: '  ORN fiyat hatası ' } });
    expect((dugme as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(dugme);
    await waitFor(() => { expect(ac).toHaveBeenCalledWith('t1', 'ORN fiyat hatası'); });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  it('engel varsa ileti gösterilir, gerekçe alanı ve açma yok', async () => {
    vi.spyOn(backend, 'siparisDuzenlemesi').mockResolvedValue({ engel: 'SP-ORN-1 siparişine mal kabul yapılmış; düzenlemeye açılmaz.', uyarilar: [] });
    const ac = vi.spyOn(backend, 'duzenlemeyeAc');
    ciz(talep());
    fireEvent.click(screen.getByRole('button', { name: 'Düzenlemeye aç' }));
    const p = screen.getByRole('dialog');
    expect((await within(p).findByRole('alert')).textContent).toContain('mal kabul yapılmış');
    expect(within(p).queryByRole('textbox', { name: /Gerekçe/ })).toBeNull();
    expect((within(p).getByRole('button', { name: 'Düzenlemeye aç' }) as HTMLButtonElement).disabled).toBe(true);
    expect(ac).not.toHaveBeenCalled();
  });

  it('düğme yalnız yazara ve siparişteki talepte; onaydaki talepte yok', () => {
    vi.spyOn(backend, 'siparisDuzenlemesi').mockResolvedValue(null);
    yetki.yazar = false;
    ciz(talep());
    expect(screen.queryByRole('button', { name: 'Düzenlemeye aç' })).toBeNull();
    cleanup();
    yetki.yazar = true;
    ciz(talep({ status: 'approval' }));
    expect(screen.queryByRole('button', { name: 'Düzenlemeye aç' })).toBeNull();
  });

  it('iptal edilen siparişler izi ve Logo iptali uyarısı sayfada görünür', () => {
    ciz(talep({
      status: 'eval',
      siparisIptalUyarisi: "Önceki siparişin Logo iptali bekleniyor: SP-ORN-1. Yeni sipariş iptal işlenince Logo'ya gider.",
      iptalEdilenSiparisler: [{
        no: 'SP-ORN-1', tedarikciAdi: 'ORN Bir', paraBirimi: 'TRY', tutar: '120', satirSayisi: 2, logoKayitNo: '9001', logoIptalDurumu: 'bekliyor', logoIptalHata: null,
        gerekce: 'ORN fiyat hatası', kisiAdi: 'ORN Satın alma', zaman: '2026-12-21T14:00:00.000Z',
      }],
    }));
    expect((screen.getByRole('alert')).textContent).toContain('Logo iptali bekleniyor: SP-ORN-1');
    fireEvent.click(screen.getByText('İptal edilen siparişler'));
    expect(screen.getByText('SP-ORN-1')).toBeTruthy();
    expect(screen.getByText("Logo'da iptal bekliyor")).toBeTruthy();
    expect(screen.getByText(/ORN fiyat hatası/)).toBeTruthy();
  });
});
