import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest, Quote } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { ApiHatasi } from '../../../ortak/veri/api.ts';
import { S, backend, bump } from '../merkez/store.ts';
import '../merkez/tasiyici.ts';
import { kayitsizFirmaKur, kayitsizSecilenler, kayitsizsaDurdur, type KayitsizFirmaAcilisi } from '../merkez/kayitsiz-firma-kopru.ts';
import { SIPARIS_PENCERESI, siparisVerAc, siparisVerKapat } from '../merkez/siparis-penceresi.ts';
import * as gorunum from '../merkez/views.ts';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { Siparisler } from './Siparisler.tsx';
import { KAYITSIZ_BASLIK, KayitsizFirmaPenceresi } from './KayitsizFirmaPenceresi.tsx';

// 4661 a: kayıtlı olmayan tedarikçinin teklifi onaya ve siparişe gitmeden firmaya bağlanır.
const yetki = vi.hoisted(() => ({ firmaAcar: true }));
vi.mock('../../../ortak/veri/yetki.ts', () => ({ useYetki: () => ({ var: (islem: string) => islem !== 'musteri-tedarikci.yaz' || yetki.firmaAcar }) }));

const teklif = (id: string, firma: string, ad: string): Quote => ({
  id, supplierId: firma, supplierName: ad, date: '2026-12-05', validUntil: '', currency: 'TRY', fxRate: null,
  prices: { k1: 10 }, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
  leadDays: 10, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
});
const talep = (): PurchaseRequest => ({
  id: 't1', no: 'ST-ORN-1', rfqNo: 'RFQ-ORN-1', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'eval',
  items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }], rfqs: [],
  quotes: [teklif('qa', 'f1', 'ORN Bir'), teklif('qk', '', 'ORN Kayitsiz'), teklif('qm', '', 'ORN Iki Kayitsiz')], log: [], createdAt: 1, award: null,
} as PurchaseRequest);
async function firmaSec(etiket: string, metin: string, secenek: RegExp) {
  fireEvent.click(screen.getByRole('button', { name: etiket }));
  fireEvent.change(screen.getByRole('combobox', { name: `${etiket} ara` }), { target: { value: metin } });
  fireEvent.click(await within(screen.getByRole('listbox', { name: etiket })).findByRole('option', { name: secenek }));
}
function ciz(acilis: KayitsizFirmaAcilisi, kapat = vi.fn()) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><MemoryRouter><KayitsizFirmaPenceresi acilis={acilis} kapat={kapat} /></MemoryRouter></QueryClientProvider>);
  return kapat;
}

describe('4661 kayıtsız firma', () => {
  beforeEach(() => {
    S.requests = { t1: talep() }; S.settings = { ...DEFAULT_SETTINGS }; bump();
    yetki.firmaAcar = true;
    vi.spyOn(gorunum, 'render').mockImplementation(() => undefined);
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); kayitsizFirmaKur(null); });

  it('seçili kayıtsız teklif gönderimi durdurur ve pencereyi açar; kayıtlı seçimde durmaz', () => {
    const ac = vi.fn();
    kayitsizFirmaKur(ac);
    const r = S.requests.t1!;
    expect(kayitsizSecilenler(r, ['qa', 'qk', 'qm'])).toEqual(['qk', 'qm']);
    expect(kayitsizsaDurdur(r, ['qa'])).toBe(false);
    expect(ac).not.toHaveBeenCalled();
    expect(kayitsizsaDurdur(r, ['qa', 'qk'])).toBe(true);
    expect(ac).toHaveBeenCalledWith({ talepId: 't1', teklifIdler: ['qk'] });
  });

  it('onaylı kararın kayıtsız firması Siparişi ver öncesi bağlanır; sipariş penceresi açılmaz', () => {
    const ac = vi.fn();
    kayitsizFirmaKur(ac);
    S.requests.t1 = { ...talep(), status: 'approval', award: { mode: 'single', quoteId: 'qk', reason: '', by: '', decidedAt: '2026-12-05',
      approvals: [{ id: 'o1', at: Date.now(), by: '2', name: 'ORN Müdür', decision: 'approved', note: '' }] } } as PurchaseRequest;
    siparisVerAc('t1');
    expect(SIPARIS_PENCERESI.talepId).toBeNull();
    expect(ac.mock.calls[0]![0]).toMatchObject({ talepId: 't1', teklifIdler: ['qk'], devam: { etiket: 'Siparişi ver' } });
    S.requests.t1!.quotes.find((q) => q.id === 'qk')!.supplierId = 'f9';
    (ac.mock.calls[0]![0] as KayitsizFirmaAcilisi).devam!.yap();
    expect(SIPARIS_PENCERESI.talepId).toBe('t1');
    siparisVerKapat();
  });

  it('her kayıtsız firma bir satır; kayıtlı firmaya bağlanınca satır bağlandı yazar, hepsi bağlanınca devam düğmesi açılır', async () => {
    vi.spyOn(backend, 'firmaAra').mockResolvedValue([{ id: '7', ad: 'ORN Kayitli', tedarikci: true }]);
    const bagla = vi.spyOn(backend, 'teklifFirmasiBagla').mockResolvedValue(null);
    const devam = vi.fn();
    ciz({ talepId: 't1', teklifIdler: ['qk', 'qm'], devam: { etiket: 'Onaya gönder', yap: devam } });
    expect(screen.getByRole('dialog', { name: 'Bu firmalar kayıtlı değil' })).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((x) => x.querySelector('b')?.textContent)).toEqual(['ORN Kayitsiz', 'ORN Iki Kayitsiz']);
    const gonder = screen.getByRole('button', { name: 'Onaya gönder' });
    expect((gonder as HTMLButtonElement).disabled).toBe(true);
    for (const ad of ['ORN Kayitsiz', 'ORN Iki Kayitsiz']) {
      await firmaSec(`${ad}: kayıtlı firmaya bağla`, 'ORN', /ORN Kayitli/);
    }
    await waitFor(() => { expect(bagla).toHaveBeenCalledTimes(2); });
    expect(bagla.mock.calls).toEqual([['t1', 'qk', 7], ['t1', 'qm', 7]]);
    await waitFor(() => { expect((screen.getByRole('button', { name: 'Onaya gönder' }) as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(screen.getByRole('button', { name: 'Onaya gönder' }));
    expect(devam).toHaveBeenCalledTimes(1);
  });

  it('sunucunun reddi satırın altında yazılır (fason olmayan firma); yetkisiz kişi yeni firma açamaz, kimden isteyeceğini görür', async () => {
    vi.spyOn(backend, 'firmaAra').mockResolvedValue([{ id: '7', ad: 'ORN Kayitli', tedarikci: true }]);
    vi.spyOn(backend, 'teklifFirmasiBagla').mockResolvedValue('ORN Kayitli fason firması olarak işaretli değil.');
    yetki.firmaAcar = false;
    ciz({ talepId: 't1', teklifIdler: ['qk'] });
    expect(screen.getByRole('dialog', { name: KAYITSIZ_BASLIK })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeni firma aç' })).toBeNull();
    expect(screen.getByText(/bir yetkili .* açar; ondan isteyin/)).toBeTruthy();
    await firmaSec('ORN Kayitsiz: kayıtlı firmaya bağla', 'ORN', /ORN Kayitli/);
    expect((await screen.findByRole('alert')).textContent).toBe('ORN Kayitli fason firması olarak işaretli değil.');
  });

  it('yeni firma adı dolu kısa formla açılır ve teklife bağlanır', async () => {
    const ekle = vi.spyOn(backend, 'firmaEkle').mockResolvedValue({ id: '9', ad: 'ORN Kayitsiz' });
    const bagla = vi.spyOn(backend, 'teklifFirmasiBagla').mockResolvedValue(null);
    ciz({ talepId: 't1', teklifIdler: ['qk'] });
    fireEvent.click(screen.getByRole('button', { name: 'Yeni firma aç' }));
    expect((screen.getByLabelText(/Firma adı/) as HTMLInputElement).value).toBe('ORN Kayitsiz');
    fireEvent.change(screen.getByLabelText(/Vergi no/), { target: { value: '1234567890' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Firmayı aç ve bağla' })); });
    expect(ekle.mock.calls[0]![1]).toEqual({ ad: 'ORN Kayitsiz', vergiNo: '1234567890', il: '', telefon: '', ePosta: '' });
    expect(bagla).toHaveBeenCalledWith('t1', 'qk', 9);
    expect(screen.getByText('ORN Kayitsiz firmasına bağlandı')).toBeTruthy();
  });

  it('4935 MUS-1: aynı adlı firma varsa ona bağlanabilir; yeni firma açılmaz', async () => {
    const firma = { id: 5, kod: 'T-5', ad: 'ORN Kayitsiz A.Ş.', tur: 'tedarikci', vergiNo: null, il: null, aktif: true };
    const ekle = vi.spyOn(backend, 'firmaEkle').mockRejectedValue(new ApiHatasi(409, { kod: 'ONAY_GEREKLI', mesaj: 'Bu adla kayıtlı firma var.', ayrinti: { benzerFirmalar: [firma] } }));
    const bagla = vi.spyOn(backend, 'teklifFirmasiBagla').mockResolvedValue(null);
    ciz({ talepId: 't1', teklifIdler: ['qk'] });
    fireEvent.click(screen.getByRole('button', { name: 'Yeni firma aç' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Firmayı aç ve bağla' })); });
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'ORN Kayitsiz A.Ş.: Buna bağla' })); });
    expect(ekle).toHaveBeenCalledTimes(1);
    expect(bagla).toHaveBeenCalledWith('t1', 'qk', 5);
    expect(await screen.findByText('ORN Kayitsiz A.Ş. firmasına bağlandı')).toBeTruthy();
  });

  it('Siparişler: kayıtlı olmayan firmaya verilmiş eski sipariş rozetle görünür; Firmaya bağla pencereyi o teklifle açar', async () => {
    const ac = vi.fn();
    kayitsizFirmaKur(ac);
    S.suppliers = {};
    S.requests = { t1: { ...talep(), status: 'ordered', award: { mode: 'single', quoteId: 'qk', orderNo: 'ORN-SP-1', orderDate: '2026-12-10', expectedDate: '',
      lines: [{ id: 1, itemId: 'k1', quoteId: 'qk', qty: 2, unit: 'adet', received: 0 }] } as unknown as PurchaseRequest['award'] } };
    bump();
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    istemci.setQueryData(anahtarlar.oturum, null);
    istemci.setQueryData(anahtarlar.kurumLogosu, { logo: null });
    render(<QueryClientProvider client={istemci}><MemoryRouter><Siparisler /></MemoryRouter></QueryClientProvider>);
    const satir = screen.getByText('ORN-SP-1').closest('tr')!;
    expect(within(satir).getByText('Firma kayıtlı değil')).toBeTruthy();
    fireEvent.click(within(satir).getByRole('button', { name: /Firmaya bağla/ }));
    expect(ac).toHaveBeenCalledWith({ talepId: 't1', teklifIdler: ['qk'] });
  });
});

