import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { tabloTercihleriniSifirla } from '../../../ortak/veri/tablo-tercihi.ts';
import '../../../ortak/arayuz/index.ts';
import type { Talep } from '#paylasilan/sozlesme/satin-alma.ts';
import type { PurchaseRequest, Quote } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, V, bump } from '../merkez/store.ts';
import { todayStr } from '../merkez/util.ts';
import { tekliflerSecimi } from '../merkez/teklif-listesi.ts';
import { talepEkrana } from '../merkez/tasiyici.ts';
import { Siparisler } from './Siparisler.tsx';
import { Teklifler } from './Teklifler.tsx';

// 4615 (kullanıcı 18.12): talepteki proje teklifte ve siparişte korunur. Teklifler ve Siparişler listesinde Proje sütunu (kod, ipucunda ad),
// Proje grubu ve aramada proje; projesiz talepte hücre boş, listede projeli satır yoksa sütun çizilmez. Veriler uydurmadır.
const gun = (fark: number) => { const d = new Date(`${todayStr()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + fark); return d.toISOString().slice(0, 10); };
const teklif = (id: string, supplierId: string, prices: Record<string, number>): Quote => ({
  id, supplierId, supplierName: '', date: gun(-2), validUntil: '', currency: 'TRY', fxRate: null, prices, discountPct: 0, shipping: 0, otherCost: 0,
  deliveryTerm: '', deliveryIncluded: true, leadDays: 10, payDays: 30, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
});
const PROJE = { id: 7, kod: 'ORN.P7', ad: 'ORN proje yedi' };
function talep(id: string, no: string, status: PurchaseRequest['status'], ek: Partial<PurchaseRequest> = {}): PurchaseRequest {
  return {
    id, no, title: `ORN talep ${no}`, department: '', requester: '', priority: 'normal', needDate: gun(10), notes: '', status,
    items: [{ id: `${id}-k1`, materialId: null, name: 'ORN-MIL-20', spec: '', qty: 12, unit: 'adet' }],
    rfqs: [{ supplierId: 'fa', sentAt: gun(-5), dueDate: gun(3) }], quotes: [teklif(`${id}-q`, 'fa', { [`${id}-k1`]: 10 })], log: [], createdAt: Date.now(), award: null, ...ek,
  } as PurchaseRequest;
}
const siparisli = (id: string, no: string, ek: Partial<PurchaseRequest>) => talep(id, no, 'ordered', {
  award: { mode: 'single', quoteId: `${id}-q`, orderNo: `ORN-SP-${no}`, orderDate: gun(-1), expectedDate: '', lines: [{ id: 1, itemId: `${id}-k1`, quoteId: `${id}-q`, qty: 12, unit: 'adet', received: 0 }] } as unknown as PurchaseRequest['award'],
  ...ek,
});
const sarmala = (el: React.ReactNode) => {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, null);
  istemci.setQueryData(anahtarlar.kurumLogosu, { logo: null });
  return render(<QueryClientProvider client={istemci}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>);
};
const basliklar = (ad: string) => within(screen.getByRole('table', { name: ad })).getAllByRole('columnheader').map((h) => h.textContent?.trim() ?? '').filter(Boolean);
const projeHucresi = (metin: string) => screen.getByText(metin).closest('tr')!.querySelector<HTMLElement>('td[data-sutun="proje"]')!;

beforeEach(() => {
  document.body.innerHTML = '<main id="main"></main>';
  S.materials = {};
  S.suppliers = { fa: { id: 'fa', name: 'ORN Tedarikçi A' } as never };
  S.settings = { ...DEFAULT_SETTINGS };
  V.status = 'all'; V.view = 'list'; V.sort = ''; V.dir = 1; V.prio = ''; V.dept = ''; V.q = '';
  tekliflerSecimi.durum = 'acik'; tekliflerSecimi.ara = '';
});
afterEach(() => { cleanup(); tabloTercihleriniSifirla(); localStorage.clear(); });

describe('4615 proje bağı teklif ve siparişte', () => {
  it('taşıyıcı sunucunun talep projesini (kod ve ad) merkezde tutar', () => {
    const t: Talep = {
      id: '00000000-0000-4000-8000-000000004615', no: 'ST-ORN-P', baslik: 'ORN projeli talep', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'ORN Kişi', teslimYontemi: null,
      uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'taslak', iptalNedeni: '', agirliklar: null,
      kalemler: [], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1,
      olusturma: '2026-12-18T08:00:00.000Z', guncelleme: '2026-12-18T08:00:00.000Z', projeId: 7, proje: PROJE,
    };
    const r = talepEkrana(t);
    expect([r.projeId, r.proje]).toEqual([7, PROJE]);
    expect(talepEkrana({ ...t, projeId: null, proje: null }).proje).toBeNull();
  });

  it('Teklifler: projeli talepte kod, ipucunda ad; projesiz talepte boş; aramada proje kodu bulunur', () => {
    S.requests = { a: talep('a', 'ST-ORN-A', 'rfq', { proje: PROJE, projeId: 7 }), b: talep('b', 'ST-ORN-B', 'rfq') };
    bump();
    sarmala(<Teklifler />);
    expect(basliklar('Teklifler')).toContain('Proje');
    expect(projeHucresi('ST-ORN-A').textContent).toBe('ORN.P7');
    expect(projeHucresi('ST-ORN-A').querySelector('span[title="ORN proje yedi"]')).not.toBeNull();
    expect(projeHucresi('ST-ORN-B').textContent).not.toContain('ORN.P');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tekliflerde ara' }), { target: { value: 'orn.p7' } });
    expect(screen.queryByText('ST-ORN-B')).toBeNull();
    expect(screen.getByText('ST-ORN-A')).toBeTruthy();
  });

  it('Teklifler: listede projeli talep yoksa Proje sütunu çizilmez', () => {
    S.requests = { b: talep('b', 'ST-ORN-B', 'rfq') };
    bump();
    sarmala(<Teklifler />);
    expect(basliklar('Teklifler')).not.toContain('Proje');
  });

  it('Siparişler: siparişin projesi talebinin projesidir; Proje ile gruplanır, projesizler kendi grubunda', () => {
    S.requests = { a: siparisli('a', 'A1', { proje: PROJE, projeId: 7 }), b: siparisli('b', 'B1', {}) };
    bump();
    const { container } = sarmala(<Siparisler />);
    expect(basliklar('Siparişler')).toContain('Proje');
    expect(projeHucresi('ORN-SP-A1').textContent).toBe('ORN.P7');
    expect(projeHucresi('ORN-SP-B1').textContent).not.toContain('ORN.P');
    fireEvent.click(screen.getByRole('radio', { name: 'Proje' }));
    const gruplar = [...container.querySelectorAll('tr.tc-tablo-grup')].map((g) => g.textContent ?? '');
    expect(gruplar.some((g) => g.includes('ORN.P7 · ORN proje yedi'))).toBe(true);
    expect(gruplar.some((g) => g.includes('Projesiz'))).toBe(true);
  });

  it('Siparişler: aramada proje kodu ve adı bulunur', () => {
    S.requests = { a: siparisli('a', 'A1', { proje: PROJE, projeId: 7 }), b: siparisli('b', 'B1', {}) };
    bump();
    sarmala(<Siparisler />);
    const kutu = screen.getByRole('searchbox', { name: 'Siparişlerde ara' });
    for (const aranan of ['orn.p7', 'proje yedi']) {
      fireEvent.change(kutu, { target: { value: aranan } });
      expect(screen.getByText('ORN-SP-A1')).toBeTruthy();
      expect(screen.queryByText('ORN-SP-B1')).toBeNull();
    }
  });
});
