import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { tabloTercihleriniSifirla } from '../../../ortak/veri/tablo-tercihi.ts';
import '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest, Quote } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { S, V, bump } from '../merkez/store.ts';
import { money } from '../merkez/util.ts';
import { Siparisler } from './Siparisler.tsx';

// 3798 (Öneri A): Talepler ve Siparişler satırı okla açılır, altında kalemler; Görünüm menüsünde Grupla (varsayılan Yok).
const teklif = (id: string, supplierId: string, prices: Record<string, number>): Quote => ({
  id, supplierId, supplierName: '', date: '2026-11-20', validUntil: '', currency: 'TRY', fxRate: null, prices, discountPct: 0, shipping: 0, otherCost: 0,
  deliveryTerm: '', deliveryIncluded: true, leadDays: 10, payDays: 30, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
});
function talep(id: string, no: string, status: PurchaseRequest['status'], ek: Partial<PurchaseRequest> = {}): PurchaseRequest {
  return {
    id, no, title: `ORN talep ${no}`, department: '', requester: '', priority: 'normal', needDate: '2026-12-15', notes: '', status,
    items: [{ id: `${id}-k1`, materialId: null, name: 'ORN-MIL-20', spec: '', qty: 12, unit: 'adet' }, { id: `${id}-k2`, materialId: null, name: 'ORN-PUL-8', spec: '', qty: 400, unit: 'adet' }],
    rfqs: [], quotes: [], log: [], createdAt: Date.now(), award: null, ...ek,
  } as PurchaseRequest;
}
const sarmala = (el: React.ReactNode) => {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, null);
  return render(<QueryClientProvider client={istemci}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>);
};
beforeEach(() => {
  document.body.innerHTML = '<main id="main"></main>';
  S.requests = {
    a: talep('a', 'ORN-1', 'rfq', { uretimEmriNo: 'ORN-E1' }),
    b: talep('b', 'ORN-2', 'ordered', {
      quotes: [teklif('qa', 'fa', { 'b-k1': 185, 'b-k2': 0.9 })],
      award: { mode: 'single', quoteId: 'qa', orderNo: 'ORN-SP-1', orderDate: '2026-11-20', expectedDate: '', lines: [{ id: 1, itemId: 'b-k1', quoteId: 'qa', qty: 12, unit: 'adet', received: 4, expectedDate: '2026-12-01' }, { id: 2, itemId: 'b-k2', quoteId: 'qa', qty: 400, unit: 'adet', received: 0 }] } as unknown as PurchaseRequest['award'],
    }),
  };
  S.materials = {};
  S.suppliers = { fa: { id: 'fa', name: 'ORN Tedarikçi A' } as never };
  S.settings = { ...DEFAULT_SETTINGS };
  V.status = 'all'; V.view = 'list'; V.sort = ''; V.dir = 1; V.prio = ''; V.dept = ''; V.q = '';
  bump();
});
afterEach(() => { cleanup(); tabloTercihleriniSifirla(); localStorage.clear(); });

// 4417: merkezin Talepler listesi kalktı; talebin kalemleri Talepler tek tablosunda talebin sayfasındadır (talep/).
describe('3798 Siparişler açılır satır ve gruplama', () => {
  it('ok sipariş kalemlerini açar: miktar, satır termini (boşsa siparişin) ve gelen', () => {
    sarmala(<Siparisler />);
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    // 4438: kalemler ayrı tablo değil, ana tablonun alt satırları; aynı sütunlarda (Konu, Beklenen teslim, Gelen / sipariş, Kalan).
    expect(screen.queryByRole('table', { name: 'ORN-SP-1 kalemleri' })).toBeNull();
    const hucreler = (tr: Element) => Object.fromEntries([...tr.querySelectorAll('td[data-baslik]')].map((td) => [td.getAttribute('data-baslik'), td.textContent]));
    const satirlar = [...document.querySelectorAll('tr[data-alt-satir]')].map(hucreler);
    expect(satirlar).toHaveLength(2);
    expect(satirlar[0]).toMatchObject({ Konu: 'ORN-MIL-20', 'Beklenen teslim': '01.12.2026', 'Gelen / sipariş': '4 / 12 adet', Kalan: '8 adet' });
    expect(satirlar[1]).toMatchObject({ Konu: 'ORN-PUL-8', 'Beklenen teslim': '30.11.2026', 'Gelen / sipariş': '0 / 400 adet', Kalan: '400 adet' });
  });

  it('kalem hücresi iskontolu tutarı yazar; satırların toplamı siparişin tutarıdır', () => {
    S.requests.b!.quotes[0]!.discountPct = 5; bump();
    sarmala(<Siparisler />);
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const tutar = (secici: string) => [...document.querySelectorAll(`${secici} td[data-baslik="Tutar"]`)].map((td) => td.textContent);
    // 12 x 185 = 2.220 ve 400 x 0,90 = 360, %5 iskontoyla 2.109 ve 342.
    expect(tutar('tr[data-alt-satir]')).toEqual([money(2109, 'TRY'), money(342, 'TRY')]);
    expect(tutar('tbody tr:not([data-alt-satir])')).toContain(money(2451, 'TRY', 0));
  });

  it('Grupla: Tedarikçi seçilince tedarikçi başlığı çizilir', () => {
    const { container } = sarmala(<Siparisler />);
    expect(container.querySelector('tr.tc-tablo-grup')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Tedarikçi' }));
    expect(container.querySelector('tr.tc-tablo-grup')?.textContent).toContain('ORN Tedarikçi A');
  });

  it('5047: siparişi açan ve son düzenleyen ayrı sütunda; açılan kalem satırında boş, İşlem sütunu sonda kalır', () => {
    S.siparisIzleri = new Map([['b:qa', { acan: { ad: 'Örnek Açan', zaman: '2026-11-20T08:00:00Z' }, duzenleyen: { ad: 'Örnek Düzenleyen', zaman: '2026-11-21T08:00:00Z' } }]]);
    bump();
    sarmala(<Siparisler />);
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const izler = [...document.querySelectorAll('td[data-baslik="Açan / düzenleyen"]')].map((td) => td.textContent ?? '');
    expect(izler).toHaveLength(3);
    expect(izler[0]).toMatch(/Örnek Açan.*Örnek Düzenleyen/);
    expect(izler.slice(1).join('')).not.toContain('Örnek');
    const basliklar = screen.getAllByRole('columnheader').map((h) => h.textContent ?? '');
    expect(basliklar.at(-1)).toContain('İşlem');
    S.siparisIzleri = undefined;
  });

  it('5047: Onaylayan ayrı sütunda ve Açan / düzenleyen ile yan yana; yalnız kendi siparişinin son onayı, kalem satırında boş', () => {
    S.requests.b!.siparisOnaylari = [
      { teklifId: 'baska', onaylar: [{ ad: 'Örnek Yabancı', zaman: '2026-11-22T08:00:00Z', vekaleten: null, ne: null }] },
      { teklifId: 'qa', onaylar: [{ ad: 'Örnek Son', zaman: '2026-11-21T08:00:00Z', vekaleten: null, ne: null }, { ad: 'Örnek Önceki', zaman: '2026-11-20T08:00:00Z', vekaleten: null, ne: null }] },
    ];
    bump();
    sarmala(<Siparisler />);
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const adlar = [...document.querySelectorAll('td[data-baslik="Onaylayan"]')].map((td) => td.textContent ?? '');
    expect(adlar).toHaveLength(3);
    expect(adlar[0]).toContain('Örnek Son');
    expect(adlar.join('')).not.toMatch(/Önceki|Yabancı/);
    expect(adlar.slice(1).join('')).not.toContain('Örnek');
    const basliklar = screen.getAllByRole('columnheader').map((h) => h.textContent ?? '');
    expect(basliklar.findIndex((x) => x.includes('Onaylayan'))).toBe(basliklar.findIndex((x) => x.includes('Açan / düzenleyen')) + 1);
  });
});
