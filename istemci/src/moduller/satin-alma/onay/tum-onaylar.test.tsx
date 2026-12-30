import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { AcilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import type { Approval, PurchaseRequest, Quote, Supplier } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { setOnaylayabilir } from '../merkez/roles.ts';
import { ONAY_BUTCESI } from '../merkez/onay-butcesi.ts';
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

const ac = (islemler: string[], adres: string) => {
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    const yol = String(a).replace('/api', '');
    if (yol === '/oturum') return json({ kullanici: { id: 7, ad: 'Deneme Onaycı', islemler } });
    if (yol.startsWith('/satin-alma-acilis')) return json(ACILIS);
    if (yol === '/kisiler/vekaletler') return json({ vekaletler: [], yeniVerebilir: true, herkesAdina: false, benId: 7 });
    return json({ hata: 'yok' }, 404);
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(anahtarlar.oturum, { id: 7, ad: 'Deneme Onaycı', islemler } as Kullanici);
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici>
      <MemoryRouter initialEntries={[adres]}>
        <Adres />
        <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
      </MemoryRouter>
    </BildirimSaglayici></QueryClientProvider>,
  );
};

describe('4436 a: Onaylar sayfası sekmeleri', () => {
  it('Onaylar ve Vekaletler; eski Tüm onaylar adresi Onaylar sekmesini açar, adres korunur ve boş durum yazısı çıkar', async () => {
    ac(['satin-alma.onayla'], '/satin-alma/onaylar?bolum=tum');
    await waitFor(() => expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Onaylar', 'Vekaletler']));
    await waitFor(() => expect(screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')?.textContent).toContain('Onaylar'));
    await waitFor(() => expect(screen.getByText('Bu süzgeçle onay yok.')).toBeTruthy());
    expect(screen.getByTestId('adres').textContent).toBe('/satin-alma/onaylar?bolum=tum');
  });

  it('5450: yalnız 1. onayı veren (Planlama Müdürü) sayfada vekaletini görür, fiyat onaylarını görmez', async () => {
    ac(['satin-alma.planlama-onayi'], '/satin-alma/onaylar');
    await screen.findByRole('button', { name: 'Yeni vekalet' });
    expect(screen.queryByText('Bu süzgeçle onay yok.')).toBeNull();
    expect(screen.getByTestId('adres').textContent).toContain('/satin-alma/onaylar');
  });
});

describe('4421, 4436: Onaylar tablosu', () => {
  beforeEach(() => {
    ONAY_BUTCESI.veri = null;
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
  const ozetOku = (): Record<string, string> => Object.fromEntries([...screen.getByRole('dialog').querySelectorAll('.sa-fiyat-ozeti > div')]
    .map((d) => [d.querySelector('dt')!.textContent, d.querySelector('dd')!.textContent]));
  const nolar = () => tablo().queryAllByText(/^T-/).map((e) => e.textContent);

  it('bekleyen önce, kararlar yeniden eskiye; aralık dışı (60 gün önce) karar varsayılan aralıkta yok; vekaletli karar eki', () => {
    expect(nolar()).toEqual(['T-c', 'T-b', 'T-a']);
    expect(tablo().getByText(/vekaleten Deneme Müdür adına/)).toBeTruthy();
  });

  it('4947: bütçeyi aşan bekleyen onay rozetlidir; aşımı onaylayamayana Onayla kapalı ve nedeni yazılı, Reddet açık', async () => {
    const satir = { yil: 2030, birim: 'Bakım', birimYazili: true, kalem: 'Üretim maliyeti', durum: 'asiyor' as const, butce: '100.00', kalan: '40.00', buAlim: '100.00', kursuz: 0 };
    const ac = (asimiOnaylar: boolean) => {
      act(() => { ONAY_BUTCESI.veri = { asimiOnaylar, talepler: [{ talepId: 'c', satirlar: [satir] }] }; bump(); });
      fireEvent.click(tablo().getByRole('button', { name: 'Onayla: T-c' }));
      const d = within(screen.getByRole('dialog'));
      return ['Onayla', 'Reddet'].map((ad) => d.getByRole<HTMLButtonElement>('button', { name: ad }).disabled);
    };
    expect(ac(false)).toEqual([true, false]);
    expect(screen.getByRole('note').textContent).toBe('Bütçe aşımı: Genel Müdür onaylar.');
    expect(ozetOku()['Bütçe']).toMatch(/Bakım, Üretim maliyeti \(2030\).*100,00 TL.*kalan.*40,00 TL.*bu alım.*100,00 TL/);
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(tablo().getByText('Bütçe aşımı')).toBeTruthy();
    expect(ac(true)).toEqual([false, false]);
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
    const pencere = within(screen.getByRole('dialog', { name: 'Karar onayı: T\u2011c' }));
    expect(pencere.getByText('Deneme c')).toBeTruthy();
    expect(ozetOku()).toMatchObject({ 'Seçilen tedarikçi': 'Deneme Tedarikçi', 'Karar tutarı': '100,00 TL', 'En düşük teklif': '100,00 TL', Teklif: '1 firma', 'Onay basamağı': 'Genel müdür' });
    expect(Object.keys(ozetOku())).not.toContain('Önceki tutar');
    fireEvent.click(pencere.getByRole('button', { name: 'Vazgeç' }));
    expect(satirKarari).not.toHaveBeenCalled();
    fireEvent.click(tablo().getByRole('button', { name: 'Onayla: T-c' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(satirKarari).toHaveBeenCalledTimes(1));
    expect(satirKarari.mock.calls[0]).toEqual([expect.objectContaining({ anahtar: 'k:c', tur: 'karar' }), 'onay', '']);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('4920: vurgulu ve sondaki düğme satırda basılan karardır; Reddet ile açılınca Onayla vurgulanmaz', () => {
    const dugmeler = () => [...screen.getByRole('dialog').querySelectorAll('.tc-pencere-alt button')].map((b) => `${b.textContent ?? ''}:${/tc-dugme-(birincil|tehlike)/.exec(b.className)?.[1] ?? ''}`);
    fireEvent.click(tablo().getByRole('button', { name: 'Onayla: T-c' }));
    expect(dugmeler()).toEqual(['Vazgeç:', 'Reddet:', 'Onayla:birincil']);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(tablo().getByRole('button', { name: 'Reddet: T-c' }));
    expect(dugmeler()).toEqual(['Vazgeç:', 'Onayla:', 'Reddet:tehlike']);
  });

  it('4436: Reddet notsuz gitmez (alan hatası), notla gider', async () => {
    fireEvent.click(tablo().getByRole('button', { name: 'Reddet: T-c' }));
    const pencere = within(screen.getByRole('dialog', { name: 'Karar onayı: T\u2011c' }));
    fireEvent.click(pencere.getByRole('button', { name: 'Reddet' }));
    expect(pencere.getByRole('alert').textContent).toContain('Ret nedenini Not alanına yazın');
    expect(satirKarari).not.toHaveBeenCalled();
    fireEvent.change(pencere.getByLabelText(/Not \(ret için zorunlu\)/), { target: { value: '  vade kısa  ' } });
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
    const pencere = within(screen.getByRole('dialog', { name: 'Karar onayı: T\u2011c' }));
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

  // 4920: 100 birimlik sipariş 38'den 45'e çıkarıldı, öteki teklif 40. Karar 38 ile verilmişti.
  const zamliTalep = (oneri: Partial<NonNullable<PurchaseRequest['siparisOnerisi']>>, ek: Partial<PurchaseRequest> = {}): PurchaseRequest => {
    const t = talep('z', 'ordered', [onay('oz', 1, {})]);
    return {
      ...t, items: [{ ...t.items[0]!, qty: 100, unit: 'kg' }], quotes: [{ ...teklif, prices: { k1: 38 } }, { ...teklif, id: 'q2', supplierId: 'f2', supplierName: 'f2', prices: { k1: 40 } }],
      award: { ...t.award!, lines: [{ id: 1, itemId: 'k1', quoteId: 'q1', qty: 100, unit: 'kg', received: 0 }] },
      siparisOnerisi: { tur: 'siparis-degistir', onayliTutar: 3800, yeniTutar: 4500, yeniFirmalar: [], gerekce: 'ORN zam', onerenId: '4', onerenAdi: 'Deneme Alıcı', zaman: Date.now(), paylar: [], basliklar: [],
        degisiklik: { teklifId: 'q1', ozet: [{ alan: 'birimFiyat', kalemId: 'k1', kalemAdi: 'Deneme kalem', once: '38', sonra: '45', onayaDusurur: false }], onayNedenleri: ['Tutar artışı'], teyitKisi: '', teyitTarihi: null, degisiklikNo: 1 }, ...oneri },
      ...ek,
    };
  };
  const zamCiz = (t: PurchaseRequest) => {
    cleanup();
    S.requests = { ...S.requests, z: t };
    S.suppliers = { ...S.suppliers, f2: { id: 'f2', name: 'Deneme İkinci Tedarikçi' } as Supplier, f3: { id: 'f3', name: 'Deneme Yeni Tedarikçi' } as Supplier };
    bump();
    return render(<MemoryRouter><TumOnaylar /></MemoryRouter>);
  };

  it('4920: artırılan sipariş fiyatında satır yeni tutarı, farkı ve "Ucuzu var" gösterir; verilmiş karar satırı değişmez', () => {
    zamCiz(zamliTalep({}));
    const s = satir('s:z:k1');
    expect(['firma', 'tutar', 'fark', 'onceki-tutar', 'birim-fiyat'].map((x) => hucre(s, x))).toEqual(['Deneme Tedarikçi', '4.500 TL', '+700 TL', '3.800 TL', '45,00 TL / kg']);
    expect(hucre(s, 'kars')).toBe('Ucuzu var%13 pahalı');
    const k = satir('o:oz:k1');
    expect([hucre(k, 'tutar'), hucre(k, 'birim-fiyat'), hucre(k, 'fark')]).toEqual(['3.800 TL', '38,00 TL / kg', '—Girilmemiş']);
  });

  it('4921: öneri penceresi onaylı olmayan tedarikçinin adını ve gerekçesini yazar; gerekçe yoksa satır yok', () => {
    const baslik = { quoteId: 'q1', yeniFirmaId: null, currency: null, poNo: '', orderDate: '2026-12-01', expectedDate: '2026-12-10', teslimYeri: '', tedarikciAdresi: '', tedarikciNotu: '', icNot: '' };
    zamCiz(zamliTalep({ tur: 'siparis-ver', degisiklik: null, basliklar: [{ ...baslik, tedarikciGerekcesi: 'ORN tek kaynak' }] }));
    fireEvent.click(tablo().getByRole('button', { name: 'Onayla: T-z' }));
    expect(ozetOku()).toMatchObject({ 'Onaylı olmayan tedarikçi': 'Deneme Tedarikçi: ORN tek kaynak' });
    zamCiz(zamliTalep({ tur: 'siparis-ver', degisiklik: null, basliklar: [{ ...baslik, tedarikciGerekcesi: '' }] }));
    fireEvent.click(tablo().getByRole('button', { name: 'Onayla: T-z' }));
    expect(Object.keys(ozetOku())).not.toContain('Onaylı olmayan tedarikçi');
  });

  it('4920, SA-6: öneri penceresi tedarikçiyi, önceki ve yeni tutarı, farkı, en düşük teklifi ve gerekçeyi yazar', () => {
    zamCiz(zamliTalep({}));
    fireEvent.click(tablo().getByRole('button', { name: 'Onayla: T-z' }));
    expect(ozetOku()).toMatchObject({
      'Seçilen tedarikçi': 'Deneme Tedarikçi', 'Önceki tutar': '3.800,00 TL', 'Yeni tutar': '4.500,00 TL', Fark: '+700 TL (+%18)',
      'En düşük teklif': '4.000,00 TL, Deneme İkinci Tedarikçi (fark 500,00\u00a0TL)', Gerekçe: 'ORN zam',
    });
    expect(within(screen.getByRole('dialog', { name: 'Sipariş değişikliği: T\u2011z' })).getByText('Ucuzu var')).toBeTruthy();
  });

  it('4920: pencere açıkken öneri değişirse özet ve kalem aynı yeni tutarı yazar, Onayla kapanır; yeniden açınca açılır; öneri kalkarsa karar verilemez', () => {
    const t = zamliTalep({});
    const d = t.siparisOnerisi!.degisiklik!;
    const { rerender } = zamCiz(t);
    const yenile = (oneri: PurchaseRequest['siparisOnerisi']) => { S.requests = { ...S.requests, z: { ...t, siparisOnerisi: oneri } }; bump(); rerender(<MemoryRouter><TumOnaylar /></MemoryRouter>); };
    const pencere = () => within(screen.getByRole('dialog'));
    const onayla = () => pencere().queryByRole<HTMLButtonElement>('button', { name: 'Onayla' });
    fireEvent.click(tablo().getByRole('button', { name: 'Onayla: T-z' }));
    yenile({ ...t.siparisOnerisi! });
    expect(onayla()!.disabled).toBe(false);
    const altmis = { ...t.siparisOnerisi!, yeniTutar: 6000, degisiklik: { ...d, ozet: [{ ...d.ozet[0]!, sonra: '60' }] } };
    yenile(altmis);
    expect(ozetOku()).toMatchObject({ 'Yeni tutar': '6.000,00 TL', Fark: '+2.200 TL (+%58)' });
    expect(pencere().getByRole('table', { name: 'Talep kalemleri' }).textContent).toContain('6.000,00 TL');
    expect(pencere().getByRole('note').textContent).toContain('pencere açıkken değişti');
    expect(onayla()!.disabled).toBe(true);
    fireEvent.click(onayla()!);
    expect(satirKarari).not.toHaveBeenCalled();
    fireEvent.click(pencere().getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(tablo().getByRole('button', { name: 'Onayla: T-z' }));
    expect(onayla()!.disabled).toBe(false);
    yenile(null);
    expect(pencere().getByRole('note').textContent).toContain('artık beklemiyor');
    expect([onayla(), pencere().queryByRole('button', { name: 'Reddet' })]).toEqual([null, null]);
  });

  it('4920: dövizli, iskontolu, nakliyeli ve kademeli teklifte satır siparişe yazılan fiyatla, en düşük teklif nakliyesiyle hesaplanır', () => {
    const t = zamliTalep({ onayliTutar: 140_800, yeniTutar: 166_000 });
    t.quotes = [
      { ...t.quotes[0]!, currency: 'EUR', fxRate: 40, discountPct: 10, shipping: 100, deliveryIncluded: false, tiers: { k1: [{ min: 50, price: 30 }] } },
      { ...t.quotes[1]!, prices: { k1: 1500 }, shipping: 3000, deliveryIncluded: false },
    ];
    zamCiz(t);
    // 100 x 45 x 0,9 x 40 = 162.000; önceki 38 ile 136.800. Nakliye 100 x 40 = 4.000 yalnız toplamdadır.
    expect(['tutar', 'fark', 'onceki-tutar'].map((x) => hucre(satir('s:z:k1'), x))).toEqual(['162.000 TL', '+25.200 TL', '136.800 TL']);
    fireEvent.click(tablo().getByRole('button', { name: 'Onayla: T-z' }));
    expect(ozetOku()).toMatchObject({ 'Önceki tutar': '140.800,00 TL', 'Yeni tutar': '166.000,00 TL', 'En düşük teklif': '153.000,00 TL, Deneme İkinci Tedarikçi (fark 13.000,00\u00a0TL)' });
  });

  it('4920: miktar artışında karşılaştırma yeni miktarladır; iptal edilen satırda rozet yoktur; değişmeyen kalemde fark 0', () => {
    const t = zamliTalep({ yeniTutar: 7600, degisiklik: { teklifId: 'q1', ozet: [
      { alan: 'miktar', kalemId: 'k1', kalemAdi: 'Deneme kalem', once: '100', sonra: '200', onayaDusurur: true },
      { alan: 'iptal', kalemId: 'k2', kalemAdi: 'Deneme ikinci kalem', once: '4', sonra: null, onayaDusurur: false },
    ], onayNedenleri: [], teyitKisi: '', teyitTarihi: null, degisiklikNo: 1 } });
    const ek = (id: string, ad: string) => ({ id, materialId: null, name: ad, spec: '', qty: 4, unit: 'kg' });
    t.items = [...t.items, ek('k2', 'Deneme ikinci kalem'), ek('k3', 'Deneme üçüncü kalem'), ek('k4', 'Başka siparişin kalemi')];
    t.quotes = t.quotes.map((q) => ({ ...q, prices: { ...q.prices, k2: 5, k3: 5, k4: 5 } }));
    t.award = { ...t.award!, lines: [...t.award!.lines!, { id: 2, itemId: 'k2', quoteId: 'q1', qty: 4, unit: 'kg' }, { id: 3, itemId: 'k3', quoteId: 'q1', qty: 4, unit: 'kg' }] };
    zamCiz(t);
    expect(['miktar', 'tutar', 'fark', 'kars'].map((x) => hucre(satir('s:z:k1'), x))).toEqual(['200 kg', '7.600 TL', '+3.800 TL', 'En ucuzsonraki +%5']);
    expect([hucre(satir('s:z:k2'), 'tutar'), hucre(satir('s:z:k2'), 'fark'), hucre(satir('s:z:k2'), 'kars')]).toEqual(['0 TL', '−20 TL', '—Girilmemiş']);
    expect(hucre(satir('s:z:k3'), 'fark')).toBe('0 TL');
    expect(satir('s:z:k4')).toBeUndefined();
  });

  it('4920: siparişten önceki öneride kalem ikinci firmaya bölününce tutarlar toplanır; siparişteki iskonto hesaba girer', () => {
    const pay = (quoteId: string, qty: number, price: number) => ({ itemId: 'k1', quoteId, qty, price, exp: '', note: '' });
    const baslik = (quoteId: string, yeniFirmaId: string | null, kosul: { iskontoYuzdesi: string; nakliye: string; nakliyeDahil: boolean; vadeGun: number; avansYuzdesi: string } | null) =>
      ({ quoteId, yeniFirmaId, currency: 'TRY' as const, poNo: '', orderDate: '2026-12-01', expectedDate: '2026-12-20', teslimYeri: '', tedarikciAdresi: '', tedarikciNotu: '', icNot: '', kosul });
    zamCiz(zamliTalep({ tur: 'siparis-ver', degisiklik: null, yeniTutar: 4240, yeniFirmalar: ['Deneme Yeni Tedarikçi'], paylar: [pay('q1', 60, 40), pay('q9', 40, 46)],
      basliklar: [baslik('q1', null, { iskontoYuzdesi: '10', nakliye: '0', nakliyeDahil: true, vadeGun: 0, avansYuzdesi: '0' }), baslik('q9', 'f3', null)] }, { status: 'approval' }));
    const s = satir('s:z:k1');
    // 60 x 40 x 0,9 + 40 x 46 = 4.000; öteki teklif 100 x 40 = 4.000.
    expect(['miktar', 'firma', 'tutar', 'onceki-tutar', 'kars'].map((x) => hucre(s, x))).toEqual(['100 kg', 'Deneme Tedarikçi, Deneme Yeni Tedarikçi', '4.000 TL', '3.800 TL', 'En ucuzsonraki +%0']);
  });

  it('4920: öneri yokken Fark ve Önceki tutar sütunları hiç çizilmez', () => {
    const basliklar = screen.getAllByRole('columnheader').map((h) => h.textContent ?? '');
    expect(basliklar.some((b) => /Fark|Önceki tutar/.test(b))).toBe(false);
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
    const k = { kalem: null, tedarikci: 'A', birimTL: 10, tutar: 100, eski: null, diger: { ad: 'B', tutar: 100 } };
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
