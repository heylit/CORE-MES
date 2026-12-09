import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { tabloTercihleriniSifirla } from '../../../ortak/veri/tablo-tercihi.ts';
import '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { S, V, bump } from '../merkez/store.ts';
import { Talepler } from './Talepler.tsx';

// Talepler "Sıradaki iş" ile başlar: merkezin "Şimdi yapılacak" cümlesi, altında o adımı açan düğme; durum sütunu yoktur,
// Talep eden ayrı sütundur ve İstenen termin Talep'in yanındadır. Telefonda hücrede yalnız düğme kalır.
function talep(id: string, no: string, status: PurchaseRequest['status'], ek: Partial<PurchaseRequest> = {}): PurchaseRequest {
  return {
    id, no, title: `ORN talep ${no}`, department: 'ORN Birim', requester: `ORN Kişi ${no}`, priority: 'normal', needDate: '2026-12-15', notes: '', status,
    items: [{ id: `${id}-k1`, materialId: null, name: 'ORN-MIL-20', spec: '', qty: 12, unit: 'adet' }],
    rfqs: [], quotes: [], log: [], createdAt: Date.now(), award: null, ...ek,
  } as PurchaseRequest;
}
const sarmala = () => {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, null);
  return render(<QueryClientProvider client={istemci}><MemoryRouter><Talepler /></MemoryRouter></QueryClientProvider>);
};
const telefon = (acik: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: acik, media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
// 768-1023 arası: yalnız dar ekran sorgusu (1023) tutar, telefon sorgusu (767) tutmaz.
const tablet = () => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 1023px)', media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
beforeEach(() => {
  document.body.innerHTML = '<main id="main"></main><div id="gres" hidden></div>';
  S.requests = {
    a: talep('a', 'ORN-1', 'draft'),
    b: talep('b', 'ORN-2', 'rfq', { rfqs: [{ supplierId: 'fa' }] as never }),
    c: talep('c', 'ORN-3', 'cancelled', { cancelReason: 'ORN neden' }),
    d: talep('d', 'ORN-4', 'received'),
  };
  S.materials = {};
  S.suppliers = { fa: { id: 'fa', name: 'ORN Tedarikçi A' } as never };
  S.settings = { ...DEFAULT_SETTINGS };
  V.status = 'all'; V.view = 'list'; V.sort = ''; V.dir = 1; V.prio = ''; V.dept = ''; V.q = ''; V.page = 'requests'; V.id = null; V.tab = null;
  telefon(false);
  bump();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); tabloTercihleriniSifirla(); localStorage.clear(); });

const satir = (no: string) => screen.getAllByRole('row').find((r) => within(r).queryByText(no, { exact: true }) !== null)!;

describe('Talepler: Sıradaki iş', () => {
  it('sütunlar: Durum yok; Talep eden ayrı, İstenen termin Talep\'in yanında, Talep tarihi sonda', () => {
    sarmala();
    const sutunlar = screen.getAllByRole('columnheader').map((h) => h.getAttribute('data-sutun')).filter(Boolean);
    expect(sutunlar).not.toContain('status');
    const sira = ['is', 'title', 'requester', 'need', 'created'].map((a) => sutunlar.indexOf(a));
    expect(sira.every((i) => i >= 0)).toBe(true);
    expect([...sira].sort((x, y) => x - y)).toEqual(sira);
    expect(within(satir('ORN-2')).getByText('ORN Kişi ORN-2')).toBeTruthy();
  });

  it('satırda merkezin cümlesi ve o işin düğmesi; düğme talebi o adımda açar, satırı ayrıca açmaz', () => {
    sarmala();
    const r1 = within(satir('ORN-1'));
    expect(r1.getByText('Tedarikçilerden teklif isteyin')).toBeTruthy();
    fireEvent.click(r1.getByRole('button', { name: /^Teklif iste:/ }));
    expect([V.page, V.id, V.tab]).toEqual(['request', 'a', 'rfq']);
  });

  it('teklif beklenen talepte düğme teklifleri girmeye götürür; iptal ve tamamlanan talepte düğme yok, cümle durur', () => {
    sarmala();
    fireEvent.click(within(satir('ORN-2')).getByRole('button', { name: /^Teklifleri gir:/ }));
    expect([V.page, V.id, V.tab]).toEqual(['request', 'b', 'quotes']);
    cleanup(); sarmala();
    expect(within(satir('ORN-3')).queryByRole('button', { name: /İptali geri al/ })).toBeNull();
    expect(within(satir('ORN-3')).getByText('Talep iptal edildi')).toBeTruthy();
    expect(satir('ORN-4').querySelector('.sa-siradaki-dugme')).toBeNull();
    expect(satir('ORN-3').querySelector('.sa-siradaki-dugme')).toBeNull();
  });

  it('varsayılan gruplama Sıradaki iş: iş kutusundaki adlar ve işi olmayan talep durumundan', () => {
    const { container } = sarmala();
    const basliklar = [...container.querySelectorAll('tr.tc-tablo-grup')].map((x) => x.textContent ?? '');
    for (const ad of ['Teklif iste', 'Teklif bekleniyor', 'İptal edildi', 'Tamamlandı']) expect(basliklar.some((b) => b.startsWith(ad)), ad).toBe(true);
  });

  it('eski kayıtlı gruplama tercihi (Yok) yeni varsayılanı bozmaz: yeni görünüm anahtarı kullanılır', () => {
    localStorage.setItem('tmi:tablo:grup:satin-alma-talepler', 'yok');
    tabloTercihleriniSifirla();
    const { container } = sarmala();
    expect(container.querySelectorAll('tr.tc-tablo-grup').length).toBeGreaterThan(0);
  });

  it('satır adı talep no kalır: seçim ve açma düğmesi No ile adlanır', () => {
    sarmala();
    expect(screen.getByRole('button', { name: 'Aç: ORN-1' })).toBeTruthy();
  });

  it('768-1023 arasında No sütunu yoktur ve Sıradaki iş hücresinde yalnız düğme vardır; Talep ilk, Sıradaki iş ikinci, Talep eden ve İstenen termin onu izler; talep no Talep altındadır', () => {
    tablet();
    sarmala();
    const sutunlar = screen.getAllByRole('columnheader').map((h) => h.getAttribute('data-sutun')).filter(Boolean);
    expect(sutunlar.slice(0, 4)).toEqual(['title', 'is', 'requester', 'need']);
    expect(sutunlar).not.toContain('no');
    expect(screen.getByText(/^ORN-1 · ORN Birim/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Aç: ORN talep ORN-1/ })).toBeTruthy();
    // Sıradaki iş hücresinde yalnız düğme: cümle genişlik yer, düğmenin başlığında ve adında tam kalır.
    expect(screen.queryByText('Tedarikçilerden teklif isteyin')).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Teklif iste: Tedarikçilerden teklif isteyin$/ }).length).toBeGreaterThan(0);
  });

  it('telefonda hücrede yalnız düğme kalır; işin cümlesi düğmenin başlığında ve adında tam yazılır', () => {
    telefon(true);
    sarmala();
    const r1 = within(screen.getAllByRole('row').find((r) => within(r).queryByText('ORN talep ORN-1', { exact: false }) !== null)!);
    expect(r1.queryByText('Tedarikçilerden teklif isteyin')).toBeNull();
    const dugme = r1.getByRole('button', { name: /^Teklif iste:/ });
    expect(dugme.getAttribute('title')).toBe('Tedarikçilerden teklif isteyin');
    expect(dugme.getAttribute('aria-label')).toBe('Teklif iste: Tedarikçilerden teklif isteyin');
  });
});
