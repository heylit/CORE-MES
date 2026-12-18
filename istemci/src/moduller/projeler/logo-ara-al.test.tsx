import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogodanProjeAlmaCevabi, LogodanProjeKaydi, LogoProjeAynaCevabi, LogoProjeAynaSatiri } from '#paylasilan/sozlesme/logo.ts';
import { anahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { api } from '../../ortak/veri/api.ts';
import '../../ortak/arayuz/index.ts';
import { LogodanAl, ProjeAlmaPaneli } from './LogodanAl.tsx';
import { Projeler } from './Projeler.tsx';

// 4291 (karar a): Projeler'de "Logo'da ara" penceresinde satırın yanında Al / Al… / Bağla. Tek onaylı siparişte Al doğrudan açar ve bağlar;
// birden çokta sipariş seçimi ayrıntıda; aynı kod CORE'daysa Bağla. Sunucu cevapları sahte (ORN-).
const K = (o: Partial<LogodanProjeKaydi>): LogodanProjeKaydi => ({
  logoKayitNo: 1, kod: 'ORN.PRJ31', ad: 'ORN Kalıp', cariKodu: 'ORN-ALICI-1', durum: 'alinabilir', core: null, bagla: null, siparisler: [], eksikler: [], ...o,
});
const ARAMA: LogodanProjeAlmaCevabi = {
  durum: 'tamam', ileti: null,
  kayitlar: [
    K({ siparisler: [{ siparisId: 132, no: 'SS-2026-132', firmaAd: 'ORN Makine', onayli: true }, { siparisId: 137, no: 'SS-2026-137', firmaAd: 'ORN Makine', onayli: true }] }),
    K({ logoKayitNo: 2, kod: 'ORN.PRJ32', siparisler: [{ siparisId: 140, no: 'SS-2026-140', firmaAd: 'ORN Makine', onayli: true }, { siparisId: 141, no: 'SS-2026-141', firmaAd: 'ORN Makine', onayli: false }] }),
    K({ logoKayitNo: 3, kod: 'ORN.PRJ24', durum: 'bagla', bagla: { projeId: 41, kod: 'ORN.PRJ24', ad: 'ORN Mil' } }),
  ],
};
function sar(ic: React.ReactNode, islemler: string[], adres = '/') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  return { istemci, ciz: (yeni: React.ReactNode) => <QueryClientProvider client={istemci}><MemoryRouter initialEntries={[adres]}>{yeni}</MemoryRouter></QueryClientProvider>, ic };
}
function ciz(islemler: string[], aranan = 'ORN.PRJ') {
  const k = sar(null, islemler);
  const sonuc = render(k.ciz(<ProjeAlmaPaneli aranan={aranan} />));
  return { ...sonuc, yeniden: (q: string) => sonuc.rerender(k.ciz(<ProjeAlmaPaneli aranan={q} />)) };
}
const satiri = (kod: string) => screen.getByText(kod, { selector: 'td, td *' }).closest('tr')!;
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('4291 Projeler: Logo\'da ara penceresinde al', () => {
  it('tek onaylı siparişte Al doğrudan açar; birden çokta Al… seçimi açar, istek gitmez', async () => {
    vi.spyOn(api, 'get').mockImplementation(async () => ARAMA as never);
    const post = vi.spyOn(api, 'post').mockImplementation(async () => ({ projeId: 57, kod: 'ORN.PRJ32' }) as never);
    ciz(['projeler.oku', 'projeler.yaz']);
    await screen.findByRole('tab', { name: /Alınabilir/ });
    fireEvent.click(screen.getByRole('button', { name: 'Al…' }));
    expect(screen.getByText('Proje hangi siparişle açılsın?')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    const satir = screen.getByText('ORN.PRJ32', { selector: 'td, td *' }).closest('tr')!;
    fireEvent.click(within(satir).getByRole('button', { name: 'Al' }));
    expect(await screen.findByText(/CORE'da açık ve Logo kaydına bağlı/)).toBeTruthy();
    expect(post.mock.calls.map((c) => [c[0], c[1]])).toEqual([['/logo/proje-alma/al', { logoKayitNo: 2, kod: 'ORN.PRJ32', siparisId: 140 }]]);
    expect(screen.getByRole('link', { name: 'Projeyi aç' }).getAttribute('href')).toBe('/projeler/57');
  });

  it('4612 D4: onaylı siparişi olmayan Logo projesi siparişsiz alınır; ayrıntıda "Siparişsiz" seçilince istek siparişsiz gider', async () => {
    const siparissiz: LogodanProjeAlmaCevabi = {
      durum: 'tamam', ileti: null,
      kayitlar: [
        K({ logoKayitNo: 5, kod: 'ORN.PRJ35', siparisler: [{ siparisId: 150, no: 'SS-2026-150', firmaAd: 'ORN Makine', onayli: false }] }),
        K({ logoKayitNo: 6, kod: 'ORN.PRJ36', siparisler: [{ siparisId: 160, no: 'SS-2026-160', firmaAd: 'ORN Makine', onayli: true }] }),
      ],
    };
    vi.spyOn(api, 'get').mockImplementation(async () => siparissiz as never);
    const post = vi.spyOn(api, 'post').mockImplementation(async () => ({ projeId: 58, kod: 'ORN.PRJ35' }) as never);
    ciz(['projeler.oku', 'projeler.yaz']);
    await screen.findByRole('tab', { name: /Alınabilir/ });
    expect(within(satiri('ORN.PRJ35')).getByText('Siparişsiz alınır')).toBeTruthy();
    fireEvent.click(within(satiri('ORN.PRJ35')).getByRole('button', { name: 'Al' }));
    await screen.findByText(/CORE'da açık ve Logo kaydına bağlı/);
    fireEvent.click(screen.getByText('ORN.PRJ36', { selector: 'td, td *' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Siparişsiz/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Projeyi aç ve bağla' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ['/logo/proje-alma/al', { logoKayitNo: 5, kod: 'ORN.PRJ35' }],
      ['/logo/proje-alma/al', { logoKayitNo: 6, kod: 'ORN.PRJ36' }],
    ]);
  });

  it('aynı kod CORE\'daysa satırdaki Bağla bağlar', async () => {
    vi.spyOn(api, 'get').mockImplementation(async () => ARAMA as never);
    const post = vi.spyOn(api, 'post').mockImplementation(async () => ({ projeId: 41, kod: 'ORN.PRJ24' }) as never);
    ciz(['projeler.oku', 'projeler.yaz']);
    fireEvent.click(await screen.findByRole('tab', { name: /Bağlanacak/ }));
    fireEvent.click(within(satiri('ORN.PRJ24')).getByRole('button', { name: 'Bağla' }));
    await screen.findByText(/CORE'da açık ve Logo kaydına bağlı/);
    expect(post.mock.calls.map((c) => [c[0], c[1]])).toEqual([['/logo/proje-alma/bagla', { logoKayitNo: 3, kod: 'ORN.PRJ24' }]]);
  });

  // Test bakışı 4291 tur 1: satır rozeti, yeni arama sıfırlaması, liste kapısı, eski adres.
  it('satırdan alınınca satırda "Alındı" rozeti; yeni aramada rozet ve ayrıntı sıfırlanır', async () => {
    vi.spyOn(api, 'get').mockImplementation(async () => ARAMA as never);
    vi.spyOn(api, 'post').mockImplementation(async () => ({ projeId: 57, kod: 'ORN.PRJ32' }) as never);
    const { yeniden } = ciz(['projeler.oku', 'projeler.yaz']);
    await screen.findByRole('tab', { name: /Alınabilir/ });
    fireEvent.click(within(satiri('ORN.PRJ32')).getByRole('button', { name: 'Al' }));
    await screen.findByText(/CORE'da açık ve Logo kaydına bağlı/);
    expect(within(satiri('ORN.PRJ32')).getByText('Alındı')).toBeTruthy();
    expect(within(satiri('ORN.PRJ32')).queryByRole('button', { name: 'Al' })).toBeNull();
    yeniden('ORN.PRJ3');
    await screen.findByText('ORN.PRJ32', { selector: 'td, td *' });
    await waitFor(() => expect(screen.queryByText('Alındı')).toBeNull());
    expect(screen.queryByText(/CORE'da açık ve Logo kaydına bağlı/)).toBeNull();
    expect(within(satiri('ORN.PRJ32')).getByRole('button', { name: 'Al' })).toBeTruthy();
  });

  it('ayrıntı ayrı verilen kaydı (secili) sekmesiyle açar', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(ARAMA as never);
    const k = sar(null, ['projeler.oku', 'projeler.yaz']);
    render(k.ciz(<ProjeAlmaPaneli aranan="ORN.PRJ24" secili={3} />));
    await waitFor(() => expect(screen.getByRole('tab', { name: /Bağlanacak/ }).getAttribute('aria-selected')).toBe('true'));
    expect(screen.getAllByText('ORN.PRJ24 · ORN Kalıp').length).toBeGreaterThan(0);
  });
});

// 4611: Projeler'de "Logo'da ara" yok; başlıkta Logo düğmesi, "Logo'da eksik" sekmesinde Logo projeleri ortak tabloda, satırda Al/Bağla.
describe('4611 Projeler: Logo\'da eksik sekmesi', () => {
  const ayna = (r: Partial<LogoProjeAynaSatiri>): LogoProjeAynaSatiri => ({
    logoKayitNo: 1, kod: 'ORN.PRJ31', ad: 'ORN Kalıp', aktif: true, logoDegisme: '2026-12-01T08:00:00Z', kume: 'eksik', core: null, bagla: null, ...r,
  });
  const AYNA: LogoProjeAynaCevabi = {
    // saat-serbest: sonOkuma yalnız rozet noktasının tonunu seçer, test tonu ölçmez
    acik: true, sonOkuma: new Date().toISOString(), toplam: 3, sayfa: 1, sayfaBoyu: 25,
    satirlar: [ayna({}), ayna({ logoKayitNo: 3, kod: 'ORN.PRJ24', ad: 'ORN Mil', kume: 'bagla', bagla: { projeId: 41, kod: 'ORN.PRJ24', ad: 'ORN Mil' } }),
      ayna({ logoKayitNo: 5, kod: 'ORN.PRJ20', ad: 'ORN Eski', kume: 'core', core: { projeId: 40, kod: 'ORN.PRJ20', ad: 'ORN Eski' } })],
    kumeler: [{ deger: '', sayi: 3 }, { deger: 'eksik', sayi: 1 }, { deger: 'bagla', sayi: 1 }, { deger: 'core', sayi: 1 }, { deger: 'pasif', sayi: 0 }],
  };
  const sunucu = (toplam = 3) => vi.spyOn(api, 'get').mockImplementation(async (yol: string) => (yol.startsWith('/logo/proje-ayna')
    ? { ...AYNA, toplam, sayfa: Number(new URL(yol, 'http://orn').searchParams.get('sayfa')) }
    : yol.startsWith('/logo/proje-alma') ? ARAMA
      : yol.startsWith('/logo/belge-durumlari') ? { durumlar: [] }
        : { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50, statuler: [], serbestStatu: true, ayarSurum: 1 }) as never);
  const ayna_yollari = (get: { mock: { calls: unknown[][] } }) => get.mock.calls.map((c) => String(c[0])).filter((y) => y.startsWith('/logo/proje-ayna?') && !y.includes('sayfaBoyu=1&') && !y.endsWith('sayfaBoyu=1'));

  it('Logo\'da ara yok; Logo düğmesi ve sekme eksik + bağlanacak sayısını gösterir; tabloda Al ve Bağla, bağlıda yok; Al yan pencerede o kaydı açar', async () => {
    const get = sunucu();
    render(sar(null, ['sayfa.projeler', 'projeler.oku', 'projeler.yaz']).ciz(<Projeler />));
    expect(await screen.findByRole('tab', { name: /Logo'da eksik/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: "Logo'da ara" })).toBeNull();
    expect(screen.getByRole('tab', { name: /Logo'da eksik/ }).textContent).toContain('2');
    fireEvent.click(screen.getByRole('button', { name: /^Logo projeleri: .*2 proje CORE'da eksik$/ }));
    const tablo = await screen.findByRole('table', { name: 'Logo projeleri' });
    expect(within(tablo).getAllByRole('columnheader').map((b) => b.textContent)).toEqual(expect.arrayContaining(['Logo proje kodu', 'Proje adı', 'CORE', 'İşlem']));
    expect(within(tablo).getByRole('button', { name: "ORN.PRJ31 CORE'a al" })).toBeTruthy();
    expect(within(tablo).getByRole('button', { name: 'ORN.PRJ24 bağla' })).toBeTruthy();
    expect(within(within(tablo).getAllByText('ORN.PRJ20')[0]!.closest('tr')!).queryByRole('button')).toBeNull();
    expect(within(tablo).getByRole('button', { name: "ORN.PRJ31 CORE'a al" }).textContent).toContain('Al');
    expect(within(tablo).getByRole('button', { name: 'ORN.PRJ24 bağla' }).textContent).toContain('Bağla');
    expect(screen.getByRole('button', { name: "CORE'da yok 1" })).toBeTruthy();
    // Bağlı satıra basmak pencere açmaz.
    fireEvent.click(within(tablo).getAllByText('ORN Eski')[0]!);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(tablo).getByRole('button', { name: "ORN.PRJ31 CORE'a al" }));
    const p = await screen.findByRole('dialog', { name: 'Logo · ORN.PRJ31' });
    expect(await within(p).findByRole('button', { name: 'Projeyi aç ve bağla' })).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/logo/proje-alma?q=ORN.PRJ31');
  });

  it('arama ve çip isteğe gider, sayfa 1\'e döner', async () => {
    const get = sunucu(60);
    render(sar(null, ['sayfa.projeler', 'projeler.oku']).ciz(<Projeler />));
    fireEvent.click(await screen.findByRole('tab', { name: /Logo'da eksik/ }));
    await screen.findByRole('table', { name: 'Logo projeleri' });
    const son = () => new URL(ayna_yollari(get).at(-1) ?? '', 'http://orn').searchParams;
    fireEvent.click(await screen.findByRole('button', { name: 'Sonraki sayfa' }));
    await waitFor(() => expect(son().get('sayfa')).toBe('2'));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Logo projelerinde ara' }), { target: { value: 'kalıp' } });
    await waitFor(() => expect(son().get('ara')).toBe('kalıp'));
    expect(son().get('sayfa')).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki sayfa' }));
    await waitFor(() => expect(son().get('sayfa')).toBe('2'));
    fireEvent.click(screen.getByRole('button', { name: "CORE'da yok 1" }));
    await waitFor(() => expect(son().get('kume')).toBe('eksik'));
    expect(son().get('sayfa')).toBe('1');
  });

  it('proje yazamayan Al ve Bağla görmez, İşlem sütunu yok', async () => {
    sunucu();
    render(sar(null, ['sayfa.projeler', 'projeler.oku']).ciz(<Projeler />));
    fireEvent.click(await screen.findByRole('tab', { name: /Logo'da eksik/ }));
    const tablo = await screen.findByRole('table', { name: 'Logo projeleri' });
    await within(tablo).findByText('ORN.PRJ31');
    expect(within(tablo).queryByRole('button', { name: /CORE'a al|bağla/ })).toBeNull();
    expect(within(tablo).queryByRole('columnheader', { name: 'İşlem' })).toBeNull();
    // Yazamayan eksik satıra basınca da pencere açılmaz.
    fireEvent.click(within(tablo).getAllByText('ORN Kalıp')[0]!);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('yazabilen eksik satıra basınca pencere o kayıtla açılır', async () => {
    sunucu();
    render(sar(null, ['sayfa.projeler', 'projeler.oku', 'projeler.yaz']).ciz(<Projeler />));
    fireEvent.click(await screen.findByRole('tab', { name: /Logo'da eksik/ }));
    const tablo = await screen.findByRole('table', { name: 'Logo projeleri' });
    fireEvent.click((await within(tablo).findAllByText('ORN Kalıp'))[0]!);
    expect(await screen.findByRole('dialog', { name: 'Logo · ORN.PRJ31' })).toBeTruthy();
  });

  it('okuma kapalı ve Logo proje listesi boşken sekme ve Logo düğmesi çizilmez', async () => {
    const bos: LogoProjeAynaCevabi = { ...AYNA, acik: false, satirlar: [], toplam: 0, kumeler: AYNA.kumeler.map((k) => ({ ...k, sayi: 0 })) };
    const get = vi.spyOn(api, 'get').mockImplementation(async (yol: string) => (yol.startsWith('/logo/proje-ayna') ? bos
      : yol.startsWith('/logo/belge-durumlari') ? { durumlar: [] }
        : { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50, statuler: [], serbestStatu: true, ayarSurum: 1 }) as never);
    render(sar(null, ['sayfa.projeler', 'projeler.oku', 'projeler.yaz']).ciz(<Projeler />));
    await waitFor(() => expect(get.mock.calls.some((c) => String(c[0]).startsWith('/logo/proje-ayna'))).toBe(true));
    await screen.findByRole('button', { name: 'Proje ekle' });
    expect(screen.queryByRole('tab', { name: /Logo'da eksik/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Logo projeleri:/ })).toBeNull();
  });

  it('eski /projeler/logodan-al adresi listeye döner', () => {
    const k = sar(null, ['projeler.oku', 'projeler.yaz'], '/projeler/logodan-al');
    render(k.ciz(<Routes><Route path="/projeler/logodan-al" element={<LogodanAl />} /><Route path="/projeler" element={<p>Liste</p>} /></Routes>));
    expect(screen.getByText('Liste')).toBeTruthy();
  });
});
