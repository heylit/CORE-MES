import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { AcilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import type { Approval, PurchaseRequest, Quote, Supplier } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { setOnaylayabilir } from '../merkez/roles.ts';
import { S, bump } from '../merkez/store.ts';
import { rotalar } from '../rotalar.tsx';
import { TumOnaylar } from './TumOnaylar.tsx';

const satirKarari = vi.hoisted(() => vi.fn(async () => true));
vi.mock('./satir-karari.ts', async (asil) => ({ ...(await asil<object>()), satirKarari }));

// Kişiler uydurmadır. Zamanlar bugüne göredir (varsayılan aralık son 30 gün); gerçek saate sabit tarih yazılmaz.
const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
const ACILIS: AcilisCevabi = {
  kullanici: { id: 7, ad: 'Deneme Onaycı' }, talepler: [], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 3, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
};
const GUN = 86_400_000;
const teklif: Quote = {
  id: 'q1', supplierId: 'f1', supplierName: 'f1', date: '2026-09-01', validUntil: '', currency: 'TRY', fxRate: null,
  prices: { k1: 10 }, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
  leadDays: null, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
};
const onay = (id: string, gunOnce: number, ek: Partial<Approval>): Approval => ({ id, at: Date.now() - gunOnce * GUN, by: '9', name: 'Deneme Müdür', decision: 'approved', note: '', ...ek });
const talep = (id: string, status: PurchaseRequest['status'], onaylar: Approval[]): PurchaseRequest => ({
  id, no: `T-${id}`, title: `Deneme ${id}`, department: 'Bakım', requester: '', priority: 'normal', needDate: '', notes: '', status,
  items: [{ id: 'k1', materialId: null, name: 'Deneme kalem', spec: '', qty: 10, unit: 'adet' }],
  rfqs: [], quotes: [teklif], log: [], createdAt: 1,
  award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: '2026-09-02', approvals: onaylar },
});

function Adres() {
  const { pathname, search } = useLocation();
  return <output data-testid="adres">{pathname + search}</output>;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });

describe('4436 a: Onaylar sayfası sekmeleri', () => {
  it('Onaylar ve Vekaletler; eski Tüm onaylar adresi Onaylar sekmesini açar, adres korunur ve boş durum yazısı çıkar', async () => {
    vi.stubGlobal('fetch', vi.fn(async (a: string) => {
      const yol = String(a).replace('/api', '');
      if (yol === '/oturum') return json({ kullanici: { id: 7, ad: 'Deneme Onaycı', islemler: ['satin-alma.onayla'] } });
      if (yol.startsWith('/satin-alma-acilis')) return json(ACILIS);
      if (yol === '/kisiler/vekaletler') return json({ vekaletler: [], yeniVerebilir: true, herkesAdina: false, benId: 7 });
      return json({ hata: 'yok' }, 404);
    }));
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    istemci.setQueryData<Kullanici>(anahtarlar.oturum, { id: 7, ad: 'Deneme Onaycı', islemler: ['satin-alma.onayla'] } as Kullanici);
    render(
      <QueryClientProvider client={istemci}><BildirimSaglayici>
        <MemoryRouter initialEntries={['/satin-alma/onaylar?bolum=tum']}>
          <Adres />
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici></QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Onaylar', 'Vekaletler']));
    await waitFor(() => expect(screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')?.textContent).toContain('Onaylar'));
    await waitFor(() => expect(screen.getByText('Bu süzgeçle onay yok.')).toBeTruthy());
    expect(screen.getByTestId('adres').textContent).toBe('/satin-alma/onaylar?bolum=tum');
  });
});

describe('4421, 4436: Onaylar tablosu', () => {
  beforeEach(() => {
    satirKarari.mockClear();
    setOnaylayabilir(true);
    S.requests = Object.fromEntries([
      talep('a', 'ordered', [onay('o1', 2, { name: 'Deneme Vekil', by: '8', vekaleten: 'Deneme Müdür' })]),
      talep('b', 'eval', [onay('o2', 1, { decision: 'rejected', note: 'vade kısa' })]),
      talep('c', 'approval', []),
      talep('d', 'ordered', [onay('o4', 60, {})]),
    ].map((t) => [t.id, t]));
    S.materials = {};
    S.suppliers = { f1: { id: 'f1', name: 'Deneme Tedarikçi' } as Supplier };
    S.settings = { ...DEFAULT_SETTINGS, approvalLimits: [{ max: null, role: 'Genel müdür' }] };
    S.me = { id: '7', email: '', name: 'Deneme Onaycı' };
    bump();
    render(
      <MemoryRouter initialEntries={['/satin-alma/onaylar?bolum=tum']}>
        <Adres />
        <Routes><Route path="/satin-alma/onaylar" element={<TumOnaylar />} /></Routes>
      </MemoryRouter>,
    );
  });
  const tablo = () => within(screen.getByRole('table', { name: 'Onaylar' }));
  const nolar = () => tablo().queryAllByText(/^T-/).map((e) => e.textContent);

  it('bekleyen önce, kararlar yeniden eskiye; aralık dışı (60 gün önce) karar varsayılan aralıkta yok; vekaletli karar eki', () => {
    expect(nolar()).toEqual(['T-c', 'T-b', 'T-a']);
    expect(tablo().getByText('vekaleten Deneme Müdür adına')).toBeTruthy();
  });

  it('süzgeçler: Yalnız vekaleten yalnız vekaletli kararı bırakır; durum seçimi yalnız o durumu', () => {
    fireEvent.click(screen.getByRole('checkbox', { name: 'Yalnız vekaleten' }));
    expect(nolar()).toEqual(['T-a']);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Yalnız vekaleten' }));
    fireEvent.click(screen.getByRole('button', { name: /^Reddedildi 1/ }));
    expect(nolar()).toEqual(['T-b']);
  });

  it('satır talebi Onaylar sayfasında açar', () => {
    fireEvent.click(tablo().getByText('T-a'));
    expect(screen.getByTestId('adres').textContent).toBe('/satin-alma/onaylar?talep=a');
  });

  it('4436: Onayla ve Reddet yalnız bekleyen satırda; satır tıklaması tetiklenmez', () => {
    expect(tablo().getAllByRole('button', { name: /^Onayla: / }).map((d) => d.getAttribute('aria-label'))).toEqual(['Onayla: T-c']);
    expect(tablo().getAllByRole('button', { name: /^Reddet: / })).toHaveLength(1);
    fireEvent.click(tablo().getByRole('button', { name: 'Onayla: T-c' }));
    expect(screen.getByTestId('adres').textContent).toBe('/satin-alma/onaylar?bolum=tum');
  });

  it('4436: Onayla penceresi özeti gösterir, not isteğe bağlı; Vazgeç karar göndermez', async () => {
    fireEvent.click(tablo().getByRole('button', { name: 'Onayla: T-c' }));
    const pencere = within(screen.getByRole('dialog', { name: 'Karar onayı: onayla' }));
    expect(pencere.getByText('T-c')).toBeTruthy();
    expect(pencere.getByText(/Deneme Tedarikçi, 1 teklif/)).toBeTruthy();
    fireEvent.click(pencere.getByRole('button', { name: 'Vazgeç' }));
    expect(satirKarari).not.toHaveBeenCalled();
    fireEvent.click(tablo().getByRole('button', { name: 'Onayla: T-c' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(satirKarari).toHaveBeenCalledTimes(1));
    expect(satirKarari.mock.calls[0]).toEqual([expect.objectContaining({ anahtar: 'k:c', tur: 'karar' }), 'onay', '']);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('4436: Reddet notsuz gitmez (alan hatası), notla gider', async () => {
    fireEvent.click(tablo().getByRole('button', { name: 'Reddet: T-c' }));
    const pencere = within(screen.getByRole('dialog', { name: 'Karar onayı: reddet' }));
    fireEvent.click(pencere.getByRole('button', { name: 'Reddet' }));
    expect(pencere.getByText('Ret nedeni zorunlu.')).toBeTruthy();
    expect(satirKarari).not.toHaveBeenCalled();
    fireEvent.change(pencere.getByLabelText(/Ret nedeni/), { target: { value: '  vade kısa  ' } });
    fireEvent.click(pencere.getByRole('button', { name: 'Reddet' }));
    await waitFor(() => expect(satirKarari).toHaveBeenCalledWith(expect.objectContaining({ anahtar: 'k:c' }), 'ret', 'vade kısa'));
  });

  it('4440: ok kalemleri aynı tabloda alt satır olarak açar (ad, kalem tutarı, miktar ve seçilen tedarikçi); kalem satırında karar düğmesi yok', () => {
    fireEvent.click(tablo().getByRole('button', { name: 'Aç: T-c Deneme c' }));
    const kalem = screen.getAllByRole('row').find((r) => r.getAttribute('data-alt-satir') === 'k:c/k1');
    expect(kalem).toBeTruthy();
    const h = within(kalem!);
    expect(h.getByText('Deneme kalem')).toBeTruthy();
    expect(h.getByText('100 TL')).toBeTruthy();
    expect(h.getByText('10 adet, Deneme Tedarikçi')).toBeTruthy();
    expect(h.queryByRole('button')).toBeNull();
    fireEvent.click(kalem!);
    expect(screen.getByTestId('adres').textContent).toBe('/satin-alma/onaylar?talep=c');
  });

  it('4440: tedarikçi kartı olmayan teklifte Özet teklifteki adı yazar, "Tedarikçi" yazmaz', () => {
    cleanup();
    S.requests.c = { ...S.requests.c!, quotes: [{ ...teklif, supplierId: '', supplierName: 'ORN Serbest Tedarik' }] };
    bump();
    render(<MemoryRouter><TumOnaylar /></MemoryRouter>);
    expect(tablo().getByText('ORN Serbest Tedarik, 1 teklif')).toBeTruthy();
    expect(tablo().queryByText(/^Tedarikçi,/)).toBeNull();
  });

  it('4436: onay işlemi olmayana düğme çizilmez', () => {
    cleanup();
    setOnaylayabilir(false);
    render(<MemoryRouter><TumOnaylar /></MemoryRouter>);
    expect(within(screen.getByRole('table', { name: 'Onaylar' })).queryAllByRole('button', { name: /^(Onayla|Reddet): / })).toHaveLength(0);
  });
});
