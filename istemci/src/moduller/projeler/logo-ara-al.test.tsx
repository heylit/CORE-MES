import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogodanProjeAlmaCevabi, LogodanProjeKaydi } from '#paylasilan/sozlesme/logo.ts';
import { anahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { api } from '../../ortak/veri/api.ts';
import '../../ortak/arayuz/index.ts';
import { ProjeAlmaPaneli } from './LogodanAl.tsx';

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
function ciz(islemler: string[]) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  return render(<QueryClientProvider client={istemci}><MemoryRouter><ProjeAlmaPaneli aranan="ORN.PRJ" /></MemoryRouter></QueryClientProvider>);
}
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
    fireEvent.click(screen.getAllByRole('button', { name: 'Bağla' })[0]!);
    await screen.findByText(/CORE'da açık ve Logo kaydına bağlı/);
    expect(post.mock.calls.map((c) => [c[0], c[1]])).toEqual([['/logo/proje-alma/bagla', { logoKayitNo: 3, kod: 'ORN.PRJ24' }]]);
  });
});
