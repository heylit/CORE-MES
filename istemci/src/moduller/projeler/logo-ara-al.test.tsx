import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogodanProjeAlmaCevabi, LogodanProjeKaydi } from '#paylasilan/sozlesme/logo.ts';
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

  it('listede alma yalnız proje yazabilene; yazamayan pencerede yalnız okur', async () => {
    for (const [islemler, alir] of [[['sayfa.projeler', 'projeler.oku', 'projeler.yaz'], true], [['sayfa.projeler', 'projeler.oku'], false]] as const) {
      const get = vi.spyOn(api, 'get').mockImplementation(async (yol: string) => (yol === '/logo/belge-arama-durumu'
        ? { acik: true, neden: null }
        : yol.startsWith('/logo/proje-alma') ? ARAMA
          : yol.startsWith('/logo/belge-ara') ? { durum: 'tamam', ileti: null, fiyatGorunur: false, belgeler: [] }
            : { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50, statuler: [], serbestStatu: true, ayarSurum: 1 }) as never);
      const k = sar(null, [...islemler]);
      render(k.ciz(<Projeler />));
      fireEvent.click(await screen.findByRole('button', { name: "Logo'da ara" }));
      const p = await screen.findByRole('dialog');
      fireEvent.change(within(p).getByLabelText('Aranan'), { target: { value: 'ORN.PRJ' } });
      fireEvent.click(within(p).getByRole('button', { name: 'Ara' }));
      if (alir) {
        expect(await within(p).findByRole('tab', { name: /Alınabilir/ })).toBeTruthy();
        expect(get).not.toHaveBeenCalledWith(expect.stringMatching(/^\/logo\/belge-ara\?/));
      } else {
        await waitFor(() => expect(get).toHaveBeenCalledWith(expect.stringMatching(/^\/logo\/belge-ara\?tur=proje&q=ORN\.PRJ/)));
        expect(get).not.toHaveBeenCalledWith(expect.stringMatching(/^\/logo\/proje-alma/));
        expect(within(p).getByText(/Yalnız okur/)).toBeTruthy();
      }
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('eski /projeler/logodan-al adresi listeye döner', () => {
    const k = sar(null, ['projeler.oku', 'projeler.yaz'], '/projeler/logodan-al');
    render(k.ciz(<Routes><Route path="/projeler/logodan-al" element={<LogodanAl />} /><Route path="/projeler" element={<p>Liste</p>} /></Routes>));
    expect(screen.getByText('Liste')).toBeTruthy();
  });
});
