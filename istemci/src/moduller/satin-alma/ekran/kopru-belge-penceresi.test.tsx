import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest, Quote, Supplier } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S } from '../merkez/store.ts';
import * as aktarim from '../../../ortak/veri/dosya-aktarimi.ts';
import { transport } from '../merkez/tasiyici.ts';
import * as gorunum from '../merkez/views.ts';
import * as docs from '../merkez/docs.ts';
import { todayStr } from '../merkez/util.ts';
import { setFiyatKilidi } from '../merkez/util.ts';
import type { BelgePenceresiAcilisi } from '../merkez/belge-epostasi-kopru.ts';
import { KopruBelgePenceresi } from './KopruBelgePenceresi.tsx';

// 4441: merkezin köprüsüyle açılan belge penceresi (talep sayfası): teklif formu ve Sipariş Emri aynı belge ve PDF'le; fiyat kuralı ve E-posta.
const ISTEK_FORMU = {
  icerik: { baslik: 'TEKLİF TALEP FORMU', giris: '', istenenler: [], kapanis: '', imza1: '', imza2: '', alt: '' },
  surum: 1, kurum: { unvan: 'ORN- Atölye', adres: '', telefon: '', eposta: '', vergi: '' },
} as NonNullable<typeof S.istekFormu>;
const teklif: Quote = {
  id: 'q1', supplierId: '5', supplierName: 'ORN Bir', date: '2026-12-01', validUntil: '', currency: 'TRY', fxRate: null, prices: { k1: 100 },
  discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true, leadDays: 10, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
};
const talep = (ek: Partial<PurchaseRequest>): PurchaseRequest => ({
  id: 't1', no: 'ST-ORN-1', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'ordered', rfqNo: 'RFQ-ORN-1',
  items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 2, unit: 'adet' }], rfqs: [{ supplierId: '5', sentAt: '2026-12-01', dueDate: '2026-12-09' }],
  quotes: [teklif], log: [], createdAt: 1,
  award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '2026-12-02', orderNo: 'SP-ORN-1', orderDate: '2026-12-03', expectedDate: '', lines: [{ id: 1, itemId: 'k1', quoteId: 'q1', qty: 2, unit: 'adet' }] },
  ...ek,
} as PurchaseRequest);

beforeEach(() => {
  S.settings = { ...DEFAULT_SETTINGS };
  S.istekFormu = ISTEK_FORMU;
  S.suppliers = { 5: { id: '5', name: 'ORN Bir', email: '' } as Supplier };
  S.requests = { t1: talep({}) };
});
afterEach(() => { cleanup(); setFiyatKilidi(false); vi.restoreAllMocks(); S.istekFormu = null; S.requests = {}; });

function ciz(istek: BelgePenceresiAcilisi, eposta?: (i: BelgePenceresiAcilisi) => void, kapat = () => undefined) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler: ['satin-alma.oku', 'satin-alma.yaz'] });
  istemci.setQueryData(anahtarlar.kurumLogosu, { logo: null });
  return render(<MemoryRouter><QueryClientProvider client={istemci}><KopruBelgePenceresi istek={istek} kapat={kapat} eposta={eposta} /></QueryClientProvider></MemoryRouter>);
}
const TEKLIF: BelgePenceresiAcilisi = { tur: 'teklif-talebi', talepId: 't1', firmaId: 5, firma: 'ORN Bir' };
const SIPARIS: BelgePenceresiAcilisi = { ...TEKLIF, tur: 'siparis-emri' };

describe('köprüyle açılan belge penceresi (4441)', () => {
  it('teklif formu: pencere ve kâğıt açılır; E-posta düğmesi isteği köprüye verir ve pencereyi kapatır', async () => {
    const eposta = vi.fn();
    const kapat = vi.fn();
    ciz(TEKLIF, eposta, kapat);
    expect(screen.getByRole('dialog', { name: 'Teklif Talep Formu' })).toBeTruthy();
    expect(await screen.findByText('TEKLİF TALEP FORMU')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /E-posta/ }));
    expect(eposta).toHaveBeenCalledWith(TEKLIF);
    expect(kapat).toHaveBeenCalled();
  });

  it('Sipariş Emri: verilmiş siparişte açılır; belge e-postası kapalıyken E-posta düğmesi yok', async () => {
    ciz(SIPARIS);
    expect(screen.getByRole('dialog', { name: 'Satınalma Sipariş Emri' })).toBeTruthy();
    expect(await screen.findByText('SATINALMA SİPARİŞ EMRİ')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /E-posta/ })).toBeNull();
  });

  it('Sipariş Emri fiyat görmeyende açılmaz; siparişi olmayan firmada da açılmaz', () => {
    setFiyatKilidi(true);
    ciz(SIPARIS, vi.fn());
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    setFiyatKilidi(false);
    ciz({ ...SIPARIS, firmaId: 6 });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('4450 Test bakışı 5: köprüden açılan teklif formu PDF\'i inince sorulmamış firma bugün sorulur', async () => {
    S.requests = { t1: talep({ status: 'rfq', award: null, quotes: [], rfqs: [{ supplierId: '5', sentAt: null, dueDate: '2099-01-01' }] }) };
    vi.spyOn(gorunum, 'render').mockImplementation(() => undefined);
    vi.spyOn(transport, 'canWrite').mockReturnValue(true);
    const yaz = vi.spyOn(transport, 'write').mockImplementation(() => undefined);
    vi.spyOn(aktarim, 'ikiliOku').mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
    const indir = vi.spyOn(aktarim, 'kaydet').mockImplementation(() => undefined);
    vi.spyOn(docs, 'printDoc').mockImplementation(() => undefined);
    ciz(TEKLIF);
    // 4441 D9: önce "Teklif detayları" ön formu; "Formu göster" kâğıda geçer.
    fireEvent.click(screen.getByRole('button', { name: 'Formu göster' }));
    fireEvent.click(screen.getByRole('button', { name: /Yazdır \/ PDF/ }));
    await waitFor(() => { expect(indir).toHaveBeenCalledOnce(); });
    expect(yaz).toHaveBeenCalledOnce();
    expect(S.requests.t1!.rfqs![0]!.sentAt).toBe(todayStr());
  });
});
