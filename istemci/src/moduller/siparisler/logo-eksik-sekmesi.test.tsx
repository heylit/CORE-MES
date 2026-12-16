import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogoAynaListesiCevabi, LogoOtomatikAlmaCevabi } from '#paylasilan/sozlesme/logo.ts';
import { anahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { api } from '../../ortak/veri/api.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { SiparisListesi } from './SiparisListesi.tsx';
import { TeklifListesi } from './TeklifListesi.tsx';

// 4515 D2: Logo'dan gelip CORE'a alınamayanlar listenin "Logo'da eksik" sekmesinde, sayfalı uçtan, salt okunur. Sunucu cevapları sahte (ORN-).
const KAPALI: LogoOtomatikAlmaCevabi = {
  durum: 'kapali', sonTur: null, acanKisi: null, durduNedeni: null, bugunAlinan: 0, alinamayanSayisi: 0, alinamayanlar: [], sonAlinanlar: [],
};
const satir = (n: number): LogoAynaListesiCevabi['satirlar'][number] => ({
  logoKayitNo: n, logoNo: `ORN-${String(n)}`, tarih: '2026-12-10', cariKodu: 'ORN-C-1', firmaAdi: null, durum: 'salt', nedenler: ['ORN firma CORE\'da yok'],
  sonDeneme: '2026-12-12T08:00:00Z', net: null, paraBirimi: null, satirlar: [], gecmis: false,
});
// Saat sabit, son tur iki dakika önce. Şerit en çok 200 satır taşır; sekme sayısı toplamdan gelir.
const SIMDI = new Date('2026-12-12T09:00:00Z');
const CALISIYOR: LogoOtomatikAlmaCevabi = { ...KAPALI, durum: 'calisiyor', sonTur: '2026-12-12T08:58:00Z', alinamayanSayisi: 30, alinamayanlar: [satir(1)] };

function ciz(ic: React.ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler: ['siparisler.oku'] });
  return render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>{ic}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
const sunucu = (ayna: LogoOtomatikAlmaCevabi) => vi.spyOn(api, 'get').mockImplementation(async (yol: string) => {
  if (yol.startsWith('/logo/ayna/liste')) {
    const sayfa = Number(new URLSearchParams(yol.split('?')[1]).get('sayfa'));
    const ilk = (sayfa - 1) * 25 + 1;
    return { satirlar: Array.from({ length: Math.min(25, 30 - ilk + 1) }, (_x, i) => satir(ilk + i)), toplam: 30, sayfa, sayfaBoyu: 25 } as never;
  }
  if (yol.startsWith('/logo/ayna')) return ayna as never;
  return { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50, asamalar: [] } as never;
});
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: SIMDI }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('4515 D2 Satış listeleri: "Logo\'da eksik" sekmesi', () => {
  for (const [ad, Liste, tur, etiket] of [
    ['Satış siparişleri', SiparisListesi, 'satis-siparisi', 'Sipariş durumu'], ['Teklifler', TeklifListesi, 'satis-teklifi', 'Teklif durumu'],
  ] as const) {
    it(`${ad}: senkron kapalıyken sekme yok`, async () => {
      sunucu(KAPALI);
      ciz(<Liste />);
      await screen.findByRole('button', { name: 'Logo senkronu: kapalı' });
      expect(screen.queryByRole('tab', { name: /Logo'da eksik/ })).toBeNull();
    });

    it(`${ad}: sekme toplamı gösterir; açılınca satırlar sayfalı uçtan gelir, satıra basınca ayrıntı açılır`, async () => {
      const get = sunucu(CALISIYOR);
      ciz(<Liste />);
      const sekmeler = await screen.findByRole('tablist', { name: etiket });
      const sekme = await within(sekmeler).findByRole('tab', { name: "Logo'da eksik (30)" });
      fireEvent.click(sekme);
      await waitFor(() => expect(get).toHaveBeenCalledWith(`/logo/ayna/liste?tur=${tur}&sayfa=1&sayfaBoyu=25`));
      const tablo = await screen.findByRole('table', { name: new RegExp("CORE'a alınamayan") });
      expect(await within(tablo).findByText('ORN-1')).toBeTruthy();
      expect(within(tablo).queryByText('ORN-26')).toBeNull();
      expect(screen.getByRole('tab', { name: "Logo'da eksik (30)" }).getAttribute('aria-selected')).toBe('true');
      fireEvent.click(within(tablo).getByText('ORN-1'));
      expect(await screen.findByRole('dialog', { name: 'Logo · ORN-1' })).toBeTruthy();
    });

    it(`${ad}: senkron ayrıntısında "Tabloda göster" sekmeyi açar; satırlar ayrıntıda tekrar dökülmez`, async () => {
      sunucu(CALISIYOR);
      ciz(<Liste />);
      fireEvent.click(await screen.findByRole('button', { name: /^Logo senkronu: açık/ }));
      const pencere = await screen.findByRole('dialog', { name: 'Logo senkronu' });
      expect(within(pencere).queryByRole('table')).toBeNull();
      fireEvent.click(within(pencere).getByRole('button', { name: 'Tabloda göster (30)' }));
      await waitFor(() => expect(screen.getByRole('tab', { name: "Logo'da eksik (30)" }).getAttribute('aria-selected')).toBe('true'));
    });
  }
});
