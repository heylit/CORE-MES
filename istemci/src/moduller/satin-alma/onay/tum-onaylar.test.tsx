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
import { TumOnaylar, karsMetni } from './TumOnaylar.tsx';

const satirKarari = vi.hoisted(() => vi.fn(async () => true));
vi.mock('./satir-karari.ts', async (asil) => ({ ...(await asil<object>()), satirKarari }));
const csvIndir = vi.hoisted(() => vi.fn());
vi.mock('../../../ortak/veri/csv.ts', async (asil) => ({ ...(await asil<object>()), csvIndir }));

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
    expect(tablo().getByText(/vekaleten Deneme Müdür adına/)).toBeTruthy();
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
    expect(pencere.getByText(/Deneme c, 100 TL/)).toBeTruthy();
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

  const satir = (anahtar: string) => screen.getAllByRole('row').find((r) => r.getAttribute('data-satir') === anahtar);
  const hucre = (tr: HTMLElement | undefined, sutun: string) => tr?.querySelector(`td[data-sutun="${sutun}"]`)?.textContent ?? null;
  // İki kalemli onay: k1 yalnız q1'de en ucuz, k2'de q2 daha ucuz; karar tek tedarikçiye (q1) ya da bölünmüş.
  const ikiKalemli = (bolunmus: boolean) => {
    cleanup();
    const ilk: Quote = { ...teklif, prices: { k1: 10, k2: 5 } };
    const ikinci: Quote = { ...teklif, id: 'q2', supplierId: 'f2', supplierName: 'f2', prices: { k1: 12, k2: 3 } };
    const e = talep('e', 'approval', []);
    S.requests.e = { ...e, requester: 'Deneme İsteyen', rfqNo: 'RFQ-ORN-1', quotes: [ilk, ikinci],
      items: [...e.items, { id: 'k2', materialId: null, name: 'Deneme ikinci kalem', spec: '', qty: 4, unit: 'kg' }],
      award: bolunmus ? { ...e.award!, mode: 'split', quoteId: null, splits: { k1: 'q1', k2: 'q2' } } : e.award! };
    S.suppliers = { ...S.suppliers, f2: { id: 'f2', name: 'Deneme İkinci Tedarikçi' } as Supplier };
    bump();
    render(<MemoryRouter><TumOnaylar /></MemoryRouter>);
  };

  // 4539: her bilgi kendi sütununda; kalem hücresinde miktar, tutar hücresinde birim fiyat yazılmaz.
  it('4454 T1, 4539: her kalem bir satır; talep no, RFQ no ve talep eden her satırda kendi sütununda; Onayla ve Reddet yalnız onayın ilk satırında', () => {
    ikiKalemli(false);
    const [k1, k2] = [satir('k:e:k1'), satir('k:e:k2')];
    for (const tr of [k1, k2]) {
      expect(hucre(tr, 'no')).toContain('T-e');
      expect(hucre(tr, 'no')).not.toContain('RFQ-ORN-1');
      expect(hucre(tr, 'rfq')).toBe('RFQ-ORN-1');
      expect(hucre(tr, 'talep-eden')).toBe('Deneme İsteyen');
      expect(hucre(tr, 'firma')).toBe('Deneme Tedarikçi');
    }
    expect([hucre(k1, 'kalem'), hucre(k2, 'kalem')]).toEqual(['Deneme kalem', 'Deneme ikinci kalem']);
    expect([hucre(k1, 'miktar'), hucre(k2, 'miktar')]).toEqual(['10 adet', '4 kg']);
    expect([hucre(k1, 'tutar'), hucre(k2, 'tutar')]).toEqual(['100 TL', '20 TL']);
    expect([hucre(k1, 'birim-fiyat'), hucre(k2, 'birim-fiyat')]).toEqual(['10,00 TL / adet', '5,00 TL / kg']);
    expect(within(k1!).getByRole('button', { name: 'Onayla: T-e' })).toBeTruthy();
    expect(within(k2!).queryByRole('button')).toBeNull();
    expect(tablo().getAllByRole('button', { name: 'Onayla: T-e' })).toHaveLength(1);
    expect([k1!.getAttribute('data-tur'), k2!.getAttribute('data-tur')]).toEqual(['sa-onay-ilk', null]);
  });

  it('4454 T1: karşılaştırma sütunu en ucuzu, daha ucuz teklifi ve tek teklifi yazar', () => {
    ikiKalemli(false);
    expect(hucre(satir('k:e:k1'), 'kars')).toBe('En ucuzsonraki +%20');
    expect(hucre(satir('k:e:k2'), 'kars')).toBe('Ucuzu var%67 pahalı');
    expect(satir('k:e:k2')!.querySelector('td[data-sutun="kars"] .sa-onay-kars')?.getAttribute('title')).toBe('Daha ucuzu var: Deneme İkinci Tedarikçi %67 ucuz');
    expect(hucre(satir('k:c:k1'), 'kars')).toBe('Tek teklif');
  });

  it('4454 T2: bölünmüş kararda her kalem kendi tedarikçisini ve tutarını yazar', () => {
    ikiKalemli(true);
    const [k1, k2] = [satir('k:e:k1'), satir('k:e:k2')];
    expect([hucre(k1, 'firma'), hucre(k1, 'tutar')]).toEqual(['Deneme Tedarikçi', '100 TL']);
    expect([hucre(k2, 'firma'), hucre(k2, 'tutar')]).toEqual(['Deneme İkinci Tedarikçi', '12 TL']);
    expect(hucre(k2, 'kars')).toBe('En ucuzsonraki +%67');
  });

  it('4465: firma unvanı tek satırda kısalır, tam adı ipucunda; tablo yana uzamaz', () => {
    ikiKalemli(true);
    const td = satir('k:e:k1')!.querySelector('td[data-sutun="firma"]')!;
    expect(td.closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(true);
    expect(td.querySelector('.tc-tablo-kes')?.getAttribute('title')).toBe('Deneme Tedarikçi');
  });

  it('4454 T3: talep onayı satırında firma, tutar ve karşılaştırma yok, yalnız miktar (talebin kararı olsa da)', () => {
    cleanup();
    const gun = new Date(Date.now() - GUN).toISOString(); // saat-serbest: dönem süzgeci bugüne göredir; kayıt her zaman dünkü, sonuç günden bağımsız
    S.requests.a = { ...S.requests.a!, talepOnaylari: [
      { id: 1, tur: 'gonder', zaman: gun, kisiId: 4, kisiAdi: 'Deneme Talep Eden', notlar: '', vekaletenAdi: null },
      { id: 2, tur: 'onay', zaman: gun, kisiId: 9, kisiAdi: 'Deneme Müdür', notlar: '', vekaletenAdi: null },
    ] };
    bump();
    render(<MemoryRouter><TumOnaylar /></MemoryRouter>);
    const tr = satir('t:2:k1');
    expect([hucre(tr, 'firma'), hucre(tr, 'tutar'), hucre(tr, 'kars')]).toEqual(['—Girilmemiş', '—Girilmemiş', '—Girilmemiş']);
    expect(hucre(tr, 'miktar')).toBe('10 adet');
    expect([hucre(satir('o:o1:k1'), 'firma'), hucre(satir('o:o1:k1'), 'tutar')]).toEqual(['Deneme Tedarikçi', '100 TL']);
  });

  it('4665 (T11, Risk 1): bekleyen talep onayı satırında tek tuş İncele ve onayla; talebin sayfasını dönüşle açar, karar yazmaz', () => {
    cleanup();
    S.requests.e = { ...talep('e', 'reqApproval', []), award: null, acanKisiId: 4,
      talepOnaylari: [{ id: 5, tur: 'gonder', zaman: '2026-12-01T08:00:00.000Z', kisiId: 4, kisiAdi: 'Deneme Talep Eden', notlar: '', vekaletenAdi: null }] };
    bump();
    render(<MemoryRouter initialEntries={['/satin-alma/onaylar']}><Adres /><Routes><Route path="/satin-alma/onaylar" element={<TumOnaylar />} /><Route path="*" element={null} /></Routes></MemoryRouter>);
    const tr = satir('tb:e:k1')!;
    expect(within(tr).queryByRole('button', { name: 'Onayla: T-e' })).toBeNull();
    expect(within(tr).queryByRole('button', { name: 'Reddet: T-e' })).toBeNull();
    fireEvent.click(within(tr).getByRole('button', { name: 'İncele ve onayla: T-e' }));
    expect(screen.getByTestId('adres').textContent).toBe('/satin-alma/talepler?talep=e&donus=onaylar');
    expect(satirKarari).not.toHaveBeenCalled();
  });

  it('4661 D2: kararı verenin onayı "Kendi onayı" rozetli; bekleyen kendi kararında dört gözde Onayla yok, kapalıyken pencere uyarır', async () => {
    cleanup();
    S.requests.a = { ...S.requests.a!, award: { ...S.requests.a!.award!, kararVerenId: '8' } };
    S.requests.c = { ...S.requests.c!, award: { ...S.requests.c!.award!, kararVerenId: '7' } };
    bump();
    const { unmount } = render(<MemoryRouter><TumOnaylar /></MemoryRouter>);
    expect(screen.getAllByText('Kendi onayı')).toHaveLength(1);
    expect(tablo().queryByRole('button', { name: 'Onayla: T-c' })).toBeNull();
    expect(tablo().getByRole('button', { name: 'Reddet: T-c' })).toBeTruthy();
    unmount();
    S.settings = { ...S.settings!, dortGoz: false };
    bump();
    render(<MemoryRouter><TumOnaylar /></MemoryRouter>);
    fireEvent.click(tablo().getByRole('button', { name: 'Onayla: T-c' }));
    const pencere = within(screen.getByRole('dialog', { name: 'Karar onayı: onayla' }));
    expect(pencere.getByRole('note').textContent).toContain('Bu kararı siz verdiniz. Onaylayınca sipariş verilebilir.');
    fireEvent.click(pencere.getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(satirKarari).toHaveBeenCalledTimes(1));
  });

  it('4577: dört gözsüz talep onayı Durum hücresinde rozetle görünür, olağan onayda rozet yok', () => {
    cleanup();
    const gun = new Date(Date.now() - GUN).toISOString(); // saat-serbest: kayıt her zaman dünkü
    S.requests.a = { ...S.requests.a!, talepOnaylari: [
      { id: 1, tur: 'gonder', zaman: gun, kisiId: 4, kisiAdi: 'Deneme Talep Eden', notlar: '', vekaletenAdi: null },
      { id: 2, tur: 'onay', zaman: gun, kisiId: 4, kisiAdi: 'Deneme Talep Eden', notlar: '', vekaletenAdi: null, dortGozsuz: true },
      { id: 3, tur: 'gonder', zaman: gun, kisiId: 4, kisiAdi: 'Deneme Talep Eden', notlar: '', vekaletenAdi: null },
      { id: 4, tur: 'onay', zaman: gun, kisiId: 9, kisiAdi: 'Deneme Müdür', notlar: '', vekaletenAdi: null },
    ] };
    bump();
    render(<MemoryRouter><TumOnaylar /></MemoryRouter>);
    expect(hucre(satir('t:2:k1'), 'durum')).toBe('OnaylandıDört gözsüz');
    expect(hucre(satir('t:4:k1'), 'durum')).toBe('Onaylandı');
  });

  it('4454 T4: süzme onayın ilk kalemini gizlerse Onayla ve kalın çizgi görünen ilk satıra geçer', () => {
    ikiKalemli(false);
    fireEvent.click(screen.getByRole('button', { name: 'Kalem sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Kalem süzgeci' }), { target: { value: 'ikinci' } });
    expect(satir('k:e:k1')).toBeUndefined();
    const k2 = satir('k:e:k2');
    expect(within(k2!).getByRole('button', { name: 'Onayla: T-e' })).toBeTruthy();
    expect(k2!.getAttribute('data-tur')).toBe('sa-onay-ilk');
  });

  it('4454 T5: CSV her kalemi bir satır yazar; RFQ no, talep eden, kalem ve miktar dolu', () => {
    csvIndir.mockClear();
    ikiKalemli(false);
    fireEvent.click(screen.getByLabelText('Tablo seçenekleri', { selector: 'summary' }));
    fireEvent.click(screen.getByRole('button', { name: 'CSV dışa aktar' }));
    expect(csvIndir).toHaveBeenCalledTimes(1);
    const [, basliklar, veri] = csvIndir.mock.calls[0] as [string, string[], unknown[][]];
    const sutun = (ad: string) => basliklar.indexOf(ad);
    const e = veri.filter((v) => v[sutun('Talep')] === 'T-e');
    expect(e.map((v) => [v[sutun('RFQ no')], v[sutun('Talep eden')], v[sutun('Kalem')], v[sutun('Miktar')], v[sutun('Seçilen firma')]])).toEqual([
      ['RFQ-ORN-1', 'Deneme İsteyen', 'Deneme kalem', '10 adet', 'Deneme Tedarikçi'],
      ['RFQ-ORN-1', 'Deneme İsteyen', 'Deneme ikinci kalem', '4 kg', 'Deneme Tedarikçi'],
    ]);
    expect(e.map((v) => v[sutun('Karşılaştırma')])).toEqual(['En ucuz; sonraki teklif +%20', 'Daha ucuzu var: Deneme İkinci Tedarikçi %67 ucuz']);
  });

  it('4454 T1: üç teklifli kalemde karşılaştırma öteki en ucuzu yazar (seçilen en ucuzsa en yakın sonrakini)', () => {
    ikiKalemli(false);
    cleanup();
    const ucuncu: Quote = { ...teklif, id: 'q3', supplierId: 'f3', supplierName: 'f3', prices: { k1: 15, k2: 4 } };
    S.requests.e = { ...S.requests.e!, quotes: [...S.requests.e!.quotes, ucuncu] };
    S.suppliers = { ...S.suppliers, f3: { id: 'f3', name: 'Deneme Üçüncü Tedarikçi' } as Supplier };
    bump();
    render(<MemoryRouter><TumOnaylar /></MemoryRouter>);
    expect(hucre(satir('k:e:k1'), 'kars')).toBe('En ucuzsonraki +%20');
    expect(hucre(satir('k:e:k2'), 'kars')).toBe('Ucuzu var%67 pahalı');
  });

  it('4454: kalemsiz onay tablodan düşmez, tek satırdır ve Onayla taşır', () => {
    cleanup();
    S.requests.g = { ...talep('g', 'approval', []), items: [] };
    bump();
    render(<MemoryRouter><TumOnaylar /></MemoryRouter>);
    const tr = satir('k:g');
    expect(tr).toBeDefined();
    expect(screen.getAllByRole('row').filter((r) => r.getAttribute('data-satir')?.startsWith('k:g'))).toHaveLength(1);
    expect(within(tr!).getByRole('button', { name: 'Onayla: T-g' })).toBeTruthy();
  });

  it('4454: Tutar sıralaması onayın toplamına göredir; aynı onayın kalemleri bitişik kalır', () => {
    ikiKalemli(false);
    cleanup();
    const f = talep('f', 'approval', []);
    S.requests.f = { ...f, quotes: [{ ...teklif, prices: { k1: 5, k2: 15 } }],
      items: [...f.items, { id: 'k2', materialId: null, name: 'Deneme ikinci kalem', spec: '', qty: 4, unit: 'kg' }] };
    bump();
    render(<MemoryRouter><TumOnaylar /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Tutar sütunu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Artan sırala' }));
    // e: 100 + 20 = 120 TL, f: 50 + 60 = 110 TL; kalem tutarıyla sıralansa satırlar karışırdı (20, 50, 60, 100).
    const sira = screen.getAllByRole('row').map((r) => r.getAttribute('data-satir')).filter((a) => /^k:[ef]:/.test(a ?? ''));
    expect(sira).toEqual(['k:f:k1', 'k:f:k2', 'k:e:k1', 'k:e:k2']);
  });

  it('4454: Karşılaştırma sütunu süzülür; "Daha ucuzu var" yalnız o kalemi bırakır', () => {
    ikiKalemli(false);
    fireEvent.click(screen.getByRole('button', { name: 'Karşılaştırma sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Karşılaştırma süzgeci' }), { target: { value: 'Daha ucuzu' } });
    expect(screen.getAllByRole('row').map((r) => r.getAttribute('data-satir')).filter(Boolean)).toEqual(['k:e:k2']);
  });

  it('4454: eşit tutarda seçilen en ucuz sayılır', () => {
    const k = { kalem: null, tedarikci: 'A', birimTL: 10, tutar: 100, diger: { ad: 'B', tutar: 100 } };
    expect(karsMetni(k)).toBe('En ucuz; sonraki teklif +%0');
    expect(karsMetni({ ...k, diger: { ad: 'B', tutar: 99 } })).toBe('Daha ucuzu var: B %1 ucuz');
  });

  it('4547: İşlem son sütun; bekleyende Onayla ve kırmızı Reddet, karar verilmişte boş; ilk sütun Talep', () => {
    const basliklar = screen.getAllByRole('columnheader').map((h) => h.getAttribute('data-sutun') ?? h.textContent);
    expect(within(satir('k:c:k1')!.querySelector('td[data-sutun="islem"]') as HTMLElement).getAllByRole('button').map((d) => d.getAttribute('aria-label'))).toEqual(['Onayla: T-c', 'Reddet: T-c']);
    expect(satir('k:c:k1')!.querySelector('td[data-sutun="islem"] [data-ton="ret"]')?.textContent).toBe('Reddet');
    expect(hucre(satir('o:o2:k1'), 'islem')).toBe('');
    expect(basliklar.at(-1)).toMatch(/islem|İşlem/);
    expect(satir('k:c:k1')!.querySelector('td')?.getAttribute('data-sutun')).toBe('no');
  });

  it('4436: onay işlemi olmayana düğme çizilmez', () => {
    cleanup();
    setOnaylayabilir(false);
    render(<MemoryRouter><TumOnaylar /></MemoryRouter>);
    expect(within(screen.getByRole('table', { name: 'Onaylar' })).queryAllByRole('button', { name: /^(Onayla|Reddet): / })).toHaveLength(0);
  });
});
