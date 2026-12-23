import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogoOtomatikAlmaCevabi } from '#paylasilan/sozlesme/logo.ts';
import { anahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { api } from '../../ortak/veri/api.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { LogodanAl } from './LogodanAl.tsx';
import { SiparisListesi } from './SiparisListesi.tsx';
import { TeklifListesi } from './TeklifListesi.tsx';

// 4515 D1: satış siparişi ve teklif listesinde Logo durumu ve yenile tek kutu; "Logo'da ara" yok. Sunucu cevapları sahte (ORN-).
const YAZAN = ['siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku'];
const KAPALI: LogoOtomatikAlmaCevabi = { durum: 'kapali', sonTur: null, acanKisi: null, durduNedeni: null, bugunAlinan: 0, alinamayanlar: [], sonAlinanlar: [] };
// Saat sabit: son tur iki dakika önce (senkron güncel).
const SIMDI = new Date('2026-12-12T09:00:00Z');
const CALISIYOR: LogoOtomatikAlmaCevabi = { ...KAPALI, durum: 'calisiyor', sonTur: '2026-12-12T08:58:00Z' };

function ciz(ic: React.ReactNode, islemler: string[], adres = '/') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  return render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}>{ic}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
const sunucu = (ayna: LogoOtomatikAlmaCevabi) => {
  const get = vi.spyOn(api, 'get').mockImplementation(async (yol: string) => (yol.startsWith('/logo/ayna')
    ? ayna
    : { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50, asamalar: [], kumeler: [], senkronOncesi: 0 }) as never);
  const post = vi.spyOn(api, 'post').mockResolvedValue({ sonuc: 'tamam', ileti: 'ORN' } as never);
  return { get, post };
};
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: SIMDI }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('4515 D1 Satış listeleri: tek Logo kutusu', () => {
  for (const [ad, Liste, tur] of [['Satış siparişleri', SiparisListesi, 'satis-siparisi'], ['Teklifler', TeklifListesi, 'satis-teklifi']] as const) {
    it(`${ad}: durum ve yenile tek kutuda; "Logo'da ara" ve ayrı Yenile yok`, async () => {
      const { get } = sunucu(KAPALI);
      ciz(<Liste />, [...YAZAN]);
      const kutu = await screen.findByRole('group', { name: 'Logo senkronu ve yenile' });
      expect(within(kutu).getByRole('button', { name: 'Logo senkronu: kapalı' })).toBeTruthy();
      expect(within(kutu).getByRole('button', { name: 'Yenile' })).toBeTruthy();
      expect(screen.getAllByRole('button', { name: /Yenile/ })).toHaveLength(1);
      expect(screen.queryByRole('button', { name: "Logo'da ara" })).toBeNull();
      expect(get).toHaveBeenCalledWith(`/logo/ayna?tur=${tur}`);
      expect(get).not.toHaveBeenCalledWith(expect.stringMatching(/^\/logo\/belge-arama-durumu/));
    });

    it(`${ad}: senkron çalışırken yazabilen yenileyince Logo turu istenir`, async () => {
      const { post } = sunucu(CALISIYOR);
      ciz(<Liste />, [...YAZAN]);
      const kutu = await screen.findByRole('group', { name: 'Logo senkronu ve yenile' });
      fireEvent.click(await within(kutu).findByRole('button', { name: "Logo'dan yenile" }));
      await waitFor(() => expect(post).toHaveBeenCalledWith(`/logo/ayna/${tur}/simdi-al`, {}, expect.anything()));
    });

    it(`${ad}: yalnız okuyan yenileyince Logo turu istenmez, liste yeniden okunur`, async () => {
      const { get, post } = sunucu(CALISIYOR);
      ciz(<Liste />, ['siparisler.oku']);
      const kutu = await screen.findByRole('group', { name: 'Logo senkronu ve yenile' });
      await waitFor(() => expect(get.mock.calls.filter(([y]) => !String(y).startsWith('/logo/')).length).toBeGreaterThan(0));
      const once = get.mock.calls.filter(([y]) => !String(y).startsWith('/logo/')).length;
      fireEvent.click(within(kutu).getByRole('button', { name: 'Yenile' }));
      await waitFor(() => expect(get.mock.calls.filter(([y]) => !String(y).startsWith('/logo/')).length).toBeGreaterThan(once));
      expect(post).not.toHaveBeenCalled();
    });
  }

  it('eski /siparisler/logodan-al adresi listeye döner', () => {
    ciz(<Routes><Route path="/siparisler/logodan-al" element={<LogodanAl />} /><Route path="/siparisler" element={<p>Liste</p>} /></Routes>, YAZAN, '/siparisler/logodan-al');
    expect(screen.getByText('Liste')).toBeTruthy();
  });
});
