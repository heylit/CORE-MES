import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SiparisDegerlendirmesi } from '#paylasilan/sozlesme/satin-alma-siparis-degerlendirmesi.ts';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { tabloTercihleriniSifirla } from '../../../ortak/veri/tablo-tercihi.ts';
import '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest, Quote } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { S, V, backend, bump } from '../merkez/store.ts';
import { bildirimYoluKur } from '../merkez/ui.ts';
import { Siparisler } from './Siparisler.tsx';
import type { OnaysizTedarikci } from '#paylasilan/sozlesme/satin-alma.ts';

// 4509 D4: Siparişler'de "Değerlendirme bekliyor" durumu ve süzgeci, İşlem sütununda Değerlendir / Düzelt, değerlendirme penceresi (A).
const teklif = (id: string, supplierId: string, kalem: string, currency: Quote['currency'] = 'TRY'): Quote => ({
  id, supplierId, supplierName: '', date: '2026-11-20', validUntil: '', currency, fxRate: currency === 'TRY' ? null : 30, prices: { [kalem]: 10 }, discountPct: 0, shipping: 0, otherCost: 0,
  deliveryTerm: '', deliveryIncluded: true, leadDays: 10, payDays: 30, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
});
const BEKLIYOR: SiparisDegerlendirmesi = { bekliyor: true, kayit: null, oneri: { termin: true, kalite: false } };
const DEGERLENDIRILMIS: SiparisDegerlendirmesi = {
  bekliyor: false, oneri: { termin: true, kalite: true },
  kayit: { fiyat: true, vade: true, termin: true, kalite: false, dfYok: true, puan: 65, notlar: 'ORN yüzey', degerlendirenAdi: 'ORN Kişi', zaman: '2026-12-10T10:00:00.000+03:00', surum: 2 },
};
function siparisli(id: string, no: string, siparisId: number, ek: { teslim?: string; degerlendirme?: SiparisDegerlendirmesi; onayli?: boolean; onaysizTedarikci?: OnaysizTedarikci } = {}): PurchaseRequest {
  return {
    id, no: `ST-${id}`, title: `ORN talep ${id}`, department: '', requester: '', priority: 'normal', needDate: '2026-12-15', notes: '', status: ek.onayli ? 'approval' : 'ordered', projeId: null,
    items: [{ id: `${id}-k1`, materialId: null, name: 'ORN-MIL-20', spec: '', qty: 12, unit: 'adet' }],
    rfqs: [], quotes: [teklif(`q${id}`, 'fa', `${id}-k1`)], log: [], createdAt: Date.now(),
    award: {
      mode: 'single', quoteId: `q${id}`, reason: '', by: '', decidedAt: '2026-11-20', orderNo: no, orderDate: '2026-11-21', expectedDate: '2026-12-20', deliveredDate: ek.teslim ?? '',
      lines: [{ id: siparisId, itemId: `${id}-k1`, quoteId: `q${id}`, qty: 12, unit: 'adet', received: ek.teslim ? 12 : null }],
      siparisId, grup: null,
      ...(ek.onayli ? { approvals: [{ id: 'o', at: 1, by: 'u', name: 'ORN Onaycı', decision: 'approved', note: '' }] } : {}),
      ...(ek.degerlendirme ? { degerlendirme: ek.degerlendirme } : {}),
      ...(ek.onaysizTedarikci ? { onaysizTedarikci: ek.onaysizTedarikci } : {}),
    },
  } as unknown as PurchaseRequest;
}
function ciz(islemler: string[]) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  return render(<QueryClientProvider client={istemci}><MemoryRouter><Siparisler /></MemoryRouter></QueryClientProvider>);
}
beforeEach(() => {
  document.body.innerHTML = '<main id="main"></main>';
  S.requests = Object.fromEntries([
    siparisli('a', 'ORN-SP-1', 11, { teslim: '2026-12-11', degerlendirme: BEKLIYOR }),
    siparisli('b', 'ORN-SP-2', 12, { teslim: '2026-12-09', degerlendirme: DEGERLENDIRILMIS }),
    siparisli('c', 'ORN-SP-3', 13, { degerlendirme: { bekliyor: false, kayit: null, oneri: { termin: null, kalite: null } } }),
    siparisli('d', 'ORN-SP-4', 14, { teslim: '2026-12-08', degerlendirme: { bekliyor: false, kayit: null, oneri: { termin: true, kalite: null } } }),
    siparisli('e', 'ORN-SP-5', 15, { teslim: '2026-12-08', degerlendirme: BEKLIYOR, onayli: true }),
].map((r) => [r.id, r]));
  S.materials = {};
  S.suppliers = { fa: { id: 'fa', name: 'ORN Tedarikçi A' } as never };
  S.settings = { ...DEFAULT_SETTINGS };
  V.status = 'all'; V.view = 'list'; V.sort = ''; V.dir = 1; V.prio = ''; V.dept = ''; V.q = '';
  bump();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); bildirimYoluKur(null); tabloTercihleriniSifirla(); localStorage.clear(); });

// 4547: Durum açılır liste değil, sayılı çip grubudur (Talepler gibi).
const DURUM_ADI: Record<string, string> = { 'onaylandi': 'Onaylandı', 'degerlendirme': 'Değerlendirme bekliyor', 'acik': 'Açık', 'geciken': 'Geciken', 'hafta': 'Bu hafta gelecek', 'logo-fark': "Logo'da fark", 'tamam': 'Tamamlanan', 'hepsi': 'Tümü' };
const durumGrubu = () => screen.getByRole('group', { name: 'Durum' });
const secenekler = () => within(durumGrubu()).getAllByRole('button').map((b) => b.textContent?.trim() ?? '');
const durumDugmesi = (d: string) => within(durumGrubu()).getAllByRole('button').find((b) => (b.textContent?.trim() ?? '').replace(/ \d+$/, '') === DURUM_ADI[d])!;
const durumSec = (d: string) => fireEvent.click(durumDugmesi(d));
const satir = (no: string) => screen.getAllByRole('row').find((r) => within(r).queryByText(no) !== null)!;
const pencere = () => screen.getByRole('dialog', { name: /Sipariş değerlendirmesi/ });
const sec = (olcut: string, deger: 'Uygun' | 'Uygun değil') =>
  fireEvent.click(within(within(pencere()).getByRole('group', { name: olcut })).getByRole('button', { name: deger }));
const kaydetDugmesi = () => within(pencere()).getByRole('button', { name: /kaydet$/ }) as HTMLButtonElement;

describe('4509 D4: Siparişler değerlendirme', () => {
  it('4921: "Onaylı olmayan tedarikçi" sütunu yalnız böyle sipariş varken çizilir; durum ve gerekçe hücrede, yazan ve zaman ipucunda', () => {
    ciz(['satin-alma.yaz']);
    expect(screen.queryByRole('columnheader', { name: /Onaylı olmayan tedarikçi/ })).toBeNull();
    cleanup();
    S.requests = { ...S.requests, f: siparisli('f', 'ORN-SP-6', 16, { onaysizTedarikci: { durum: 'aday', gerekce: 'ORN tek kaynak', kisiAdi: 'ORN Alıcı', zaman: new Date(2026, 11, 24, 9, 5).toISOString() } }) };
    bump();
    ciz(['satin-alma.yaz']);
    expect(screen.getByRole('columnheader', { name: /Onaylı olmayan tedarikçi/ })).toBeTruthy();
    expect(within(satir('ORN-SP-6')).getByText('Aday: ORN tek kaynak').title).toBe('Aday: ORN tek kaynak (ORN Alıcı, 24.12.2026 09:05)');
    expect(within(satir('ORN-SP-3')).queryByText(/ORN tek kaynak/)).toBeNull();
  });

  it('Durum seçiminde "Değerlendirme bekliyor 1"; seçilince yalnız bekleyen satır, uyarı rozeti ve Değerlendir düğmesi', () => {
    ciz(['satin-alma.oku', 'satin-alma.yaz']);
    expect(secenekler()).toContain('Değerlendirme bekliyor 1');
    durumSec('degerlendirme');
    expect(screen.queryByText('ORN-SP-2')).toBeNull();
    const r = satir('ORN-SP-1');
    expect(within(r).getByText('Değerlendirme bekliyor')).toBeTruthy();
    expect(within(r).getByRole('button', { name: 'Değerlendir' })).toBeTruthy();
  });

  it('değerlendirilmiş sipariş Geldi yanında puan rozeti ve Düzelt; teslimsiz sipariş düğmesiz; okuyan düğme görmez', () => {
    ciz(['satin-alma.oku', 'satin-alma.yaz']);
    durumSec('hepsi');
    const b = satir('ORN-SP-2');
    expect(within(b).getByText('Geldi')).toBeTruthy();
    expect(within(b).getByText('Puan 65')).toBeTruthy();
    expect(within(b).getByRole('button', { name: 'Düzelt' })).toBeTruthy();
    expect(within(satir('ORN-SP-3')).queryByRole('button', { name: /Değerlendir|Düzelt/ })).toBeNull();
    // Beklemeye düşmemiş teslimli sipariş (Logo'dan alınan, eski) elle değerlendirilir.
    const d = satir('ORN-SP-4');
    expect(within(d).queryByText('Değerlendirme bekliyor')).toBeNull();
    expect(within(d).getByRole('button', { name: 'Değerlendir' })).toBeTruthy();
    // Onaylanmış (siparişi verilmemiş) kararda değerlendirme taşınmaz: yalnız Onaylandı, düğme yok.
    const e = satir('ST-e');
    expect(within(e).getByText('Onaylandı')).toBeTruthy();
    expect(within(e).queryByText('Değerlendirme bekliyor')).toBeNull();
    expect(within(e).queryByRole('button', { name: /^(Değerlendir|Düzelt)$/ })).toBeNull();
    cleanup();
    ciz(['satin-alma.oku']);
    durumSec('hepsi');
    expect(screen.queryByRole('button', { name: /^(Değerlendir|Düzelt)$/ })).toBeNull();
    expect(screen.getByText('Puan 65')).toBeTruthy();
  });

  it('pencere: öneri dolu gelir (Termin Uygun, Kalite Uygun değil); boş ölçüt varken ve Uygun değilde not yokken kaydet pasif; puan canlı; kayıt ölçütler, not ve boş sürümle gider', async () => {
    const gonder = vi.spyOn(backend, 'siparisDegerlendir').mockResolvedValue(true);
    ciz(['satin-alma.oku', 'satin-alma.yaz']);
    durumSec('degerlendirme');
    fireEvent.click(within(satir('ORN-SP-1')).getByRole('button', { name: 'Değerlendir' }));
    expect(within(within(pencere()).getByRole('group', { name: 'Termin' })).getByRole('button', { name: 'Uygun' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(within(pencere()).getByRole('group', { name: 'Kalite' })).getByRole('button', { name: 'Uygun değil' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(pencere()).getByText('3 ölçüt boş', { exact: false })).toBeTruthy();
    expect(kaydetDugmesi().disabled).toBe(true);
    sec('Fiyat', 'Uygun'); sec('Vade', 'Uygun'); sec('DF yok (düzeltici faaliyet)', 'Uygun');
    expect(within(pencere()).getByText('65')).toBeTruthy();
    expect(within(pencere()).getByText('Not gerekli')).toBeTruthy();
    expect(kaydetDugmesi().disabled).toBe(true);
    fireEvent.change(within(pencere()).getByLabelText(/Not/), { target: { value: 'ORN yüzey çizik' } });
    expect(kaydetDugmesi().disabled).toBe(false);
    fireEvent.click(kaydetDugmesi());
    expect(gonder).toHaveBeenCalledWith(11, { olcutler: { fiyat: true, vade: true, termin: true, kalite: false, dfYok: true }, notlar: 'ORN yüzey çizik', surum: null });
    await vi.waitFor(() => { expect(screen.queryByRole('dialog', { name: /Sipariş değerlendirmesi/ })).toBeNull(); });
  });

  it('düzeltme: son kayıt ve notu dolu gelir, sürümle gider; başarısızsa pencere açık kalır', async () => {
    const gonder = vi.spyOn(backend, 'siparisDegerlendir').mockResolvedValue(false);
    ciz(['satin-alma.oku', 'satin-alma.yaz']);
    durumSec('hepsi');
    fireEvent.click(within(satir('ORN-SP-2')).getByRole('button', { name: 'Düzelt' }));
    expect((within(pencere()).getByLabelText(/Not/) as HTMLTextAreaElement).value).toBe('ORN yüzey');
    expect(within(pencere()).getByText(/son değerlendirme ORN Kişi, puan 65/)).toBeTruthy();
    sec('Kalite', 'Uygun');
    fireEvent.click(kaydetDugmesi());
    expect(gonder).toHaveBeenCalledWith(12, { olcutler: { fiyat: true, vade: true, termin: true, kalite: true, dfYok: true }, notlar: 'ORN yüzey', surum: 2 });
    await vi.waitFor(() => { expect(kaydetDugmesi().disabled).toBe(false); });
    expect(pencere()).toBeTruthy();
  });
});
